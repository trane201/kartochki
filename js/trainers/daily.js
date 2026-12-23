import { LEECH_BADGE, isLeech, viewLeeches } from "../beta.js";
import { DAILY_RETURNS_MAX, DAILY_RETURN_MAX, DAILY_RETURN_MIN, DAILY_TYPES, dLastSeen, dailyDoneToday, dailyOrder, dailyPlanBeta, dailyPlanNormal, dailyStreak, loadDailyDeck } from "../daily.js";
import { fsOf } from "../deck.js";
import { HANZI, loadHanzi } from "../hanzi.js";
import { PH_TYPES, makePhQ, phDaily, phOpt, phTypesFor } from "../phrases.js";
import { QT, RECALL_TYPES, enoughOpts, makeQ, runList, runQuiz, wrongTable } from "../quiz.js";
import { alive } from "../router.js";
import { saveSettings, settings } from "../settings.js";
import { fsDay, nextSrs } from "../srs.js";
import { cleanup, setCleanup, store } from "../state.js";
import { flushStats, stats, statsReady } from "../stats.js";
import { SB, bindSeg, groupSettings, loading } from "../ui.js";
import { $, app, dayStr, esc, plural, today } from "../util.js";

export function viewDaily(){
  loading(); const lv=alive();
  // «Предложения»: до 5 заданий сверх обычных (нет доступных или не загрузился банк - тест как раньше)
  return Promise.all([loadDailyDeck(),statsReady,phDaily().catch(e=>{ console.warn(e); return null; })]).then(async ([deck,,ph])=>{
    if(!lv()) return;
    if(!deck||deck.cards.length<2){ app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Ежедневный тест</h1><div class="panel">Для ежедневного теста нужны наборы карточек - создайте свой или дождитесь общих наборов.</div>`; return; }
    const beta=!!settings.beta;
    if(beta&&!HANZI&&deck.hasZh) await loadHanzi();   // похожие варианты и разбор иероглифов
    if(!lv()) return;
    deck.similar=beta; // eslint-disable-line require-atomic-updates -- колода создана в этом же вызове
    const plan=beta?dailyPlanBeta(deck):dailyPlanNormal(deck);
    if(ph){ plan.ph=ph; plan.parts=[...plan.parts,["Предложения",ph.cards.length]]; }
    const total=plan.N+(ph?ph.cards.length:0);
    app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Ежедневный тест${settings.beta?` <span class="badge">бета</span>`:""}</h1>
      <div class="panel"><p style="margin-top:0;font-size:20px"><b>Сегодня ${plural(total,"вопрос","вопроса","вопросов")}</b></p>
      <p class="muted small">${esc(plan.why)}. ${beta?"Научный режим (FSRS): сначала карточки, которые вы вот-вот забудете, затем недавние ошибки и до 10 новых. Знакомые карточки - в режиме «вспомни сам», варианты ответов похожи друг на друга.":"Карточки - из ваших и общих наборов: около половины - с частыми ошибками, четверть - новые, четверть - уже изученные."} Ошибка вернётся через несколько вопросов другим типом вопроса.</p>
      <p class="small">${plan.parts.map(([l,n])=>`${l}: <b>${n}</b>`).join(" · ")} · всего карточек: ${deck.cards.length}</p>
      <p class="muted small">${dailyDoneToday()?"Сегодня тест уже пройден - можно пройти ещё раз, в серию день засчитывается один раз.":`Серия: ${plural(dailyStreak(),"день","дня","дней")} подряд.`}</p>
      <button class="btn primary" id="go">Начать</button>
      <div id="betabox" data-sgroup>${SB.beta()}</div></div>`;
    groupSettings($(".panel",app),{prefix:true});
    $("#go").onclick=()=>runDaily(deck,plan);
    bindSeg(settings,()=>{ saveSettings(); viewDaily(); },$("#betabox"));
    const prev=cleanup, onHide=()=>{ deck.flushAll(); flushStats(); };
    document.addEventListener("visibilitychange",onHide); window.addEventListener("pagehide",onHide);
    setCleanup(()=>{ prev&&prev(); onHide(); document.removeEventListener("visibilitychange",onHide); window.removeEventListener("pagehide",onHide); });
  });
}
// задание «Предложений»: вид - из включённых в тренажёре, не повторяя только что заданный и тот, на котором ошиблись
const phAsk=(c,ph,not)=>{ const all=phTypesFor(c.unit,phOpt().types), ts=all.length?all:phTypesFor(c.unit,PH_TYPES.map(t=>t[0])), ok=ts.filter(t=>"p"+t[0]!==not&&t!==not);
  const pool=ok.length?ok:ts; return makePhQ(pool[Math.floor(Math.random()*pool.length)],c,ph.env); };
export function runDaily(deck,plan){
  const base=dailyOrder(plan.items), ph=plan.ph;
  // предложения - равномерно между карточками
  if(ph) ph.cards.forEach((c,j)=>base.splice(Math.round((j+1)*(base.length+1)/(ph.cards.length+1)),0,{c,ph:true}));
  const N=base.length, phN=ph?ph.cards.length:0, avail=(c,rec)=>(rec?RECALL_TYPES:DAILY_TYPES).filter(t=>QT[t].need(c)&&(rec||enoughOpts(deck,t)));
  const usedT=new Map(), updated=new Set(), leeches=new Set(), beta=!!plan.beta;
  let bi=0, rets=0, seen=0, prevT=null, lastC=null, right=0, retN=0, retOk=0, phRight=0; const pending=[];
  const pickType=(c,not,rec)=>{ const a=avail(c,rec), u=usedT.get(c)||new Set();
    const ok=a.filter(t=>t!==prevT&&!u.has(t)&&t!==not), ok2=a.filter(t=>t!==prevT&&t!==not);
    const pool=ok.length?ok:ok2.length?ok2:a; return pool[Math.floor(Math.random()*pool.length)]; };
  const ask=(c,meta)=>{
    if(c.unit){ const q=phAsk(c,ph,meta.not); q.dm=meta; prevT=q.type; lastC=c; return q; }
    const t=pickType(c,meta.not,!!meta.recall); prevT=t; lastC=c; (usedT.get(c)||usedT.set(c,new Set()).get(c)).add(t);
    const q=makeQ(t,c,deck); q.dm=meta;
    if(beta&&isLeech(deck,c)){ leeches.add(c); q.badge=LEECH_BADGE; }
    return q; };
  runQuiz(deck,{rich:beta,
    counter:()=>`${Math.min(bi,N)}/${N}${rets?` +${plural(rets,"повтор","повтора","повторов")}`:""}`,
    counterShort:()=>rets?`${Math.min(bi,N)}/${N} +${rets}`:"",
    progress:()=>Math.min(1,bi/N),
    onAnswer:(q,ok)=>{ const c=q.card;
      if(c.unit){ if(!q.dm.ret&&ok){ right++; phRight++; } return; }   // прогресс предложения - в своей «колоде» (q.deck)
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
      deck.flushAll(); if(ph) ph.deck.flushAll();
      const acc=N?Math.round(right/N*100):0, d=dayStr(today()), run={mode:settings.beta?"beta":"normal",n:N,acc,retN,retOk,t:Date.now()};
      if(res.log.length>=N){ (stats.daily[d]||(stats.daily[d]={runs:[]})).runs.push(run); store.saveDaily(d,run); }   // засчитываем только законченный тест
      dailyResult(deck,res,{N,acc,right,beta,leeches:[...leeches],ph:ph&&{n:phN,right:phRight,env:ph.env},
        tomorrow:beta?deck.cards.filter(c=>{ const x=fsOf(deck,c); return x&&fsDay(x.due)<=today()+1; }).length:null});
    }});
}
export function dailyResult(deck,res,{N,acc,right,beta,leeches=[],tomorrow,ph}){
  const wrongCards=[...new Map(res.wrong.map(w=>[w.card,w])).values()];
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p>
    <div class="panel center" style="padding:26px 20px"><div class="muted">Ежедневный тест${settings.beta?` <span class="badge">бета</span>`:""}</div>
    <div class="score" style="color:${acc>=80?"var(--ok)":acc>=50?"var(--accent)":"var(--bad)"}">${acc}%</div>
    <p>Правильно с первого раза ${right} из ${N}</p>${ph?`<p class="small" id="phres">Предложения: ${ph.right} из ${ph.n}</p>`:""}
    <p class="muted small">Серия: ${plural(dailyStreak(),"день","дня","дней")} подряд</p>
    ${tomorrow!=null?`<p>Завтра ждёт: <b>${plural(tomorrow,"карточка","карточки","карточек")}</b></p>`:""}
    <div class="row" style="justify-content:center;margin-top:12px">${wrongCards.length?`<button class="btn primary" id="rw">Повторить ошибки (${wrongCards.length})</button>`:""}${beta&&leeches.length?`<button class="btn" id="lch">Разобрать трудные (${leeches.length})</button>`:""}<a class="btn ghost" href="#/">На главную</a></div></div>
    ${wrongTable(wrongCards)}`;
  const rw=$("#rw"); if(rw) rw.onclick=()=>{ const cs=wrongCards.map(w=>w.card), again=()=>runList(deck,cs.map(c=>()=>{ const a=DAILY_TYPES.filter(t=>QT[t].need(c)&&enoughOpts(deck,t)); if(c.unit) return phAsk(c,ph); return makeQ(a[Math.floor(Math.random()*a.length)],c,deck); }),{again,title:"Ежедневный тест - ошибки"},{rich:beta}); again(); };
  const lc=$("#lch"); if(lc) lc.onclick=()=>viewLeeches(deck,leeches);
}
