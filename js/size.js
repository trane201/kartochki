/* ---------- Размер набора ----------
   Документ Firestore - не больше 1 МиБ. 2000 карточек с длинными заметками этот предел превышают: сервер отклоняет запись целиком,
   а пользователь видел бы только «неверные данные». Поэтому размер считается до отправки - одинаково в редакторе, импорте,
   восстановлении копии и при правке карточки (последняя проверка - saveSet в store.js). Модуль без зависимостей. */
export const DOC_MAX_BYTES = 1048576;            // предел Firestore
export const SET_MAX_BYTES = DOC_MAX_BYTES-8192;  // запас на имя документа и служебные поля

const enc = new TextEncoder();
const strBytes = s => enc.encode(s).length+1;
/* Размер значения по правилам Firestore: строка - байты UTF-8 + 1, число - 8, логическое и null - 1,
   у объекта складываются имена полей и значения. undefined не записывается. */
export function docBytes(v){
  if(v===undefined) return 0;
  if(v===null||typeof v==="boolean") return 1;
  if(typeof v==="number") return 8;
  if(typeof v==="string") return strBytes(v);
  if(Array.isArray(v)) return v.reduce((n,x)=>n+docBytes(x),0);
  return Object.entries(v).reduce((n,[k,x])=>x===undefined?n:n+strBytes(k)+docBytes(x),0);
}
export const setBytes = s => docBytes({title:s.title,description:s.description,folder:s.folder,cards:s.cards});
const mb = n => (n/1048576).toFixed(2).replace(".",",");
// набор помещается - "", иначе объяснение, что делать
export function sizeProblem(s){
  const n=setBytes(s); if(n<=SET_MAX_BYTES) return "";
  const notes=s.cards.reduce((a,c)=>a+(c.n?docBytes(c.n):0),0);
  return `набор слишком большой - ${mb(n)} МБ, а помещается ${mb(SET_MAX_BYTES)} МБ. `
    +(notes>n/4?"Сократите заметки к карточкам или разделите набор на несколько":"Разделите набор на несколько");
}
// части набора: не больше maxCards карточек и не больше предела по размеру (карточка больше предела - отдельной частью)
export function splitCards(cards, maxCards){
  const parts=[]; let cur=[], size=0;
  for(const c of cards){ const b=docBytes(c);
    if(cur.length&&(cur.length>=maxCards||size+b>SET_MAX_BYTES-32768)){ parts.push(cur); cur=[]; size=0; }   // место под название и описание
    cur.push(c); size+=b; }
  if(cur.length) parts.push(cur);
  return parts;
}
// сколько карточек из add поместится в существующий набор
export function fitCards(set, add, maxCards){
  let size=setBytes(set), n=0;
  while(n<add.length&&set.cards.length+n<maxCards&&(size+=docBytes(add[n]))<=SET_MAX_BYTES) n++;
  return n;
}
