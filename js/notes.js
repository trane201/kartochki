/* ---------- «Правила»: данные и вывод ----------
   Раздел (тема) - документ notes/{id}: {title, items:[{id, title, text, ex:[{t,p?,d?}], at}], ownerId, createdAt, updatedAt}. id правила при
   правке и переносе не меняется. Здесь: разбор примеров, оформление текста, поиск, правка раздела, черновики формы, восстановление из копии.
   Страницы - views/rules.js, хранилище - store.js (getNotes, latestNote, writeNotes). */
import { parseCards } from "./files.js";
import { hz } from "./hanzi.js";
import { pHtml } from "./pinyin.js";
import { DOC_MAX_BYTES, docBytes } from "./size.js";
import { isAdmin, store, user } from "./state.js";
import { spkBtn } from "./tts.js";
import { LS, esc, icon, plural, rid, userErr } from "./util.js";

export const TITLE_MAX=200, TEXT_MAX=50000, EX_MAX=300, ITEMS_MAX=500;
const NOTE_MAX_BYTES=DOC_MAX_BYTES-8192;
const HAN=/[\u3400-\u9fff\uf900-\ufaff]/, CYR=/[а-яё]/i;
export const nRules=n=>plural(n,"правило","правила","правил");

/* ---------- Примеры: по одному в строке ----------
   «иероглиф - пиньинь - перевод» или «слово - перевод», разбор тот же, что у карточек. Не разобралось - строка целиком в t */
export function parseExamples(text){
  return String(text||"").split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(line=>{
    if(line.includes("\t")){ const [t,...r]=line.split("\t").map(x=>x.trim()).filter(Boolean);   // столбцы из Excel: ничего не теряем
      const p=r.length>1&&!CYR.test(r[0])&&!HAN.test(r[0])?r.shift():"", br=p&&!HAN.test(t)&&!/^[[/]/.test(p)?`[${p}]`:p; return r.length?{t,...(p?{p:br}:{}),d:r.join(" - ")}:{t}; }
    const i=line.indexOf(" // "), main=i<0?line:line.slice(0,i), tail=i<0?"":line.slice(i);   // « // » у карточек - заметка, здесь - часть перевода
    const one=n=>parseCards(main,"auto",n).cards[0], zh=HAN.test(main.split(/\s[-–—]\s|[\t=]/)[0]);
    let c=one(zh||/\[[^\]]+\]/.test(main)?3:2); if(zh&&c&&c.p&&(CYR.test(c.p)||HAN.test(c.p))) c=one(2);   // «人 - человек - люди»: второе - не пиньинь
    if(zh&&c&&!c.p&&!CYR.test(c.d)&&/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(c.d)&&!tail) return {t:c.t,p:c.d};   // иероглиф и пиньинь без перевода
    return c?{t:c.t,...(c.p?{p:c.p}:{}),d:c.d+tail}:{t:line}; });
}
// обратно в текст формы: разбор этого текста даёт те же примеры
export const examplesText=ex=>(ex||[]).map(x=>[x.t,x.p,x.d].filter(Boolean).join(" - ")).join("\n");

/* ---------- Оформление текста ----------
   Сначала esc(), потом разметка: переносы строк, списки «- », жирный **…**. Другого оформления нет. */
// без (?<=…): Safari до 16.4 такого не понимает и не загрузил бы весь модуль
const inline=s=>esc(s).replace(/\*\*(?=[^\s*])(.*?[^\s*])\*\*/g,"<b>$1</b>").replace(/[\u3400-\u9fff\uf900-\ufaff]+/g,m=>`<span lang="zh-CN">${m}</span>`);
export function textHtml(text){
  const out=[]; let ul=null, p=null;
  const close=()=>{ if(ul) out.push(`<ul>${ul.map(x=>`<li>${x}</li>`).join("")}</ul>`); if(p) out.push(`<p>${p.join("<br>")}</p>`); ul=p=null; };
  for(const raw of String(text||"").replace(/\r/g,"").split("\n")){ const m=raw.match(/^\s*[-•–—]\s+(.*)$/);
    if(!raw.trim()) close();
    else if(m){ if(!ul){ close(); ul=[]; } ul.push(inline(m[1])); }
    else { if(!p){ close(); p=[]; } p.push(inline(raw.trimEnd())); } }
  close(); return out.join("");
}
// название из первой строки текста: короткая строка переносится в название, длинная остаётся и в тексте
export function titleFrom(title,text,ex){
  const t=title.trim(); if(t) return {title:t.slice(0,TITLE_MAX),text};
  const ls=text.split("\n"), k=ls.findIndex(l=>l.trim()), first=k<0?"":ls[k].replace(/^\s*[-•–—]\s+/,"").replace(/\*\*/g,"").trim();
  if(!first) return {title:(ex[0]?ex[0].t:"").slice(0,TITLE_MAX),text};
  return first.length<=100?{title:first,text:ls.slice(k+1).join("\n").trim()}:{title:first.slice(0,80).trim()+"…",text};
}

