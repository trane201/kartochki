import { uniteCopies } from "./daily.js";
import { loadDeck } from "./deck.js";
import { mySets } from "./pairs.js";
import { applyAnswer, dayMs, fsDay, fsRetr, fsrsApi, loadFSRS, passedToday } from "./srs.js";
import { store, user } from "./state.js";
import { getSetC, setCache } from "./store.js";
import { dayStr, plural, today } from "./util.js";

/* ---------- Подготовка к уроку: расчёт и данные ----------
   Урок - запись meta/lesson: items{id:{name, day, sets:[id], note, from, res}}; day и from - местная дата «2026-12-29», note - id раздела «Правил»
   или "", res:{ok,n} - итог прошедшего урока. План по дням не хранится: порция на сегодня считается заново по прогрессу карточек, поэтому
   пропущенный день распределяется сам. Алгоритмы повторения не меняются: здесь только выбор слов, ответы - через deck.answer().
   Страница - views/lesson.js, занятие - trainers/lesson.js, плитка - views/home.js. */
export const LESSON_MAX=3, PAST_MAX=10, NAME_MAX=60;      // будущих уроков одновременно, прошедших в списке
export const READY_P=.85;        // слово готово: вероятность вспомнить его в полдень дня урока - не меньше
export const LOAD_WARN=40;       // вопросов в день больше - предупреждаем
export const QUICK_MAX=15;       // «Быстро повторить» в день урока
const NOON=432e5, SAME_DAY=5;    // SAME_DAY - на сколько ответов за один день просчитана новая карточка (begunToday)

/* ---------- Расчёт. Слово: {x - запись FSRS или null у нового}. Без библиотеки FSRS не считается ничего: fsRetr вернула бы «всё готово» ---------- */
export const dayNum=s=>{ const n=/^\d{4}-\d\d-\d\d$/.test(s)?Date.parse(s+"T00:00:00Z")/864e5:NaN; return Number.isFinite(n)&&dayStr(n)===s?n:null; };
export const isReady=(x,day)=>!!x&&x.state===2&&fsRetr(x,dayMs(day)+NOON)>=READY_P;   // state 2 - последний ответ верный
/* Начато ли слово сегодня. Отдельно это не записывается, но новая карточка за один день приходит только в несколько состояний -
   они просчитаны той же applyAnswer(); у карточки, начатой раньше, стабильность другая */
let sameDay=null;
const stateKey=x=>[x.state,x.reps,x.stab,x.diff].join("|");
function sameDayStates(){ if(sameDay) return sameDay; const now=dayMs(today())+NOON, all=new Set(); let level=[{}];
  for(let k=0;k<SAME_DAY;k++){ const next=[]; for(const st of level) for(const g of [1,2,3,4]){ const r=applyAnswer(st,g,{now}), key=stateKey(r.fsrs); if(!all.has(key)){ all.add(key); next.push(r); } } level=next; }
  return sameDay=all; }
export const begunToday=(x,t=today())=>!!x&&!!x.last&&(x.state===2?passedToday(x,t):fsDay(x.last)===t)&&sameDayStates().has(stateKey(x));
// самые забытые раньше: последний ответ неверный, затем - чем меньше вероятность вспомнить; at - на какой момент
const forgotten=at=>{ const p=w=>w.x.state===2?fsRetr(w.x,at):-1, key=new Map(); return (a,b)=>{ for(const w of [a,b]) if(!key.has(w)) key.set(w,p(w)); return key.get(a)-key.get(b); }; };
/* Порция на день t: новые - поровну на дни до урока, кроме последнего (в него - только повторение), и неготовые, на которые сегодня ещё не ответили
   верно. Новые, начатые сегодня, входят в сегодняшнюю долю, поэтому за день порция не растёт. Урок сегодня или завтра - все новые сразу. */
export const newShare=(left,begun,days)=>days<1?left:Math.min(left,Math.max(0,Math.ceil((left+begun)/days)-begun));
export function lessonPlan(words,day,t=today(),now=Date.now()){
  const fresh=words.filter(w=>!w.x), seen=words.filter(w=>w.x), ready=seen.filter(w=>isReady(w.x,day)), is=new Set(ready), begun=seen.filter(w=>begunToday(w.x,t)).length;
  const weak=seen.filter(w=>!is.has(w)&&!passedToday(w.x,t)).sort(forgotten(now)), start=fresh.slice(0,newShare(fresh.length,begun,day-t-1));
  return {n:words.length,ready:ready.length,fresh:fresh.length,begun,todo:[...weak,...start],rest:words.filter(w=>!is.has(w))};
}
// самые слабые слова (в день урока и сверх порции): ещё не повторённые сегодня раньше, новые - сразу после забытых
export function weakest(words,t=today(),now=Date.now(),max=QUICK_MAX){
  const key=new Map(words.map(w=>[w,(w.x&&passedToday(w.x,t)?10:0)+(!w.x?-.5:w.x.state===2?fsRetr(w.x,now):-1)])); return words.slice().sort((a,b)=>key.get(a)-key.get(b)).slice(0,max); }
