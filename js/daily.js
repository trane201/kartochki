import { deckKinds, fsOf, isDue, loadDeck } from "./deck.js";
import { settings } from "./settings.js";
import { FSRS_FAMILIAR_S, FSRS_NEW_PER_DAY, fsDay, fsRetr, loadFSRS } from "./srs.js";
import { store, user } from "./state.js";
import { stats } from "./stats.js";
import { mySetsC, sharedSetsC } from "./store.js";
import { tipBtn } from "./ui.js";
import { dayStr, plural, shuffle, today } from "./util.js";

/* ---------- Ежедневный тест ---------- */
// Все константы - здесь. Число вопросов считает dailyCount().
export const DAILY_BASE=30, DAILY_MAX=50;            // база и потолок числа вопросов
export const DAILY_RECENT_DAYS=7;                     // «ошибки за последние 7 дней»
export const DAILY_SHARE={err:.5,fresh:.25,learned:.25};   // доли: с ошибками / новые / изученные
export const DAILY_DUP_GAP=5;                         // между двумя вопросами по одной карточке - минимум 5 других
export const DAILY_RETURN_MIN=3, DAILY_RETURN_MAX=5, DAILY_RETURNS_MAX=3;   // ошибка возвращается через 3-5 вопросов, не больше 3 раз
export const DAILY_TYPES=["td","dt","tp","pt","tone","lt"];   // без ввода с клавиатуры
// число вопросов: база + 1 за каждую карточку с ошибкой за 7 дней (+ в бета-режиме - за просроченные сверх базы), не больше потолка
export function dailyCount({recentMiss=0,overdue=0}={}){ return Math.max(DAILY_BASE,Math.min(DAILY_MAX,DAILY_BASE+recentMiss+Math.max(0,overdue-DAILY_BASE))); }
export const dailyRuns=d=>(stats.daily&&stats.daily[d]&&stats.daily[d].runs)||[];
export const dailyDoneToday=()=>dailyRuns(dayStr(today())).length>0;
export function dailyStreak(){ let n=0, d=today(); if(!dailyRuns(dayStr(d)).length) d--; while(dailyRuns(dayStr(d)).length){ n++; d--; } return n; }   // день засчитывается один раз
export const dailyTile=()=>user?`<a class="panel row dailytile" href="#/daily"><span style="flex:1"><b>Ежедневный тест</b>${tipBtn("daily","Что такое ежедневный тест")}${settings.beta?` <span class="badge">бета</span>`:""}<br>
  <span class="muted small">${dailyDoneToday()?`<span style="color:var(--ok-text)">✓ пройден сегодня</span>`:"сегодня ещё не пройден"} · серия: ${plural(dailyStreak(),"день","дня","дней")}</span></span><span class="btn primary">Начать</span></a>`:"";
