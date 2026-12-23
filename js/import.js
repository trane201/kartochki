import { detectKind } from "./kinds.js";
import { loadXLSX, loadXLSXFull, parseCards, parsePhrases, sheetRows, TABLE_HEAD } from "./files.js";
import { fitCards, splitCards } from "./size.js";
import { store } from "./state.js";
import { setCache } from "./store.js";
import { MAX_CARDS, errText, userErr } from "./util.js";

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
  String(text||"").replace(/^\ufeff/,"").split(/\r?\n/).forEach((s,i)=>{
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
const TRANSCR=m=>/^[[/]/.test(m)||(!/[Ѐ-ӿ぀-ヿ㐀-鿿가-힯]/.test(m)&&/\p{L}/u.test(m));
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
/* ---------- Текст и Quizlet ----------
   Текст (вставленный или .txt): наборы по заголовкам «#». Разделители - как в «Экспорте» Quizlet: между термином и
   определением (term: auto - все форматы вставки в редакторе, tab, comma, custom) и между карточками (card: nl - новая
   строка, semi - точка с запятой, custom). Определяются сами (detectSeps), в предпросмотре можно выбрать (src.opt).
   Не «авто» - первый разделитель в карточке заменяется табуляцией, дальше обычный разбор. Текст Anki - ankiTextSource. */
const cardSep=o=>o.card==="semi"?";":o.card==="custom"?o.cardC||"":"";
const termSep=o=>o.term==="comma"?",":o.term==="custom"?o.termC||"":o.term==="tab"?"\t":"";
export function splitSeps(lines,o){
  const cs=cardSep(o), ts=termSep(o);
  let out=cs?lines.flatMap(l=>l.s.split(cs).map(s=>s.trim()).filter(Boolean).map(s=>({n:l.n,s}))):lines;
  if(ts&&ts!=="\t") out=out.map(l=>{ const i=l.s.indexOf(ts); return i<0?l:{n:l.n,s:l.s.slice(0,i).trim()+"\t"+l.s.slice(i+ts.length).trim()}; });
  return out;
}
export function detectSeps(sets){
  const ls=sets.flatMap(x=>x.lines||[]), det={term:"auto",card:"nl"};
  if(!ls.length) return det;
  const semi=ls.reduce((a,l)=>a+l.s.split(";").length-1,0);
  if(semi>=3&&semi>=ls.length*2) det.card="semi";   // карточки в строку через «;» (у обычного списка «;» - не больше одной на строку)
  const ps=splitSeps(ls,det).map(l=>l.s);
  if(ps.length&&ps.every(s=>s.includes("\t"))) det.term="tab";
  else if(ps.filter(s=>s.includes(",")).length>=ps.length*0.6&&parseCards(ps.join("\n"),"auto",3).bad.length>=ps.length*0.5) det.term="comma";
  return det;
}
export function textSource(text,name,base,id){
  if(isAnkiText(text)) return ankiTextSource(text,name,base,id);
  const src={id:id||"f"+(seq++),name:name||"Текст",type:"text",text};
  src.sets=headerSets(src,text,base);
  src.det=detectSeps(src.sets); src.opt={...src.det,termC:"",cardC:""};
  src.lines=raw=>splitSeps(raw.lines,src.opt);
  src.sep=()=>{ const t=termSep(src.opt); return t?"tab":"auto"; };
  return keyed(src);
}

/* ---------- Anki ----------
   Текст («Заметки в виде простого текста»): служебные строки в начале (#separator:tab, #html:true, #deck column:3…) -
   не заголовки наборов; поля через разделитель, в кавычках могут быть разделитель и перевод строки.
   .apkg: zip → collection.anki21b (zstd) / collection.anki21 / collection.anki2 (SQLite) → колоды, типы заметок и заметки.
   Колоды → наборы («Китайский::Урок 1» → папка «Китайский», набор «Урок 1»), поля → термин / транскрипция / перевод /
   заметка / пропустить: один выбор на тип заметок в файле (src.maps), по умолчанию - по названиям полей и значениям. */
export const ANKI_FAIL="Не удалось прочитать файл Anki. Выгрузите колоду из Anki как текст (.txt) с названием колоды или отметьте «Поддержка старых версий Anki» при экспорте";
const ANKI_HEAD=/^#(separator|html|tags column|deck column|notetype column|guid column|deck|notetype|columns|tags|if matches):(.*)$/i;
export const isAnkiText=text=>{ const f=String(text||"").replace(/^\uFEFF/,"").split(/\r?\n/).find(s=>s.trim()); return !!f&&ANKI_HEAD.test(f.trim()); };
const ANKI_SEPS={tab:"\t",comma:",",semicolon:";",space:" ",pipe:"|",colon:":"};
const ENT={nbsp:" ",amp:"&",lt:"<",gt:">",quot:'"',apos:"'",ndash:"-",mdash:"-",hellip:"…",laquo:"«",raquo:"»",shy:""};
// поле Anki → текст: без [sound:…], картинок, тегов (<br> → пробел), сущностей (&nbsp;…), пропусков cloze {{c1::…}}
export function ankiClean(s,html){
  s=String(s??"").replace(/\[sound:[^\]]*\]/gi," ").replace(/\{\{c\d+::([\s\S]*?)(?:::[^}]*)?\}\}/g,"$1");
  if(html) s=s.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<br\s*\/?>|<\/?(div|p|li|tr|td|h\d)\b[^>]*>/gi," ").replace(/<[^>]*>/g,"")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{ if(e[0]!=="#") return ENT[e.toLowerCase()]??m;
      const c=e[1]==="x"||e[1]==="X"?parseInt(e.slice(2),16):+e.slice(1); return c>0&&c<0x110000?String.fromCodePoint(c):m; });
  return s.replace(/\s+/g," ").trim();
}
// записи с учётом кавычек: [{n - строка начала записи, f - поля}]
export function csvRecords(text,sep,line0=1){
  const out=[]; let f=[], cur="", q=false, n=line0, start=n;
  const push=()=>{ f.push(cur); if(f.some(x=>x.trim())) out.push({n:start,f}); f=[]; cur=""; };
  for(let i=0;i<text.length;){
    const ch=text[i];
    if(q){ if(ch==='"'){ if(text[i+1]==='"'){ cur+='"'; i+=2; continue; } q=false; i++; continue; } if(ch==="\n") n++; cur+=ch; i++; continue; }
    if(ch==='"'&&!cur){ q=true; i++; continue; }
    if(text.startsWith(sep,i)){ f.push(cur); cur=""; i+=sep.length; continue; }
    if(ch==="\r"){ i++; continue; }
    if(ch==="\n"){ push(); n++; start=n; i++; continue; }
    cur+=ch; i++;
  }
  push(); return out;
}
export function ankiTextSource(text,name,base,id){
  const ls=String(text).replace(/^\uFEFF/,"").split(/\r?\n/), h={}; let k=0;
  for(;k<ls.length;k++){ const s=ls[k].trim(); if(!s) continue; const m=s.match(ANKI_HEAD); if(!m) break; h[m[1].toLowerCase()]=m[2].trim(); }
  const sv=h.separator, first=ls.slice(k).find(s=>s.trim())||"";
  const sep=sv?ANKI_SEPS[sv.toLowerCase()]??sv:first.includes("\t")?"\t":first.includes(";")?";":",";
  const html=/^true$/i.test(h.html||""), col=x=>{ const v=parseInt(h[x],10); return v>0?v-1:-1; };
  const dc=col("deck column"), nc=col("notetype column"), special=new Set([dc,nc,col("tags column"),col("guid column")]);
  const fields=r=>r.filter((_,j)=>!special.has(j));
  const notes=csvRecords(ls.slice(k).join("\n"),sep,k+1).map(r=>({n:r.n,deck:dc>=0?(r.f[dc]||"").trim():h.deck||"",nt:nc>=0?(r.f[nc]||"").trim():h.notetype||"",
    f:fields(r.f).map(v=>ankiClean(v,html))}));
  const names=h.columns?{"*":fields(csvRecords(h.columns,sep)[0]?.f||[]).map(s=>s.trim())}:{};
  return ankiSets({id:id||"f"+(seq++),name:name||"Текст Anki",type:"anki"},notes,base,names);
}
const ROLE_NAME=[["t",/^(front|лицев|term|термин|word|слово|hanzi|汉字|简体|simplified|chinese|中文|китайск|character|иероглиф|expression|vocab|kanji|单词|japanese)/i],
  ["p",/(pinyin|пиньинь|拼音|reading|transcription|транскрипц|pronunciation|произнош|romaji|kana|ipa|phonetic)/i],
  ["d",/(back|оборот|meaning|значение|translation|перевод|definition|определение|english|russian|русск|gloss)/i],
  ["n",/(note|заметк|example|пример|comment|коммент|extra|sentence|hint|подсказк)/i]];
