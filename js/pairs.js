import { cardKind, kindCards } from "./deck.js";
import { HANZI, RAD_RU, compsOf, hz, isZhCard, loadHanzi } from "./hanzi.js";
import { normAns, pHtml, parsePinyin } from "./pinyin.js";
import { pinKey, simScore } from "./similar.js";
import { store, user } from "./state.js";
import { pendMix, statsPend } from "./stats.js";
import { getSetC, mixAdd, mySetsC, sharedSetsC } from "./store.js";
import { spkBtn } from "./tts.js";
import { esc, plural, today } from "./util.js";

/* ---------- Что я путаю: правила пар ----------
   Пара - запись meta/mix (stats.js): {a, b - термины по алфавиту, k - тип набора, n - всего ошибок, s - из них при вводе и в «Подборе»,
   at - день последней ошибки, r - в скольких разных днях потом различили верно, rd - последний такой день}.
   Ошибка обнуляет счёт сама: считаются только дни позже at (так и на устройстве со старой версией сайта, которая о счёте не знает).
   Пара активна: s ≥ 1, или n ≥ 2, или n = 1, но слова похожи (simScore ≥ PAIR_SIM). Снимается после PAIR_DAYS дней с верным различением,
   без новых ошибок PAIR_HIDE_DAYS дней скрывается. */
export const PAIR_DAYS=3, PAIR_HIDE_DAYS=60, PAIR_SIM=3;
const TERM_MAX=40;           // термины длиннее в парах не запоминаем
export const pairKey=(x,y)=>[x,y].sort().join("|");
export const goodDays=p=>(p.rd||0)>(p.at||0)?p.r||0:0;
// sim() считается, только если от похожести слов зависит ответ
export function isActive(p,sim,t=today()){
  if(!p||!(p.n>0)||t-(p.at||0)>=PAIR_HIDE_DAYS||goodDays(p)>=PAIR_DAYS) return false;
  return p.s>=1||p.n>=2||sim()>=PAIR_SIM; }
/* Верно различили сегодня: {r, rd} или null - сегодня уже засчитано, сегодня же ошибались или пара не активна */
export const goodStep=(p,t=today())=>t<=(p.at||0)||t<=(p.rd||0)?null:{r:goodDays(p)+1,rd:t};

/* ---------- Пары в памяти ----------
   now - пары пользователя вместе с ещё не записанными; null - не загружены (занятие их не ждёт, вопросы строятся как без них).
   В демо-режиме и без входа раздела нет: пары только копятся в браузере. */
let now=null, uid=null, src=null;   // src - снимок базы, из которого собраны now
export const pairsOn=()=>!!user&&!!store&&!store.demo;
const build=got=>mixAdd(Object.fromEntries(Object.entries(got).filter(([,p])=>p&&typeof p.a==="string"&&typeof p.b==="string"&&p.n>0).map(([k,p])=>[k,{...p}])),statsPend.mix);
// пришёл новый снимок (другое устройство, сервер прислал свежее кэша) - счёт дней продолжаем от него
const cur=()=>{ if(!now||!user||uid!==user.uid) return null; const d=store.peekMix?.(); if(d&&d!==src){ src=d; now=build(d); } return now; };
export async function loadPairs(){
  if(!pairsOn()) return {}; const u=user.uid, got=await store.getMix(); if(!user||user.uid!==u) return {};
  uid=u; src=store.peekMix?.()||null; now=build(got); return now; }
export const needHanzi=ps=>!HANZI&&Object.values(ps).some(p=>p.k==="zh"&&p.n===1&&!p.s);   // активность зависит от частей иероглифа
export async function warmPairs(){ const ps=await loadPairs(); if(needHanzi(ps)) await loadHanzi(true); }

const term=c=>String(c.t).trim();
/* Перепутаны карточки a и b; sure - ошибка не случайна (ввод, «Подбор»). Возвращает отмену («засчитать»): счётчики и день последней ошибки, а с ним
   и счёт верных дней, становятся прежними. null - такую пару не запоминаем */
