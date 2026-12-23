import { labels } from "../kinds.js";
import { betaOn, fsOf, isDue, nextDueDay } from "../deck.js";
import { HANZI, decompHtml, hasPron, hwBtn, hz, loadHanzi, pronHtml, termCls, zhHan } from "../hanzi.js";
import { pHtml } from "../pinyin.js";
import { alive } from "../router.js";
import { saveSettings, settings } from "../settings.js";
import { flushSaves } from "../saver.js";
import { FSL, fsDay, fsRetr, fsToCard, fsrsApi, ivLabel, nextSrs } from "../srs.js";
import { setCleanup } from "../state.js";
import { safely } from "../errors.js";
import { recordAnswer, streak } from "../stats.js";
import { autoSay, canSpeak, langFor, speak, spkBtn } from "../tts.js";
import { SB, bindSeg, fitTop, gearBtn, groupSettings, hasCJK, noteHtml, openSheet, seg, sheetOpen, starHtml, topLink, wireStar } from "../ui.js";
import { $, $$, NEW_PER_SESSION, app, esc, fmtDay, plural, shuffle, today } from "../util.js";

/* ---------- Режим «Повторение» (интервальное) ---------- */
export function viewReview(deck){
  const t=today();
  const beta=betaOn(deck);
  const due=deck.cards.filter(c=>isDue(deck,c,t)).sort((a,b)=>beta?fsRetr(fsOf(deck,a))-fsRetr(fsOf(deck,b)):deck.srs(a).due-deck.srs(b).due);
  const fresh=deck.cards.filter(c=>beta?!fsOf(deck,c):!deck.srs(c));
  let newCount=Math.min(NEW_PER_SESSION,fresh.length);
  let queue=[], shown=false, cnt={done:0,again:0}, started=false;
  function intro(){
    app.innerHTML=`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p><h1>Повторение${beta?` <span class="badge">бета</span>`:""}</h1>
      <div class="panel">
        <p style="margin-top:0">К повторению сегодня: <b>${due.length}</b>${fresh.length?` · новых карточек: <b>${fresh.length}</b>`:""}</p>
        ${fresh.length?`<label>Сколько новых добавить</label>${seg({n:String(newCount)},"n",[...[0,5,10,20].filter(v=>v<fresh.length).map(v=>[String(v),String(v)]),[String(fresh.length),"Все ("+fresh.length+")"]])}`:""}
        <label>Что показывать сначала</label>${seg(settings,"revFront",[["t",labels(deck.kind).T],["d",labels(deck.kind).D]])}
        <p class="muted small">Сайт показывает карточку в тот день, когда вы вот-вот её забудете: трудные - чаще, лёгкие - через всё более длинные промежутки. Достаточно заниматься понемногу каждый день.</p>
        <button class="btn primary" id="go" ${due.length+newCount?"":"disabled"}>Начать (${due.length+newCount})</button></div>`;
    groupSettings($(".panel",app));
    $$("[data-o]").forEach(b=>b.onclick=()=>{ if(b.dataset.o==="n") newCount=+b.dataset.v; else { settings[b.dataset.o]=b.dataset.v; saveSettings(); } intro(); });
    $("#go").onclick=()=>{ queue=[...shuffle(due),...shuffle(fresh).slice(0,newCount)]; started=true; show(); };
    if(!due.length&&!fresh.length) nextDate();
  }
  function nextDate(){
    const nd=nextDueDay(deck,false);
    $("#go").insertAdjacentHTML("beforebegin",`<div class="note">На сегодня всё повторено.${nd!=null?` Следующее повторение: <b>${nd<=t+1?"завтра":fmtDay(nd)}</b>.`:""}</div>`);
  }
  function show(){
    if(!queue.length) return finish();
    shown=false; const c=queue[0], sched=deck.srs(c);
    const rev=settings.revFront==="d";   // сначала перевод - вспоминаем иероглиф
    const front=rev?`<div>${esc(c.d)}</div>`:`<div><div${termCls(c.t)}>${hz(c.t,c.kind)}</div>${settings.pron==="front"?pronHtml(c):""}</div>`;
    if(settings.decomp&&!HANZI&&hasCJK([c])) { const lv=alive(); loadHanzi().then(()=>{ if(lv()&&queue[0]===c&&!shown) show(); }); }
    const back=`<div><div style="font-size:${[...c.t].length<=3?"1.8em":".8em"}">${hz(c.t,c.kind)}</div>${c.p?`<div class="pron" style="margin:4px 0 14px">${pHtml(c)}</div>`:`<div style="height:12px"></div>`}<div>${esc(c.d)}</div>${noteHtml(c)}${decompHtml(c,deck)}</div>`;
    app.innerHTML=`<div class="study-top">${topLink(deck)}<span class="row" style="gap:4px">${starHtml(deck.isStar(c))}<span class="muted small" data-short="${queue.length}${sched?"":" · нов."}">осталось ${queue.length}${sched?"":" · новая"}</span>${gearBtn()}</span></div>
      <div class="flip noanim" id="card"><div class="inner">
        <div class="face front"><span class="hint">${sched?(rev?"Вспомните "+labels(c.kind).t:"Вспомните ответ"):"Новая карточка"}</span>${rev?"":spkBtn(c)}${front}${zhHan(c)&&!rev?hwBtn():""}</div>
        <div class="face back"><span class="hint">Ответ</span>${spkBtn(c)}${back}${zhHan(c)?hwBtn():""}</div></div></div>
      <div id="ctl"><button class="btn primary" id="sh" style="width:100%;margin-top:14px">Показать ответ</button></div>
      <p class="center muted small" style="margin:8px 0 0">${matchMedia("(hover:none)").matches?"Нажмите на карточку или кнопку":"Пробел - показать ответ, 1-4 - оценка, S - озвучить"}</p>
`;
    requestAnimationFrame(()=>$("#card")?.classList.remove("noanim"));
    if(!rev) autoSay(c);
    fitTop(); wireStar($(".study-top .starb"),deck,c);
    $("#gear").onclick=()=>openSheet(reviewSettings);
    $("#card").onclick=reveal; $("#sh").onclick=reveal;
  }
  function reviewSettings(root,redraw){   // шестерёнка: вид карточки обновляется сразу, оценки и очередь сохраняются
    root.innerHTML=`<label>Что показывать сначала</label>${seg(settings,"revFront",[["t",labels(deck.kind).T],["d",labels(deck.kind).D]])}
      ${hasPron(deck.cards)&&settings.revFront!=="d"?`<label>${labels(deck.kind).P}</label>${seg(settings,"pron",[["front","Сразу"],["back","Вместе с ответом"]])}`:""}
      ${canSpeak?`<label>Озвучка</label>${seg(settings,"autoSpeak",[[false,"По кнопке"],[true,"Сама"]])}`:""}
      ${hasPron(deck.cards)?SB.toneColors(deck):""}${SB.enVoice(deck)}
      ${hasCJK(deck.cards)?`<label>Разбор иероглифов</label>${seg(settings,"decomp",[[false,"Выкл"],[true,"Вкл"]])}${SB.hand(deck)}`:""}`;
    bindSeg(settings,()=>{ saveSettings(); if(queue.length){ const was=shown; show(); if(was) reveal(); } redraw(); },root);
  }
  function reveal(){
    if(shown) return; shown=true; const c=queue[0], sched=deck.srs(c);
    $("#card").classList.add("flipped");
    if(settings.revFront==="d") autoSay(c);
    // интервалы под кнопками - только подсказка: ошибка в расчёте не должна оставить карточку без кнопок оценки
    const g=safely("интервалы повторения",()=>beta&&fsrsApi()
      ? [1,2,3,4].map(r=>{ const x=fsOf(deck,c), now=new Date(), d=fsDay(+fsrsApi().next(x?fsToCard(x):FSL.createEmptyCard(now),now,r).card.due)-today(); return d<=0?"сегодня":ivLabel(d); })
      : [0,1,2,3].map(k=>k===0?"сейчас":ivLabel(nextSrs(sched,k).int)))||["","","",""];
    $("#ctl").innerHTML=`<div class="grades">
      <button class="btn dont" data-g="0">Не помню<small>${g[0]}</small></button><button class="btn hard" data-g="1">Трудно<small>${g[1]}</small></button>
      <button class="btn know" data-g="2">Помню<small>${g[2]}</small></button><button class="btn easy" data-g="3">Легко<small>${g[3]}</small></button></div>`;
    $$("[data-g]").forEach(b=>b.onclick=()=>grade(+b.dataset.g));
  }
  function grade(g){
    const c=queue.shift(), ns=nextSrs(deck.srs(c),g);
    safely("расписание",()=>deck.setSrs(c,ns)); safely("статистика",()=>recordAnswer(g>0)); if(deck.fsrsReview) safely("расписание FSRS",()=>deck.fsrsReview(c,g+1));
    if(g===0){ queue.splice(Math.min(queue.length,3),0,c); cnt.again++; safely("отметка ошибки",()=>{ deck.miss(c); deck.setKnown(c,false); }); }
    else { cnt.done++; if(g>=2) safely("отметка карточки",()=>deck.setKnown(c,true)); }
    show();
  }
  function finish(){
    flushSaves();
    const nd=nextDueDay(deck,true);
    app.innerHTML=`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p>
      <div class="panel center" style="padding:30px 20px"><h1>Готово!</h1>
      <p>Повторено карточек: <b>${cnt.done}</b>${cnt.again?` · пришлось вспоминать заново: <b>${cnt.again}</b>`:""}</p>
      ${nd!=null?`<p class="muted">Следующее повторение: <b>${nd<=t+1?"завтра":fmtDay(nd)}</b></p>`:""}
      <p class="muted small">Серия занятий: ${plural(streak(),"день","дня","дней")} подряд</p>
      <div class="row" style="justify-content:center;margin-top:16px"><a class="btn primary" href="${deck.back}">Готово</a><a class="btn" href="#/stats">Статистика</a></div></div>`;
  }
  const key=e=>{
    if(!started||!queue.length||sheetOpen()||e.target.matches("input,textarea,select")) return;
    if(e.code==="Space"||e.key==="Enter"){ e.preventDefault(); reveal(); }
    else if(shown&&/^[1-4]$/.test(e.key)) grade(+e.key-1);
    else if(e.key==="s"||e.key==="ы"){ const c=queue[0]; speak(c.t,langFor(c.t,c.lang),true); }
  };
  document.addEventListener("keydown",key); setCleanup(()=>document.removeEventListener("keydown",key));
  intro();
}