/* Нагрузка для формы: сколько новых в день и сколько вопросов в самый трудный день. Дни проигрываются по правилам порции: доля слов
   забывается (новые - NEW_MISS, остальные - сколько ждёт FSRS), ошибка возвращается в занятии и потом исправляется. Близкие состояния считаются вместе, из большого числа
   слов берётся каждое k-е - наборы бывают по 2000 карточек. */
const NEW_MISS=.4, LOAD_SAMPLE=200;
export function lessonLoad(words,day,t=today()){
  const fresh=words.filter(w=>!w.x).length, days=Math.max(1,day-t), out={n:words.length,fresh,days,perDay:Math.ceil(fresh/Math.max(1,days-1)),max:null};
  if(!fsrsApi()) return out;
  let left=fresh, groups=new Map(); const add=(m,st,n)=>{ const x=st.fsrs, k=`${x.state}|${Math.round(Math.log(x.stab)*8)}|${Math.round(x.diff/2)}|${fsDay(x.last||0)}|${x.od||0}`, g=m.get(k); if(g) g.n+=n; else m.set(k,{st,n}); };
  const seen=words.filter(w=>w.x), step=Math.ceil(seen.length/LOAD_SAMPLE); for(let k=0;k<seen.length;k+=step) add(groups,{fsrs:seen[k].x},Math.min(step,seen.length-k)); out.max=0;
  for(let d=t;d<Math.max(day,t+1);d++){ const now=dayMs(d)+NOON, next=new Map(), begun=d===t?words.filter(w=>begunToday(w.x,t)).length:0, start=newShare(left,begun,day-d-1); let q=0;
    // n слов в состоянии st, доля miss - с ошибкой: ещё один вопрос
    const ask=(st,n,miss)=>{ q+=n*(1+miss); add(next,applyAnswer(st,3,{now}),n*(1-miss)); if(miss>.001) add(next,applyAnswer(applyAnswer(st,1,{now}),3,{now}),n*miss); };
    if(start) ask({},start,NEW_MISS); left-=start;
    for(const {st,n} of groups.values()){ const x=st.fsrs; if(isReady(x,day)||passedToday(x,d)){ add(next,st,n); continue; }
      ask(st,n,x.state===2?1-fsRetr(x,now):NEW_MISS); }
    groups=next; out.max=Math.max(out.max,Math.round(q)); }
  return out; }

/* ---------- Данные ---------- */
export const lessonsOn=()=>!!user&&!!store&&!store.demo;
const str=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"", okId=v=>typeof v==="string"&&/^[\w-]{1,80}$/.test(v), int=v=>Number.isInteger(v)&&v>=0;
// запись из базы или копии → урок {id, name, day - номер дня, sets, note, from, res}; непонятная - null
export function toLesson(id,x){ const day=dayNum(x&&x.day); if(day==null||!okId(id)) return null;
  const r=x.res; return {id,name:str(x.name,NAME_MAX),day,sets:[...new Set((Array.isArray(x.sets)?x.sets:[]).filter(okId))],note:okId(x.note)?x.note:"",from:dayNum(x.from),res:r&&int(r.ok)&&int(r.n)?{ok:Math.min(r.ok,r.n),n:r.n}:null}; }
export const fromLesson=l=>({name:l.name,day:dayStr(l.day),sets:l.sets,note:l.note,...(l.from!=null?{from:dayStr(l.from)}:{}),...(l.res?{res:l.res}:{})});
export async function getLessons(){ const raw=await store.getLessons();
  return Object.entries(raw).map(([id,x])=>toLesson(id,x)).filter(Boolean).sort((a,b)=>a.day-b.day||(a.id<b.id?-1:1)); }
export const upcoming=(all,t=today())=>all.filter(l=>l.day>=t), past=(all,t=today())=>all.filter(l=>l.day<t).reverse();
export const canAdd=(all,t=today())=>upcoming(all,t).length<LESSON_MAX;
/* Слова урока: наборы, которые ещё доступны; одинаковые слова из разных наборов - одно, ответ обновляет все копии. Показываем ту копию, которую
   знают лучше. lost - набор есть, но сейчас не загрузился (нет сети). null - слов нет или не загрузилась библиотека (noLib) */
