import { emptyPatch, mergeProg } from "./progfix.js";
import { restorePlan } from "./notes.js";
import { fromLesson, getLessons, lessonsDiff } from "./lesson.js";
import { route, softRefresh } from "./router.js";
import { PAIR_DAYS } from "./pairs.js";
import { applySettings, settings } from "./settings.js";
import { alive, store } from "./state.js";
import { MAIN, MAX_LISTS, addList, extraLists, loadLists, okListId, parseLists, starLists } from "./stars.js";
import { bumpDay, flushStats, stats, statsReady } from "./stats.js";
import { PH_PROG, emptyProgress, getSetC, mySetsC, normalizeSet, setCache, sharedSetsC } from "./store.js";
import { LS, MAX_CARDS, MIX_MAX, dayStr, errText, plural, toast, today } from "./util.js";

/* ---------- Резервная копия ----------
   Версия 2: {app, version:2, exported, sets:[свои наборы с прогрессом], others:[{id, title, progress} - выданные и открытые по ссылке],
   phrases - прогресс «Предложений», stats:{days, daily, cal}, mix:{ключ:пара} - перепутанные карточки (stats.js), starLists:{id:{name,pos}} - списки звёздочек (stars.js), notes:[свои разделы «Правил»: {id, title, items}] (notes.js), settings, opts:{ключ: настройки тренажёра}}.
   Версия 1 (только sets) читается так же. Версия сайта 2.7 читает из файла версии 2 только sets - формат наборов прежний. */
/* Настройки тренажёров: ключ → {поле: допустимые значения}; [[…]] - список из этих значений. Поле n - количество, остальные - только «да/нет».
   Всё, чего здесь нет, из файла не берётся: копию мог прислать кто угодно, а настройки попадают в разметку. */
const OPT_VALUES={
  kartochki_test_opts:{dir:["td","dt","tp","pt","mix"]}, kartochki_write_opts2:{dir:["wtp","wdt","wtd","w2td","w2dt"]}, kartochki_listen_opts2:{ans:["lt","ld"]},
  kartochki_tones_opts:{}, kartochki_exam_opts:{},
  kartochki_endless_opts:{ts:[["td","dt","tp","pt","wtp","wdt","wtd","w2td","w2dt","lt","ld","tone"]],sel:[["test","write","listen","tones"]]},
  kartochki_numbers_opts:{lv:[["1","2","3","4","5"]],show:[["h","p","a"]],dir:["cz","zc","mix"],modes:[["build","read","choice"]]},
  kartochki_phrases_opts:{known:["sets","learned"],types:[["build","tr","listen","reply"]],src:[["bank","sets"]]}};
const OPT_KEYS=Object.keys(OPT_VALUES);
function cleanOpts(key,v){
  const ok=([k,x])=>{ const r=OPT_VALUES[key], a=Object.hasOwn(r,k)?r[k]:null;
    if(k==="n") return typeof x==="string"&&/^(\d{1,3}|all)$/.test(x);
    if(!a) return typeof x==="boolean"&&/^[a-zA-Z]+$/.test(k);
    return Array.isArray(a[0])?Array.isArray(x)&&x.length>0&&x.every(y=>a[0].includes(y)):a.includes(x); };
  return Object.fromEntries(Object.entries(v).filter(ok)); }
const PH_OPTS="kartochki_phrases_opts";
const isObj=v=>!!v&&typeof v==="object"&&!Array.isArray(v), obj=v=>isObj(v)?v:{}, arr=v=>Array.isArray(v)?v:[];
const progOf=p=>({known:p.known||[],srs:p.srs||{},fsrs:p.fsrs||{},miss:p.miss||{},missAt:p.missAt||{},starred:p.starred||[],...(isObj(p.marks)&&Object.keys(p.marks).length?{marks:p.marks}:{})});
const nSets=n=>plural(n,"набор","набора","наборов");

