import { detectKind } from "./kinds.js";
import { loadXLSX, loadXLSXFull, parseCards, parsePhrases, sheetRows, TABLE_HEAD } from "./files.js";
import { store } from "./state.js";
import { setCache } from "./store.js";
import { MAX_CARDS } from "./util.js";

/* ---------- Импорт нескольких наборов: разбор ----------
   Источник (src) - вставленный текст или один файл; он даёт один или несколько «сырых» наборов:
   текст - по заголовкам «# Название» (папка - «# Папка / Название»), Excel - по листам и колонке «Набор»,
   Quizlet и Anki - см. ниже. Строки карточек разбирают те же parseCards / parsePhrases, что и вставка в редакторе:
   у текста - строки как есть, у таблиц - ячейки через табуляцию («термин\tтранскрипция\tперевод // заметка»). */
export const IMPORT_TEXT_KEY="kartochki_import_text";   // sessionStorage: текст из редактора («Открыть импорт наборов»)
export const IMPORT_HEAD=/^#\s+(\S.*?)\s*$/;            // «# Название»: решётка, пробел, название (служебные строки Anki «#html:true» - без пробела)
export const SET_COL=/^(набор|set|deck|колода)$/i;      // колонка Excel, по которой лист делится на наборы
export const IMPORT_EXT=/\.(txt|csv|tsv|xlsx|xls|apkg|json)$/i;
const GENERIC_SHEET=/^(sheet|лист|tabelle|feuil|hoja)\s*\d*$/i;   // «Лист1» - название берём из имени файла
export const baseName=n=>String(n||"").replace(/\.[^.]+$/,"").trim();
// «Папка / Название» - папка всё до последнего « / »
export function splitTitle(s){ s=String(s||"").trim(); const i=s.lastIndexOf(" / "); return i>0?{folder:s.slice(0,i).trim(),title:s.slice(i+3).trim()}:{folder:"",title:s}; }

let seq=0;
const rawSet=(src,o)=>({key:"",src,title:"",folder:"",untitled:false,...o});
// ключ набора - источник и порядковый номер: при повторном разборе текста правки в предпросмотре остаются у своего набора
const keyed=src=>{ src.sets.forEach((x,k)=>{ x.key=src.id+":"+k; }); return src; };

/* Текст с заголовками «#»: строки до первого заголовка - отдельный набор (base - имя файла; у вставленного текста -
   «Без названия», название нужно ввести). Пустые строки пропускаются; номера строк - по исходному тексту. */
export function headerSets(src,text,base){
  const out=[]; let cur=null;
  String(text||"").replace(/^﻿/,"").split(/\r?\n/).forEach((s,i)=>{
    const h=s.match(IMPORT_HEAD);
    if(h){ cur=rawSet(src,{...splitTitle(h[1]),lines:[]}); out.push(cur); return; }
    if(!s.trim()) return;
    if(!cur){ cur=rawSet(src,{title:base||"",untitled:!base,lines:[]}); out.push(cur); }
    cur.lines.push({n:i+1,s});
  });
  return out.filter(x=>x.lines.length||!x.untitled);
}

/* Таблица (лист Excel или CSV): первая строка с заголовками колонок распознаётся как в редакторе; колонка «Набор»
   (Set, Deck) делит лист на наборы по значению («Папка / Название» - как в тексте), пустое значение - набор листа. */
export function tableSets(src,sheets,base){
  const out=[], generic=sheets.filter(s=>GENERIC_SHEET.test(s.name)).length;
  sheets.forEach(sh=>{
    let rows=sh.rows.filter(r=>r.some(Boolean)); if(!rows.length) return;
    const name=!GENERIC_SHEET.test(sh.name)||!base?sh.name:generic>1?`${base} - ${sh.name}`:base;
    let sc=-1, head=0;
    const h=rows[0].findIndex(v=>SET_COL.test(String(v).trim()));
    if(h>=0){ sc=h; head=1; } else if(TABLE_HEAD.test(rows[0][0]||"")) head=1;
    const nums=rows.map((_,k)=>k+1); rows=rows.slice(head); nums.splice(0,head);
    if(sc<0){ out.push(rawSet(src,{title:name,rows,nums})); return; }
    const groups=new Map();
    rows.forEach((r,k)=>{ const v=String(r[sc]||"").trim(), g=groups.get(v)||groups.set(v,{rows:[],nums:[]}).get(v);
      g.rows.push(r.filter((_,j)=>j!==sc)); g.nums.push(nums[k]); });
    groups.forEach((g,v)=>out.push(rawSet(src,{...(v?splitTitle(v):{title:name,folder:""}),rows:g.rows,nums:g.nums})));
  });
  return out;
}

