/* ---------- Списки звёздочек: данные ----------
   Основной список «Отмеченные» (MAIN) - поле прогресса starred, как и раньше. Дополнительные: отметки - в прогрессе набора,
   marks{listId:[id карточек]}, названия и порядок - в профиле, meta/prefs.starLists{listId:{name,pos}}. Отметки списка, которого в профиле нет
   (его удалили на другом устройстве), не показываются. Текущий список (куда ставит звёздочку одно нажатие) хранится на устройстве.
   Кнопка и панель - в ui.js, окна со списками - starsheet.js. Модуль нужен первому экрану - держать маленьким. */
import { store, user } from "./state.js";
import { LS, rid } from "./util.js";

export const MAIN="main", ALL="all", MAX_LISTS=20, LIST_NAME_MAX=40;
const CUR_KEY="kartochki_star_list", PICK_KEY="kartochki_star_pick";
let extra=[];   // дополнительные списки по порядку: {id, name, pos}
export const okListId=id=>typeof id==="string"&&/^[\w-]{1,40}$/.test(id)&&id!==MAIN&&id!==ALL&&!(id in {})&&!id.startsWith("__");   // «constructor» и «__x__» - только из испорченного файла копии
export const cleanName=s=>[...String(s??"").replace(/\s+/g," ").trim()].slice(0,LIST_NAME_MAX).join("");
// списки из профиля или из копии; запись без названия - след удалённого списка
export const parseLists=raw=>Object.entries(raw&&typeof raw==="object"?raw:{}).filter(([id,v])=>okListId(id)&&v&&typeof v.name==="string"&&cleanName(v.name))
  .map(([id,v])=>({id,name:cleanName(v.name),pos:Number.isFinite(v.pos)?v.pos:0})).sort((a,b)=>a.pos-b.pos||a.name.localeCompare(b.name,"ru")||(a.id<b.id?-1:1));
// true - списки изменились
export function setLists(raw){ const was=JSON.stringify(extra); extra=parseLists(raw); return JSON.stringify(extra)!==was; }
export async function loadLists(){ try{ setLists(user?(await store.getPrefs()).starLists:null); }catch(e){ console.warn("списки звёздочек",e); } }
export const extraLists=()=>extra;
export const starLists=()=>[{id:MAIN,name:"Отмеченные"},...extra];
export const hasList=id=>id===MAIN||extra.some(l=>l.id===id);
export const listName=id=>starLists().find(l=>l.id===id)?.name||"";
export const curList=()=>{ const id=LS.get(CUR_KEY,MAIN); return hasList(id)?id:MAIN; };
export const setCur=id=>LS.set(CUR_KEY,id);
// последний выбор в панели «отмеченные»: список (или «все») и тренажёр
export const getPick=()=>{ const p=LS.get(PICK_KEY,{})||{}; return {l:p.l===ALL||hasList(p.l)?p.l:extra.length?ALL:MAIN,m:typeof p.m==="string"?p.m:""}; };
export const setPick=p=>LS.set(PICK_KEY,{...getPick(),...p});

/* Отметки. p - прогресс набора: starred и списки marks - Set (в колоде) или массивы (из базы) */
const has=(x,id)=>!!x&&(x instanceof Set?x.has(id):x.includes(id));
export const inList=(p,l,id)=>l===ALL?starLists().some(x=>inList(p,x.id,id)):has(l===MAIN?p.starred:okListId(l)&&(p.marks||{})[l],id);
export const asSets=p=>({starred:new Set(p.starred||[]),marks:Object.fromEntries(Object.entries(p.marks||{}).map(([l,v])=>[l,new Set(v)]))});
// обратно - массивами, для записи целиком (сброс прогресса): [starred, marks]
export const starsOf=p=>[[...p.starred],Object.fromEntries(Object.entries(p.marks).filter(([,v])=>v.size).map(([l,v])=>[l,[...v]]))];
// сколько карточек в каждом списке: add(прогресс, карточки) - по одному набору
export function starCounter(){ const n={[ALL]:0}, ls=starLists().map(l=>l.id); ls.forEach(l=>{ n[l]=0; });
  return {n,add(p,cards){ if(!p||!(p.starred&&(p.starred.length||p.starred.size)||p.marks)) return; const s=p.starred instanceof Set?p:asSets(p);
    cards.forEach(c=>{ let any=0; ls.forEach(l=>{ if(inList(s,l,c.id)){ n[l]++; any=1; } }); n[ALL]+=any; }); }}; }

/* Изменения списков: в базу - только изменённое. Возвращают текст ошибки или "" */
const sameName=(a,b)=>a.toLowerCase()===b.toLowerCase();
export const nameProblem=(name,id)=>!cleanName(name)?"Введите название списка":starLists().some(l=>l.id!==id&&sameName(l.name,cleanName(name)))?"Такой список уже есть":"";
const write=patch=>{ store.saveStarLists(patch); const m=Object.fromEntries(extra.map(l=>[l.id,l])); Object.entries(patch).forEach(([id,v])=>{ if(v) m[id]={...m[id],...v}; else delete m[id]; }); setLists(m); };
export function addList(name,id=rid()){ const e=nameProblem(name)||(extra.length>=MAX_LISTS?`Списков может быть не больше ${MAX_LISTS}`:""); if(e) return {err:e};
  write({[id]:{name:cleanName(name),pos:Math.max(0,...extra.map(l=>l.pos))+1}}); return {id}; }
export function renameList(id,name){ const e=nameProblem(name,id); if(!e) write({[id]:{name:cleanName(name),pos:extra.find(l=>l.id===id)?.pos||0}}); return e; }
export function moveList(id,d){ const l=extra.slice(), k=l.findIndex(x=>x.id===id), to=k+d; if(k<0||to<0||to>=l.length) return;
  [l[k],l[to]]=[l[to],l[k]]; write(Object.fromEntries(l.map((x,i)=>[x.id,{pos:i+1}]).filter(([i2,v])=>extra.find(x=>x.id===i2).pos!==v.pos))); }
export const dropList=id=>write({[id]:null});   // вместе с отметками во всех наборах (store.saveStarLists)
