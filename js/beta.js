import { betaOn, fsOf, leech } from "./deck.js";
import { HANZI, decompHtml, hz, loadHanzi } from "./hanzi.js";
import { pHtml } from "./pinyin.js";
import { FSRS_FAMILIAR_S, FSRS_LEECH, fsDay, fsRetr, passedToday } from "./srs.js";
import { spkBtn } from "./tts.js";
import { backLabel, noteHtml } from "./ui.js";
import { $, app, esc, plural, shuffle, today } from "./util.js";

/* ---------- Научный режим во всех тренажёрах (settings.beta) ----------
   Пока режим выключен, ничего отсюда не действует - тренажёры работают как раньше.
   Включён: карточки идут по приоритету FSRS (fsOrder), ошибка возвращается через 3-5 вопросов до верного ответа (не больше 3 раз,
   runBetaQuiz), после ошибки - разбор с озвучкой (cfg.rich), похожие неправильные варианты (deck.similar), «трудные» карточки
   помечаются и в конце предлагается «Разобрать трудные». Ответы учитывает deck.answer (answers.js).
   Колода с noBeta («Числа») в научном режиме не участвует: beta(deck) - false. У колоды без fsrsState расписания нет (fsOf - null):
   все карточки «новые», не трудные и не знакомые - функции ниже не падают. */
export const BETA_RET_MIN=3, BETA_RET_MAX=5, BETA_RETURNS=3;   // ошибка возвращается через 3-5 вопросов, не больше 3 раз
export const FSRS_SOON_DAYS=3;     // «скоро срок» - в ближайшие 3 дня
export const FSRS_HARD_DIFF=7;     // «трудная» для порядка: сложность FSRS от 7 из 10 или «пиявка»
export const beta=deck=>betaOn(deck);   // научный режим для этой колоды

/* Группы приоритета: 0 - срок подошёл (меньше вероятность вспомнить - раньше), 1 - трудные, 2 - срок в ближайшие дни,
   3 - новые, 4 - остальные (раньше срок - раньше), 5 - сегодня уже ответили верно (повтор за день ничего не меняет). shuffle - перемешать внутри одинакового приоритета, иначе - исходный порядок. */
export function fsPrio(deck,c,t=today()){
  const x=fsOf(deck,c);
  if(!x) return [3,0];
  const d=fsDay(x.due), r=()=>Math.round(fsRetr(x)*20);   // вероятность вспомнить - ступенями по 5%; считаем, только где нужна
  if(d<=t) return [0,r()];
  if(passedToday(x,t)) return [5,d];
  if(leech(x)||x.diff>=FSRS_HARD_DIFF) return [1,r()];
  if(d<=t+FSRS_SOON_DAYS) return [2,d];
  return [4,d];
}
export function fsOrder(deck,cards,shuf){
  const t=today(), idx=new Map(cards.map((c,k)=>[c,k])), rnd=new Map(cards.map(c=>[c,Math.random()]));
  const key=new Map(cards.map(c=>[c,fsPrio(deck,c,t)]));
  return cards.slice().sort((a,b)=>{ const x=key.get(a), y=key.get(b); return x[0]-y[0]||x[1]-y[1]||(shuf?rnd.get(a)-rnd.get(b):idx.get(a)-idx.get(b)); });
}
export const isLeech=(deck,c)=>leech(fsOf(deck,c));
export const LEECH_BADGE=`<span class="badge warn leech" title="Карточку часто забывают">⚠ трудная карточка</span>`;
// знакомая карточка (повторение, стабильность от 3 дней) - её часть времени спрашиваем в режиме «вспомни сам»
export const familiar=(deck,c)=>{ const y=fsOf(deck,c); return !!y&&(y.state===2||y.state===3)&&y.stab>=FSRS_FAMILIAR_S; };
// подготовка колоды к занятию в научном режиме: похожие варианты (для китайского нужен разбор иероглифов hanzi.json)
export async function betaDeck(deck){ deck.similar=beta(deck); if(deck.similar&&!HANZI&&deck.hasZh) await loadHanzi(); return deck; }

/* Занятие с возвратом ошибок (тест, ввод, аудирование, тоны в научном режиме): cards - карточки по порядку, ask(c, meta) - вопрос.
   meta.type - вид вопроса, в котором ошиблись (только у двух ответов: они возвращаются в том же виде); types - то же для «Только ошибки».
   Счёт - по первым ответам; в итоге - «Ошибки», «Разобрать трудные». */