export async function makeBackup(){
  flushStats();
  const [mine,studying]=await Promise.all([mySetsC(),store.studying(),statsReady,loadLists()]), own=new Set(mine.map(s=>s.id));
  const sets=[], opts={};
  for(const set of mine) sets.push({id:set.id,title:set.title,description:set.description||"",folder:set.folder||"",lang:set.lang||"auto",
    ...(set.voice===false?{voice:false}:{}),...(set.phrases?{phrases:true}:{}),public:!!set.public,cards:set.cards,progress:progOf(await store.getProgress(set.id))});
  const others=studying.filter(p=>!own.has(p.id)&&p.title).map(p=>({id:p.id,title:p.title,progress:progOf(p)}));
  const phrases=progOf(await store.getProgress(PH_PROG));
  OPT_KEYS.forEach(k=>{ const v=LS.get(k,null); if(isObj(v)) opts[k]=v; });
  const notes=(await store.getNotes()).own.map(({id,title,items})=>({id,title,items}));
  return {app:"kartochki",version:2,exported:new Date().toISOString(),sets,others,phrases,stats:{days:stats.days,daily:stats.daily||{},cal:stats.cal||{}},mix:await store.getMix(),lessons:Object.fromEntries((await getLessons().catch(e=>{ console.warn("уроки в копии",e); return []; })).map(l=>[l.id,fromLesson(l)])),starLists:Object.fromEntries(extraLists().map(({id,name,pos})=>[id,{name,pos}])),notes,settings:{...settings},opts};
}
export async function backupAll(){
  const { download }=await import("./files.js"), out=await makeBackup();
  download(new Blob([JSON.stringify(out)],{type:"application/json"}),`kartochki-${dayStr(today())}.json`);
  toast(`Скачано: ${nSets(out.sets.length)}${out.notes.length?`, ${plural(out.notes.length,"раздел","раздела","разделов")} правил`:""}, прогресс, статистика и настройки`);
}

/* Наборы добавляются как новые (существующие не меняются), поэтому ссылки на id своих наборов в прогрессе «Предложений»
   (ключ «набор~карточка») и в списке выключенных наборов переводятся на новые id. */
