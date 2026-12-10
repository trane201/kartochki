import { beta, runBetaQuiz } from "../beta.js";
import { PH_MIN, PH_TYPES, canListen, hintHtml, knownCtx, loadBank, makePhQ, phAvail, phCard, phDeck, phDue, phOpt, phOrder, phSetUnits, phSources, phTypesFor, savePhOpt, termDict } from "../phrases.js";
import { renderResult, runQuiz } from "../quiz.js";
import { alive } from "../router.js";
import { loadFSRS } from "../srs.js";
import { cleanup, setCleanup } from "../state.js";
import { flushStats } from "../stats.js";
import { SB, bindSeg, groupSettings, loading, seg, soundSeg, tipBtn } from "../ui.js";
import { $, $$, app, esc, plural, toast } from "../util.js";

/* ---------- Раздел «Предложения» (#/phrases) и занятие (#/phrases/go) ---------- */
const PH_N=[["10","10"],["20","20"],["30","30"]];
const mseg=(o,key,vals)=>`<span class="seg">${vals.map(([v,l])=>`<button type="button" data-pm="${key}" data-v="${v}" class="${o[key].includes(v)?"on":""}">${l}</button>`).join("")}</span>`;
// настройки: start - на странице раздела (с «Известными словами» и количеством), иначе - в шестерёнке во время занятия
function phForm(o,start,info={}){
  const srcSeg=start&&info.own?`<label>Источник (можно оба)</label>${mseg(o,"src",[["bank","Встроенный банк"],["sets","Мои наборы фраз"]])}`:"";
  const types=PH_TYPES.filter(([k])=>k!=="listen"||canListen());
  const has=k=>o.types.includes(k);
  return `${srcSeg}${start?`<label>Известные слова</label>${seg(o,"known",[["sets","Слова из моих наборов"],["learned","Только изученные"]])}
      <label>Количество заданий</label>${seg(o,"n",PH_N)}`:""}
    <label>Виды заданий (можно несколько)</label>${mseg(o,"types",types.map(([k,l])=>[k,l]))}
    ${has("build")||has("listen")?`<div class="etype"><div class="small"><b>Сборка</b></div><label>Пиньинь на плашках</label>${seg(o,"py",[[true,"Показывать"],[false,"Скрыть"]])}</div>`:""}
    ${has("tr")||has("reply")?`<div class="etype"><div class="small"><b>Перевод и ответ на реплику</b></div><label>Пиньинь в предложении</label>${seg(o,"pyAsk",[[true,"Показывать"],[false,"Скрыть"]])}</div>`:""}
    <h3 style="margin:0">Общие</h3><label>Разбор по членам предложения</label>${seg(o,"roles",[[true,"Вкл"],[false,"Выкл"]])}${SB.hand()}${soundSeg()}${info.extra||""}`;
}
function bindPhForm(o,root,redraw){
  $$("[data-pm]",root).forEach(b=>b.onclick=()=>{ const k=b.dataset.pm, v=b.dataset.v;
    if(o[k].includes(v)){ if(o[k].length>1) o[k]=o[k].filter(x=>x!==v); else return toast("Нужен хотя бы один вид"); } else o[k]=[...o[k],v];
    savePhOpt(o); redraw(); });
  bindSeg(o,()=>{ savePhOpt(o); redraw(); },root);
}
// данные раздела: банк, известные слова, доступные предложения и пары; фразы из своих наборов фраз доступны всегда
async function phData(o){
  const [bank,src]=await Promise.all([loadBank(),phSources()]);
  const ctx=knownCtx(src.sets,src.prog,o.known), av=phAvail(bank,ctx), own=phSetUnits(src.phSets,termDict(src.sets));
  const useOwn=o.src.includes("sets")&&own.sents.length>0, useBank=o.src.includes("bank")||!useOwn;
  // своя фраза совпадает с предложением банка - в занятии одна (своя)
  const ownTxt=new Set(useOwn?own.sents.map(u=>u.text):[]), bs=av.sents.filter(u=>!ownTxt.has(u.text)), bp=av.pairs.filter(p=>p.lines.every(l=>bs.includes(l)));
  return {bank,src,ctx,av,own,useBank,useOwn,sents:[...(useBank?bs:[]),...(useOwn?own.sents:[])],pairs:[...(useBank?bp:[]),...(useOwn?own.pairs:[])]};
}
const backTop=`<p class="small"><a href="#/">← Все наборы</a></p>`;
export async function viewPhrases(sub){
  loading(); const lv=alive();
  const o=phOpt();
  let d; try{ d=await phData(o); }catch(e){ if(lv()) app.innerHTML=`${backTop}<div class="err">${esc(e.message)}. Попробуйте ещё раз, когда появится интернет.</div>`; return; }
  if(!lv()) return;
  if(sub==="go") return start(d);
  if(sub){ location.replace("#/phrases"); return; }
  const deck=await phDeck(); if(!lv()) return;
  const {av}=d, n=d.sents.length, due=phDue(deck.pr), nOwn=d.own.sents.length;
  const noZh=!d.src.sets.length;
  app.innerHTML=`${backTop}<h1>Предложения${tipBtn("phrases")}</h1>
    <div class="panel">
      <p class="muted small" style="margin-top:0">Составляйте и понимайте простые фразы на китайском: сборка из плашек, перевод, сборка на слух, ответ на реплику. Предложение открывается, когда все его слова есть в ваших наборах.</p>
      <p style="margin:0"><b id="phcount">Доступно ${plural(av.sents.length,"предложение","предложения","предложений")} из ${av.total}</b>${av.pairs.length?`<span class="muted small"> · пар реплик: ${av.pairs.length}</span>`:""}${due?` <span class="badge warn">к повторению: ${due}</span>`:""}</p>
      ${nOwn?`<p class="small" style="margin:6px 0 0" id="phown">Из ваших наборов фраз: ${plural(nOwn,"фраза","фразы","фраз")}${d.useOwn?"":` <span class="muted">(выключено в «Источнике»)</span>`}</p>`:""}
      ${d.useBank&&av.sents.length<av.total&&n>=PH_MIN?hintHtml(av):""}
    </div>
    ${noZh?`<div class="panel">Нет китайских наборов. <a href="#/new">Создайте набор</a> со словами - и здесь откроются предложения из них.</div>`
    :n<PH_MIN?`<div class="panel" id="phfew"><b>Пока доступно мало предложений (${n}).</b> Нужно хотя бы ${PH_MIN}.${hintHtml(av,"Добавьте в наборы или выучите слова:")}<p class="small" style="margin:10px 0 0"><a href="#/">Перейти к наборам</a></p>
      <div id="phform" style="margin-top:12px">${`<label>Известные слова</label>${seg(o,"known",[["sets","Слова из моих наборов"],["learned","Только изученные"]])}`}</div></div>`
    :`<div class="panel"><div id="phform">${phForm(o,true,{own:nOwn})}</div><div style="margin-top:20px"><a class="btn primary" id="go" href="#/phrases/go">Начать</a></div></div>`}`;
  const f=$("#phform"); if(f){ groupSettings(f); bindPhForm(o,f,()=>viewPhrases()); }
}

