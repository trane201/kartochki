import { uniteReview } from "../daily.js";
import { labels } from "../kinds.js";
import { betaOn, byUrgency, isDue, nextDueDay } from "../deck.js";
import { HANZI, decompHtml, hasPron, hwBtn, hz, loadHanzi, pronHtml, termCls, zhHan } from "../hanzi.js";
import { pHtml } from "../pinyin.js";
import { saveSettings, settings } from "../settings.js";
import { flushSaves } from "../saver.js";
import { ivLabel } from "../srs.js";
import { setCleanup, alive } from "../state.js";
import { safely } from "../errors.js";
import { dayPortion, newToday, recordAnswer, statsReady, streak } from "../stats.js";
import { autoSay, canSpeak, langFor, speak, spkBtn } from "../tts.js";
import { SB, bindSeg, fitTop, gearBtn, groupSettings, hasCJK, noteHtml, openGear, seg, starHtml, topLink, wireStar } from "../ui.js";
import { $, $$, NEW_PER_DAY, app, esc, fmtDay, plural, shuffle, today, sheetOpen } from "../util.js";

/* ---------- Режим «Повторение» (интервальное) ---------- */
const PORTIONS=[20,40], ALL=1e6;   // карточек за раз; ещё - обычное для пользователя число (dayPortion)
export function viewReview(deck){
  if(deck.idsStr==="all"&&!deck.starOnly&&!deck.copies) uniteReview(deck);   // все наборы: одно слово - один раз, ответ обновляет все копии
  const t=today();
  const beta=betaOn(deck);
  // очередь: due - к повторению, самые срочные первыми; fresh - новые. Занятие идёт порциями по size карточек
  let due=byUrgency(deck,deck.cards.filter(c=>isDue(deck,c,t)),beta,t), fresh=shuffle(deck.cards.filter(deck.isNew));
  let size=null, newN=null;   // выбор пользователя; null - по умолчанию
  const sizeN=()=>size??dayPortion(), late=()=>due.length>sizeN();
  // новых по умолчанию - сколько осталось из NEW_PER_DAY на сегодня; накопилось больше порции - ни одной
  const newDflt=()=>late()?0:Math.max(0,NEW_PER_DAY-newToday()), newCount=()=>Math.min(fresh.length,newN??newDflt());
  const portionN=()=>Math.min(sizeN(),due.length+newCount());
  let queue=[], shown=false, cnt={done:0,again:0}, started=false;
  function intro(){
    app.innerHTML=`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p><h1>Повторение${beta?` <span class="badge">бета</span>`:""}</h1>
      <div class="panel">
        <p style="margin-top:0">К повторению сегодня: <b>${due.length}</b>${fresh.length?` · новых карточек: <b>${fresh.length}</b>`:""}</p>
        ${due.length+fresh.length>Math.min(PORTIONS[0],sizeN())?`<label>Сколько карточек за раз</label>${seg({size:String(sizeN())},"size",sizes().map(v=>[String(v),v===ALL?"Все":String(v)]))}`:""}
        ${fresh.length?`<label>Сколько новых добавить</label>${seg({n:String(newCount())},"n",news().map(v=>[String(v),v===fresh.length?`Все (${v})`:String(v)]))}`:""}
        ${fresh.length&&late()&&newN==null?`<p class="muted small" id="latenote">Накопилось много повторений - сначала разберите их, а новые карточки добавьте потом.</p>`
          :fresh.length&&!newCount()&&newN==null?`<p class="muted small" id="newnote">Сегодня вы уже начали ${plural(newToday(),"новую карточку","новые карточки","новых карточек")}. Хотите ещё - выберите, сколько добавить.</p>`:""}
        <label>Что показывать сначала</label>${seg(settings,"revFront",[["t",labels(deck.kind).T],["d",labels(deck.kind).D]])}
        <p class="muted small">Сайт показывает карточку в тот день, когда вы вот-вот её забудете: трудные - чаще, лёгкие - через всё более длинные промежутки. Достаточно заниматься понемногу каждый день.</p>
        <button class="btn primary" id="go" ${portionN()?"":"disabled"}>Начать (${portionN()})</button></div>`;
    groupSettings($(".panel",app));
    $$("[data-o]").forEach(b=>b.onclick=()=>{ if(b.dataset.o==="n") newN=+b.dataset.v; else if(b.dataset.o==="size") size=+b.dataset.v; else { settings[b.dataset.o]=b.dataset.v; saveSettings(); } intro(); });
    $("#go").onclick=()=>{ fresh=fresh.slice(0,newCount()); started=true; portion(); };
    if(!due.length&&!fresh.length) nextDate();
  }
  const sizes=()=>[...new Set([...PORTIONS,dayPortion(),ALL])].sort((a,b)=>a-b);
  const news=()=>[...new Set([0,5,10,20].filter(v=>v<fresh.length).concat(Math.min(fresh.length,newDflt()),newCount(),fresh.length))].sort((a,b)=>a-b);
  // порция: самые срочные из оставшихся, перемешанные между собой, и новые - равномерно между ними (их доля во всех порциях одинаковая)
  function portion(){
    const total=due.length+fresh.length, n=Math.min(sizeN(),total), k=Math.max(n-due.length,Math.min(fresh.length,Math.round(n*fresh.length/Math.max(1,total))));
    const nw=fresh.splice(0,k); queue=shuffle(due.splice(0,n-k));
    nw.forEach((c,j)=>queue.splice(Math.round((j+1)*(queue.length-j)/(k+1))+j,0,c));
    show();
  }
  function nextDate(){
    const nd=nextDueDay(deck,false);
    $("#go").insertAdjacentHTML("beforebegin",`<div class="note">На сегодня всё повторено.${nd!=null?` Следующее повторение: <b>${nd<=t+1?"завтра":fmtDay(nd)}</b>.`:""}</div>`);
  }
  function show(){
    if(!queue.length) return finish();
    shown=false; const c=queue[0], sched=!deck.isNew(c);
    const rev=settings.revFront==="d";   // сначала перевод - вспоминаем иероглиф
    const front=rev?`<div>${esc(c.d)}</div>`:`<div><div${termCls(c.t)}>${hz(c.t,c.kind)}</div>${settings.pron==="front"?pronHtml(c):""}</div>`;
    if(settings.decomp&&!HANZI&&hasCJK([c])) { const lv=alive(); loadHanzi().then(()=>{ if(lv()&&queue[0]===c&&!shown) show(); }); }
    const back=`<div><div style="font-size:${[...c.t].length<=3?"1.8em":".8em"}">${hz(c.t,c.kind)}</div>${c.p?`<div class="pron" style="margin:4px 0 14px">${pHtml(c)}</div>`:`<div style="height:12px"></div>`}<div>${esc(c.d)}</div>${noteHtml(c)}${decompHtml(c,deck)}</div>`;
    app.innerHTML=`<div class="study-top">${topLink(deck)}<span class="row" style="gap:4px">${starHtml(deck,c)}<span class="muted small" data-short="${queue.length}${sched?"":" · нов."}">осталось ${queue.length}${sched?"":" · новая"}</span>${gearBtn()}</span></div>
      <div class="flip noanim" id="card"><div class="inner">
        <div class="face front"><span class="hint">${sched?(rev?"Вспомните "+labels(c.kind).t:"Вспомните ответ"):"Новая карточка"}</span>${rev?"":spkBtn(c)}${front}${zhHan(c)&&!rev?hwBtn():""}</div>
        <div class="face back"><span class="hint">Ответ</span>${spkBtn(c)}${back}${zhHan(c)?hwBtn():""}</div></div></div>
      <div id="ctl"><button class="btn primary" id="sh" style="width:100%;margin-top:14px">Показать ответ</button></div>
      <p class="center muted small" style="margin:8px 0 0">${matchMedia("(hover:none)").matches?"Нажмите на карточку или кнопку":"Пробел - показать ответ, 1-4 - оценка, S - озвучить"}</p>
`;
    requestAnimationFrame(()=>$("#card")?.classList.remove("noanim"));
    if(!rev) autoSay(c);
    fitTop(); wireStar($(".study-top .starb"),deck,c);
    $("#gear").onclick=()=>openGear(deck,reviewSettings);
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
    if(shown) return; shown=true; const c=queue[0];
    $("#card").classList.add("flipped");
    if(settings.revFront==="d") autoSay(c);
    // сроки под кнопками считает то же правило, что и запись ответа (answers.js); это только подсказка: ошибка в расчёте не должна оставить карточку без кнопок оценки
    const g=safely("интервалы повторения",()=>deck.nextDays(c,beta).map(d=>d<=0&&beta?"сегодня":ivLabel(d)))||["","","",""];
    $("#ctl").innerHTML=`<div class="grades">
      <button class="btn dont" data-g="0">Не помню<small>${g[0]}</small></button><button class="btn hard" data-g="1">Трудно<small>${g[1]}</small></button>
      <button class="btn know" data-g="2">Помню<small>${g[2]}</small></button><button class="btn easy" data-g="3">Легко<small>${g[3]}</small></button></div>`;
    $$("[data-g]").forEach(b=>b.onclick=()=>grade(+b.dataset.g));
  }
  function grade(g){
    const c=queue.shift();   // «Трудно» отметку «знаю» не меняет
    safely("статистика",()=>recordAnswer(g>0)); safely("расписание",()=>deck.answer(c,g+1,{known:g===1?undefined:g>1}));
    if(g===0){ queue.splice(Math.min(queue.length,3),0,c); cnt.again++; } else cnt.done++;
    show();
  }
  function finish(){
    flushSaves();
    const nd=nextDueDay(deck,true), left=due.length+fresh.length;
    app.innerHTML=`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p>
      <div class="panel center" style="padding:30px 20px"><h1>${left?"Порция пройдена":"Готово!"}</h1>
      <p>Повторено карточек: <b>${cnt.done}</b>${cnt.again?` · пришлось вспоминать заново: <b>${cnt.again}</b>`:""}</p>
      ${nd!=null&&!left?`<p class="muted">Следующее повторение: <b>${nd<=t+1?"завтра":fmtDay(nd)}</b></p>`:""}
      <p class="muted small">Серия занятий: ${plural(streak(),"день","дня","дней")} подряд</p>
      <div class="row" style="justify-content:center;margin-top:16px">${left?`<button class="btn primary" id="more">Ещё ${left}, продолжить</button><a class="btn" href="${deck.back}">На сегодня хватит</a>`
        :`<a class="btn primary" href="${deck.back}">Готово</a><a class="btn" href="#/stats">Статистика</a>`}</div></div>`;
    const more=$("#more"); if(more) more.onclick=portion;
  }
  const key=e=>{
    if(!started||!queue.length||sheetOpen()||e.target.matches("input,textarea,select")) return;
    if(e.code==="Space"||e.key==="Enter"){ e.preventDefault(); reveal(); }
    else if(shown&&/^[1-4]$/.test(e.key)) grade(+e.key-1);
    else if(e.key==="s"||e.key==="ы"){ const c=queue[0]; speak(c.t,langFor(c.t,c.lang),true); }
  };
  document.addEventListener("keydown",key); setCleanup(()=>document.removeEventListener("keydown",key));
  intro();
  // открыли по ссылке раньше, чем пришла статистика: размер порции и число новых зависят от неё
  const live=alive(), was=`${sizeN()}|${newCount()}`; statsReady.then(()=>{ if(live()&&!started&&was!==`${sizeN()}|${newCount()}`) intro(); });
}

