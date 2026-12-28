import { betaOn, byUrgency, copyGroups, deckKinds, dueDay, fsOf, isDue, loadDeck, recentMiss } from "./deck.js";
import { settings } from "./settings.js";
import { FSRS_FAMILIAR_S, fsDay, loadFSRS, passedToday } from "./srs.js";
import { store, user } from "./state.js";
import { newToday, stats } from "./stats.js";
import { mySetsC, sharedSetsC } from "./store.js";
import { tipBtn } from "./ui.js";
import { NEW_PER_DAY, dayStr, plural, shuffle, today } from "./util.js";

/* ---------- Ежедневный тест ---------- */
// Все константы - здесь. Число вопросов считает dailyCount().
export const DAILY_MIN=30, DAILY_MAX=50;             // не меньше и не больше вопросов («Предложения» - сверх этого)
export const DAILY_DUP_GAP=5;                         // между двумя вопросами по одной карточке - минимум 5 других
export const DAILY_RETURN_MIN=3, DAILY_RETURN_MAX=5, DAILY_RETURNS_MAX=3;   // ошибка возвращается через 3-5 вопросов, не больше 3 раз
export const DAILY_TYPES=["td","dt","tp","pt","tone","lt"];   // без ввода с клавиатуры
// число вопросов: пора повторить + недавние ошибки, не вошедшие в первую часть, + новые на сегодня, но не меньше DAILY_MIN и не больше DAILY_MAX
export const dailyCount=({due=0,errors=0,fresh=0}={})=>Math.max(DAILY_MIN,Math.min(DAILY_MAX,due+errors+fresh));
export const dailyRuns=d=>(stats.daily&&stats.daily[d]&&stats.daily[d].runs)||[];
export const dailyDoneToday=()=>dailyRuns(dayStr(today())).length>0;
export function dailyStreak(){ let n=0, d=today(); if(!dailyRuns(dayStr(d)).length) d--; while(dailyRuns(dayStr(d)).length){ n++; d--; } return n; }   // день засчитывается один раз
export const dailyTile=()=>user?`<a class="panel row dailytile" href="#/daily"><span style="flex:1"><b>Ежедневный тест</b>${tipBtn("daily","Что такое ежедневный тест")}${settings.beta?` <span class="badge">бета</span>`:""}<br>
  <span class="muted small">${dailyDoneToday()?`<span style="color:var(--ok-text)">✓ пройден сегодня</span>`:"сегодня ещё не пройден"} · серия: ${plural(dailyStreak(),"день","дня","дней")}</span></span><span class="btn primary">Начать</span></a>`:"";
/* Одинаковые карточки (тип, термин и хотя бы одно общее значение) из разных наборов - одна карточка в занятии (pick - какая из копий); ответ по ней
   обновляет расписания у всех копий, иначе они остались бы в счётчике «к повторению» и в «Повторении». Разные значения слова - разные карточки */
export function uniteCopies(deck,pick=all=>all[0]){
  const of=new Map(), groups=copyGroups(deck.cards,deck.isNew); groups.forEach(all=>all.forEach(c=>of.set(c,all)));
  deck.cards=groups.map(all=>all.length>1?pick(all):all[0]);
  deck.copies=c=>(of.get(c)||[]).filter(x=>x!==c);
  return Object.assign(deck,deckKinds(deck.cards));
}
/* «Повторение» по всем наборам: слово из нескольких наборов - один раз, копия с самым ранним сроком (новая - последней). Звёздочка видна, если отмечена
   любая копия; снимается со всех */
export function uniteReview(deck){
  const B=betaOn(deck), day=c=>dueDay(deck,c,B)??Infinity; uniteCopies(deck,all=>all.reduce((a,b)=>day(b)<day(a)?b:a));
  const {isStar,toggleStar}=deck, all=c=>[c,...deck.copies(c)];
  deck.isStar=(c,l)=>all(c).some(x=>isStar(x,l));
  deck.toggleStar=(c,l)=>{ const on=all(c).filter(x=>isStar(x,l)); if(!on.length) return toggleStar(c,l); on.forEach(x=>toggleStar(x,l)); return false; };
  return deck;
}
// колода: все свои наборы и все общие наборы администратора; копии одного слова - одна карточка (uniteCopies)
export async function loadDailyDeck(){
  const [mine,sh]=await Promise.all([mySetsC(),store.demo?[]:sharedSetsC()]);
  const ids=[...new Set([...mine,...sh].map(s=>s.id))]; if(!ids.length) return null;
  const [deck]=await Promise.all([loadDeck(ids.join(",")),loadFSRS()]); if(!deck) return null;
  uniteCopies(deck);
  Object.assign(deck,{title:"Ежедневный тест",back:"#/",backLabel:"На главную",noStar:true});
  return deck;
}
// последний день, когда карточку повторяли (для «удержания»)
export const dLastSeen=(deck,c)=>{ const x=deck.progs[c.sid].fsrs[c.id]; if(x&&x.last) return fsDay(x.last); const r=deck.srs(c); return r&&r.reps?r.due-r.int:null; };
/* Состав теста: 1) подошёл срок - самые срочные раньше; 2) ошибки за 7 дней, которых нет в первой части; 3) новые - сколько осталось из NEW_PER_DAY
   на сегодня; 4) изученные - только если первых трёх частей меньше DAILY_MIN, и только до него. parts - число вопросов по частям (в сумме N; карточка,
   повторённая другим видом вопроса, - в своей части), rest - сколько просроченных не поместилось. Не поместившиеся просроченные переходят на завтра. Режимы отличаются расписанием и срочностью:
   обычный - просрочка относительно своего интервала, изученные - с ближайшим сроком; научный - вероятность вспомнить (меньше - раньше),
   изученные - случайные, знакомые карточки спрашиваются и в виде «вспомни сам». */
