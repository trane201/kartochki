import { route } from "./router.js";
import { store } from "./state.js";
import { mySetsC, setCache } from "./store.js";
import { dayStr, hash, plural, toast, today } from "./util.js";

/* ---------- Файлы: Excel / CSV, резервная копия ---------- */
export let xlsxP=null;
export function loadXLSX(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  return xlsxP ||= new Promise((res,rej)=>{ const sc=document.createElement("script"); sc.src="xlsx.mini.min.js";
    sc.onload=()=>res(window.XLSX); sc.onerror=()=>{ xlsxP=null; rej(new Error("Не удалось загрузить модуль Excel")); }; document.head.appendChild(sc); });
}
export function download(blob,name){ const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },2000); }
export const safeName=t=>String(t).replace(/[\\/:*?"<>|]+/g," ").trim().slice(0,80)||"набор";
export const setRows=st=>[["Иероглиф","Пиньинь","Перевод","Заметка"],...st.cards.map(c=>[c.t,c.p||"",c.d,c.n||""])];
export async function exportXlsx(st){
  const X=await loadXLSX(), ws=X.utils.aoa_to_sheet(setRows(st));
  ws["!cols"]=[{wch:14},{wch:18},{wch:40},{wch:40}];
  const wb=X.utils.book_new(); X.utils.book_append_sheet(wb,ws,"Карточки");
  download(new Blob([X.write(wb,{bookType:"xlsx",type:"array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),safeName(st.title)+".xlsx");
}
export function exportCsv(st){
  const q=v=>/[",\n;]/.test(v)?`"${String(v).replace(/"/g,'""')}"`:v;
  download(new Blob(["﻿"+setRows(st).map(r=>r.map(q).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),safeName(st.title)+".csv");
}
export async function readTableFile(file){
  const n=file.name.toLowerCase();
  if(n.endsWith(".txt")) return {text:await file.text()};
  const X=await loadXLSX();
  const wb=/\.(csv|tsv)$/.test(n)?X.read(await file.text(),{type:"string"}):X.read(await file.arrayBuffer(),{type:"array"});
  const rows=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:"",raw:false}).map(r=>r.map(v=>String(v).replace(/[\t\r\n]+/g," ").trim())).filter(r=>r.some(Boolean));
  if(rows.length&&/^(термин|иероглиф|term|word|слово|hanzi|汉字|front)/i.test(rows[0][0]||"")) rows.shift();
  return {rows};
}
export async function backupAll(){
  const mine=await mySetsC(), out={app:"kartochki",version:1,exported:new Date().toISOString(),sets:[]};
  for(const st of mine){ const pr=await store.getProgress(st.id);
    out.sets.push({title:st.title,description:st.description||"",folder:st.folder||"",lang:st.lang||"auto",public:!!st.public,cards:st.cards,
      progress:{known:pr.known||[],srs:pr.srs||{},miss:pr.miss||{},starred:pr.starred||[]}}); }
  download(new Blob([JSON.stringify(out)],{type:"application/json"}),`kartochki-${dayStr(today())}.json`);
  toast(`Скачано: ${plural(out.sets.length,"набор","набора","наборов")}`);
}
export async function restoreBackup(file){
  let data; try{ data=JSON.parse(await file.text()); }catch{ return toast("Это не файл резервной копии"); }
  const list=(data&&Array.isArray(data.sets)?data.sets:[]).filter(x=>x&&typeof x.title==="string"&&Array.isArray(x.cards));
  if(!list.length) return toast("В файле нет наборов");
  if(!confirm(`Восстановить ${plural(list.length,"набор","набора","наборов")} из копии? Они добавятся как новые, существующие наборы не изменятся.`)) return;
  for(const x of list){
    const cards=x.cards.filter(c=>c&&c.t&&c.d).slice(0,2000).map(c=>({id:String(c.id||hash(c.t+"\u0001"+c.d)),t:String(c.t),d:String(c.d),...(c.p?{p:String(c.p)}:{}),...(c.n?{n:String(c.n)}:{})}));
    const nid=await store.saveSet({title:x.title.slice(0,200),description:String(x.description||""),folder:String(x.folder||""),lang:String(x.lang||"auto"),public:false,cards});
    const pr=x.progress||{}; store.resetProgress(nid,{known:Array.isArray(pr.known)?pr.known:[],srs:pr.srs&&typeof pr.srs==="object"?pr.srs:{},miss:pr.miss&&typeof pr.miss==="object"?pr.miss:{},starred:Array.isArray(pr.starred)?pr.starred:[]});
  }
  setCache.clear(); toast("Наборы восстановлены"); route();
}

/* ---------- Разбор вставленного списка ---------- */
export const SEP_RE={tab:/\t+/, eq:/\s*=\s*/, dash:/\s+[-–—]\s+|[–—]/, semicolon:/\s*;\s*/, colon:/\s*:\s*/, comma:/\s*,\s*/};
export function splitN(line, re, n){
  const parts=[]; let rest=line;
  while(parts.length<n-1){ const m=rest.match(re); if(!m) break; parts.push(rest.slice(0,m.index)); rest=rest.slice(m.index+m[0].length); }
  parts.push(rest); return parts;
}
export function splitLine(line, sep, n){
  if(sep!=="auto") return SEP_RE[sep].test(line)?splitN(line,SEP_RE[sep],n):null;
  // авто: на каждом шаге берём самый ранний из основных разделителей (табуляция, =, тире),
  // поэтому подходят и смешанные строки вида «丁=dīng — гвоздь»; ; и : - только если основных нет
  const parts=[]; let rest=line;
  while(parts.length<n-1){
    let best=null;
    for(const re of [SEP_RE.tab,SEP_RE.eq,SEP_RE.dash]){ const m=rest.match(re); if(m&&(!best||m.index<best.index)) best=m; }
    if(!best&&!parts.length) for(const re of [SEP_RE.semicolon,SEP_RE.colon]){ const m=rest.match(re); if(m){ best=m; break; } }
    if(!best) break;
    parts.push(rest.slice(0,best.index)); rest=rest.slice(best.index+best[0].length);
  }
  parts.push(rest);
  return parts.length>1?parts:null;
}
/* cols=2: иероглиф | перевод; cols=3: иероглиф | пиньинь | перевод
   (строка только из двух частей в режиме 3 тоже принимается - без пиньиня) */
export function parseCards(text, sep, cols){
  const cards=[], bad=[];
  text.split(/\r?\n/).forEach((raw,i)=>{
    if(!raw.trim()) return;
    // заметка: всё после « // » или лишний столбец при табуляции
    let note=""; const ni=raw.indexOf(" // ");
    if(ni>=0){ note=raw.slice(ni+4).trim(); raw=raw.slice(0,ni); }
    else if(raw.includes("\t")){ const tp=raw.split("\t"); if(tp.length===cols+1&&tp[cols].trim()){ note=tp.pop().trim(); raw=tp.join("\t"); } }
    const parts=splitLine(raw.replace(/^\s+|\s+$/g,m=>m.replace(/[^\t]/g,"")), sep, cols);
    if(!parts||parts.length<2) return bad.push(i+1);
    const f=parts.map(x=>x.trim()), t=f[0], d=f[f.length-1], pr=f.length===3?f[1]:"";
    if(t&&d){ const c={id:hash(t+"\u0001"+d),t,d}; if(pr) c.p=pr; if(note) c.n=note; cards.push(c); } else bad.push(i+1);
  });
  return {cards,bad};
}

