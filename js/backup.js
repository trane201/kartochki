import { emptyPatch, mergeProg } from "./progfix.js";
import { route } from "./router.js";
import { saveSettings, settings } from "./settings.js";
import { store, user } from "./state.js";
import { flushStats, loadStats, stats, statsReady } from "./stats.js";
import { PH_PROG, emptyProgress, getSetC, mySetsC, normalizeSet, setCache } from "./store.js";
import { LS, MAX_CARDS, dayStr, errText, plural, toast, today } from "./util.js";

/* ---------- Резервная копия ----------
   Версия 2: {app, version:2, exported, sets:[свои наборы с прогрессом], others:[{id, title, progress} - выданные и открытые по ссылке],
   phrases - прогресс «Предложений», stats:{days, daily}, settings, opts:{ключ: настройки тренажёра}}.
   Версия 1 (только sets) читается так же. Версия сайта 2.7 читает из файла версии 2 только sets - формат наборов прежний. */
const OPT_KEYS=["kartochki_test_opts","kartochki_write_opts2","kartochki_listen_opts2","kartochki_tones_opts","kartochki_endless_opts","kartochki_exam_opts",
  "kartochki_numbers_opts","kartochki_phrases_opts"];
const PH_OPTS="kartochki_phrases_opts";
const isObj=v=>!!v&&typeof v==="object"&&!Array.isArray(v), obj=v=>isObj(v)?v:{}, arr=v=>Array.isArray(v)?v:[];
const progOf=p=>({known:p.known||[],srs:p.srs||{},fsrs:p.fsrs||{},miss:p.miss||{},missAt:p.missAt||{},starred:p.starred||[]});
const nSets=n=>plural(n,"набор","набора","наборов");

export async function makeBackup(){
  flushStats();
  const [mine,studying]=await Promise.all([mySetsC(),store.studying(),statsReady]), own=new Set(mine.map(s=>s.id));
  const out={app:"kartochki",version:2,exported:new Date().toISOString(),sets:[],others:[]};
  for(const set of mine) out.sets.push({id:set.id,title:set.title,description:set.description||"",folder:set.folder||"",lang:set.lang||"auto",
    ...(set.voice===false?{voice:false}:{}),...(set.phrases?{phrases:true}:{}),public:!!set.public,cards:set.cards,progress:progOf(await store.getProgress(set.id))});
  studying.filter(p=>!own.has(p.id)&&p.title).forEach(p=>out.others.push({id:p.id,title:p.title,progress:progOf(p)}));
  out.phrases=progOf(await store.getProgress(PH_PROG));
  out.stats={days:stats.days,daily:stats.daily||{}};
  out.settings={...settings}; out.opts={};
  OPT_KEYS.forEach(k=>{ const v=LS.get(k,null); if(isObj(v)) out.opts[k]=v; });
  return out;
}
export async function backupAll(){
  const { download }=await import("./files.js"), out=await makeBackup();
  download(new Blob([JSON.stringify(out)],{type:"application/json"}),`kartochki-${dayStr(today())}.json`);
  toast(`Скачано: ${nSets(out.sets.length)}, прогресс, статистика и настройки`);
}

/* Наборы добавляются как новые (существующие не меняются), поэтому ссылки на id своих наборов в прогрессе «Предложений»
   (ключ «набор~карточка») и в списке выключенных наборов переводятся на новые id. */
