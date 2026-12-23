import { LEECH_BADGE, beta, fsOrder, isLeech, leechBtn, wireLeech } from "../beta.js";
import { labels } from "../kinds.js";
import { HANZI, decompHtml, hasPron, hwBtn, hz, loadHanzi, pronHtml, termCls, zhHan } from "../hanzi.js";
import { pHtml } from "../pinyin.js";
import { alive } from "../router.js";
import { saveSettings, settings } from "../settings.js";
import { flushSaves } from "../saver.js";
import { setCleanup } from "../state.js";
import { safely } from "../errors.js";
import { recordAnswer } from "../stats.js";
import { autoSay, canSpeak, langFor, speak, spkBtn } from "../tts.js";
import { RECALL_GRADES } from "../quiz.js";
import { SB, bindSeg, fitTop, gearBtn, hasCJK, noteHtml, openSheet, seg, sheetOpen, starHtml, topLink, wireStar } from "../ui.js";
import { $, app, esc, shuffle, toast } from "../util.js";

/* ---------- Режим «Карточки» ---------- */
// смахивание: сдвиг (px), после которого жест считается горизонтальным или вертикальным; сдвиг, после которого карточка улетает
const SWIPE_START=8, SWIPE_FLY=70;
const FLY_MS=280;   // карточка улетает (анимация .fly в CSS - .3s), затем показывается следующая
export function viewCards(deck){
  const opt=settings, withPron=hasPron(deck.cards), L=labels(deck.kind);
  let order=[], i=0, flipped=false, round={k:0,u:0}, unknown=[], base=deck.cards;
  // научный режим: порядок по приоритету FSRS, 4 оценки вместо «Знаю/Не знаю», смахивание влево - «Не вспомнил», вправо - «Вспомнил»
  const B=beta(deck), leeches=new Set(), arrange=cs=>B?fsOrder(deck,cs,opt.shuffle):opt.shuffle?shuffle(cs):cs.slice();
  const start=(list)=>{
    let cards=list||deck.cards; base=cards;
    if(!list&&opt.onlyNew){ const f=cards.filter(c=>!deck.isKnown(c)); if(f.length) cards=f; else toast("Все карточки уже выучены - показываю все"); }
    order=arrange(cards); i=0; flipped=false; round={k:0,u:0}; unknown=[]; render(true);
  };
  function render(say, enter){
    if(i>=order.length) return renderEnd();
    const c=order[i], lch=B&&isLeech(deck,c); if(lch) leeches.add(c);
    const term=`<div><div${termCls(c.t)}>${hz(c.t,c.kind)}</div>`, def=`<div>${esc(c.d)}</div>`, extra=noteHtml(c)+decompHtml(c,deck);
    if(opt.decomp&&!HANZI&&hasCJK([c])) { const lv=alive(); loadHanzi().then(()=>{ if(lv()&&order[i]===c) render(); }); }
    const F=opt.front==="t"
      ? [term+(opt.pron==="front"?pronHtml(c):"")+`</div>`, (opt.pron==="back"&&c.p?`<div class="pron" style="margin:0 0 12px">${pHtml(c)}</div>`:"")+def+extra, L.T, c.p&&L.p&&opt.pron==="back"?`${L.P} и ${L.d}`:L.D, spkBtn(c), spkBtn(c)]
      : [def, term+pronHtml(c)+extra+`</div>`, L.D, L.T, spkBtn(c), spkBtn(c)];
    app.innerHTML=`<div class="study-top">${topLink(deck)}<span class="row" style="gap:4px">${deck.noStar?"":starHtml(deck.isStar(c))}<span class="muted small">${i+1} / ${order.length}</span>${gearBtn()}</span></div>
      ${lch?`<div class="center" style="margin-bottom:6px">${LEECH_BADGE}</div>`:""}<div class="flip noanim ${flipped?"flipped":""}" id="card"><div class="inner">
        <div class="face front"><span class="hint">${F[2]}${deck.isKnown(c)?" · знаю":""}</span>${F[4]}<div>${F[0]}</div>${zhHan(c)?hwBtn():""}</div>
        <div class="face back"><span class="hint">${F[3]}</span>${F[5]}<div>${F[1]}</div>${zhHan(c)?hwBtn():""}</div></div></div>
      <p class="center muted small" style="margin:8px 0 0">Нажмите на карточку, чтобы перевернуть${B?(matchMedia("(hover:none)").matches?" · смахните влево - не вспомнил, вправо - вспомнил":" · пробел - перевернуть, 1-4 - оценка, ← → - листать, S - озвучить"):matchMedia("(hover:none)").matches?" · смахните влево - следующая, вправо - предыдущая":" · пробел, ← → - листать, 1 - не знаю, 2 - знаю, S - озвучить"}</p>
      ${B?`<div class="grades">${RECALL_GRADES.map((l,g)=>`<button class="btn ${["dont","hard","know","easy"][g]}" data-cg="${g+1}">${l}</button>`).join("")}</div>`
        :`<div class="study-btns"><button class="btn nav" id="pv" title="Предыдущая">←</button><button class="btn dont" id="no">Не знаю</button><button class="btn know" id="yes">Знаю</button><button class="btn nav" id="nx" title="Следующая">→</button></div>`}
`;
    requestAnimationFrame(()=>$("#card")?.classList.remove("noanim"));
    if(enter) $("#card").classList.add("enter");
    if(say&&opt.front==="t") autoSay(c);
    fitTop(); wireStar($(".study-top .starb"),deck,c);
    const card=$("#card");
    // перетаскивание: карточка едет за пальцем с наклоном; дальше порога - улетает (влево - следующая, вправо - предыдущая)
    let sx=null, sy=null, dx=0, drag=false, swiped=false;
    card.onclick=()=>{ if(swiped){ swiped=false; return; } if(!busy) flip(); };
    card.addEventListener("touchstart",e=>{ if(busy) return; sx=e.touches[0].clientX; sy=e.touches[0].clientY; dx=0; drag=false; card.classList.remove("enter","back-in"); },{passive:true});
    // не пассивный: горизонтальный жест забираем себе (preventDefault), чтобы не ехала страница; вертикальный отдаём прокрутке
    card.addEventListener("touchmove",e=>{ if(sx===null) return; dx=e.touches[0].clientX-sx; const dy=e.touches[0].clientY-sy;
      if(!drag){ if(Math.abs(dy)>SWIPE_START&&Math.abs(dy)>=Math.abs(dx)){ sx=null; return; } if(Math.abs(dx)>SWIPE_START) drag=true; else return; }
      if(e.cancelable) e.preventDefault();
      card.style.transform=`translateX(${dx}px) rotate(${dx/18}deg)`; },{passive:false});
    const endDrag=()=>{ if(sx===null) return; sx=null; if(!drag) return; swiped=true; setTimeout(()=>{ swiped=false; },400);
      if(Math.abs(dx)>SWIPE_FLY){ if(B) grade(dx<0?1:3,dx<0?-1:1); else go(dx<0?1:-1); }
      else { card.classList.add("back-in"); card.style.transform=""; } };
    card.addEventListener("touchend",endDrag); card.addEventListener("touchcancel",endDrag);
    if(B) app.querySelectorAll("[data-cg]").forEach(b=>b.onclick=()=>grade(+b.dataset.cg));
    else { $("#no").onclick=()=>mark(false); $("#yes").onclick=()=>mark(true); $("#pv").onclick=()=>go(-1); $("#nx").onclick=()=>go(1); }
    $("#gear").onclick=()=>openSheet(cardsSettings);
  }
  // настройки (шестерёнка): вид карточки меняется сразу, порядок и «только невыученные» - для оставшихся карточек, счёт круга сохраняется
  function cardsSettings(root,redraw){
    root.innerHTML=`<label>Сначала показывать</label>${seg(opt,"front",[["t",L.T],["d",L.D]])}
      ${withPron&&opt.front==="t"?`<label>${L.P}</label>${seg(opt,"pron",[["front","Сразу"],["back","После переворота"]])}`:""}
      <label>Порядок</label>${seg(opt,"shuffle",[[false,"По порядку"],[true,"Перемешать"]])}
      <label>Какие карточки</label>${seg(opt,"onlyNew",[[false,"Все"],[true,"Только невыученные"]])}
      ${canSpeak?`<label>Озвучка</label>${seg(opt,"autoSpeak",[[false,"По кнопке"],[true,"Сама"]])}`:""}
      ${withPron?SB.toneColors(deck):""}${SB.enVoice(deck)}
      ${hasCJK(deck.cards)?`<label>Разбор иероглифов</label>${seg(opt,"decomp",[[false,"Выкл"],[true,"Вкл"]])}${SB.hand(deck)}`:""}`;
    bindSeg(opt,k=>{ saveSettings(); if(k==="shuffle"||k==="onlyNew") reorderRest(); else if(i<order.length) render(); redraw(); },root);
  }
  function reorderRest(){
    if(i>=order.length) return;
    const head=order.slice(0,i+1), seen=new Set(head);
    let rest=base.filter(c=>!seen.has(c));
    if(opt.onlyNew) rest=rest.filter(c=>!deck.isKnown(c));
    order=[...head,...arrange(rest)]; render();
  }
  // листание по кругу: dir=1 - следующая (карточка улетает влево), -1 - предыдущая (вправо)
  let busy=false;
  function go(dir){
    if(busy||!order.length) return;
    const card=$("#card"), out=dir>0?-1:1, lv=alive();
    const next=()=>{ busy=false; if(!lv()) return; i=(i+dir+order.length)%order.length; flipped=false; render(true,true); };
    if(!card||matchMedia("(prefers-reduced-motion: reduce)").matches) return next();
    busy=true; card.classList.remove("enter","back-in"); card.classList.add("fly");
    card.style.transform=`translate(${out*120}vw, 80px) rotate(${out*28}deg)`; card.style.opacity="0";
    setTimeout(next,FLY_MS);
  }
  function flip(){ flipped=!flipped; $("#card")?.classList.toggle("flipped",flipped); if(flipped&&opt.front==="d") autoSay(order[i]); }
  // научный режим: оценка 1-4 (Не вспомнил / Трудно / Вспомнил / Легко); fly - карточка улетает (смахивание: -1 влево, 1 вправо)
  function grade(r,fly){
    const c=order[i]; if(!c||busy) return; const k=r>=2;
    // учёт ответа не должен останавливать карточки (errors.js)
    safely("отметка карточки",()=>deck.setKnown(c,k)); safely("статистика",()=>recordAnswer(k)); if(deck.fsrsReview) safely("расписание FSRS",()=>deck.fsrsReview(c,r));
    if(k) round.k++; else { round.u++; unknown.push(c); safely("отметка ошибки",()=>deck.miss(c)); }
    const card=$("#card"), lv=alive(), next=()=>{ busy=false; if(!lv()) return; i++; flipped=false; render(true,!!fly); };
    if(!fly||!card||matchMedia("(prefers-reduced-motion: reduce)").matches) return next();
    busy=true; card.classList.remove("enter","back-in"); card.classList.add("fly");
    card.style.transform=`translate(${fly*120}vw, 80px) rotate(${fly*28}deg)`; card.style.opacity="0";
    setTimeout(next,FLY_MS);
  }
  function mark(k){
    const c=order[i]; if(!c) return;
    safely("отметка карточки",()=>deck.setKnown(c,k)); safely("статистика",()=>recordAnswer(k)); if(deck.fsrsReview) safely("расписание FSRS",()=>deck.fsrsReview(c,k?3:1));
    if(k) round.k++; else { round.u++; unknown.push(c); safely("отметка ошибки",()=>deck.miss(c)); }
    i++; flipped=false; render(true);
  }
  function renderEnd(){
    const total=deck.cards.length, kn=deck.cards.filter(deck.isKnown).length;
    app.innerHTML=`<div class="study-top">${topLink(deck)}</div>
      <div class="panel center" style="padding:30px 20px"><h1>Круг пройден</h1>
      <p>${B?"Вспомнил":"Знаю"}: <b style="color:var(--ok-text)">${round.k}</b> · ${B?"Не вспомнил":"Ещё учить"}: <b style="color:var(--bad-text)">${round.u}</b></p>
      <div class="progress" style="max-width:360px;margin:12px auto"><i style="width:${Math.round(kn/total*100)}%"></i></div>
      <p class="muted small">Всего знаю ${kn} из ${total}</p>
      <div class="row" style="justify-content:center;margin-top:16px">
        ${unknown.length?`<button class="btn primary" id="ag">Повторить невыученные (${unknown.length})</button>`:""}
        <button class="btn" id="re">Начать сначала</button><a class="btn" href="${deck.testHref||`#/study/${deck.idsStr}/test${deck.q}`}">Пройти тест</a>${B?leechBtn([...leeches]):""}</div></div>`;
    if(B) wireLeech(deck,[...leeches]);
    flushSaves();
    const ag=$("#ag"); if(ag) ag.onclick=()=>start(arrange(unknown));
    $("#re").onclick=()=>start();
  }
  const key=e=>{
    if(sheetOpen()||e.target.matches("input,textarea,select")||i>=order.length) return;
    if(e.code==="Space"||e.key==="ArrowUp"||e.key==="ArrowDown"){ e.preventDefault(); flip(); }
    else if(e.key==="ArrowRight") go(1);
    else if(e.key==="ArrowLeft") go(-1);
    else if(B&&/^[1-4]$/.test(e.key)) grade(+e.key);
    else if(!B&&e.key==="1") mark(false); else if(!B&&e.key==="2") mark(true);
    else if(e.key==="s"||e.key==="ы"){ const c=order[i]; speak(c.t,langFor(c.t,c.lang),true); }
  };
  document.addEventListener("keydown",key); setCleanup(()=>{ document.removeEventListener("keydown",key); });
  start();
}

