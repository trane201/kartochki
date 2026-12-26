import { RAD_RU, hz } from "../hanzi.js";
import { PAIR_DAYS, activePairs, dropPair, goodDays, pairDiff, pairsOn } from "../pairs.js";
import { pHtml } from "../pinyin.js";
import { alive } from "../state.js";
import { pairTypes } from "../trainers/pairs.js";
import { spkBtn } from "../tts.js";
import { loading, tipBtn } from "../ui.js";
import { $, $$, app, errText, esc, plural, toast } from "../util.js";

/* ---------- Страница «Что я путаю» #/mix ----------
   Слова, которые пользователь путает, - рядом, в две колонки. Правила пар - pairs.js, занятие - trainers/pairs.js. */
const TONE=["лёгкий","1-й","2-й","3-й","4-й"], ORD=["1-го","2-го","3-го","4-го","5-го","6-го"];
const tonesText=({tones,syl})=>tones.length>1?"Тоны разные":`${syl>1?`Тон ${ORD[tones[0][0]]||"одного"} слога`:"Тон"}: ${TONE[tones[0][1]]} и ${TONE[tones[0][2]]}`;
const signHtml=({ch,parts},many)=>`<span class="pr-s">${many?`${esc(ch)} = `:""}${parts.map(({p,own})=>`<span class="${own?"own":""}">${esc(p)}${own&&RAD_RU[p]?` <small>${esc(RAD_RU[p])}</small>`:""}</span>`).join(" + ")}</span>`;
const col=(c,signs)=>`<div class="pr-c"><div class="pr-t${[...c.t].length>4?" long":""}">${hz(c.t,c.kind)}</div><div class="pr-p">${c.p&&c.kind!=="none"?`<span>${pHtml(c)}</span>`:""}${spkBtn(c,"inline")}</div><div class="pr-d">${esc(c.d)}</div>
  ${signs?`<div class="pr-x">${signs.map(s=>signHtml(s,[...c.t].length>1)).join("<br>")}</div>`:""}</div>`;
/* Два слова рядом и чем они отличаются; своё у каждого слова выделено цветом. Общий вид для страницы и разбора ошибки в занятии */
export function pairHtml(a,b,note=""){
  const d=pairDiff(a,b)||{}, line=[d.tones?tonesText(d):d.same?"Звучат одинаково":"",note].filter(Boolean).join(". ");
  return `<div class="pr">${col(a,d.signs&&d.signs.a)}${col(b,d.signs&&d.signs.b)}</div>${line?`<p class="pr-n">${line}</p>`:""}`; }

const back=`<p class="small"><a href="#/">← Все наборы</a></p>`;
export async function viewPairs(){
  if(!pairsOn()){ location.replace("#/"); return; }   // демо-режим
  loading(); const lv=alive(), list=await activePairs(); if(!lv()) return;
  const ask=list.filter(x=>pairTypes(x).length);
  app.innerHTML=`${back}<h1>Что я путаю${tipBtn("mix","Что это за раздел")}</h1>
    ${list.length?`<div class="row pr-top"><span class="muted small">${plural(list.length,"пара","пары","пар")}. Различите слова верно в ${PAIR_DAYS} разных дня - и пара уйдёт из списка.</span>
      ${ask.length?`<a class="btn primary" href="#/mix/go" id="pgo">Начать</a>`:""}</div>
      ${list.map(x=>rowHtml(x,ask.includes(x))).join("")}`
    :`<div class="panel center rempty"><p><b>Сейчас вы ничего не путаете</b></p><p class="muted">Когда вместо одного слова вы выберете или напишете другое, эта пара появится здесь: оба слова рядом и короткое занятие на различение.</p><a class="btn" href="#/">На главную</a></div>`}`;
  $$(".pair .pr-del").forEach(b=>b.onclick=async()=>{ const box=b.closest(".pair"); b.disabled=true;
    try{ await dropPair(box.dataset.p); }catch(e){ $(".pr-del",box).disabled=false; return toast(`Не удалось убрать: ${errText(e)}`); }
    toast("Пара убрана. Новая ошибка вернёт её"); if(lv()) redraw(); });
}
// без «Загрузки» и прыжка прокрутки
const redraw=async()=>{ const y=scrollY, lv=alive(); loading.quiet=true; try{ await viewPairs(); }finally{ if(lv()) loading.quiet=false; } window.scrollTo(0,y); $(".pair .pr-del")?.focus({preventScroll:true}); };
function rowHtml({key,p,a,b},asked){ const g=goodDays(p);
  return `<section class="panel pair" data-p="${esc(key)}">${pairHtml(a,b,asked?"":`${a.kind==="none"?"Определения совпадают":"Перевод один и тот же"} - вопросов не будет`)}
    <div class="pr-f"><span class="muted small">Ошибок: ${p.n}${g?` · верно: ${g} из ${PAIR_DAYS} дней`:""}</span>
      <button class="btn small ghost pr-del">Больше не путаю</button></div></section>`; }