export async function lessonWords(l){
  const list=new Map((await mySets()).map(s=>[s.id,s])); let lost=false; const ids=[];
  for(const id of l.sets){ if(!list.has(id)){ setCache.delete(id); const s=await getSetC(id,true); if(s===undefined) lost=true; if(!s) continue; } ids.push(id); }
  const [deck]=await Promise.all([ids.length?loadDeck(ids.join(",")):null,loadFSRS()]), lib=!!fsrsApi(); if(!deck) return {deck,lost,lib,words:[]};
  const worth=c=>{ const x=deck.fsrsState(c); return !x?-2:x.state!==2?-1:lib?fsRetr(x,dayMs(l.day)+NOON):0; };
  uniteCopies(deck,all=>all.reduce((a,b)=>worth(b)>worth(a)?b:a));
  return {deck,lost,lib,words:deck.cards.map(c=>({c,x:deck.fsrsState(c)}))};
}
// после ответов: те же слова с новыми расписаниями
export const rereadWords=(deck,words)=>words.map(({c})=>({c,x:deck.fsrsState(c)}));

/* Прошедшие уроки: итог считается один раз (позже его меняли бы новые ответы), хранятся последние PAST_MAX. Считается только по свежим данным с
   сервера: на устройстве, которое давно не открывали, прогресс старый, а урок могли перенести. Нет связи или набор не загрузился - в другой раз.
   true - что-то записано */
let settling=null;
export const settleLessons=()=>settling||=settle().finally(()=>{ settling=null; });
async function settle(){
  const t=today(), uid=user.uid, same=()=>user&&user.uid===uid, need=async()=>past(await getLessons(),t).filter((l,k)=>k>=PAST_MAX||!l.res);
  const todo=await need(); if(!todo.length||!same()||!await store.syncLessons([...new Set(todo.flatMap(l=>l.sets))])||!same()) return false;
  const patch={}, old=past(await getLessons(),t); old.slice(PAST_MAX).forEach(l=>{ patch[l.id]=null; });
  for(const l of old.slice(0,PAST_MAX)) if(!l.res){ const w=await lessonWords(l); if(!same()) return false; if(w.lost||!w.lib) continue;
    patch[l.id]={res:{ok:w.words.filter(x=>isReady(x.x,l.day)).length,n:w.words.length}}; }
  if(!Object.keys(patch).length) return false;
  await store.saveLessons(patch); return true;
}
export async function lessonNote(id){ if(!id) return null; try{ const {own,granted}=await store.getNotes(), s=[...own,...granted].find(n=>n.id===id); return s?{id,title:s.title}:null; }catch(e){ console.warn("раздел правил к уроку",e); return null; } }
/* Числа для плитки на главной (homeNums, util.js): ближайший урок или {none, past - есть ли прошедшие}; null - сейчас не посчитать */
const WEAK_SHOWN=6;
export async function homeLesson(){
  const t=today(), all=await getLessons(), l=upcoming(all,t)[0]; if(!l) return {none:true,past:all.length>0};
  const [w,note]=await Promise.all([lessonWords(l),l.day===t?lessonNote(l.note):null]); if(!w.lib||w.lost) return null;   // не всё загрузилось - остаются прежние числа
  const p=lessonPlan(w.words,l.day,t), rest=l.day===t?weakest(p.rest,t,Date.now(),WEAK_SHOWN).map(x=>[x.c.t,x.c.kind]):[];
  return {id:l.id,day:l.day,name:l.name,at:t,n:p.n,ready:p.ready,todo:p.todo.length,rest,note};
}
/* Восстановление из копии: урок с тем же id уже есть - остаётся как есть (повтор ничего не удваивает). ids - новые id наборов из копии, have - какие
   наборы есть сейчас, noteOf(id) - id восстановленного раздела правил */
export function lessonsDiff(cur,raw,{ids=new Map(),have=new Set(),noteOf=x=>x,t=today()}={}){
  const out={}, known=new Set(cur.map(l=>l.id)), add=Object.entries(raw&&typeof raw==="object"&&!Array.isArray(raw)?raw:{}).map(([id,x])=>toLesson(id,x)).filter(l=>l&&!known.has(l.id)).sort((a,b)=>a.day-b.day);
  const take=(list,room)=>list.slice(0,Math.max(0,room)).forEach(l=>{ out[l.id]=fromLesson({...l,sets:l.sets.map(id=>have.has(id)?id:ids.get(id)||id),note:l.note&&noteOf(l.note)||""}); });
  take(upcoming(add,t),LESSON_MAX-upcoming(cur,t).length); take(past(add,t),PAST_MAX-past(cur,t).length);
  return out; }
export const nWords=n=>plural(n,"слово","слова","слов");
