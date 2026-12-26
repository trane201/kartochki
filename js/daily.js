import { byUrgency, deckKinds, fsOf, isDue, loadDeck, recentMiss } from "./deck.js";
import { settings } from "./settings.js";
import { FSRS_FAMILIAR_S, fsDay, loadFSRS, passedToday } from "./srs.js";
import { store, user } from "./state.js";
import { newToday, stats } from "./stats.js";
import { mySetsC, sharedSetsC } from "./store.js";
import { tipBtn } from "./ui.js";
import { NEW_PER_DAY, dayStr, plural, shuffle, today } from "./util.js";

/* ---------- Ежедневный тест ---------- */
// Все константы - здесь. Число вопросов считает dailyCount().
export const DAILY_BASE=30, DAILY_MAX=50;            // база и потолок числа вопросов
export const DAILY_DUP_GAP=5;                         // между двумя вопросами по одной карточке - минимум 5 других
export const DAILY_RETURN_MIN=3, DAILY_RETURN_MAX=5, DAILY_RETURNS_MAX=3;   // ошибка возвращается через 3-5 вопросов, не больше 3 раз
export const DAILY_TYPES=["td","dt","tp","pt","tone","lt"];   // без ввода с клавиатуры
// число вопросов: база + 1 за каждую карточку с ошибкой за 7 дней и за каждую просроченную сверх базы, не больше потолка
export function dailyCount({recentMiss=0,overdue=0}={}){ return Math.max(DAILY_BASE,Math.min(DAILY_MAX,DAILY_BASE+recentMiss+Math.max(0,overdue-DAILY_BASE))); }
export const dailyRuns=d=>(stats.daily&&stats.daily[d]&&stats.daily[d].runs)||[];
export const dailyDoneToday=()=>dailyRuns(dayStr(today())).length>0;
export function dailyStreak(){ let n=0, d=today(); if(!dailyRuns(dayStr(d)).length) d--; while(dailyRuns(dayStr(d)).length){ n++; d--; } return n; }   // день засчитывается один раз
export const dailyTile=()=>user?`<a class="panel row dailytile" href="#/daily"><span style="flex:1"><b>Ежедневный тест</b>${tipBtn("daily","Что такое ежедневный тест")}${settings.beta?` <span class="badge">бета</span>`:""}<br>
  <span class="muted small">${dailyDoneToday()?`<span style="color:var(--ok-text)">✓ пройден сегодня</span>`:"сегодня ещё не пройден"} · серия: ${plural(dailyStreak(),"день","дня","дней")}</span></span><span class="btn primary">Начать</span></a>`:"";
/* Одинаковые карточки (тип + термин) из разных наборов - одна карточка в занятии (pick - какая из копий); ответ по ней обновляет расписания у всех
   копий, иначе они остались бы в счётчике «к повторению» и в «Повторении» */
export function uniteCopies(deck,pick=all=>all[0]){
  const dupKey=c=>c.kind+"\u0001"+String(c.t).trim(), dups=new Map();
  deck.cards.forEach(c=>{ const k=dupKey(c); (dups.get(k)||dups.set(k,[]).get(k)).push(c); });
  deck.cards=[...dups.values()].map(all=>all.length>1?pick(all):all[0]);
  deck.copies=c=>(dups.get(dupKey(c))||[]).filter(x=>x!==c);
  return Object.assign(deck,deckKinds(deck.cards));
}
// колода: все свои наборы и все общие наборы администратора; одинаковый иероглиф (термин) из наборов одного типа - одна карточка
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
/* Состав теста: 1) подошёл срок - самые срочные раньше; 2) ошибки за 7 дней; 3) новые - сколько осталось из NEW_PER_DAY на сегодня;
   4) изученные. Не поместившиеся просроченные переходят на завтра. Режимы отличаются расписанием и срочностью:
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
  const due=byUrgency(deck,cards.filter(c=>isDue(deck,c,t)),beta,t), recent=shuffle(cards.filter(c=>recentMiss(deck,c)));
  const N=dailyCount({recentMiss:recent.length,overdue:due.length}), used=new Set(), items=[];
  const add=(list,max=N)=>{ let n=0; for(const c of list){ if(items.length>=N||n>=max) break; if(used.has(c)) continue; used.add(c); items.push({c}); n++; } return n; };
  const fresh=shuffle(cards.filter(deck.isNew)), seen=shuffle(cards.filter(c=>!deck.isNew(c)));
  const nDue=add(due), nErr=add(recent); let nNew=add(fresh,Math.max(0,NEW_PER_DAY-newToday()));
  add(seen.sort((a,b)=>done(a)-done(b)||(beta?0:deck.srs(a).due-deck.srs(b).due)));   // отвеченные сегодня - последними
  if(items.length<DAILY_VARIETY) nNew+=add(fresh,DAILY_VARIETY-items.length);
  const uniq=items.map(x=>x.c); for(let k=0;items.length<N&&uniq.length;k++) items.push({c:uniq[k%uniq.length],dup:true});   // карточек мало - та же карточка другим видом вопроса
  if(beta) markRecall(deck,items);
  const why=[`${DAILY_BASE} базовых`], rest=due.length-nDue;
  if(recent.length) why.push(`+${recent.length} за карточки с ошибками за неделю`);
  if(due.length>DAILY_BASE) why.push(`+${due.length-DAILY_BASE} за просроченные сверх базы`);
  if(DAILY_BASE+recent.length+Math.max(0,due.length-DAILY_BASE)>DAILY_MAX) why.push(`(не больше ${DAILY_MAX})`);
  return {N,items,beta,why:why.join(" ")+(rest>0?`. Ещё ${plural(rest,"карточка","карточки","карточек")} к повторению перейдёт на завтра`:""),
    parts:[["к повторению",nDue],["ошибки",nErr],["новые",nNew]]};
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