export function savePair(a,b,sure){
  const x=term(a), y=term(b), key=pairKey(x,y); if(x===y||[...x].length>TERM_MAX||[...y].length>TERM_MAX||/^__.*__$/.test(key)) return null;   // таких имён полей в базе не бывает
  const [p,q]=[x,y].sort(), w={a:p,b:q,k:a.kind||"zh"}, s=sure?1:0, was=cur()?.[key], put=d=>{ pendMix(key,w,d); };
  put({n:1,s,at:today()}); if(cur()) now[key]={...w,...was,n:(was?.n||0)+1,s:(was?.s||0)+s,at:today()};
  return ()=>{ put({n:-1,s:-s,...(was?{at:was.at||0}:{})}); if(!cur()) return; if(was) now[key]=was; else delete now[key]; };
}
/* Второе верное значение: слова с одинаковым (или частично одинаковым) переводом и слова, которые звучат одинаково */
const senses=c=>new Set([c.d,...(c.kind==="none"?[]:String(c.d).split(/[;,/]/))].map(normAns).filter(Boolean));   // определение - целиком: запятые в нём - не варианты
export const sameSense=(a,b)=>{ const x=senses(a); for(const v of senses(b)) if(x.has(v)) return true; return false; };
// пиньиня или транскрипции нет хотя бы у одного - звучание неизвестно (their и there), на слух не спрашиваем. В транскрипции скобки и ударения не важны
const sound=c=>isZhCard(c)?pinKey(c):String(c.p||"").toLowerCase().replace(/[^\p{L}\p{M}:]|[ˈˌʹʼ]/gu,"").replace(/:/g,"ː");
export const sameSound=(a,b)=>{ const x=sound(a), y=sound(b); return !x||!y||x===y; };
// можно ли спрашивать о c видом вопроса type, если среди вариантов x: верным должен быть один ответ
export const fairPair=(type,c,x)=>!(["td","dt","ld"].includes(type)&&sameSense(c,x))&&!(["lt","ld","tp","pt"].includes(type)&&sameSound(c,x));
/* Карточки колоды, с которыми путают c, - они встанут среди вариантов; свежие ошибки раньше */
export function rivalsOf(deck,c,type){
  const ps=cur(), t=term(c), k=c.kind||"zh", with_=ps?Object.values(ps).filter(p=>p.k===k&&(p.a===t||p.b===t)):[]; if(!with_.length) return [];
  const by=new Map(with_.map(p=>[p.a===t?p.b:p.a,p])), out=new Map();
  for(const x of kindCards(deck,c)){ const p=by.get(term(x)); if(p&&!out.has(p)&&fairPair(type,c,x)&&isActive(p,()=>simScore(c,x))) out.set(p,x); }
  return [...out].sort(([p],[q])=>q.at-p.at).map(([,x])=>x); }
// верный ответ о c, когда среди вариантов были xs
export function pairGood(c,xs){ const ps=cur(); if(!ps) return;
  for(const x of xs){ const key=pairKey(term(c),term(x)), p=ps[key], d=p&&isActive(p,()=>simScore(c,x))&&goodStep(p); if(d){ pendMix(key,p,d); ps[key]={...p,...d}; } } }
// «Больше не путаю»: новая ошибка создаст пару заново
export async function dropPair(key){ delete statsPend.mix[key]; if(cur()) delete now[key]; await store.dropMix(key); }

/* ---------- Активные пары с карточками ----------
   Слова ищутся по тексту и типу в наборах пользователя: сначала свои, потом выданные и открытые по ссылке; первое найденное - карточка пары.
   sets - уже загруженные наборы (главная) или ничего. Возвращает [{key, p, a, b}] - свежие ошибки раньше. */
export async function mySets(){
  const [mine,shared,seen]=await Promise.all([mySetsC(),sharedSetsC(),store.studying()]), ids=new Set([...mine,...shared].map(s=>s.id));
  return [...mine,...shared,...(await Promise.all(seen.filter(s=>!ids.has(s.id)).map(s=>getSetC(s.id,true)))).filter(Boolean)]; }
export async function activePairs(sets){
  const ps=await loadPairs(), t=today(), live=Object.entries(ps).filter(([,p])=>isActive(p,()=>PAIR_SIM,t)); if(!live.length) return [];
  const [all]=await Promise.all([sets||mySets(),needHanzi(Object.fromEntries(live))&&loadHanzi(true)]);
  const want=new Set(live.flatMap(([,p])=>[p.k+"\u0001"+p.a,p.k+"\u0001"+p.b])), found=new Map();
  // слово в нескольких наборах - одна карточка, лучше с пиньинем
  for(const s of all){ const f=cardKind(s); for(const c of s.cards){ const w=f.kind+"\u0001"+term(c); if(want.has(w)&&(!found.has(w)||!found.get(w).p&&c.p)) found.set(w,{...c,sid:s.id,...f}); } }
  return live.map(([key,p])=>({key,p,a:found.get(p.k+"\u0001"+p.a),b:found.get(p.k+"\u0001"+p.b)}))
    .filter(x=>x.a&&x.b&&isActive(x.p,()=>simScore(x.a,x.b),t)).sort((x,y)=>y.p.at-x.p.at||y.p.n-x.p.n); }

