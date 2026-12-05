import { DAILY_RETURNS_MAX, DAILY_RETURN_MAX, DAILY_RETURN_MIN, DAILY_TYPES, dLastSeen, dailyDoneToday, dailyOrder, dailyPlanBeta, dailyPlanNormal, dailyStreak, loadDailyDeck } from "../daily.js";
import { leech } from "../deck.js";
import { HANZI, decompHtml, hz, loadHanzi } from "../hanzi.js";
import { toneHtml } from "../pinyin.js";
import { QT, RECALL_TYPES, enoughOpts, makeQ, runList, runQuiz } from "../quiz.js";
import { alive } from "../router.js";
import { saveSettings, settings } from "../settings.js";
import { FSRS_LEECH, fsDay, nextSrs } from "../srs.js";
import { cleanup, setCleanup, store } from "../state.js";
import { flushStats, stats } from "../stats.js";
import { spkBtn } from "../tts.js";
import { SB, bindSeg, groupSettings, noteHtml } from "../ui.js";
import { $, app, dayStr, esc, plural, shuffle, today } from "../util.js";

export function viewDaily(){
  app.innerHTML=`<div class="spin">Загрузка…</div>`;
  const lv=alive();
  return loadDailyDeck().then(async deck=>{
    if(!lv()) return;
    if(!deck||deck.cards.length<2){ app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Ежедневный тест</h1><div class="panel">Для ежедневного теста нужны наборы карточек - создайте свой или дождитесь общих наборов.</div>`; return; }
    const beta=!!settings.beta;
    if(beta&&!HANZI) await loadHanzi();   // похожие варианты и разбор иероглифов
    if(!lv()) return;
    deck.similar=beta;
    const plan=beta?dailyPlanBeta(deck):dailyPlanNormal(deck);
    app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Ежедневный тест${settings.beta?` <span class="badge">бета</span>`:""}</h1>
      <div class="panel"><p style="margin-top:0;font-size:20px"><b>Сегодня ${plural(plan.N,"вопрос","вопроса","вопросов")}</b></p>
      <p class="muted small">${esc(plan.why)}. ${beta?"Научный режим (FSRS): сначала карточки, которые вы вот-вот забудете, затем недавние ошибки и до 10 новых. Знакомые карточки - в режиме «вспомни сам», варианты ответов похожи друг на друга.":"Карточки - из ваших и общих наборов: около половины - с частыми ошибками, четверть - новые, четверть - уже изученные."} Ошибка вернётся через несколько вопросов другим типом вопроса.</p>
      <p class="small">${plan.parts.map(([l,n])=>`${l}: <b>${n}</b>`).join(" · ")} · всего карточек: ${deck.cards.length}</p>
      <p class="muted small">${dailyDoneToday()?"Сегодня тест уже пройден - можно пройти ещё раз, в серию день засчитывается один раз.":`Серия: ${plural(dailyStreak(),"день","дня","дней")} подряд.`}</p>
      <button class="btn primary" id="go">Начать</button>
      <div id="betabox" data-sgroup>${SB.beta()}</div></div>`;
    groupSettings($(".panel",app),{prefix:true});
    $("#go").onclick=()=>runDaily(deck,plan);
    bindSeg(settings,()=>{ saveSettings(); viewDaily(); },$("#betabox"));
    const prev=cleanup, onHide=()=>{ deck.flushAll(); flushStats(); };
    document.addEventListener("visibilitychange",onHide);
    setCleanup(()=>{ prev&&prev(); onHide(); document.removeEventListener("visibilitychange",onHide); });
  });
}
export function runDaily(deck,plan){
  const base=dailyOrder(plan.items), N=base.length, avail=(c,rec)=>(rec?RECALL_TYPES:DAILY_TYPES).filter(t=>QT[t].need(c)&&(rec||enoughOpts(deck,t)));
  const usedT=new Map(), updated=new Set(), leeches=new Set(), beta=!!plan.beta;
  let bi=0, rets=0, seen=0, prevT=null, lastC=null, right=0, retN=0, retOk=0; const pending=[];
  const pickType=(c,not,rec)=>{ const a=avail(c,rec), u=usedT.get(c)||new Set();
    const ok=a.filter(t=>t!==prevT&&!u.has(t)&&t!==not), ok2=a.filter(t=>t!==prevT&&t!==not);
    const pool=ok.length?ok:ok2.length?ok2:a; return pool[Math.floor(Math.random()*pool.length)]; };
  const ask=(c,meta)=>{ const t=pickType(c,meta.not,!!meta.recall); prevT=t; lastC=c; (usedT.get(c)||usedT.set(c,new Set()).get(c)).add(t);
    const q=makeQ(t,c,deck); q.dm=meta;
    if(beta&&leech(deck.fsrsState(c))){ leeches.add(c); q.badge=`<span class="badge warn leech" title="Карточку часто забывают">⚠ трудная карточка</span>`; }
    return q; };
  runQuiz(deck,{rich:beta,
    counter:()=>`${Math.min(bi,N)}/${N}${rets?` +${plural(rets,"повтор","повтора","повторов")}`:""}`,
    progress:()=>Math.min(1,bi/N),
    onAnswer:(q,ok)=>{ const c=q.card;
      if(!q.dm.ret){ if(ok) right++;
        const ls=dLastSeen(deck,c); if(ls!=null&&today()-ls>=3){ retN++; if(ok) retOk++; } }   // «удержание»: повтор через 3+ дня
      if(!updated.has(c)){ updated.add(c); deck.setKnown(c,ok); deck.setSrs(c,nextSrs(deck.srs(c),ok?2:0)); } },   // прогресс набора - по первому ответу
    next:(i,log)=>{
      if(log.length>seen){ const e=log[log.length-1]; seen=log.length;
        if(!e.ok&&(e.q.dm.retN||0)<DAILY_RETURNS_MAX) pending.push({c:e.q.card,at:i+DAILY_RETURN_MIN+Math.floor(Math.random()*(DAILY_RETURN_MAX-DAILY_RETURN_MIN+1)),retN:(e.q.dm.retN||0)+1,not:e.q.type}); }
      // следующий вопрос, никогда не по только что спрошенной карточке:
      // 1) подошедший возврат ошибки, 2) обычный вопрос, 3) любой возврат, 4) вставка по другой карточке, если осталась только эта
      const retQ=x=>{ pending.splice(pending.indexOf(x),1); rets++; return ask(x.c,{ret:true,retN:x.retN,not:x.not}); };
      const due=pending.find(x=>x.at<=i&&x.c!==lastC); if(due) return retQ(due);
      const k=base.findIndex((x,j)=>j>=bi&&x.c!==lastC);
      if(k>=0){ [base[bi],base[k]]=[base[k],base[bi]]; const it=base[bi++]; return ask(it.c,{recall:it.recall}); }
      const any=pending.find(x=>x.c!==lastC); if(any) return retQ(any);
      if(bi>=N&&!pending.length) return null;
      const others=deck.cards.filter(c=>c!==lastC);
      if(!others.length){ if(bi<N) return ask(base[bi++].c,{}); return retQ(pending[0]); }
      rets++; return ask(others[Math.floor(Math.random()*others.length)],{ret:true,retN:DAILY_RETURNS_MAX});
    },
    onFinish:res=>{
      deck.flushAll();
      const acc=N?Math.round(right/N*100):0, d=dayStr(today()), run={mode:settings.beta?"beta":"normal",n:N,acc,retN,retOk,t:Date.now()};
      if(res.log.length>=N){ (stats.daily[d]||(stats.daily[d]={runs:[]})).runs.push(run); store.saveDaily(d,run); }   // засчитываем только законченный тест
      dailyResult(deck,res,{N,acc,right,beta,leeches:[...leeches],
        tomorrow:beta?deck.cards.filter(c=>{ const x=deck.fsrsState(c); return x&&fsDay(x.due)<=today()+1; }).length:null});
    }});
}
export function dailyResult(deck,res,{N,acc,right,beta,leeches=[],tomorrow}){
  const wrongCards=[...new Map(res.wrong.map(w=>[w.card,w])).values()];
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p>
    <div class="panel center" style="padding:26px 20px"><div class="muted">Ежедневный тест${settings.beta?` <span class="badge">бета</span>`:""}</div>
    <div class="score" style="color:${acc>=80?"var(--ok)":acc>=50?"var(--accent)":"var(--bad)"}">${acc}%</div>
    <p>Правильно с первого раза ${right} из ${N}</p>
    <p class="muted small">Серия: ${plural(dailyStreak(),"день","дня","дней")} подряд</p>
    ${tomorrow!=null?`<p>Завтра ждёт: <b>${plural(tomorrow,"карточка","карточки","карточек")}</b></p>`:""}
    <div class="row" style="justify-content:center;margin-top:12px">${wrongCards.length?`<button class="btn primary" id="rw">Повторить ошибки (${wrongCards.length})</button>`:""}${beta&&leeches.length?`<button class="btn" id="lch">Разобрать трудные (${leeches.length})</button>`:""}<a class="btn ghost" href="#/">На главную</a></div></div>
    ${wrongCards.length?`<h2>Ошибки</h2><div class="panel" style="padding:4px 8px"><table>${wrongCards.map(w=>`<tr><td>${w.ask}</td><td><span style="color:var(--ok)">${w.ans}</span><br><span class="muted small">ваш ответ: ${w.given}</span></td></tr>`).join("")}</table></div>`:""}`;
  const rw=$("#rw"); if(rw) rw.onclick=()=>{ const cs=wrongCards.map(w=>w.card), again=()=>runList(deck,cs.map(c=>()=>{ const a=DAILY_TYPES.filter(t=>QT[t].need(c)&&enoughOpts(deck,t)); return makeQ(a[Math.floor(Math.random()*a.length)],c,deck); }),{again,title:"Ежедневный тест - ошибки"},{rich:beta}); again(); };
  const lc=$("#lch"); if(lc) lc.onclick=()=>viewLeeches(deck,leeches);
}
// «Разобрать трудные» (бета): разбор иероглифа, тоны, озвучка, затем «вспомни сам»
export function viewLeeches(deck,list){
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Трудные карточки <span class="badge">бета</span></h1>
    <p class="muted small">Эти карточки вы забывали ${FSRS_LEECH} раз и больше. Рассмотрите состав иероглифа, тоны и послушайте слово, затем проверьте себя.</p>
    ${list.map(c=>`<div class="panel" style="margin-bottom:10px;position:relative">${spkBtn(c)}<div class="big">${hz(c.t)}</div>${c.p?`<div class="pron" style="font-size:20px">${toneHtml(c.p)}</div>`:""}<div style="margin-top:6px">${esc(c.d)}</div>${noteHtml(c)}${decompHtml(c,deck,true)}</div>`).join("")}
    <div class="row"><button class="btn primary" id="rc">Вспомнить сам</button><a class="btn ghost" href="#/">На главную</a></div>`;
  $("#rc").onclick=()=>{ const again=()=>runList(deck,shuffle(list).map(c=>()=>makeQ("rct",c,deck)),{again,title:"Трудные карточки"},{rich:true}); again(); };
}