/* ---------- Занятие ---------- */
async function start(d){
  const lv=alive();
  const o=phOpt(), {bank}=d;
  if(d.sents.length<PH_MIN){ location.replace("#/phrases"); return; }
  const [deck]=await Promise.all([phDeck(),loadFSRS()]); if(!lv()) return;
  const units=[...d.sents,...d.pairs];
  const env={bank,deck,pool:d.sents,pairs:d.pairs};
  let lastT=null;
  // вид задания выбирается при показе (изменения в шестерёнке действуют со следующего), не повторяя предыдущий, если можно
  const pickType=c=>{ const all=phTypesFor(c.unit,phOpt().types), ts=all.length?all:phTypesFor(c.unit,PH_TYPES.map(t=>t[0]));
    const alt=ts.length>1?ts.filter(t=>t!==lastT):ts; const t=alt[Math.floor(Math.random()*alt.length)]; lastT=t; return t; };
  const mk=c=>makePhQ(pickType(c),c,env);
  const settingsPanel=(root,redraw)=>{ const cur=phOpt(); root.innerHTML=phForm(cur,false); groupSettings(root); bindPhForm(cur,root,redraw); };
  const act={title:"Предложения",again:()=>start(d),setup:()=>{ location.hash="#/phrases"; },redoLabel:"Повторить ошибки"};
  const pool=()=>units.filter(u=>phTypesFor(u,phOpt().types).length).map(phCard);
  const cards=pool(); if(!cards.length){ app.innerHTML=`${backTop}<div class="panel">С выбранными видами заданий не получается составить ни одного. <a href="#/phrases">Изменить настройки</a></div>`; return; }
  const n=+o.n||10;
  const list=phOrder(deck,cards).slice(0,n);
  const run=l=>{
    if(beta()) return runBetaQuiz(deck,l,c=>mk(c),{settings:settingsPanel,showType:true,act:{...act,again:()=>start(d)}});
    runQuiz(deck,{total:l.length,settings:settingsPanel,showType:true,next:i=>i<l.length?mk(l[i]):null,
      onFinish:res=>{ deck.flushAll(); renderResult(deck,res,{...act,redo:res.wrong.length?()=>run([...new Map(res.wrong.map(w=>[w.card.id,w.card])).values()]):null}); }});
  };
  run(list);
  // свернули приложение или ушли со страницы - сразу дописываем прогресс
  const prev=cleanup, onHide=()=>{ deck.flushAll(); flushStats(); };
  document.addEventListener("visibilitychange",onHide); window.addEventListener("pagehide",onHide);
  setCleanup(()=>{ prev&&prev(); onHide(); document.removeEventListener("visibilitychange",onHide); window.removeEventListener("pagehide",onHide); });
}