/* Ссылка «Что я путаю: 6 пар» на главной, странице набора и в статистике: el - скрытая ссылка, показывается, если пар не меньше min.
   Возвращает число пар (null - узнать не удалось) */
export async function showPairs(el,min=1,sets){
  if(!pairsOn()) return null;
  try{ const n=(await activePairs(sets)).length; if(el.isConnected){ el.hidden=n<min; el.textContent=pairsText(n); } return n; }catch(e){ console.warn("что с чем перепутано",e); return null; } }
export const pairsText=n=>`Что я путаю: ${plural(n,"пара","пары","пар")}`;

/* ---------- Чем слова отличаются ---------- */
const HAN=/[㐀-鿿]/, CHARS_MAX=2;
const partsOf=ch=>{ const d=compsOf(ch); return d&&d.parts.length?d.parts:[ch]; };
/* Китайские слова: signs - знаки, которых нет в другом слове (не больше CHARS_MAX, иначе разбор только мешает): для a и b списки
   [{ch, parts:[{p, own}]}], own - части нет в другом слове (знак, который сам входит в другой, - одной частью: 买 и 卖 = 十 + 买); tones - слоги те же, а тоны разные: [[слог, тон a, тон b]…];
   same - звучат одинаково. Другие языки - null. */
export function pairDiff(a,b){
  if(!isZhCard(a)||!isZhCard(b)) return null;
  const han=t=>[...new Set([...t].filter(ch=>HAN.test(ch)))], x=han(a.t), y=han(b.t), dx=x.filter(ch=>!y.includes(ch)), dy=y.filter(ch=>!x.includes(ch));
  const list=(own,other)=>{ const has=new Set(other.flatMap(ch=>[ch,...partsOf(ch)])); 
    return own.map(ch=>({ch,parts:has.has(ch)?[{p:ch,own:false}]:partsOf(ch).map(p=>({p,own:!has.has(p)}))})); };
  const signs=HANZI&&[...dx,...dy].some(ch=>partsOf(ch).length>1)&&dx.length<=CHARS_MAX&&dy.length<=CHARS_MAX?{a:list(dx,dy),b:list(dy,dx)}:null;
  const syl=c=>parsePinyin(c.p||"").filter(s=>s.syl), sa=syl(a), sb=syl(b), eq=sa.length>0&&sa.length===sb.length&&sa.every((s,i)=>s.base.toLowerCase()===sb[i].base.toLowerCase());
  const tones=eq?sa.map((s,i)=>[i,s.tone,sb[i].tone]).filter(([,p,q])=>p!==q):[];
  return {signs,tones:tones.length?tones:null,same:eq&&!tones.length,syl:sa.length};
}

/* ---------- Вывод ---------- */
const TONE=["лёгкий","1-й","2-й","3-й","4-й"], ORD=["1-го","2-го","3-го","4-го","5-го","6-го"];
const tonesText=({tones,syl})=>tones.length>1?"Тоны разные":`${syl>1?`Тон ${ORD[tones[0][0]]||"одного"} слога`:"Тон"}: ${TONE[tones[0][1]]} и ${TONE[tones[0][2]]}`;
const signHtml=({ch,parts},many)=>`<span class="pr-s">${many?`${esc(ch)} = `:""}${parts.map(({p,own})=>`<span class="${own?"own":""}">${esc(p)}${own&&RAD_RU[p]?` <small>${esc(RAD_RU[p])}</small>`:""}</span>`).join(" + ")}</span>`;
const col=(c,signs)=>`<div class="pr-c"><div class="pr-t${[...c.t].length>4?" long":""}">${hz(c.t,c.kind)}</div><div class="pr-p">${c.p&&c.kind!=="none"?`<span>${pHtml(c)}</span>`:""}${spkBtn(c,"inline")}</div><div class="pr-d">${esc(c.d)}</div>
  ${signs?`<div class="pr-x">${signs.map(s=>signHtml(s,[...c.t].length>1)).join("<br>")}</div>`:""}</div>`;
/* Два слова рядом и чем они отличаются; своё у каждого слова выделено цветом. Общий вид для страницы и разбора ошибки в занятии */
export function pairHtml(a,b,note=""){
  const d=pairDiff(a,b)||{}, line=[d.tones?tonesText(d):d.same?"Звучат одинаково":"",note].filter(Boolean).join(". ");
  return `<div class="pr">${col(a,d.signs&&d.signs.a)}${col(b,d.signs&&d.signs.b)}</div>${line?`<p class="pr-n">${line}</p>`:""}`; }
