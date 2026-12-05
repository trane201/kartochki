import { labels } from "../kinds.js";
import { QT, enoughOpts, makeQ, qName, renderResult, runQuiz } from "../quiz.js";
import { SB, bindSeg, groupSettings, modeHead, needTwo, optsSeg, soundSeg } from "../ui.js";
import { $, $$, LS, app, toast } from "../util.js";

/* ---------- Бесконечный режим ---------- */
export function viewEndless(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const groups=[["test","Тест",["td","dt","tp","pt"]],["write","Ввод",["wtp","wdt","wtd"]],["listen","Аудирование",["lt","ld"]],["tones","Тоны",["tone"]]]
    .map(([k,l,ts])=>[k,l,ts.filter(t=>deck.cards.some(QT[t].need)&&enoughOpts(deck,t))]).filter(g=>g[2].length);
  if(!groups.length){ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">Для этих карточек не получается составить вопросы: нужно хотя бы 2 карточки с разными ${deck.kind==="zh"?"иероглифами":"терминами"} и ${deck.kind==="none"?"определениями":"переводами"}.</div>`; return; }
  const opt={sel:["test"],tonesReq:true,...LS.get("kartochki_endless_opts",{})};
  const EKEY="kartochki_endless_opts", save=()=>LS.set(EKEY,opt);
  // ts - выбранные виды вопросов; раньше выбирались только тренажёры целиком (sel)
  const allTs=groups.flatMap(g=>g[2]);
  if(!Array.isArray(opt.ts)) opt.ts=groups.filter(g=>(opt.sel||[]).includes(g[0])).flatMap(g=>g[2]);
  opt.ts=opt.ts.filter(t=>allTs.includes(t)); if(!opt.ts.length) opt.ts=groups[0][2].slice();
  const shortName=t=>{ const n=qName(t,deck.kind); return n.split(": ")[1]||n; };
  // настройки тренажёра под его видами вопросов (те же блоки SB, что в отдельных тренажёрах)
  const extra={write:()=>opt.ts.includes("wtp")?SB.tonesReq(opt,deck):"",tones:()=>opt.ts.includes("tone")?SB.toneSound(deck)+SB.toneColors(deck):""};
  const formHtml=()=>`<label>Виды вопросов (можно несколько)</label>
      ${groups.map(([k,l,ts])=>`<div class="etype"><div class="row" style="justify-content:space-between;gap:6px"><span class="small"><b>${l}</b></span>${ts.length>1?`<a href="#" class="small" data-mg="${k}">${ts.every(t=>opt.ts.includes(t))?"снять все":"выбрать все"}</a>`:""}</div>
        <span class="seg">${ts.map(t=>`<button type="button" data-m="${t}" class="${opt.ts.includes(t)?"on":""}">${shortName(t)}</button>`).join("")}</span>${extra[k]?extra[k]():""}</div>`).join("")}
      <h3 style="margin:0">Общие</h3>${SB.showPron(deck)}${SB.sayAsk(false)}${SB.hand(deck)}${SB.enVoice(deck)}
      ${opt.ts.some(t=>QT[t].kind==="choice")?optsSeg():""}${soundSeg()}`;
  const bindForm=(root,redraw)=>{
    const saveTs=ts=>{ opt.ts=allTs.filter(t=>ts.includes(t)); save(); redraw(); };
    $$("[data-m]",root).forEach(b=>b.onclick=()=>{ const k=b.dataset.m; if(opt.ts.includes(k)){ if(opt.ts.length>1) saveTs(opt.ts.filter(x=>x!==k)); else toast("Нужен хотя бы один вид вопросов"); } else saveTs([...opt.ts,k]); });
    $$("[data-mg]",root).forEach(a=>a.onclick=e=>{ e.preventDefault(); const g=groups.find(x=>x[0]===a.dataset.mg)[2];
      if(g.every(t=>opt.ts.includes(t))){ const rest=opt.ts.filter(t=>!g.includes(t)); if(rest.length) saveTs(rest); else toast("Нужен хотя бы один вид вопросов"); } else saveTs([...opt.ts,...g]); });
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
    let pending=[], recent=[], seen=0;
    runQuiz(deck,{endless:true,tonesReq:()=>opt.tonesReq!==false,showType:()=>opt.ts.length>1,
      settings:(root,redraw)=>{ root.innerHTML=formHtml(); bindForm(root,redraw); },
      next:(i,log)=>{
        const types=opt.ts.slice(), cards=deck.cards.filter(c=>types.some(t=>QT[t].need(c)));
        if(log.length>seen){ const last=log[log.length-1]; seen=log.length; if(!last.ok) pending.push({c:last.q.card,at:i+2+Math.floor(Math.random()*3)}); }
        let c=null; const d=pending.findIndex(p=>p.at<=i);
        if(d>=0) c=pending.splice(d,1)[0].c;
        else { const pool=cards.filter(x=>!recent.includes(x)); c=(pool.length?pool:cards)[Math.floor(Math.random()*(pool.length||cards.length))]; }
        recent.push(c); if(recent.length>Math.min(4,cards.length-1)) recent.shift();
        const ts=types.filter(t=>QT[t].need(c));
        return makeQ(ts[Math.floor(Math.random()*ts.length)],c,deck);
      },
      onFinish:res=>renderResult(deck,res,{title:"Бесконечный режим - итог",again:start,setup,redo:null})});
  };
  setup();
}