const SKIP_NAME=/(audio|sound|звук|image|picture|картин|изображ|traditional|繁体|tags|freq)/i;
const PY_MARK=/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]|[a-zü][1-5](\s|$)/i, CJK=/[぀-ヿ㐀-鿿]/;
// поля → роли (t, p, d, n, "-" - пропустить): по названиям, затем первое непустое поле - термин, пиньинь по значениям, следующее - перевод
export function guessRoles(names,notes){
  const roles=names.map(()=>"-"), vals=i=>notes.map(x=>x.f[i]||"").filter(Boolean);
  names.forEach((nm,i)=>{ if(SKIP_NAME.test(nm)||!vals(i).length) return; const r=ROLE_NAME.find(([r,re])=>re.test(nm)&&!roles.includes(r)); if(r) roles[i]=r[0]; });
  const free=()=>names.findIndex((nm,i)=>roles[i]==="-"&&!SKIP_NAME.test(nm)&&vals(i).length);
  if(!roles.includes("t")){ const i=free(); if(i>=0) roles[i]="t"; }
  const ti=roles.indexOf("t");
  if(!roles.includes("p")&&ti>=0&&vals(ti).some(v=>CJK.test(v))){
    const i=names.findIndex((nm,i)=>roles[i]==="-"&&!SKIP_NAME.test(nm)&&vals(i).length&&vals(i).filter(v=>PY_MARK.test(v)&&!CJK.test(v)).length>=vals(i).length*0.8); if(i>=0) roles[i]="p"; }
  if(!roles.includes("d")){ const i=free(); if(i>=0) roles[i]="d"; }
  return roles;
}
const deckTitle=d=>{ const p=String(d).split("::").map(s=>s.trim()).filter(Boolean); const title=p.pop()||""; return {title,folder:p.join(" / ")}; };
// заметка → строка таблицы [термин, транскрипция, перевод, заметка] по ролям полей
const noteRow=(f,roles)=>{ const o={t:[],p:[],d:[],n:[]}; roles.forEach((r,i)=>{ if(o[r]&&f[i]) o[r].push(f[i]); }); return [o.t.join(" "),o.p.join(" "),o.d.join("; "),o.n.join("; ")]; };
// заметки [{n, deck, nt, f[]}] → наборы по колодам; names - названия полей по типу заметок («*» - для всех)
export function ankiSets(src,notes,base,names={}){
  src.maps={};
  const byNt=new Map(); notes.forEach(x=>{ (byNt.get(x.nt)||byNt.set(x.nt,[]).get(x.nt)).push(x); });
  // полей - до последнего непустого (пустые колонки в конце и поля только со звуком или картинкой не показываются)
  byNt.forEach((ns,nt)=>{ const cnt=Math.max(2,...ns.map(x=>x.f.reduce((a,v,i)=>v?i+1:a,0))), nm=(names[nt]||names["*"]||[]).slice(0,cnt);
    while(nm.length<cnt) nm.push("Поле "+(nm.length+1));
    src.maps[nt]={name:nt,names:nm,sample:nm.map((_,i)=>(ns.find(x=>x.f[i])||{f:[]}).f[i]||""),roles:guessRoles(nm,ns)}; });
  const byDeck=new Map(); notes.forEach(x=>{ (byDeck.get(x.deck)||byDeck.set(x.deck,[]).get(x.deck)).push(x); });
  src.sets=[...byDeck].map(([d,ns])=>{ const t=d?deckTitle(d):{title:base||"",folder:""};
    return rawSet(src,{...t,untitled:!t.title,notes:ns,nums:ns.map(x=>x.n)}); });
  src.rowsOf=raw=>raw.notes.map(x=>noteRow(x.f,src.maps[x.nt].roles));
  return keyed(src);
}
/* .apkg: библиотеки (lib/, MIT) грузятся только при выборе файла; fflate - zip, fzstd - zstd, sql.js - SQLite */
const libP={};
function loadLib(file,glob){
  return libP[file]||=new Promise((res,rej)=>{ if(window[glob]) return res(window[glob]); const sc=document.createElement("script"); sc.src="lib/"+file;
    sc.onload=()=>res(window[glob]); sc.onerror=()=>{ delete libP[file]; rej(new Error("Не удалось загрузить модуль для Anki - проверьте интернет")); }; document.head.appendChild(sc); });
}
const loadSql=()=>libP.sql||=loadLib("sql-wasm.js","initSqlJs").then(init=>init({locateFile:f=>"lib/"+f})).catch(e=>{ delete libP.sql; throw e; });
// SQLite-коллекция → {notes, names}; новая схема (18) - таблицы notetypes/fields/decks, старая - JSON в col
export function ankiDb(SQL,raw){
  const db=new SQL.Database(raw);
  try{
    const q=s=>{ const r=db.exec(s)[0]; return r?r.values:[]; };
    const models={}, decks={};
    if(q("select 1 from sqlite_master where type='table' and name='notetypes'").length){
      q("select id,name from notetypes").forEach(([id,n])=>{ models[id]={name:String(n),flds:[]}; });
      q("select ntid,name from fields order by ntid,ord").forEach(([id,n])=>{ if(models[id]) models[id].flds.push(String(n)); });
      q("select id,name from decks").forEach(([id,n])=>{ decks[id]=String(n).split("\x1f").join("::"); });
    }else{
      const [m,d]=q("select models,decks from col")[0]||[];
      Object.values(JSON.parse(m||"{}")).forEach(x=>{ models[x.id]={name:String(x.name),flds:(x.flds||[]).slice().sort((a,b)=>a.ord-b.ord).map(f=>String(f.name))}; });
      Object.values(JSON.parse(d||"{}")).forEach(x=>{ decks[x.id]=String(x.name); });
    }
    const deckOf={}; q("select nid, case when odid then odid else did end from cards order by nid, ord desc").forEach(([n,d])=>{ deckOf[n]=d; });   // колода первой карточки заметки
    const notes=q("select id,mid,flds from notes order by id").map(([id,mid,f],k)=>({n:k+1,deck:decks[deckOf[id]]||"",nt:(models[mid]||{}).name||String(mid),
      f:String(f??"").split("\x1f").map(v=>ankiClean(v,true))}));
    const names={}; Object.values(models).forEach(m=>{ names[m.name]=m.flds; });
    return {notes,names};
  }finally{ db.close(); }
}
export async function readApkg(buf){
  const [fz,SQL]=await Promise.all([loadLib("fflate.min.js","fflate"),loadSql()]);
  let z; try{ z=fz.unzipSync(new Uint8Array(buf),{filter:f=>/^collection\.anki(2|21|21b)$/.test(f.name)}); }catch{ throw new Error(ANKI_FAIL); }
  const zs=z["collection.anki21b"]?await loadLib("fzstd.min.js","fzstd"):null;
  let r; try{ r=ankiDb(SQL,zs?zs.decompress(z["collection.anki21b"]):z["collection.anki21"]||z["collection.anki2"]); }catch{ throw new Error(ANKI_FAIL); }
  if(!r.notes.length) throw new Error(ANKI_FAIL);
  return r;
}
export async function apkgSource(file){
  const {notes,names}=await readApkg(await file.arrayBuffer());
  return ankiSets({id:"f"+(seq++),name:file.name,type:"anki"},notes,baseName(file.name),names);
}

