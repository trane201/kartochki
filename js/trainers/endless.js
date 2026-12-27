import { BETA_RETURNS, BETA_RET_MAX, BETA_RET_MIN, LEECH_BADGE, beta, familiar, fsOrder, isLeech } from "../beta.js";
import { fsOf, isDue } from "../deck.js";
import { isZhCard } from "../hanzi.js";
import { QT, RECALL_TYPES, enoughOpts, hasP, makeQ, qName, renderResult, runQuiz } from "../quiz.js";
import { HZ_OFF_NOTE, SB, bindSeg, groupSettings, modeHead, needTwo, optsSeg, soundSeg } from "../ui.js";
import { $, $$, LS, app, onAttr, shuffle, toast } from "../util.js";

/* ---------- Бесконечный режим ---------- */
// Выбор следующей карточки. Одна и та же карточка - не чаще раза за ENDLESS_GAP вопросов (в маленьком наборе - сколько позволяет
// число карточек); исключение - возврат ошибки через 3-5 вопросов. Научный режим: «слабые + свежие» - ENDLESS_WEAK_SHARE вопросов
// по карточкам к повторению и с ошибками (случайно среди ENDLESS_TOP первых по приоритету FSRS), остальные - карточки, которых
// ещё не было в занятии (сначала новые и давно не виденные). Обычный режим - перемешанный круг: каждая по разу, потом новый круг.
const HZ_IN=["wdt","w2dt"];   // нужен ввод иероглифов: без него видны, но неактивны
export const ENDLESS_GAP=8, ENDLESS_WEAK_SHARE=.6, ENDLESS_TOP=5;
export function viewEndless(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const groups=[["test","Тест",["td","dt","tp","pt"]],["write","Ввод",["wtp","wdt","wtd","w2td","w2dt"]],["listen","Аудирование",["lt","ld"]],["tones","Тоны",["tone"]]]
    .map(([k,l,ts])=>[k,l,ts.filter(t=>(deck.cards.some(QT[t].need)||HZ_IN.includes(t)&&deck.cards.some(c=>isZhCard(c)&&(t==="wdt"||hasP(c))))&&enoughOpts(deck,t))]).filter(g=>g[2].length);
  // вид вопроса доступен, если подходит хоть одной карточке («ввод иероглифа» - при включённом вводе иероглифов); недоступный виден, но неактивен
  const okT=t=>deck.cards.some(QT[t].need), active=()=>{ const a=opt.ts.filter(okT); return a.length?a:groups.flatMap(g=>g[2]).filter(okT).slice(0,1); };
  if(!groups.length){ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">Для этих карточек не получается составить вопросы: нужно хотя бы 2 карточки с разными ${deck.kind==="zh"?"иероглифами":"терминами"} и ${deck.kind==="none"?"определениями":"переводами"}.</div>`; return; }
  const opt={sel:["test"],tonesReq:true,...LS.get("kartochki_endless_opts",{})};
  const EKEY="kartochki_endless_opts", save=()=>LS.set(EKEY,opt);
  // ts - выбранные виды вопросов; раньше выбирались только тренажёры целиком (sel)
  const allTs=groups.flatMap(g=>g[2]);
  if(!Array.isArray(opt.ts)) opt.ts=groups.filter(g=>(opt.sel||[]).includes(g[0])).flatMap(g=>g[2]).filter(t=>!QT[t].two);   // два ответа включают сами
  opt.ts=opt.ts.filter(t=>allTs.includes(t)); if(!opt.ts.filter(okT).length) opt.ts=[...opt.ts,...groups[0][2].filter(t=>okT(t)&&!QT[t].two)];
  const shortName=t=>{ const n=qName(t,deck.kind); return n.split(": ")[1]||n; };
  // настройки тренажёра под его видами вопросов (те же блоки SB, что в отдельных тренажёрах)
  const extra={write:()=>(allTs.includes("wdt")?(HZ_IN.some(t=>allTs.includes(t)&&!okT(t))?HZ_OFF_NOTE:"")+SB.hzInput(deck,false):"")+(active().some(t=>["wtp","w2td","w2dt"].includes(t))?SB.tonesReq(opt,deck):""),tones:()=>opt.ts.includes("tone")?SB.toneSound(deck)+SB.toneColors(deck):""};
  const formHtml=()=>`<label>Виды вопросов (можно несколько)</label>
      ${groups.map(([k,l,ts])=>`<div class="etype"><div class="row" style="justify-content:space-between;gap:6px"><span class="small"><b>${l}</b></span>${ts.length>1?`<a href="#" class="small" data-mg="${k}">${ts.filter(okT).every(t=>active().includes(t))?"снять все":"выбрать все"}</a>`:""}</div>
        <span class="seg">${ts.map(t=>`<button type="button" data-m="${t}" ${onAttr(active().includes(t))}${okT(t)?"":" disabled"}>${shortName(t)}</button>`).join("")}</span>${extra[k]?extra[k]():""}</div>`).join("")}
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
    let pending=[], seen=0, round=[], lastC=null; const B=beta(deck), leeches=new Set(), lastAt=new Map(), missed=new Set();
    const pickTop=list=>list[Math.floor(Math.random()*Math.min(ENDLESS_TOP,list.length))];
    runQuiz(deck,{endless:true,rich:B,tonesReq:()=>opt.tonesReq!==false,showType:()=>active().length>1,
      settings:(root,redraw)=>{ root.innerHTML=formHtml(); bindForm(root,redraw); },
      next:(i,log)=>{
        const types=active(), cards=deck.cards.filter(c=>types.some(t=>QT[t].need(c)));
        // научный режим: ошибка возвращается через 3-5 вопросов, не больше 3 раз подряд; иначе - через 2-4, пока не ответите верно
        if(log.length>seen){ const last=log[log.length-1]; seen=log.length; const rn=(last.q.retN||0)+1;
          if(last.ok) missed.delete(last.q.card); else missed.add(last.q.card);
          if(!last.ok&&(!B||rn<=BETA_RETURNS)) pending.push({c:last.q.card,retN:rn,type:last.q.parts&&last.q.type,at:B?i+BETA_RET_MIN+Math.floor(Math.random()*(BETA_RET_MAX-BETA_RET_MIN+1)):i+2+Math.floor(Math.random()*3)}); }
        let c=null, retN=0, back=null; const d=pending.findIndex(p=>p.at<=i&&p.c!==lastC);
        if(d>=0){ const p=pending.splice(d,1)[0]; c=p.c; retN=p.retN; back=p.type; }
        else {
          const gap=Math.min(ENDLESS_GAP,cards.length-1), free=x=>!pending.some(p=>p.c===x)&&x!==lastC&&(!lastAt.has(x)||i-lastAt.get(x)>=gap);
          let ok=cards.filter(free);
          if(!ok.length) ok=cards.filter(x=>x!==lastC).sort((a,b)=>(lastAt.get(a)??-1)-(lastAt.get(b)??-1)).slice(0,1);   // все заняты возвратами - самая давняя
          if(!ok.length) ok=cards;
          if(B){
            // состояние FSRS в колоде обновляется сразу при ответе - верно отвеченная карточка уже опустилась в приоритете
            const weak=fsOrder(deck,ok.filter(x=>missed.has(x)||isDue(deck,x)),true);
            const fresh=shuffle(ok.filter(x=>!lastAt.has(x))).map(x=>{ const f=fsOf(deck,x); return [x,f?f.last||1:0]; }).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);   // без состояния, затем давно не виденные
            c=weak.length&&(Math.random()<ENDLESS_WEAK_SHARE||!fresh.length)?pickTop(weak):fresh.length?pickTop(fresh):pickTop(fsOrder(deck,ok,true));
          } else {
            if(!round.some(free)) round=[...round,...shuffle(cards.filter(x=>!round.includes(x)))];   // круг кончился - новый перемешанный
            c=round.find(free)||ok[Math.floor(Math.random()*ok.length)];
          }
          round=round.filter(x=>x!==c);
        }
        lastAt.set(c,i); lastC=c;
        const fit=types.filter(t=>QT[t].need(c)), ts=fit.includes(back)?[back]:fit;   // ошибка в двух ответах возвращается в том же виде
        const rec=B&&!retN&&familiar(deck,c)&&Math.random()<.5?RECALL_TYPES.filter(t=>QT[t].need(c)):[];
        const q=rec.length?makeQ(rec[Math.floor(Math.random()*rec.length)],c,deck):makeQ(ts[Math.floor(Math.random()*ts.length)],c,deck);
        q.retN=retN; if(B&&isLeech(deck,c)){ leeches.add(c); q.badge=LEECH_BADGE; }
        return q;
      },
      onFinish:res=>{ renderResult(deck,res,{title:"Бесконечный режим - итог",again:start,setup,redo:null,leeches:[...leeches]}); }});
  };
  setup();
}