async function restoreSets(list,ids,failed){
  let n=0;
  for(const x of list){
    const cards=normalizeSet({cards:x.cards}).cards.slice(0,MAX_CARDS).map(({id,t,d,p,n})=>({id,t,d,...(p?{p}:{}),...(n?{n}:{})}));
    if(!cards.length) continue;
    try{
      const nid=await store.saveSet({title:x.title.slice(0,200),description:String(x.description||""),folder:String(x.folder||""),lang:String(x.lang||"auto"),...(x.voice===false?{voice:false}:{}),...(x.phrases===true?{phrases:true}:{}),public:false,cards});
      const pr=obj(x.progress);
      await store.resetProgress(nid,{...emptyProgress(arr(pr.starred)),known:arr(pr.known),srs:obj(pr.srs),fsrs:obj(pr.fsrs),miss:obj(pr.miss),missAt:obj(pr.missAt)});
      if(x.id) ids.set(String(x.id),nid); n++;
    }catch(e){ console.error(e); failed.push(`«${x.title}» - ${errText(e)}`); }
  }
  return n;
}
// списки «знаю» и звёздочек - частями: у операции arrayUnion в одной записи есть предел
const UNION_PART=400;
function saveMerged(id,patch,extra={}){
  if(emptyPatch(patch)) return;
  const {knownAdd,starAdd,...rest}=patch; store.saveProgress(id,{...rest,...extra});
  for(let k=0;k<Math.max(knownAdd.length,starAdd.length);k+=UNION_PART) store.saveProgress(id,{knownAdd:knownAdd.slice(k,k+UNION_PART),starAdd:starAdd.slice(k,k+UNION_PART)});
}
// прогресс набора, который не принадлежит пользователю, - только если набор сейчас доступен (не забран и не удалён)
async function restoreOthers(list,failed){
  for(const x of list){
    const set=await getSetC(String(x.id),true);
    if(!set){ failed.push(`прогресс «${x.title||"без названия"}» - набор сейчас недоступен`); continue; }
    saveMerged(set.id,mergeProg(await store.getProgress(set.id),obj(x.progress)),{title:set.title,opened:Date.now()});
  }
}
const mapKeys=(o,f)=>Object.fromEntries(Object.entries(obj(o)).map(([k,v])=>[f(k),v]));
async function restorePhrases(p,ids){
  const key=k=>{ const [sid,...rest]=String(k).split("~"); return rest.length&&ids.has(sid)?[ids.get(sid),...rest].join("~"):String(k); };
  const old={known:arr(p.known).map(key),starred:[],srs:mapKeys(p.srs,key),fsrs:mapKeys(p.fsrs,key),miss:mapKeys(p.miss,key),missAt:mapKeys(p.missAt,key)};
  saveMerged(PH_PROG,mergeProg(await store.getProgress(PH_PROG),old));
}
/* Статистика не удваивается: по каждому дню остаётся запись, где ответов больше (нынешняя или из копии),
   результаты ежедневных тестов добавляются, только если таких ещё нет. Повторное восстановление ничего не меняет. */
export function statsDiff(cur,old){
  const days={}, daily={}, day=/^\d{4}-\d\d-\d\d$/, num=v=>Number.isFinite(v)&&v>0?Math.floor(v):0;
  for(const [d,v] of Object.entries(obj(old.days))){ if(!day.test(d)||!isObj(v)) continue;
    const c=obj(obj(cur.days)[d]), n=num(v.n)-num(c.n); if(n>0) days[d]={n,ok:Math.min(num(v.ok),num(v.n))-num(c.ok)}; }
  for(const [d,v] of Object.entries(obj(old.daily))){ if(!day.test(d)) continue;
    const have=new Set(arr(obj(obj(cur.daily)[d]).runs).map(r=>r.t)), add=arr(obj(v).runs).filter(r=>isObj(r)&&!have.has(r.t)); if(add.length) daily[d]=add; }
  return {days,daily};
}
function restoreSettings(data,ids){
  const from=obj(data.settings);
  for(const [k,v] of Object.entries(settings)) if(k in from&&typeof from[k]===typeof v) settings[k]=from[k];
  saveSettings();
  for(const k of OPT_KEYS){ const v=obj(data.opts)[k]; if(!isObj(v)) continue;
    if(k===PH_OPTS&&Array.isArray(v.off)) v.off=v.off.map(id=>ids.get(String(id))||id);
    LS.set(k,v); }
  const off=obj(obj(data.opts)[PH_OPTS]).off;
  return Array.isArray(off)?import("./phrases.js").then(m=>m.setPhOff(off)):null;
}
export async function restoreBackup(file){
  let data; try{ data=JSON.parse(await file.text()); }catch{ return toast("Это не файл резервной копии"); }
  if(!isObj(data)) return toast("Это не файл резервной копии");
  const list=arr(data.sets).filter(x=>x&&typeof x.title==="string"&&Array.isArray(x.cards)), others=arr(data.others).filter(x=>isObj(x)&&x.id&&isObj(x.progress));
  const full=data.version>=2;
  if(!list.length&&!full) return toast("В файле нет наборов");
  if(!confirm((list.length?`Восстановить ${nSets(list.length)} из копии? Они добавятся как новые, существующие наборы не изменятся.`:"Восстановить данные из копии?")
    +(full?"\n\nПрогресс выданных наборов и «Предложений» и статистика дополнятся, более свежие данные не изменятся. Настройки станут как в копии.":""))) return;
  const ids=new Map(), failed=[], made=await restoreSets(list,ids,failed);
  if(full){
    await restoreOthers(others,failed); await restorePhrases(obj(data.phrases),ids);
    flushStats(); const {days,daily}=statsDiff(await store.getStats(),obj(data.stats));
    if(Object.keys(days).length||Object.keys(daily).length) await store.addStats(days,daily);
    await restoreSettings(data,ids);
    const u=user; loadStats(()=>user===u);
  }
  setCache.clear();
  if(failed.length) alert(`Восстановлено: ${nSets(made)}${full?", статистика и настройки":""}.\n\nНе удалось:\n${failed.slice(0,10).join("\n")}${failed.length>10?`\n…и ещё ${failed.length-10}`:""}`);
  else toast(full?"Данные из копии восстановлены":"Наборы восстановлены");
  route();
}
