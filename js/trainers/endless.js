import { BETA_RETURNS, BETA_RET_MAX, BETA_RET_MIN, LEECH_BADGE, beta, familiar, fsOrder, isLeech } from "../beta.js";
import { isZhCard } from "../hanzi.js";
import { labels } from "../kinds.js";
import { QT, RECALL_TYPES, enoughOpts, makeQ, qName, renderResult, runQuiz } from "../quiz.js";
import { HZ_OFF_NOTE, SB, bindSeg, groupSettings, modeHead, needTwo, optsSeg, soundSeg } from "../ui.js";
import { $, $$, LS, app, toast } from "../util.js";

/* ---------- Бесконечный режим ---------- */
export function viewEndless(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const groups=[["test","Тест",["td","dt","tp","pt"]],["write","Ввод",["wtp","wdt","wtd"]],["listen","Аудирование",["lt","ld"]],["tones","Тоны",["tone"]]]
    .map(([k,l,ts])=>[k,l,ts.filter(t=>(deck.cards.some(QT[t].need)||t==="wdt"&&deck.cards.some(isZhCard))&&enoughOpts(deck,t))]).filter(g=>g[2].length);
  // вид вопроса доступен, если подходит хоть одной карточке («ввод иероглифа» - при включённом вводе иероглифов); недоступный виден, но неактивен
  const okT=t=>deck.cards.some(QT[t].need), active=()=>{ const a=opt.ts.filter(okT); return a.length?a:groups.flatMap(g=>g[2]).filter(okT).slice(0,1); };
  if(!groups.length){ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">Для этих карточек не получается составить вопросы: нужно хотя бы 2 карточки с разными ${deck.kind==="zh"?"иероглифами":"терминами"} и ${deck.kind==="none"?"определениями":"переводами"}.</div>`; return; }
  const opt={sel:["test"],tonesReq:true,...LS.get("kartochki_endless_opts",{})};
  const EKEY="kartochki_endless_opts", save=()=>LS.set(EKEY,opt);
  // ts - выбранные виды вопросов; раньше выбирались только тренажёры целиком (sel)
  const allTs=groups.flatMap(g=>g[2]);
  if(!Array.isArray(opt.ts)) opt.ts=groups.filter(g=>(opt.sel||[]).includes(g[0])).flatMap(g=>g[2]);
  opt.ts=opt.ts.filter(t=>allTs.includes(t)); if(!opt.ts.filter(okT).length) opt.ts=[...opt.ts,...groups[0][2].filter(okT)];
  const shortName=t=>{ const n=qName(t,deck.kind); return n.split(": ")[1]||n; };
  // настройки тренажёра под его видами вопросов (те же блоки SB, что в отдельных тренажёрах)
  const extra={write:()=>(groups.some(g=>g[2].includes("wdt"))?(okT("wdt")?"":HZ_OFF_NOTE)+SB.hzInput(deck,false):"")+(active().includes("wtp")?SB.tonesReq(opt,deck):""),tones:()=>opt.ts.includes("tone")?SB.toneSound(deck)+SB.toneColors(deck):""};
  const formHtml=()=>`<label>Виды вопросов (можно несколько)</label>
      ${groups.map(([k,l,ts])=>`<div class="etype"><div class="row" style="justify-content:space-between;gap:6px"><span class="small"><b>${l}</b></span>${ts.length>1?`<a href="#" class="small" data-mg="${k}">${ts.filter(okT).every(t=>active().includes(t))?"снять все":"выбрать все"}</a>`:""}</div>
        <span class="seg">${ts.map(t=>`<button type="button" data-m="${t}" class="${active().includes(t)?"on":""}"${okT(t)?"":" disabled"}>${shortName(t)}</button>`).join("")}</span>${extra[k]?extra[k]():""}</div>`).join("")}
      <h3 style="margin:0">Общие</h3>${SB.showPron(deck)}${SB.sayAsk(false)}${SB.hand(deck)}${SB.enVoice(deck)}
      ${active().some(t=>QT[t].kind==="choice")?optsSeg():""}${soundSeg()}`;
  const bindForm=(root,redraw)=>{
    const saveTs=ts=>{ opt.ts=allTs.filter(t=>ts.includes(t)); save(); redraw(); };
    const A=()=>active();
    $$("[data-m]",root).forEach(b=>b.onclick=()=>{ const k=b.dataset.m; if(!okT(k)) return; if(A().includes(k)){ if(A().length>1) saveTs(A().filter(x=>x!==k)); else toast("Нужен хотя бы один вид вопросов"); } else saveTs([...A(),k]); });
    $$("[data-mg]",root).forEach(a=>a.onclick=e=>{ e.preventDefault(); const g=groups.find(x=>x[0]===a.dataset.mg)[2].filter(okT);
      if(g.every(t=>A().includes(t))){ const rest=A().filter(t=>!g.includes(t)); if(rest.length) saveTs(rest); else toast("Нужен хотя бы один вид вопросов"); } else saveTs([...A(),...g]); });
    bindSeg(opt,()=>{ save(); redraw(); },root);
  };
  const setup=()=>{
    app.innerHTML=modeHead(deck,"Бесконечный режим")+`<div class="panel">
      <p class="muted small" style="margin-top:0">Вопросы выбранных тренажёров идут по кругу без конца, пока вы не нажмёте «Стоп». Карточки, на которых вы ошиблись, возвращаются через несколько вопросов.</p>
      <div id="eform">${formHtml()}</div>
      <div style="margin-top:20px"><button class="btn primary" id="go">Начать</button></div></div>`;
    const root=$("#eform"), redraw=()=>{ root.innerHTML=formHtml(); bindForm(root,redraw); groupSettings(root); };
    bindForm(root,redraw); groupSettings(root);
    $("#go").onclick=start;
  };
  const start=()=>{
    let pending=[], recent=[], seen=0; const B=beta(), leeches=new Set();
    runQuiz(deck,{endless:true,rich:B,tonesReq:()=>opt.tonesReq!==false,showType:()=>active().length>1,
      settings:(root,redraw)=>{ root.innerHTML=formHtml(); bindForm(root,redraw); },
      next:(i,log)=>{
        const types=active(), cards=deck.cards.filter(c=>types.some(t=>QT[t].need(c)));
        // научный режим: ошибка возвращается через 3-5 вопросов, не больше 3 раз подряд; иначе - через 2-4, пока не ответите верно
        if(log.length>seen){ const last=log[log.length-1]; seen=log.length; const rn=(last.q.retN||0)+1;
          if(!last.ok&&(!B||rn<=BETA_RETURNS)) pending.push({c:last.q.card,retN:rn,at:B?i+BETA_RET_MIN+Math.floor(Math.random()*(BETA_RET_MAX-BETA_RET_MIN+1)):i+2+Math.floor(Math.random()*3)}); }
        let c=null, retN=0; const d=pending.findIndex(p=>p.at<=i&&p.c!==recent[recent.length-1]);
        if(d>=0){ const p=pending.splice(d,1)[0]; c=p.c; retN=p.retN; }
        else { const pool=cards.filter(x=>!recent.includes(x)&&!pending.some(p=>p.c===x)), from=pool.length?pool:cards;
          // научный режим: следующая карточка - самая приоритетная по FSRS (срок подошёл, трудные, скоро срок, новые)
          c=B?fsOrder(deck,from,true)[0]:from[Math.floor(Math.random()*from.length)]; }
        recent.push(c); if(recent.length>Math.min(4,cards.length-1)) recent.shift();
        const ts=types.filter(t=>QT[t].need(c)), rec=B&&!retN&&familiar(deck,c)&&Math.random()<.5?RECALL_TYPES.filter(t=>QT[t].need(c)):[];
        const q=rec.length?makeQ(rec[Math.floor(Math.random()*rec.length)],c,deck):makeQ(ts[Math.floor(Math.random()*ts.length)],c,deck);
        q.retN=retN; if(B&&isLeech(deck,c)){ leeches.add(c); q.badge=LEECH_BADGE; }
        return q;
      },
      onFinish:res=>{ deck.flushAll&&deck.flushAll(); renderResult(deck,res,{title:"Бесконечный режим - итог",again:start,setup,redo:null,leeches:[...leeches]}); }});
  };
  setup();
}