/* ---------- План импорта ----------
   items: [{raw, include, title, folder, kind, dup, cards}] - что показано в предпросмотре; mine - свои наборы.
   Набор с тем же названием в той же папке: dup = "add" (новые карточки в существующий, точные дубли пропускаются;
   не помещается в MAX_CARDS - остаток отдельным набором «Название (2)»), "new" (новый набор «Название (2)»), "skip".
   Набор больше MAX_CARDS или предела базы по размеру (size.js) делится на части «Название (1)», «Название (2)»… */
export const setKey=(folder,title)=>String(folder||"").trim().toLowerCase()+"\u0001"+String(title||"").trim().toLowerCase();
const cardKey=c=>c.t+"\u0001"+(c.p||"")+"\u0001"+c.d;
export function findExisting(mine,folder,title){ const k=setKey(folder,title); return mine.find(s=>setKey(s.folder,s.title)===k)||null; }
export function buildPlan(items,mine){
  const taken=new Set(mine.map(s=>setKey(s.folder,s.title))), ops=[];
  const uniq=(folder,t,from)=>{ if(from==null&&!taken.has(setKey(folder,t))) return t; for(let k=from||2;;k++){ const x=`${t} (${k})`; if(!taken.has(setKey(folder,x))) return x; } };
  const create=(it,base,cards,split)=>{
    const parts=splitCards(cards,MAX_CARDS);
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
      const room=fitCards(ex,fresh,MAX_CARDS), add=fresh.slice(0,room), rest=fresh.slice(room);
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
      if(o.type==="add"){
        const now=await store.latestSet(o.target.id), s=now===undefined?o.target:now; if(!s) throw userErr("набор удалён на другом устройстве");   // пока смотрели предпросмотр, набор могли изменить
        const have=new Set(s.cards.map(cardKey)), ids=new Set(s.cards.map(c=>c.id)), add=o.cards.filter(c=>!have.has(cardKey(c))).map((c,i)=>ids.has(c.id)?{...c,id:c.id+"_m"+i}:c);
        if(s.cards.length+add.length>MAX_CARDS) throw userErr(`в наборе стало бы больше ${MAX_CARDS} карточек`);
        id=await store.saveSet({...s,cards:[...s.cards,...add]}); }
      else{ const cards=o.cards.map(({id,t,p,d,n})=>({id,t,d,...(p&&o.kind!=="none"?{p}:{}),...(n?{n}:{})}));
        id=await store.saveSet({title:o.title.slice(0,200),description:"",folder:o.folder.slice(0,80),...kindFields(o.kind),cards,public:false}); }
      setCache.delete(id); res.push({...o,id,ok:true});
    }catch(e){ res.push({...o,ok:false,err:errText(e)}); }
  }
  return res;
}

