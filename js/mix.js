/* ---------- Что означает неверный ответ и что с чем путают ----------
   Неверный вариант или введённое слово - это поле другой карточки той же колоды: находим её и показываем в разборе («Вы выбрали»,
   «Вы написали»). Пары перепутанных слов - pairs.js, раздел «Что я путаю». */
import { reportErr } from "./errors.js";
import { kindCards } from "./deck.js";
import { answerMatches, enMatch, enNorm, isPinyin, normAns, pHtml, pinyinKey } from "./pinyin.js";
import { isZhCard } from "./hanzi.js";
import { savePair } from "./pairs.js";
import { spkBtn } from "./tts.js";
import { esc } from "./util.js";

const SHOW_MAX=2;            // карточек с одним и тем же значением показываем не больше
const PART=200;              // за один шаг просматриваем столько карточек: на телефоне 2000 подряд заметно задержали бы нажатия
const FIELD={td:"d",dt:"t",tp:"p",pt:"t",lt:"t",ld:"d"};   // что стояло в вариантах ответа
const same=(a,b)=>a.t===b.t&&(a.p||"")===(b.p||"")&&a.d===b.d;   // одинаковые карточки из разных наборов

// ключи карточки для сравнения с введённым - те же правила, что при проверке ответа (checkWrite); считаются один раз
const KEYS=new WeakMap();
const parts=(v,norm)=>[norm(v),...String(v).split(/[;,/]/).map(norm)].filter(Boolean);
function keys(x){ let k=KEYS.get(x); if(!k) KEYS.set(x,k={}); return k; }
// насколько введённое подходит карточке x: 2 - точно, 1 - с опечаткой или без тонов, 0 - нет
function matcher(q,given,tones){
  if(q.dir==="tp"&&isZhCard(q.card)&&isPinyin(q.ans)){ const g1=pinyinKey(given,true), g0=pinyinKey(given,false), own0=pinyinKey(q.card.p,false);
    return x=>{ if(!x.p) return 0; const k=keys(x); k.p1??=pinyinKey(x.p,true); k.p0??=pinyinKey(x.p,false);
      return tones&&k.p1===g1||!tones&&k.p0===g0?2:k.p0===g0&&g0!==own0?1:0; }; }
  const f=q.field, en=f==="t"&&q.card.kind==="en", norm=en?enNorm:f==="p"?v=>normAns(String(v).replace(/[[\]/ˈˌ]/g," ")):normAns, g=norm(given), match=en?enMatch:answerMatches;
  return x=>{ if(!x[f]) return 0; const k=keys(x); k[f]??=parts(x[f],norm); return !g?0:k[f].includes(g)?2:match(given,x[f])?1:0; };
}
/* Поиск карточки по неверному ответу. Возвращает {list() - найденное (досчитывает, если поиск ещё идёт), cancel() - «засчитать»: пара не
   запоминается}; show(cards) вызывается, когда поиск закончен. null - искать нечего («Не знаю», тоны, «вспомни сам»).
   asked - неверные непустые поля [[вопрос поля, введённое]…]: у двух ответов ищем по каждому, карточка - один раз; пара запоминается, только если
   нашлась ровно одна карточка. */
export function findMix(q,given,deck,tones,show,asked=[[q,given]]){
  const empty=!asked.length||given==null||!String(given).trim(); if(empty||q.type==="tone"||!(q.other||["choice","write"].includes(q.kind))) return null;
  let found=null, i=0, undo=null, off=false; const hits=asked.map(()=>({best:[],loose:[]}));   // по полям: подходит точно и приблизительно
  const add=(to,x)=>{ if(x!==q.card&&!same(x,q.card)&&!to.some(y=>same(x,y))) to.push(x); };
  const end=()=>{ const all=[], by=hits.map(h=>h.best.length?h.best:h.loose);
    // первыми - подходящие по всем полям, затем по одной от каждого поля
    [by[0].filter(x=>by.every(l=>l.some(y=>same(x,y)))),by.map(l=>l[0]).filter(Boolean),...by].forEach(l=>l.forEach(x=>add(all,x))); found=all.slice(0,SHOW_MAX);
    if(all.length===1&&hits.some(h=>h.best.length)&&!off&&!q.other) undo=savePair(q.card,found[0],q.kind==="write"); };
  let step;
  if(q.other) step=()=>{ hits[0].best=q.other(given)||[]; end(); };   // «Числа» и «Предложения» знают сами, что означает вариант
  else if(q.kind==="choice"){ const f=FIELD[q.type]; step=()=>{ kindCards(deck,q.card).forEach(x=>{ if(x[f]===given) add(hits[0].best,x); }); end(); }; }
  else { const cards=kindCards(deck,q.card), fits=asked.map(([p,v])=>matcher(p,v,tones));
    step=()=>{ for(const to=Math.min(i+PART,cards.length);i<to;i++)fits.forEach((fit,k)=>{ const r=fit(cards[i]); if(r) add(r===2?hits[k].best:hits[k].loose,cards[i]); }); if(i>=cards.length) end(); }; }
  const run=()=>{ try{ if(!found) step(); if(!found) return void setTimeout(run,0); show&&show(found); }catch(e){ found||=[]; reportErr(e,"что означает ответ"); } };
  if(q.other) run(); else requestAnimationFrame(()=>setTimeout(run,0));   // колода бывает большой - после показа ответа
  return {list(){ while(!found) step(); return found; }, cancel(){ off=true; if(undo) undo(); undo=null; }};
}
const pron=c=>c.p&&c.kind!=="none"?` <span class="mx-p">${pHtml(c)}</span>`:"";
// строкой, для таблицы ошибок: 丁 dīng - гвоздь
export const mixLine=cs=>cs.map(c=>`<b>${esc(c.t)}</b>${pron(c)} - ${esc(c.d)}`).join("; ");
// блок под правильным ответом; без найденной карточки - только введённое
export function mixHtml(q,given,cs){
  if(!cs.length&&q.kind==="choice") return "";
  return `<div class="mx"><div class="mx-h">${{choice:"Вы выбрали",build:"Вы собрали"}[q.kind]||"Вы написали"}</div>${cs.length?cs.map(c=>`<div class="mx-c"><span><b>${esc(c.t)}</b>${pron(c)} - ${esc(c.d)}</span>${spkBtn(c,"inline")}</div>`).join(""):`<div class="mx-c"><span>${esc(given)}</span></div>`}</div>`;
}