export async function runBetaQuiz(deck,cards,ask,o,types=new Map()){
  const { runQuiz, renderResult } = await import("./quiz.js");
  const N=cards.length, pending=[], leeches=new Set(), first=new Map();
  let bi=0, rets=0, seen=0, lastC=null;
  const mk=(c,meta)=>{ const q=ask(c,meta); q.dm=meta; lastC=c; if(isLeech(deck,c)){ leeches.add(c); q.badge=LEECH_BADGE; } return q; };
  runQuiz(deck,{rich:true,tonesReq:o.tonesReq,settings:o.settings,showType:o.showType,
    counter:()=>`${Math.min(bi,N)} / ${N}${rets?` +${plural(rets,"повтор","повтора","повторов")}`:""}`,
    counterShort:()=>rets?`${Math.min(bi,N)} / ${N} +${rets}`:"",
    progress:()=>Math.min(1,bi/N),
    onAnswer:(q,ok,e)=>{ if(!q.dm.ret) first.set(q.card,e); if(o.onAnswer) o.onAnswer(q,ok,e); },
    next:(i,log)=>{
      if(log.length>seen){ const e=log[log.length-1]; seen=log.length;
        if(!e.ok&&(e.q.dm.retN||0)<BETA_RETURNS) pending.push({c:e.q.card,at:i+BETA_RET_MIN+Math.floor(Math.random()*(BETA_RET_MAX-BETA_RET_MIN+1)),retN:(e.q.dm.retN||0)+1,type:e.q.parts&&e.q.type}); }
      const retQ=x=>{ pending.splice(pending.indexOf(x),1); rets++; return mk(x.c,{ret:true,retN:x.retN,type:x.type}); };
      const due=pending.find(x=>x.at<=i&&x.c!==lastC); if(due) return retQ(due);
      if(bi<N){ const c=cards[bi++]; return mk(c,{type:types.get(c)}); }
      const any=pending.find(x=>x.c!==lastC)||pending[0]; if(any) return retQ(any);
      return null;
    },
    onFinish:res=>{
      const right=[...first.values()].filter(e=>e.ok).length, wrongCards=new Set(cards.filter(c=>first.has(c)&&!first.get(c).ok));   // «засчитать» меняет e.ok
      const wrong=[...new Map(res.wrong.filter(w=>wrongCards.has(w.card)).map(w=>[w.card,w])).values()];
      renderResult(deck,{right,total:first.size,wrong,log:res.log},{...o.act,leeches:[...leeches],
        redo:wrong.length?()=>runBetaQuiz(deck,wrong.map(w=>w.card),ask,o,new Map(wrong.filter(w=>w.q.parts).map(w=>[w.card,w.type]))):null});
    }});
}

// кнопка «Разобрать трудные» в итоге тренажёра
export const leechBtn=list=>list&&list.length?`<button class="btn" id="lch">Разобрать трудные (${list.length})</button>`:"";
export function wireLeech(deck,list){ const b=$("#lch"); if(b) b.onclick=()=>viewLeeches(deck,list); }

// «Разобрать трудные»: разбор иероглифа, тоны, озвучка, затем «вспомни сам»
export function viewLeeches(deck,list){
  const back=deck.back||"#/";
  app.innerHTML=`<p class="small"><a href="${back}">← ${esc(deck.title||"Назад")}</a></p><h1>Трудные карточки <span class="badge">бета</span></h1>
    <p class="muted small">Эти карточки вы забывали ${FSRS_LEECH} раз и больше. ${list.some(c=>c.kind==="zh")?"Рассмотрите состав иероглифа, тоны и послушайте слово":"Посмотрите на них ещё раз"+(list.some(c=>c.lang!=="off")?" и послушайте":"")}, затем проверьте себя.</p>
    ${list.map(c=>`<div class="panel" style="margin-bottom:10px;position:relative">${spkBtn(c)}<div class="big">${hz(c.t,c.kind)}</div>${c.p?`<div class="pron" style="font-size:20px">${pHtml(c)}</div>`:""}<div style="margin-top:6px">${esc(c.d)}</div>${noteHtml(c)}${decompHtml(c,deck,true)}</div>`).join("")}
    <div class="row"><button class="btn primary" id="rc">Вспомнить сам</button><a class="btn ghost" href="${back}">${backLabel(deck)}</a></div>`;
  $("#rc").onclick=async()=>{ const { makeQ, runList } = await import("./quiz.js");
    const again=()=>runList(deck,shuffle(list).map(c=>()=>makeQ("rct",c,deck)),{again,title:"Трудные карточки"},{rich:true}); again(); };
}
