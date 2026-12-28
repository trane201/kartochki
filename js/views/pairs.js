import { PAIR_DAYS, activePairs, dropPair, goodDays, mySets, pairHtml, pairsOn } from "../pairs.js";
import { alive } from "../state.js";
import { pairRules } from "../trainers/pairs.js";
import { loading, tipBtn } from "../ui.js";
import { $, $$, app, errText, esc, plural, toast } from "../util.js";

/* ---------- Страница «Что я путаю» #/mix ----------
   Слова, которые пользователь путает, - рядом, в две колонки. Правила пар - pairs.js, занятие - trainers/pairs.js. */
const back=`<p class="small"><a href="#/">← Все наборы</a></p>`;
export async function viewPairs(){
  if(!pairsOn()){ location.replace("#/"); return; }   // демо-режим
  loading(); const lv=alive(), sets=await mySets(), list=await activePairs(sets); if(!lv()) return;
  const {types}=pairRules(sets), ask=list.filter(x=>types(x).length);
  app.innerHTML=`${back}<h1>Что я путаю${tipBtn("mix","Что это за раздел")}</h1>
    ${list.length?`<div class="row pr-top"><span class="muted small">${plural(list.length,"пара","пары","пар")}. Различите слова верно в ${PAIR_DAYS} разных дня - и пара уйдёт из списка.</span>
      ${ask.length?`<a class="btn primary" href="#/mix/go" id="pgo">Начать</a>`:""}</div>
      ${list.map(x=>rowHtml(x,ask.includes(x))).join("")}`
    :`<div class="panel center rempty"><p><b>Сейчас вы ничего не путаете</b></p><p class="muted">Когда вместо одного слова вы выберете или напишете другое, эта пара появится здесь: оба слова рядом и короткое занятие на различение.</p><a class="btn" href="#/">На главную</a></div>`}`;
  $$(".pair .pr-del").forEach(b=>b.onclick=async()=>{ const box=b.closest(".pair"); b.disabled=true;
    try{ await dropPair(box.dataset.p); }catch(e){ $(".pr-del",box).disabled=false; return toast(`Не удалось убрать: ${errText(e)}`); }
    toast("Пара убрана. Если будете путать снова, она вернётся"); if(lv()) redraw(); });
}
// без «Загрузки» и прыжка прокрутки
const redraw=async()=>{ const y=scrollY, lv=alive(); loading.quiet=true; try{ await viewPairs(); }finally{ if(lv()) loading.quiet=false; } if(!lv()) return; window.scrollTo(0,y); $(".pair .pr-del")?.focus({preventScroll:true}); };
function rowHtml({key,p,a,b},asked){ const g=goodDays(p);
  return `<section class="panel pair" data-p="${esc(key)}">${pairHtml(a,b,asked?"":`${a.kind==="none"?"Определения совпадают":"Перевод один и тот же"} - вопросов не будет`)}
    <div class="pr-f"><span class="muted small">Ошибок: ${p.n}${g?` · верно: ${g} из ${PAIR_DAYS} дней`:""}</span>
      <button class="btn small ghost pr-del">Больше не путаю</button></div></section>`; }
