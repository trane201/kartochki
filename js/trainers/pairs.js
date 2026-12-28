import { loadDeck } from "../deck.js";
import { activePairs, fairPair, mySets, pairHtml, pairsOn } from "../pairs.js";
import { QT, makeQ, renderResult, runQuiz } from "../quiz.js";
import { Index, setCards, wrongFor } from "../same.js";
import { alive } from "../state.js";
import { spkBtn } from "../tts.js";
import { hz } from "../hanzi.js";
import { pHtml } from "../pinyin.js";
import { loading, soundSeg, SB, bindSeg } from "../ui.js";
import { esc, plural, shuffle } from "../util.js";

/* ---------- Тренажёр «Что я путаю» #/mix/go ----------
   Вопросы из двух вариантов - только слова пары. Расписание не меняется: из двух вариантов легко угадать, поэтому у колоды нет answer().
   Ошибка отмечается у карточки (miss); саму пару и дни с верным ответом записывает runQuiz (mix.js, pairs.js). */
export const PAIR_MAX_Q=20;                              // вопросов без возвратов ошибок
const PAIR_MIN_Q=2, RET_MIN=2, RET_MAX=4, RETS=3;        // на пару - не меньше 2 (оба слова); ошибка возвращается через 2-4 вопроса, не больше 3 раз
const TYPES=["dt","td","lt"];                            // перевод - какое слово, слово - какой перевод, на слух - какое слово
// виды вопросов, где верен только один ответ; пусто - пару можно только показать в списке
export const pairTypes=({a,b})=>TYPES.filter(t=>QT[t].need(a)&&QT[t].need(b)&&fairPair(t,a,b));
/* То же с учётом остальных карточек пользователя (sets): у слова пары в другом наборе может быть значение второго слова. Возвращает {types, same}:
   same - карточки всех наборов для вопросов (same.js) */
export function pairRules(sets){ const same={wide:new Index(setCards(sets))}, deck={same}, only=(t,c,x)=>wrongFor(deck,c,t)(x);
  return {same,types:x=>pairTypes(x).filter(t=>only(t,x.a,x.b)&&only(t,x.b,x.a))}; }
const pickOf=l=>l[Math.floor(Math.random()*l.length)];
/* План занятия: [{x - пара, c - о каком слове, t - вид}]. list - свежие ошибки раньше: не поместившиеся пары - самые старые.
   Одна пара не дважды подряд, если пар больше одной. */
export function pairPlan(list,types=pairTypes){
  const ps=list.filter(x=>types(x).length).slice(0,PAIR_MAX_Q/PAIR_MIN_Q), per=Math.floor(PAIR_MAX_Q/ps.length), out=[];
  const left=ps.map(x=>{ const [q,w]=shuffle([x.a,x.b]).map(c=>shuffle(types(x)).map(t=>({x,c,t}))); return q.flatMap((v,k)=>[v,w[k]]).slice(0,per); });   // слова чередуются
  for(let last=null;;){
    const can=left.filter(l=>l.length&&(l[0].x!==last||ps.length===1)); if(!can.length) return out;
    const n=Math.max(...can.map(l=>l.length)), it=pickOf(can.filter(l=>l.length===n)).shift(); out.push(it); last=it.x; }
}
/* Порядок вопросов с возвратами ошибок: next(i) - следующий вопрос или null, wrong(it, i) - на вопрос it (номер i) ответили неверно */
export function pairQueue(list,types=pairTypes){
  const base=pairPlan(list,types), ps=[...new Set(base.map(q=>q.x))], one=ps.length===1, pend=[], N=base.length; let last=null, done=0, rets=0;
  const give=it=>{ last=it.x; return it; }, other=q=>one||q.x!==last, cut=(l,q)=>{ l.splice(l.indexOf(q),1); return q; };
  const back=q=>{ rets++; const ts=types(q.x).filter(t=>t!==q.not); return give({...cut(pend,q),t:pickOf(ts.length?ts:types(q.x))}); };
  return {N,get done(){ return done; },get rets(){ return rets; },
    wrong(it,i){ if((it.n||0)<RETS) pend.push({x:it.x,c:it.c,not:it.t,n:(it.n||0)+1,min:i+1+RET_MIN,at:i+1+(ps.length===2?RET_MIN:RET_MIN+Math.floor(Math.random()*(RET_MAX-RET_MIN+1)))}); },
    next(i){
      const due=pend.find(q=>q.at<=i&&other(q)); if(due) return back(due);
      const q=base.find(b=>other(b)&&!pend.some(p=>p.x===b.x))||base.find(other); if(q){ done++; return give(cut(base,q)); }
      const any=pend.find(p=>(one||p.min<=i)&&other(p)); if(any) return back(any);
      if(!base.length&&!pend.length) return null;
      const x=pickOf(ps.filter(p=>p!==last)); rets++; return give({x,c:pickOf([x.a,x.b]),t:pickOf(types(x)),n:RETS}); }   // осталась только что спрошенная пара - между её вопросами другая
  };
}
// разбор: после ошибки - оба слова рядом
const fbHtml=(x,c)=>ok=>ok?`<div class="fb right"><b>Верно!</b><div class="reveal-card"><span class="rv-t">${hz(c.t,c.kind)}</span>${c.p&&c.kind!=="none"?` <span class="rv-p">${pHtml(c)}</span>`:""} - ${esc(c.d)}${spkBtn(c,"inline")}</div></div>`
  :`<div class="fb wrong"><b>Неверно.</b> Верный ответ - слева<div class="mx">${c===x.a?pairHtml(x.a,x.b):pairHtml(x.b,x.a)}</div></div>`;

export async function viewPairsGo(){
  if(!pairsOn()){ location.replace("#/"); return; }
  loading(); const lv=alive(), sets=await mySets(), list=await activePairs(sets); if(!lv()) return;
  const {types,same}=pairRules(sets), queue=pairQueue(list,types); if(!queue.N){ location.replace("#/mix"); return; }
  const base=await loadDeck([...new Set(list.flatMap(x=>[x.a.sid,x.b.sid]))].join(",")); if(!lv()||!base) return;
  const deck={cards:list.flatMap(x=>[x.a,x.b]),title:"Что я путаю",back:"#/mix",backLabel:"К списку пар",noStar:true};
  let at=0;   // номер вопроса
  const rep=()=>queue.rets?`+${plural(queue.rets,"повтор","повтора","повторов")}`:"";
  runQuiz(deck,{
    counter:()=>`${queue.done}/${queue.N} ${rep()}`, counterShort:()=>queue.rets?`${queue.done}/${queue.N} +${queue.rets}`:"",
    progress:()=>Math.min(1,queue.done/queue.N),
    settings:(root,redraw)=>{ root.innerHTML=SB.hand(base)+SB.enVoice(base)+soundSeg(); bindSeg({},redraw,root); },
    next:i=>{ at=i; const it=queue.next(i); if(!it) return null; const q=makeQ(it.t,it.c,{cards:[it.x.a,it.x.b],same});
      return Object.assign(q,{it,deck:{cards:[it.x.a,it.x.b]},noMix:true,fbHtml:fbHtml(it.x,it.c)}); },
    onAnswer:(q,ok)=>{ if(!ok){ queue.wrong(q.it,at); base.miss(q.card); } },
    onFinish:res=>renderResult(deck,res,{title:"Что я путаю",again:viewPairsGo})});
}
