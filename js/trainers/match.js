import { beta } from "../beta.js";
import { isDue, recentMiss } from "../deck.js";
import { labels } from "../kinds.js";
import { savePair } from "../pairs.js";
import { hwBtn, hz } from "../hanzi.js";
import { sayLang } from "../quiz.js";
import { settings } from "../settings.js";
import { flushSaves } from "../saver.js";
import { sfx } from "../sfx.js";
import { cleanup, setCleanup, alive } from "../state.js";
import { safely } from "../errors.js";
import { recordAnswer } from "../stats.js";
import { speak } from "../tts.js";
import { backLabel, fitTop, hasCJK, modeHead, topLink } from "../ui.js";
import { $, $$, LS, app, esc, shuffle } from "../util.js";

/* ---------- Режим «Подбор» ----------
   Расписание не меняется: последние пары угадываются. Ошибка отмечается у карточки (miss, missAt). */
// карточки для подбора: без повторов иероглифа и перевода (иначе пару нельзя однозначно сопоставить)
export function uniqPairs(cards){
  const seenT=new Set(), seenD=new Set();
  return cards.filter(c=>{ if(seenT.has(c.t)||seenD.has(c.d)) return false; seenT.add(c.t); seenD.add(c.d); return true; });
}
export let matchTimer=null;
export function matchGame(deck,o){
  const live=alive();
  const uniq=uniqPairs(deck.cards);
  const fmt=ms=>(ms/1000).toFixed(1).replace(".",",")+" с";
  clearInterval(matchTimer);
  let sel=null, miss=0, t0=0, pausedAt=0;
  const onPause=()=>{ if(t0&&!pausedAt) pausedAt=Date.now(); }, onResume=()=>{ if(pausedAt){ t0+=Date.now()-pausedAt; pausedAt=0; } };
  document.addEventListener("kartochki:pause",onPause); document.addEventListener("kartochki:resume",onResume);
  // научный режим: сначала карточки, которые пора повторить или на которых недавно ошиблись, - случайные из них; остальные - на добор
  const mixed=shuffle(uniq), want=c=>isDue(deck,c)||recentMiss(deck,c);
  const pick=(beta(deck)?[...mixed.filter(want),...mixed.filter(c=>!want(c))]:mixed).slice(0,6); let left=pick.length;
  const tiles=shuffle([...pick.map(c=>({c,type:"t"})),...pick.map(c=>({c,type:"d"}))]);
  app.innerHTML=`<div class="study-top">${topLink(deck)}<span class="row" style="gap:8px;flex-wrap:nowrap"><span class="muted small"><b id="tm">0,0 с</b>${o.best?` · рекорд ${fmt(o.best)}`:""}</span>${hasCJK(pick)?hwBtn():""}</span></div>
    <p class="muted small" style="margin:0">Нажмите на ${labels(deck.kind).t}, затем на ${deck.kind==="none"?"его определение":"его перевод"}. Каждая ошибка добавляет 1 секунду.</p>
    <div class="match">${tiles.map((x,k)=>`<button class="mt ${x.type==="t"&&[...x.c.t].length<=4?"term":""}" data-k="${k}">${x.type==="t"?hz(x.c.t,x.c.kind):esc(x.c.d)}</button>`).join("")}</div>`;
  fitTop();
  const tick=()=>{ const el=$("#tm"); if(el) el.textContent=fmt((pausedAt||Date.now())-t0+miss*1000); };
  $$(".mt").forEach(b=>b.onclick=()=>{
    const k=+b.dataset.k, x=tiles[k];
    if(!t0){ t0=Date.now(); matchTimer=setInterval(tick,100); }
    if(x.type==="t"&&settings.autoSpeak) Promise.resolve().then(()=>speak(x.c.t,sayLang(x.c)));   // после звука ответа (он ставится ниже в этом же нажатии)
    if(sel===null){ sel=k; b.classList.add("sel"); return; }
    if(sel===k){ sel=null; b.classList.remove("sel"); return; }
    const y=tiles[sel], bs=$(`.mt[data-k="${sel}"]`);
    if(y.c===x.c&&y.type!==x.type){ b.classList.add("done"); bs.classList.add("done"); bs.classList.remove("sel"); sel=null; safely("учёт ответа",()=>{ recordAnswer(true); }); if(!o.exam) safely("звук",()=>sfx(true));
      if(--left===0){ clearInterval(matchTimer); const time=Date.now()-t0+miss*1000; flushSaves(); setTimeout(()=>{ if(live()) o.onDone({pairs:pick.length,miss,time}); },350); } }
    else if(y.type===x.type){ bs.classList.remove("sel"); sel=k; b.classList.add("sel"); }
    else { miss++; safely("учёт ответа",()=>{ recordAnswer(false); deck.miss(x.type==="t"?x.c:y.c); savePair(x.c,y.c,true); }); if(!o.exam) safely("звук",()=>sfx(false)); b.classList.add("bad"); bs.classList.add("bad"); bs.classList.remove("sel"); sel=null;
      setTimeout(()=>{ b.classList.remove("bad"); bs.classList.remove("bad"); },400); }
  });
  const prev=cleanup; setCleanup(()=>{ clearInterval(matchTimer); document.removeEventListener("kartochki:pause",onPause); document.removeEventListener("kartochki:resume",onResume); prev&&prev(); });
}
export function viewMatch(deck){
  const uniq=uniqPairs(deck.cards);
  if(uniq.length<2){ app.innerHTML=modeHead(deck,"Подбор")+`<div class="panel">Для игры нужно хотя бы 2 разные карточки.</div>`; return; }
  const BK="kartochki_match_best", key=deck.idsStr+deck.q, fmt=ms=>(ms/1000).toFixed(1).replace(".",",")+" с";
  const run=()=>matchGame(deck,{best:LS.get(BK,{})[key],onDone:r=>{
    const all=LS.get(BK,{}), prev=all[key], rec=!prev||r.time<prev; if(rec){ all[key]=r.time; LS.set(BK,all); }
    app.innerHTML=modeHead(deck,"Подбор")+`<div class="panel center" style="padding:30px 20px"><div class="muted">Время</div><div class="score">${fmt(r.time)}</div>
      <p>${r.miss?`Ошибок: ${r.miss} (+${r.miss} с)`:"Без ошибок!"}</p>${rec?`<p><span class="badge">Новый рекорд!</span></p>`:`<p class="muted small">Рекорд: ${fmt(prev)}</p>`}
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="ag">Повторить</button><a class="btn ghost" href="${deck.back}">${backLabel(deck)}</a></div></div>`;
    $("#ag").onclick=run; }});
  run();
}