// колода: все свои наборы и все общие наборы администратора; одинаковый иероглиф (термин) из наборов одного типа - одна карточка
export async function loadDailyDeck(){
  const [mine,sh]=await Promise.all([mySetsC(),store.demo?[]:sharedSetsC()]);
  const ids=[...new Set([...mine,...sh].map(s=>s.id))]; if(!ids.length) return null;
  const [deck]=await Promise.all([loadDeck(ids.join(",")),loadFSRS()]); if(!deck) return null;
  // одинаковые карточки (тип + термин) - одна карточка в тесте; ответ по ней обновляет FSRS у всех копий в других наборах,
  // иначе копии остались бы в счётчике «к повторению» и в «Повторении» (SM-2 - как раньше, только у показанной карточки)
  const dupKey=c=>c.kind+"\u0001"+String(c.t).trim(), dups=new Map();
  deck.cards.forEach(c=>{ const k=dupKey(c); (dups.get(k)||dups.set(k,[]).get(k)).push(c); });
  const seen=new Set(); deck.cards=deck.cards.filter(c=>{ const k=dupKey(c); if(seen.has(k)) return false; seen.add(k); return true; });
  const review=deck.fsrsReview.bind(deck);
  deck.fsrsReview=(c,rating,replace)=>{ review(c,rating,replace); (dups.get(dupKey(c))||[]).forEach(x=>{ if(x!==c) review(x,rating,replace); }); };
  Object.assign(deck,deckKinds(deck.cards));
  Object.assign(deck,{title:"Ежедневный тест",back:"#/",backLabel:"На главную",noStar:true});
  return deck;
}
export const dRecent=(deck,c)=>{ const at=deck.missAt(c); return at!=null&&today()-at<DAILY_RECENT_DAYS; };
export const dIsNew=(deck,c)=>!deck.isKnown(c)&&!deck.srs(c)&&!deck.missN(c);
// последний день, когда карточку повторяли (для «удержания»): по SM-2
export const dLastSeen=(deck,c)=>{ const x=deck.progs[c.sid].fsrs[c.id]; if(x&&x.last) return fsDay(x.last); const r=deck.srs(c); return r&&r.reps?r.due-r.int:null; };
// состав обычного теста: ~50% с ошибками (больше ошибок - раньше), ~25% новые, ~25% изученные; нехватку добираем из остальных
export function dailyPlanNormal(deck){
  const cards=deck.cards, recent=cards.filter(c=>dRecent(deck,c));
  const N=dailyCount({recentMiss:recent.length});
  const err=cards.filter(c=>deck.missN(c)>0).sort((a,b)=>deck.missN(b)-deck.missN(a));
  const fresh=shuffle(cards.filter(c=>dIsNew(deck,c))), learned=shuffle(cards.filter(c=>!dIsNew(deck,c)&&!deck.missN(c)));
  const items=[], used=new Set();
  const take=(list,slots)=>{ for(const c of list){ if(slots<=0) break; if(used.has(c)) continue;
    const twice=dRecent(deck,c), cost=twice?2:1; used.add(c); items.push({c}); if(twice) items.push({c,dup:true}); slots-=cost; } return slots; };
  let rest=N; const q={err:Math.round(N*DAILY_SHARE.err),fresh:Math.round(N*DAILY_SHARE.fresh)}; q.learned=N-q.err-q.fresh;
  rest-=q.err-take(err,q.err); rest-=q.fresh-take(fresh,q.fresh); rest-=q.learned-take(learned,q.learned);
  if(rest>0) rest=take([...err,...learned,...fresh],rest);
  const uniq=items.filter(x=>!x.dup).map(x=>x.c);
  for(let k=0;rest>0&&uniq.length;k++,rest--) items.push({c:uniq[k%uniq.length],dup:true});   // карточек мало - та же карточка другим типом вопроса
  const why=[`${DAILY_BASE} базовых`]; if(recent.length) why.push(`+${Math.min(recent.length,DAILY_MAX-DAILY_BASE)} за карточки с ошибками за неделю`);
  return {N,items:items.slice(0,N),why:why.join(" "),parts:[["с ошибками",items.filter(x=>!x.dup&&deck.missN(x.c)>0).length],["новые",items.filter(x=>!x.dup&&dIsNew(deck,x.c)).length]]};
}
// научный состав (бета): 1) подошёл срок по FSRS - сначала с наименьшей вероятностью вспомнить; 2) ошибки за 7 дней;
// 3) новые - не больше FSRS_NEW_PER_DAY; 4) случайные изученные. Остаток просроченных переходит на завтра.
export function dailyPlanBeta(deck){
  const cards=deck.cards, t=today();
  const due=cards.filter(c=>isDue(deck,c,t)).sort((a,b)=>fsRetr(fsOf(deck,a))-fsRetr(fsOf(deck,b)));
  const recent=cards.filter(c=>dRecent(deck,c));
  const N=dailyCount({recentMiss:recent.length,overdue:due.length});
  const used=new Set(), items=[];
  const add=(list,max)=>{ let n=0; for(const c of list){ if(items.length>=N||n>=max) break; if(used.has(c)) continue; used.add(c); items.push({c}); n++; } return n; };
  const nDue=add(due,N), nErr=add(recent,N), nNew=add(shuffle(cards.filter(c=>!fsOf(deck,c))),FSRS_NEW_PER_DAY);
  add(shuffle(cards.filter(c=>fsOf(deck,c))),N);
  const uniq=items.map(x=>x.c); for(let k=0;items.length<N&&uniq.length;k++) items.push({c:uniq[k%uniq.length],dup:true});
  // знакомые (повторение, стабильность от 3 дней): не меньше половины их вопросов - «вспомни сам»; новые и изучаемые - выбор варианта
  let alt=0; items.forEach(x=>{ const y=fsOf(deck,x.c); if(y&&(y.state===2||y.state===3)&&y.stab>=FSRS_FAMILIAR_S) x.recall=alt++%2===0; });
  const why=[`${DAILY_BASE} базовых`];
  if(recent.length) why.push(`+${recent.length} за карточки с ошибками за неделю`);
  if(due.length>DAILY_BASE) why.push(`+${due.length-DAILY_BASE} за просроченные сверх базы`);
  if(DAILY_BASE+recent.length+Math.max(0,due.length-DAILY_BASE)>DAILY_MAX) why.push(`(не больше ${DAILY_MAX})`);
  const rest=due.length-nDue;
  return {N,items,beta:true,why:why.join(" ")+(rest>0?`. Ещё ${plural(rest,"карточка","карточки","карточек")} к повторению перейдёт на завтра`:""),
    parts:[["к повторению",nDue],["ошибки",nErr],["новые",nNew]]};
}
// порядок: одна карточка не дважды подряд и, где можно, не ближе 5 вопросов; наборы чередуются
export function dailyOrder(items){
  const rest=shuffle(items), out=[];
  while(rest.length){
    const near=out.slice(-DAILY_DUP_GAP).map(x=>x.c), prev=out[out.length-1];
    let k=rest.findIndex(x=>!near.includes(x.c)&&(!prev||x.c.sid!==prev.c.sid));
    if(k<0) k=rest.findIndex(x=>!near.includes(x.c));
    if(k<0) k=rest.findIndex(x=>!prev||x.c!==prev.c);
    out.push(rest.splice(Math.max(0,k),1)[0]);
  }
  return out;
}
