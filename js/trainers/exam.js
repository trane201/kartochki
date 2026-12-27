import { beta, fsOrder } from "../beta.js";
import { QT, enoughOpts, makeQ, qName, runList, wrongTable } from "../quiz.js";
import { matchGame, uniqPairs } from "../trainers/match.js";
import { isZhCard } from "../hanzi.js";
import { HZ_OFF_NOTE, SB, backLabel, bindSeg, groupSettings, modeHead, needTwo, noTypes, optsSeg, resultIn, seg } from "../ui.js";
import { $, LS, app, shuffle } from "../util.js";

/* ---------- Экзамен ---------- */
export function viewExam(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const opt={n:"20",match:true,...LS.get("kartochki_exam_opts",{})};
  // двух ответов на один вопрос в экзамене нет (решение владельца)
  // виды вопросов пересчитываются при каждом показе: «ввод иероглифа» зависит от настройки ввода иероглифов
  let types=[], maxN=0;
  const calc=()=>{ types=Object.keys(QT).filter(t=>QT[t].kind!=="recall"&&!QT[t].num&&!QT[t].two&&deck.cards.some(QT[t].need)&&enoughOpts(deck,t));
    maxN=types.reduce((a,t)=>a+deck.cards.filter(QT[t].need).length,0); };
  const uniq=uniqPairs(deck.cards);
  const setup=()=>{
    calc(); if(!types.length) return noTypes(deck,"Экзамен");
    if(opt.n!=="all"&&+opt.n>=maxN) opt.n="all";
    app.innerHTML=modeHead(deck,"Экзамен")+`<div class="panel">
      <p class="muted small" style="margin-top:0">Вопросы всех тренажёров вперемешку. Подсказок и проверки по ходу нет - оценка и разбор ошибок в конце.</p>
      <div class="row" style="gap:6px">${types.map(t=>`<span class="badge">${qName(t,deck.kind)}</span>`).join("")}</div>
      ${deck.cards.some(isZhCard)&&!deck.cards.some(QT.wdt.need)?HZ_OFF_NOTE:""}
      <label>Количество вопросов</label>${seg(opt,"n",[...["10","20","30","50"].filter(v=>+v<maxN).map(v=>[v,v]),["all","Все ("+maxN+")"]])}
      ${optsSeg()}
      ${SB.hand(deck)}${SB.enVoice(deck)}${SB.hzInput(deck)}
      ${uniq.length>=2?`<label>Раунд «Подбор» в конце</label>${seg(opt,"match",[[true,"Включить"],[false,"Без него"]])}`:""}
      <div style="margin-top:20px"><button class="btn primary" id="go">Начать экзамен</button></div></div>`;
    groupSettings($(".panel",app));
    bindSeg(opt,()=>{ LS.set("kartochki_exam_opts",opt); setup(); });
    $("#go").onclick=start;
  };
  const start=()=>{
    calc(); const n=opt.n==="all"?maxN:+opt.n, used=new Map(), plan=[];
    // научный режим: из подходящих карточек берётся самая приоритетная по FSRS (возвратов и подсказок в экзамене нет)
    const rank=beta(deck)?new Map(fsOrder(deck,deck.cards,true).map((c,k)=>[c,k])):null;
    let tq=shuffle(types);
    for(let k=0;k<n;k++){
      if(!tq.length) tq=shuffle(types);
      const t=tq.shift(), cand=deck.cards.filter(c=>QT[t].need(c)&&!used.has(c.sid+c.id+t));
      if(!cand.length){ if(plan.length+tq.length>=maxN) break; k--; continue; }
      const minUse=Math.min(...cand.map(c=>used.get(c.sid+c.id)||0)), least=cand.filter(c=>(used.get(c.sid+c.id)||0)===minUse),
        pick=rank?least.reduce((a,b)=>rank.get(b)<rank.get(a)?b:a):shuffle(least)[0];
      used.set(pick.sid+pick.id+t,1); used.set(pick.sid+pick.id,(used.get(pick.sid+pick.id)||0)+1); plan.push([t,pick]);
      if(plan.length>=maxN) break;
    }
    if(rank) plan.splice(0,plan.length,...shuffle(plan));   // по приоритету выбраны карточки, порядок вопросов - вперемешку
    runList(deck,plan.map(([t,c])=>()=>makeQ(t,c,deck,{exam:true})),{},{exam:true,tonesReq:true,showType:true,
      onFinish:res=>{ if(opt.match&&uniq.length>=2){
        app.innerHTML=modeHead(deck,"Экзамен")+`<div class="panel center" style="padding:26px 20px"><p>Вопросы закончились. Последний раунд - <b>«Подбор»</b>: соедините пары. Каждая ошибка снижает оценку.</p><button class="btn primary" id="mg">Начать подбор</button></div>`;
        $("#mg").onclick=()=>matchGame(deck,{exam:true,onDone:m=>examResult(res,m)});
      } else examResult(res,null); }});
  };
  const examResult=(res,m)=>{
    const mp=m?Math.max(0,m.pairs-m.miss):0, total=res.total+(m?m.pairs:0), score=res.right+mp, pct=total?Math.round(score/total*100):0;
    const grade=pct>=90?["Отлично","var(--ok)"]:pct>=75?["Хорошо","var(--ok)"]:pct>=50?["Удовлетворительно","var(--accent)"]:["Неудовлетворительно","var(--bad)"];
    const by={}; res.log.forEach(e=>{ const b=by[e.q.type]=by[e.q.type]||[0,0]; b[1]++; if(e.ok) b[0]++; });
    app.innerHTML=modeHead(deck,"Итог экзамена")+`<div class="panel center" style="padding:24px 20px"><div class="score" style="color:${grade[1]}">${pct}%</div>
      <p style="font-size:20px;margin:0 0 6px"><b>${grade[0]}</b></p><p class="muted">Набрано ${score} из ${total}</p>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="ag">Пройти ещё раз</button><button class="btn" id="stp">Настройки</button><a class="btn ghost" href="${deck.back}">${backLabel(deck)}</a></div></div>
      <h2>По тренажёрам</h2><div class="panel" style="padding:4px 8px"><table>${Object.entries(by).map(([t,[a,b]])=>`<tr><td>${qName(t,deck.kind)}</td><td>${a} из ${b}</td></tr>`).join("")}
      ${m?`<tr><td>Подбор</td><td>${m.pairs} пар, ошибок ${m.miss} · ${(m.time/1000).toFixed(1).replace(".",",")} с → ${mp} из ${m.pairs}</td></tr>`:""}</table></div>
      ${wrongTable(res.wrong,`<p class="muted">Ошибок в вопросах нет.</p>`)}`;
    resultIn();
    $("#ag").onclick=start; $("#stp").onclick=setup;
  };
  setup();
}