const DAILY_VARIETY=10;   // меньше разных карточек - добираем новыми даже сверх дневной нормы: тест из одних и тех же вопросов бесполезен
// карточка есть в нескольких наборах - в тест идёт та копия, которой он нужнее: срок раньше других, затем недавняя ошибка, новые - последними
function neediest(deck,c,beta){
  const all=[c,...(deck.copies?deck.copies(c):[])]; if(all.length<2) return c;
  const t=today(), key=x=>{ if(deck.isNew(x)) return [3,0]; const d=beta?fsDay(deck.fsrsState(x).due):deck.srs(x).due; return [d<=t?0:recentMiss(deck,x)?1:2,d]; };
  return all.map(x=>[key(x),x]).sort(([a],[b])=>a[0]-b[0]||a[1]-b[1])[0][1];
}
// научный режим: знакомые (повторение, стабильность от 3 дней) - не меньше половины их вопросов «вспомни сам»; новые и изучаемые - выбор варианта
export function markRecall(deck,items){ let alt=0; items.forEach(x=>{ const y=fsOf(deck,x.c); if(y&&(y.state===2||y.state===3)&&y.stab>=FSRS_FAMILIAR_S) x.recall=alt++%2===0; }); return items; }
function dailyPlan(deck,beta){
  deck.cards=deck.cards.map(c=>neediest(deck,c,beta));
  const cards=deck.cards, t=today(), done=c=>passedToday(deck.fsrsState(c),t)?1:0;
  const due=byUrgency(deck,cards.filter(c=>isDue(deck,c,t)),beta,t), recent=shuffle(cards.filter(c=>recentMiss(deck,c)&&!isDue(deck,c,t)));
  const fresh=shuffle(cards.filter(deck.isNew)), seen=shuffle(cards.filter(c=>!deck.isNew(c))), nNew=Math.min(fresh.length,Math.max(0,NEW_PER_DAY-newToday()));
  const N=dailyCount({due:due.length,errors:recent.length,fresh:nNew}), used=new Set(), items=[];
  const add=(part,list,max=N)=>{ let n=0; for(const c of list){ if(items.length>=N||n>=max) break; if(used.has(c)) continue; used.add(c); items.push({c,part}); n++; } return n; };
  const nDue=add("due",due); add("errors",recent); add("fresh",fresh,nNew);
  add("seen",seen.sort((a,b)=>done(a)-done(b)||(beta?0:deck.srs(a).due-deck.srs(b).due)));   // отвеченные сегодня - последними
  if(items.length<DAILY_VARIETY) add("fresh",fresh,DAILY_VARIETY-items.length);
  const uniq=items.slice(); for(let k=0;items.length<N&&uniq.length;k++) items.push({...uniq[k%uniq.length],dup:true});   // карточек мало - та же карточка другим видом вопроса
  if(beta) markRecall(deck,items);
  const parts={due:0,errors:0,fresh:0,seen:0}; items.forEach(x=>{ parts[x.part]++; });
  return {N,items,beta,parts,rest:due.length-nDue};
}
export const dailyPlanNormal=deck=>dailyPlan(deck,false), dailyPlanBeta=deck=>dailyPlan(deck,true);
// порядок: одна карточка не дважды подряд и, где можно, не ближе 5 вопросов; наборы чередуются
// keep - порядок items важен (самые забытые раньше): без перемешивания
export function dailyOrder(items,keep=false){
  const rest=keep?items.slice():shuffle(items), out=[];
  while(rest.length){
    const near=out.slice(-DAILY_DUP_GAP).map(x=>x.c), prev=out[out.length-1];
    let k=rest.findIndex(x=>!near.includes(x.c)&&(!prev||x.c.sid!==prev.c.sid));
    if(k<0) k=rest.findIndex(x=>!near.includes(x.c));
    if(k<0) k=rest.findIndex(x=>!prev||x.c!==prev.c);
    out.push(rest.splice(Math.max(0,k),1)[0]);
  }
  return out;
}