/* ---------- Строки набора и разбор карточек ---------- */
// строка таблицы → «термин\tтранскрипция\tперевод // заметка» (как «Загрузить из файла» в редакторе)
export function rowLine(r,three,kind){
  const t=r[0]||"", p=three?r[1]||"":"", d=(three?r[2]:r[1])||"", n=(three?r[3]:r[2])||"";
  return (kind==="none"||!p?`${t}\t${d}`:`${t}\t${p}\t${d}`)+(n?" // "+n:"");
}
// строки набора для разбора: [{n - номер строки в источнике, s - текст}]
export function setLines(raw,kind){
  if(raw.lines) return raw.src.lines?raw.src.lines(raw,kind):raw.lines;
  const rows=raw.src.rowsOf?raw.src.rowsOf(raw):raw.rows, three=rows.some(r=>r.length>=3&&String(r[2]||"").trim());
  return rows.map((r,k)=>({n:raw.nums?raw.nums[k]:k+1,s:rowLine(r.map(v=>String(v??"").trim()),three,kind)}));
}
const sepOf=raw=>raw.lines?(raw.src.sep?raw.src.sep():"auto"):"tab";
// транскрипция в средней части: [ˈæpl], /…/ или латиница без кириллицы и иероглифов (пиньинь, ромадзи)
const TRANSCR=m=>/^[\[\/]/.test(m)||(!/[Ѐ-ӿ぀-ヿ㐀-鿿가-힯]/.test(m)&&/\p{L}/u.test(m));
// три части (термин - транскрипция - перевод) или две: по средним частям строк, где частей три
export function guessCols(text,sep,kind){
  if(kind==="none") return 2;
  if(sep==="tab") return 3;
  const mids=parseCards(text,sep,3).cards.filter(c=>c.p).map(c=>c.p);
  return mids.length&&mids.filter(TRANSCR).length>=mids.length*0.6?3:2;
}
// тип набора по терминам - как автоподсказка редактора; «Фразы» не подсказываются
export function guessKind(raw){
  const ls=setLines(raw,"zh"), text=ls.map(l=>l.s).join("\n");
  return detectKind(parseCards(text,sepOf(raw),2).cards.map(c=>c.t))||"none";
}
// карточки набора: {cards, bad:[{n, s}]}; id карточек внутри набора - разные
export function parseSet(raw,kind){
  const ls=setLines(raw,kind), text=ls.map(l=>l.s).join("\n"), sep=sepOf(raw);
  const r=kind==="phr"?parsePhrases(text):parseCards(text,sep,guessCols(text,sep,kind));
  if(kind==="none") r.cards.forEach(c=>{ delete c.p; });
  const used=new Set(); r.cards.forEach((c,k)=>{ if(used.has(c.id)) c.id=c.id+"_"+k; used.add(c.id); });
  return {cards:r.cards,bad:r.bad.map(i=>ls[i-1]).filter(Boolean)};
}
// тип набора → поля набора: lang, phrases
export const kindFields=k=>k==="phr"?{lang:"zh",phrases:true}:{lang:k||"none"};

/* ---------- Чтение файлов ---------- */
// Excel и CSV: все листы {name, rows}; .xls (старый формат) - полной библиотекой SheetJS
export async function readSheets(file){
  const n=file.name.toLowerCase();
  const X=n.endsWith(".xls")?await loadXLSXFull():await loadXLSX();
  const wb=/\.(csv|tsv)$/.test(n)?X.read(await file.text(),{type:"string"}):X.read(await file.arrayBuffer(),{type:"array"});
  return wb.SheetNames.map(name=>({name:/\.(csv|tsv)$/.test(n)?baseName(file.name):name,rows:sheetRows(X,wb.Sheets[name])}));
}
/* Файлы → источники. Резервная копия (.json) - в существующее восстановление (backups), не разбирается здесь.
   Ошибка одного файла не мешает остальным - она в errors. */
export async function readImportFiles(files){
  const sources=[], backups=[], errors=[];
  for(const f of files){
    const n=f.name.toLowerCase(), base=baseName(f.name);
    try{
      if(n.endsWith(".json")){ backups.push(f); continue; }
      if(n.endsWith(".txt")){ sources.push(textSource(await f.text(),f.name,base)); continue; }
      if(/\.(csv|tsv|xlsx|xls)$/.test(n)){ const src={id:"f"+(seq++),name:f.name,type:"table"}; src.sets=tableSets(src,await readSheets(f),base); sources.push(keyed(src)); continue; }
      if(n.endsWith(".apkg")){ sources.push(await apkgSource(f)); continue; }
      errors.push({name:f.name,msg:"этот тип файла не поддерживается"});
    }catch(e){ errors.push({name:f.name,msg:e.message||String(e)}); }
  }
  return {sources,backups,errors};
}
// текст (вставленный или .txt): наборы по заголовкам «#»
export function textSource(text,name,base,id){
  const src={id:id||"f"+(seq++),name:name||"Текст",type:"text",text};
  src.sets=headerSets(src,text,base); return keyed(src);
}
// .apkg - в следующей версии
export async function apkgSource(){ throw new Error("формат Anki пока не поддерживается"); }

/* ---------- План импорта ----------
   items: [{raw, include, title, folder, kind, dup, cards}] - что показано в предпросмотре; mine - свои наборы.
   Набор с тем же названием в той же папке: dup = "add" (новые карточки в существующий, точные дубли пропускаются;
   не помещается в MAX_CARDS - остаток отдельным набором «Название (2)»), "new" (новый набор «Название (2)»), "skip".
   Набор больше MAX_CARDS делится на части «Название (1)», «Название (2)»… */
export const setKey=(folder,title)=>String(folder||"").trim().toLowerCase()+"\u0001"+String(title||"").trim().toLowerCase();
const cardKey=c=>c.t+"\u0001"+(c.p||"")+"\u0001"+c.d;
export function findExisting(mine,folder,title){ const k=setKey(folder,title); return mine.find(s=>setKey(s.folder,s.title)===k)||null; }
export function buildPlan(items,mine){
  const taken=new Set(mine.map(s=>setKey(s.folder,s.title))), ops=[];
  const uniq=(folder,t,from)=>{ if(from==null&&!taken.has(setKey(folder,t))) return t; for(let k=from||2;;k++){ const x=`${t} (${k})`; if(!taken.has(setKey(folder,x))) return x; } };
  const create=(it,base,cards,split)=>{
    const parts=[]; for(let i=0;i<cards.length;i+=MAX_CARDS) parts.push(cards.slice(i,i+MAX_CARDS));
    parts.forEach((p,k)=>{ const title=parts.length>1||split?uniq(it.folder,base,split?split+k:k+1):uniq(it.folder,base); taken.add(setKey(it.folder,title));
      ops.push({type:"create",item:it,title,folder:it.folder,cards:p,kind:it.kind}); });
    return parts.length;
  };
  items.forEach(it=>{
    it.note=null; if(!it.include||!it.cards.length) return;
    const ex=findExisting(mine,it.folder,it.title);
    if(ex&&it.dup==="skip") return;
    if(ex&&it.dup==="add"){
      const have=new Set(ex.cards.map(cardKey)), used=new Set(ex.cards.map(c=>c.id)), fresh=[];
      it.cards.forEach((c,k)=>{ const key=cardKey(c); if(have.has(key)) return; have.add(key); const x={...c}; if(used.has(x.id)) x.id=x.id+"_n"+k; used.add(x.id); fresh.push(x); });
      const room=Math.max(0,MAX_CARDS-ex.cards.length), add=fresh.slice(0,room), rest=fresh.slice(room);
      it.note={skipped:it.cards.length-fresh.length,added:add.length,rest:rest.length};
      if(add.length) ops.push({type:"add",item:it,title:ex.title,folder:ex.folder||"",cards:add,target:ex});
      if(rest.length) it.note.restSets=create(it,it.title,rest,2);
      return;
    }
    const n=create(it,ex?uniq(it.folder,it.title):it.title,it.cards);
    if(n>1) it.note={parts:n};
  });
  const created=ops.filter(o=>o.type==="create").length, added=ops.filter(o=>o.type==="add").length;
  return {ops,created,added,cards:ops.reduce((a,o)=>a+o.cards.length,0)};
}
/* Создание: по одному набору; ошибка одного не останавливает остальные. Новые наборы - непубличные, прогресс не создаётся. */
export async function runPlan(plan,onStep){
  const res=[];
  for(const [k,o] of plan.ops.entries()){
    if(onStep) onStep(k,plan.ops.length,o);
    try{
      let id;
      if(o.type==="add"){ const s=o.target; id=await store.saveSet({...s,cards:[...s.cards,...o.cards]}); }
      else{ const cards=o.cards.map(({id,t,p,d,n})=>({id,t,d,...(p&&o.kind!=="none"?{p}:{}),...(n?{n}:{})}));
        id=await store.saveSet({title:o.title.slice(0,200),description:"",folder:o.folder.slice(0,80),...kindFields(o.kind),cards,public:false}); }
      setCache.delete(id); res.push({...o,id,ok:true});
    }catch(e){ res.push({...o,ok:false,err:e.message||String(e)}); }
  }
  return res;
}