/* ---------- Вывод ---------- */
const exHtml=x=>{ const zh=HAN.test(x.t), c={t:x.t,p:x.p,kind:zh?"zh":"none",lang:zh?"zh-CN":"off"};
  return `<li><span class="rex-t">${hz(x.t,c.kind)}${zh?spkBtn(c,"inline"):""}</span>${x.p?`<span class="pron">${zh?pHtml(c):esc(x.p)}</span>`:""}${x.d?`<span class="rex-d">${esc(x.d)}</span>`:""}</li>`; };
const PEN=icon("M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z"), DOWN=icon("M6 9l6 6 6-6");
/* o: edit - карандаш у своих правил, short - только названия (нажатие раскрывает) */
export const ruleHtml=(sec,r,o={})=>`<article class="rule" data-r="${esc(r.id)}"><div class="rule-h"><h3>${o.short?`<button type="button" class="rule-t" aria-expanded="false"><span>${esc(r.title)}</span>${DOWN}</button>`:esc(r.title)}</h3>
  ${o.edit?`<a class="iconb rule-e" href="#/rules/edit/${esc(sec.id)}/${esc(r.id)}" aria-label="Изменить: ${esc(r.title)}" title="Изменить">${PEN}</a>`:""}</div>
  <div class="rule-b"${o.short?" hidden":""}>${r.text?`<div class="rule-x">${textHtml(r.text)}</div>`:""}${r.ex.length?`<ul class="rex">${r.ex.map(exHtml).join("")}</ul>`:""}</div></article>`;
// раскрытие правил в виде «только названия»: один обработчик на список
export const wireRules=root=>root.addEventListener("click",e=>{ const b=e.target.closest(".rule-t"); if(!b) return;
  const on=b.getAttribute("aria-expanded")!=="true"; b.setAttribute("aria-expanded",String(on)); b.closest(".rule").querySelector(".rule-b").hidden=!on; });
export function findRules(items,q){ const s=q.trim().toLowerCase(); if(!s) return items;
  return items.filter(r=>[r.title,r.text.replace(/\*\*/g,""),...r.ex.flatMap(x=>[x.t,x.p,x.d])].some(x=>x&&x.toLowerCase().includes(s))); }

/* ---------- Правка ----------
   Каждая правка вносится в самую свежую версию раздела и называет только то, что меняет (store.js, editNote): остальные правила, изменённые тем
   временем на другом устройстве, остаются. Правило успели изменить или удалить - исключение {conflict:true, rule: какое оно теперь или null} */
const sizeCheck=n=>{ if(n.items.length>ITEMS_MAX) throw userErr(`в разделе не больше ${ITEMS_MAX} правил - создайте новый раздел`);
  if(docBytes(n)>NOTE_MAX_BYTES) throw userErr("раздел слишком большой - перенесите часть правил в другой раздел"); return n; };
const known=async id=>(await store.getNotes()).own.find(n=>n.id===id)||null;
const fresh=async id=>{ const l=await store.latestNote(id); return l===undefined?known(id):l; };   // undefined - нет связи: версия с устройства
const sameRule=(a,b)=>a.title===b.title&&a.text===b.text&&examplesText(a.ex)===examplesText(b.ex);
export const newRule=(o,id)=>({id:id||rid(),title:o.title,text:o.text,ex:o.ex,at:o.at||Date.now()});

/* Сохранить правило. rule - готовое правило; was - {sec, rule} до правки или null (новое); to - {id} своего раздела или {title} нового.
   force - пользователь выбрал «сохранить мою». Возвращает id раздела */
