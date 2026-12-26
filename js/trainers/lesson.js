import { dailyOrder, markRecall } from "../daily.js";
import { HANZI, loadHanzi } from "../hanzi.js";
import { getLessons, lessonPlan, lessonWords, lessonsOn, nWords, rereadWords, weakest } from "../lesson.js";
import { runQuiz, wrongTable } from "../quiz.js";
import { warmDeck } from "../router.js";
import { settings } from "../settings.js";
import { alive } from "../state.js";
import { loading, resultIn } from "../ui.js";
import { $, app, today } from "../util.js";
import { lessonBar, lessonTitle } from "../views/home.js";
import { redoWrong, testFlow } from "./daily.js";

/* ---------- Занятие «Подготовки к уроку» #/lesson/{id}/go ----------
   Сегодняшняя порция (lessonPlan) или go/quick - самые слабые слова (до дня урока - только начатые: новые идут порциями). Вопросы и возвраты ошибок - как в ежедневном тесте (testFlow), ответы - через
   deck.answer(). В ежедневный тест и его серию не засчитывается; начатые слова входят в newToday(). */
export async function viewLessonGo(id,quick){
  if(!lessonsOn()){ location.replace("#/"); return; }
  loading(); const lv=alive(), t=today(), l=(await getLessons()).find(x=>x.id===id); if(!lv()) return;
  if(!l||l.day<t){ location.replace("#/lesson"); return; }
  const {deck,words,lib}=await lessonWords(l); if(!lv()) return;
  const cards=(!lib?[]:quick?weakest(l.day===t?words:words.filter(w=>w.x),t):lessonPlan(words,l.day,t).todo).map(w=>w.c); if(!cards.length){ location.replace("#/lesson"); return; }
  const beta=!!settings.beta; if(beta&&!HANZI&&deck.hasZh){ await loadHanzi(); if(!lv()) return; }
  Object.assign(deck,{title:"Подготовка к уроку",back:"#/lesson",backLabel:"К урокам",noStar:true,similar:beta}); warmDeck(deck);
  const items=cards.map(c=>({c})), {N,cfg}=testFlow(deck,dailyOrder(beta?markRecall(deck,items):items,true),{beta,more:()=>deck.cards.filter(c=>!deck.isNew(c))});   // между повторами одной карточки новое слово сверх порции не начинаем
  runQuiz(deck,{...cfg,onFinish:res=>result(l,deck,rereadWords(deck,words),res,N,beta)});
}
function result(l,deck,words,res,N,beta){
  const t=today(), right=res.log.filter(e=>!e.q.dm.ret&&e.ok).length, pct=N?Math.round(right/N*100):0, p=lessonPlan(words,l.day,t), wrong=[...new Map(res.wrong.map(w=>[w.card,w])).values()];
  app.innerHTML=`<p class="small"><a href="#/lesson">← Подготовка к уроку</a></p>
    <div class="panel center" style="padding:26px 20px"><div class="muted">${lessonTitle(l.day,t)}</div>
    <div class="score" style="color:${pct>=80?"var(--ok)":pct>=50?"var(--accent)":"var(--bad)"}">${pct}%</div>
    <p>Правильно с первого раза ${right} из ${N}</p>
    <div class="les-res"><p class="les-n">Готово к уроку: ${p.ready} из ${p.n}</p>${lessonBar(p.ready,p.n)}</div>
    <p class="muted small">${l.day<=t?"Удачного урока!":p.todo.length?`Осталось на сегодня: ${nWords(p.todo.length)}`:"На сегодня всё"}</p>
    <div class="row" style="justify-content:center;margin-top:12px">${wrong.length?`<button class="btn primary" id="rw">Повторить ошибки (${wrong.length})</button>`:""}<a class="btn${wrong.length?" ghost":" primary"}" href="#/">На главную</a></div></div>
    ${wrongTable(wrong)}`;
  resultIn();
  const rw=$("#rw"); if(rw) rw.onclick=()=>redoWrong(deck,wrong.map(w=>w.card),"Подготовка к уроку - ошибки",{beta});
}