/* Списки звёздочек: список с тем же id или названием уже есть - отметки добавляются в него, нет - создаётся. Возвращает Map «id в копии → id сейчас» */
async function restoreLists(raw,failed){
  await loadLists(); const to=new Map(), lost=[];
  for(const l of parseLists(raw)){ const have=starLists().find(x=>x.id===l.id)||starLists().find(x=>x.name.toLowerCase()===l.name.toLowerCase());
    if(have){ to.set(l.id,have.id); continue; }
    const r=addList(l.name,l.id); if(r.err) lost.push(l.name); else to.set(l.id,l.id); }
  if(lost.length) failed.push(`списки звёздочек (их может быть не больше ${MAX_LISTS}): ${lost.map(x=>`«${x}»`).join(", ")}`);
  return to;
}
// отметки из копии - по нынешним id списков; отметки списков, которых в копии нет, пропускаются
function moveMarks(pr,to){
  const out={starred:arr(pr.starred).map(String),marks:{}};
  for(const [l,v] of Object.entries(obj(pr.marks))){ const id=okListId(l)&&to.get(l); if(!id) continue;
    if(id===MAIN) out.starred=[...new Set([...out.starred,...arr(v).map(String)])]; else out.marks[id]=[...new Set([...(out.marks[id]||[]),...arr(v).map(String)])]; }
  if(!Object.keys(out.marks).length) delete out.marks;
  return out;
}
async function restoreSets(list,ids,failed,lists){
  let n=0;
  for(const x of list){
    const cards=normalizeSet({cards:x.cards}).cards.slice(0,MAX_CARDS).map(({id,t,d,p,n})=>({id,t,d,...(p?{p}:{}),...(n?{n}:{})}));
    if(!cards.length) continue;
    try{
      const nid=await store.saveSet({title:x.title.slice(0,200),description:String(x.description||""),folder:String(x.folder||""),lang:String(x.lang||"auto"),...(x.voice===false?{voice:false}:{}),...(x.phrases===true?{phrases:true}:{}),public:false,cards});
      const pr=obj(x.progress), st=moveMarks(pr,lists);
      await store.resetProgress(nid,{...emptyProgress(st.starred,st.marks),known:arr(pr.known),srs:obj(pr.srs),fsrs:obj(pr.fsrs),miss:obj(pr.miss),missAt:obj(pr.missAt)});
      if(x.id) ids.set(String(x.id),nid); n++;
    }catch(e){ console.error(e); failed.push(`«${x.title}» - ${errText(e)}`); }
  }
  return n;
}
// списки «знаю» и звёздочек - частями: у операции arrayUnion в одной записи есть предел
const UNION_PART=400;
function saveMerged(id,patch,extra={}){
  if(emptyPatch(patch)) return;
  const {knownAdd,starAdd,markAdd={},...rest}=patch; store.saveProgress(id,{...rest,...extra});
  for(const [l,v] of Object.entries(markAdd)) for(let k=0;k<v.length;k+=UNION_PART) store.saveProgress(id,{markAdd:{[l]:v.slice(k,k+UNION_PART)}});
  for(let k=0;k<Math.max(knownAdd.length,starAdd.length);k+=UNION_PART) store.saveProgress(id,{knownAdd:knownAdd.slice(k,k+UNION_PART),starAdd:starAdd.slice(k,k+UNION_PART)});
}
// прогресс набора, который не принадлежит пользователю, - только если набор сейчас доступен (не забран и не удалён)
async function restoreOthers(list,failed,lists){
  for(const x of list){
    const set=await getSetC(String(x.id),true);
    if(!set){ failed.push(`прогресс «${x.title||"без названия"}» - набор сейчас недоступен`); continue; }
    const cur=await store.getProgress(set.id), pr={...obj(x.progress)}, st=moveMarks(pr,lists); delete pr.marks;
    const patch=mergeProg(cur,{...pr,...st}), seen={title:set.title,opened:Date.now()};
    if(!emptyPatch(patch)) saveMerged(set.id,patch,seen); else if(cur.title==null) store.saveProgress(set.id,seen);   // не изучался - просто возвращаем в список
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
  const days={}, daily={}, cal={}, day=/^\d{4}-\d\d-\d\d$/, num=v=>Number.isFinite(v)&&v>0?Math.floor(v):0;
  for(const [d,v] of Object.entries(obj(old.days))){ if(!day.test(d)||!isObj(v)) continue;
    const c=obj(obj(cur.days)[d]), n=num(v.n)-num(c.n); if(n>0){ const nw=num(v.nw)-num(c.nw); days[d]={n,ok:Math.min(num(v.ok),num(v.n))-num(c.ok),...(nw>0?{nw}:{})}; } }
  for(const [k,v] of Object.entries(obj(old.cal))){ if(!/^\d{1,2}_\d{1,2}$/.test(k)||!isObj(v)) continue;
    const c=obj(obj(cur.cal)[k]), n=num(v.n)-num(c.n); if(n>0) cal[k]={n,ok:Math.min(num(v.ok),num(v.n))-num(c.ok)}; }
  for(const [d,v] of Object.entries(obj(old.daily))){ if(!day.test(d)) continue;
    const have=new Set(arr(obj(obj(cur.daily)[d]).runs).map(r=>r.t)), add=arr(obj(v).runs).filter(r=>isObj(r)&&!have.has(r.t)); if(add.length) daily[d]=add; }
  return {days,daily,cal};
}
/* Перепутанные пары: как статистика - остаётся большее число ошибок и более поздний счёт верных дней; повторное восстановление ничего не меняет */
export function mixDiff(cur,old){
  const out={}, num=v=>Number.isFinite(v)&&v>0?Math.floor(v):0, term=v=>typeof v==="string"&&v.length>0&&[...v].length<=40;
  for(const v of Object.values(obj(old)).slice(0,MIX_MAX)){ if(!isObj(v)||!term(v.a)||!term(v.b)||v.a===v.b||!/^[a-z]{2,4}$/.test(v.k)) continue;
    const [a,b]=[v.a,v.b].sort(), key=a+"|"+b, c=obj(obj(cur)[key]), n=num(v.n)-num(c.n), at=Math.min(num(v.at),today());
    const last=Math.max(at,num(c.at)), rd=Math.min(num(v.rd),today()), good=rd>num(c.rd)&&rd>last&&num(v.r)?{r:Math.min(num(v.r),PAIR_DAYS),rd}:{};
    if(n>0) out[key]={a,b,k:v.k,n,s:Math.max(0,Math.min(num(v.s),num(v.n))-num(c.s)),at:last,...good};
    else if(good.rd&&c.n) out[key]={a,b,k:v.k,n:0,s:0,...good}; }
  return out;
}
// в памяти - сразу: снимок с собственной записью приходит позже и сам страницу не обновляет
function showStats(days,daily,cal){
  for(const [d,v] of Object.entries(days)) bumpDay(stats.days,d,v.n,v.ok,v.nw);
  const c=stats.cal||(stats.cal={}); for(const [k,v] of Object.entries(cal)) bumpDay(c,k,v.n,v.ok);
  const all=stats.daily||(stats.daily={}); for(const [d,runs] of Object.entries(daily)) all[d]={...all[d],runs:[...arr(all[d]?.runs),...runs]}; }
/* Уроки: набор - прежний, если он ещё есть, иначе его копия; раздел правил - по id или по названию, под которым он восстановлен */
async function restoreLessons(data,ids){
  if(!isObj(data.lessons)||!Object.keys(data.lessons).length||store.demo) return;
  const [cur,sets,shared,{own,granted}]=await Promise.all([getLessons(),mySetsC(),sharedSetsC(),store.getNotes()]), all=[...own,...granted], names=new Map(arr(data.notes).filter(isObj).map(n=>[n.id,String(n.title).trim().toLowerCase()]));
  const noteOf=id=>(all.find(n=>n.id===id)||all.find(n=>n.title.trim().toLowerCase()===names.get(id))||{}).id;
  await store.saveLessons(lessonsDiff(cur,data.lessons,{ids,have:new Set([...sets,...shared].map(s=>s.id)),noteOf})); }
function restoreSettings(data,ids){
  applySettings(obj(data.settings));
  for(const k of OPT_KEYS){ const v=obj(data.opts)[k]; if(isObj(v)) LS.set(k,{...LS.get(k,{}),...cleanOpts(k,v)}); }
  // выключенные в «Предложениях» наборы: и прежний, если он ещё есть, и его копия
  const off=arr(obj(obj(data.opts)[PH_OPTS]).off).filter(id=>typeof id==="string"&&/^[\w-]{1,80}$/.test(id)).flatMap(id=>ids.has(id)?[id,ids.get(id)]:[id]);
  return off.length?import("./phrases.js").then(m=>m.setPhOff(off)):null;
}
export async function restoreBackup(file){
  let data; try{ data=JSON.parse(await file.text()); }catch{ return toast("Это не файл резервной копии"); }
  if(!isObj(data)) return toast("Это не файл резервной копии");
  const list=arr(data.sets).filter(x=>x&&typeof x.title==="string"&&Array.isArray(x.cards)), others=arr(data.others).filter(x=>isObj(x)&&x.id&&isObj(x.progress));
  const full=data.version>=2;
  if(!list.length&&!full) return toast("В файле нет наборов");
  if(!confirm((list.length?`Восстановить ${nSets(list.length)} из копии? Они добавятся как новые, существующие наборы не изменятся.`:"Восстановить данные из копии?")
    +(full?"\n\nПрогресс выданных наборов и «Предложений», статистика и «Правила» дополнятся, более свежие данные не изменятся. Настройки станут как в копии.":""))) return;
  const live=alive(), ids=new Map(), failed=[], lists=full?await restoreLists(data.starLists,failed):new Map(), made=await restoreSets(list,ids,failed,lists);
  if(full){
    await restoreOthers(others,failed,lists); await restorePhrases(obj(data.phrases),ids);
    flushStats(); const {days,daily,cal}=statsDiff(await store.getStats(),obj(data.stats));
    if([days,daily,cal].some(x=>Object.keys(x).length)){ await store.addStats(days,daily,cal); showStats(days,daily,cal); }
    const mix=mixDiff(await store.getMix(),data.mix); if(Object.keys(mix).length) store.saveStats({days:{},cal:{},mix});
    if(arr(data.notes).length) try{ const own=await store.getNotes(); if(own.err) throw own.err;
      const p=restorePlan(own.own,data.notes,store.newNoteId); failed.push(...p.failed); for(const op of p.ops) await store.writeNotes([op]); }catch(e){ console.error(e); failed.push(`правила - ${errText(e)}`); }
    try{ await restoreLessons(data,ids); }catch(e){ console.error(e); failed.push(`уроки - ${errText(e)}`); }
    await restoreSettings(data,ids);
  }
  setCache.clear();
  if(failed.length) alert(`Восстановлено: ${nSets(made)}${full?", статистика и настройки":""}.\n\nНе удалось:\n${failed.slice(0,10).join("\n")}${failed.length>10?`\n…и ещё ${failed.length-10}`:""}`);
  else toast(full?"Данные из копии восстановлены":"Наборы восстановлены");
  if(live()) route(); else softRefresh();   // за это время могли начать занятие - его не прерываем
}