export async function saveRule({rule,was,to,force}){
  const {own}=await store.getNotes(), same=to.title&&own.find(n=>n.title.trim().toLowerCase()===to.title.trim().toLowerCase());
  const id=to.id||(same?same.id:null), src=was?await fresh(was.sec):null, now=src&&src.items.find(x=>x.id===was.rule.id);
  if(was&&!force&&(!now||!sameRule(now,was.rule))) throw userErr("правило изменили на другом устройстве",{conflict:true,rule:now||null});
  const ops=[]; let sec=id;
  if(!id){ const title=to.title.trim().slice(0,TITLE_MAX); sizeCheck({title,items:[rule]}); ops.push({id:sec=store.newNoteId(),title,add:[rule],create:true}); }
  else { const old=await known(id), cur=id===(was&&was.sec)?src:await fresh(id), have=cur&&cur.items.find(x=>x.id===rule.id);   // have - правка на месте или повтор той же отправки
    const title=(cur||old||{}).title||"Без названия"; sizeCheck({title,items:[...(cur?cur.items.filter(x=>x!==have):[]),rule]});
    ops.push({id,title,createdAt:(cur||old||{}).createdAt,add:[rule],...(have?{del:have}:{})}); }
  if(now&&sec!==src.id) ops.push({id:src.id,del:now});   // перенос: одной записью
  await store.writeNotes(ops); return sec;
}
export async function deleteRule(sec,id){ const cur=await fresh(sec), r=cur&&cur.items.find(x=>x.id===id); if(r) await store.writeNotes([{id:sec,del:r}]); }
export async function renameSection(id,title){ if(!await fresh(id)) throw userErr("раздел удалён на другом устройстве"); await store.writeNotes([{id,title:title.trim().slice(0,TITLE_MAX)}]); }
export async function deleteSection(id){ await store.writeNotes([{id,drop:true}]); if(isAdmin()&&store.forgetNote) store.forgetNote(id).catch(e=>console.warn("раздел остался в выданных",e)); }

/* ---------- Черновики формы ----------
   Незаконченный текст хранится на устройстве, по одному на правило («new» - новое); при выходе из аккаунта удаляется (store.js) */
export const DRAFT_KEY="kartochki_rule_drafts";
const DRAFTS_MAX=5, draftsOf=uid=>{ const a=LS.get(DRAFT_KEY,{}); return a&&a.uid===uid&&a.list?a.list:{}; };
export const getDraft=(k,uid=user&&user.uid)=>draftsOf(uid)[k]||null;
// uid - кто писал: сеанс мог закончиться или смениться, пока форма открыта, чужой черновик не пишем и свой не теряем
export function putDraft(k,d,uid){ if(user&&user.uid!==uid) return true; const l={...draftsOf(uid)}; delete l[k]; if(d) l[k]=d;
  return LS.set(DRAFT_KEY,{uid,list:Object.fromEntries(Object.entries(l).slice(-DRAFTS_MAX))}); }

/* ---------- Резервная копия ----------
   Возвращает операции записи. Раздел из копии: тот же id, общие правила или то же название - дополняется недостающими правилами, иначе - новый.
   Правило, которое уже есть в любом своём разделе, не добавляется: повторное восстановление ничего не меняет */
const S=(v,max)=>typeof v==="string"?v.slice(0,max):"";
export const cleanRule=r=>r&&typeof r==="object"&&(S(r.title,1)||S(r.text,1))?{id:/^[\w-]{1,60}$/.test(r.id)?r.id:rid(),title:S(r.title,TITLE_MAX)||"Без названия",text:S(r.text,TEXT_MAX),
  ex:(Array.isArray(r.ex)?r.ex:[]).filter(x=>x&&S(x.t,1)).slice(0,EX_MAX).map(x=>({t:S(x.t,2000),...(S(x.p,1)?{p:S(x.p,2000)}:{}),...(S(x.d,1)?{d:S(x.d,2000)}:{})})),at:Number.isFinite(r.at)?r.at:0}:null;
export function restorePlan(own,list,newId){
  const have=new Set(own.flatMap(n=>n.items.map(r=>r.id))), cur=own.slice(), ops=[], failed=[];
  for(const raw of list){ if(!raw||typeof raw!=="object"||!S(raw.title,1).trim()||!Array.isArray(raw.items)) continue;
    const title=S(raw.title,TITLE_MAX).trim(), all=raw.items.map(cleanRule).filter(Boolean), ids=new Set(all.map(r=>r.id));
    const to=cur.find(n=>n.id===raw.id)||cur.find(n=>n.items.some(r=>ids.has(r.id)))||cur.find(n=>n.title.trim().toLowerCase()===title.toLowerCase());
    const add=all.filter(r=>!have.has(r.id)); add.forEach(r=>have.add(r.id)); if(to?!add.length:all.length&&!add.length) continue;
    const next=to?{...to,items:[...to.items,...add]}:{id:newId(),title,items:add}, op={id:next.id,title:next.title,createdAt:next.createdAt,add,create:!to};
    try{ sizeCheck(next); }catch(e){ failed.push(`раздел правил «${title}» - ${e.message}`); continue; }
    ops.push(op); if(to) cur[cur.indexOf(to)]=next; else cur.push(next); }
  return {ops,failed};
}
