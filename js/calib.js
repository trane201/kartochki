/* ---------- Личная поправка интервалов (научный режим) ----------
   FSRS рассчитана на «среднего» человека. По первым ответам дня (с прошлого повторения прошёл хотя бы день) копятся счётчики:
   сколько было ответов и сколько верных при такой-то предсказанной вероятности вспомнить. Когда их набралось CAL_MIN, подбирается
   множитель стабильности, при котором такие ответы наиболее вероятны. Он меняет только новые сроки; сохранённая стабильность и сами
   предсказания - всегда без множителя, иначе поправка исправляла бы сама себя.
   Счётчики: meta/stats, поле cal{"18_6":{n,ok}} - 18 = вероятность 90% (шаг 5%), 6 = вариантов на выбор (0 - угадать нельзя). */
import { marked } from "./progfix.js";
import { FSL, fsDay, fsRetr, fsrsApi } from "./srs.js";
import { stats } from "./stats.js";
import { today } from "./util.js";

export const CAL_MIN=300, CAL_LO=.6, CAL_HI=1.3;
const STEPS=20, K_RANGE=1.5, K_STEP=.02;   // шаг вероятности 5%; множитель ищется от e^-1.5 до e^1.5

// ключ счётчика для ответа по карточке; null - ответ не подходит (новая, уже повторялась сегодня, старая завышенная запись)
export function calKey(x,guess,now=Date.now()){
  if(!x||!x.last||!marked(x)||!fsrsApi()||fsDay(now)-fsDay(x.last)<1) return null;
  const r=fsRetr(x,now); return Number.isFinite(r)?`${Math.round(r*STEPS)}_${guess||0}`:null;
}
const parse=cal=>Object.entries(cal||{}).map(([k,v])=>{ const m=/^(\d+)_(\d+)$/.exec(k), n=v&&v.n, ok=v&&v.ok;
  if(!m||+m[1]>STEPS||!(n>0)||!(ok>=0)) return null;
  const s=+m[1]; return {r:s===STEPS?.9875:s?s/STEPS:.0125,g:+m[2]>1?1/+m[2]:0,n,ok:Math.min(ok,n)}; }).filter(Boolean);
/* Подбор: у FSRS вероятность вспомнить r = (1 + F·d/S)^D (d - прошло дней, S - стабильность). Из r известно d/S; при стабильности k·S
   вероятность стала бы r(k), а верный ответ с учётом угадывания - g + (1-g)·r(k). */
export function fitMult(cal){
  const list=parse(cal), n=list.reduce((a,x)=>a+x.n,0); if(n<CAL_MIN||!fsrsApi()) return {n,mult:1};
  const D=-fsrsApi().parameters.w[20], back=list.map(x=>({...x,q:x.r**(1/D)-1}));
  let best=-Infinity, k=1;
  for(let l=-K_RANGE;l<=K_RANGE+1e-9;l+=K_STEP){
    const e=Math.exp(l), ll=back.reduce((a,x)=>{ const p=Math.min(1-1e-6,Math.max(1e-6,x.g+(1-x.g)*(1+x.q/e)**D)); return a+x.ok*Math.log(p)+(x.n-x.ok)*Math.log(1-p); },0);
    if(ll>best){ best=ll; k=e; } }
  return {n,mult:Math.min(CAL_HI,Math.max(CAL_LO,k**(n/(n+CAL_MIN))))};   // мало ответов - поправка слабее
}
// Множитель подбирается раз в день (и когда загрузилась статистика): срок под кнопкой оценки и записанный срок считаются с одним и тем же
let memo={day:0,cal:null,mult:1};
export function calMult(){ const day=today(); if(FSL&&(memo.day!==day||memo.cal!==stats.cal)) memo={day,cal:stats.cal,mult:fitMult(stats.cal).mult}; return memo.mult; }
// строка для статистики
export function calText(cal){
  if(!fsrsApi()) return "";   // библиотека не загрузилась (нет сети) - поправка не посчитана
  const list=parse(cal), {n,mult}=fitMult(cal); if(n<CAL_MIN) return `Интервалы подстроятся под вашу память, когда наберётся ${CAL_MIN} ответов на повторениях. Осталось ${CAL_MIN-n}.`;
  const share=f=>Math.round(list.reduce((a,x)=>a+f(x),0)/n*100), want=share(x=>x.n*x.r), got=Math.min(100,Math.max(0,share(x=>(x.ok-x.g*x.n)/(1-x.g))));
  return `Сайт рассчитывал, что вы вспомните ${want}%, на деле - ${got}%. ${mult<.97?"Интервалы сокращены":mult>1.03?"Интервалы увеличены":"Интервалы менять не нужно"}.`;
}
