import { saveSoon } from "./saver.js";
import { store } from "./state.js";
import { STATS_SAVE_MS, dayStr, today } from "./util.js";

/* ---------- Статистика занятий ---------- */
/* stats: days{день:{n - ответов, ok - верных, nw - новых карточек}}, daily{день:{runs:[…]}}, cal - счётчики личной поправки (calib.js).
   statsPend - то, что ещё не отправлено на сервер: {days, cal, mix}. Всё уходит одной записью и только прибавлением (increment).
   mix - пары перепутанных карточек, отдельный документ meta/mix: pairs{"a|b":{a, b - термины по алфавиту, k - тип набора, n - сколько раз
   перепутаны, s - из них при вводе и в «Подборе», at - день последней ошибки (номер), r - в скольких днях потом различили верно, rd - последний
   такой день}}, не больше MIX_MAX пар. Правила пар - pairs.js. */
const noPend=()=>({days:{},cal:{},mix:{}});
export let stats={days:{},daily:{}}, statsPend=noPend();
export const setStats=v=>{ stats=v; };
export const resetStatsPend=()=>{ statsPend=noPend(); };
export function bumpDay(days,d,n,ok,nw=0){ const c=days[d]||{n:0,ok:0}; days[d]={...c,n:c.n+n,ok:c.ok+ok,...(nw?{nw:(c.nw||0)+nw}:{})}; }
const bumpCal=(cal,k,n,ok)=>{ const c=cal[k]||{n:0,ok:0}; cal[k]={n:c.n+n,ok:c.ok+ok}; };
export function recordAnswer(ok, fix){                    // fix - «засчитать»: ответ уже учтён как неверный, добавляем только «верно»
  const d=dayStr(today()), n=fix?0:1, k=ok?1:0;
  bumpDay(stats.days,d,n,k); bumpDay(statsPend.days,d,n,k);
  saveSoon(flushStats,STATS_SAVE_MS);
}
// новая карточка (первый ответ по ней) и ответ для личной поправки: пишутся вместе с ответом, отдельной записи в базу нет
export function recordNew(){ const d=dayStr(today()); bumpDay(stats.days,d,0,0,1); bumpDay(statsPend.days,d,0,0,1); saveSoon(flushStats,STATS_SAVE_MS); }
export function recordCal(key,n,ok){ const k=ok?1:0; bumpCal(stats.cal||={},key,n,k); bumpCal(statsPend.cal,key,n,k); saveSoon(flushStats,STATS_SAVE_MS); }
// изменение пары p - {a,b,k}: в d числа n и s прибавляются, at, r и rd заменяются. Ошибка и её отмена («засчитать») до записи гасят друг друга
export function pendMix(key,{a,b,k},{n=0,s=0,...d}){ const m=statsPend.mix, c=m[key]||{a,b,k,n:0,s:0}, v={...c,...d,n:c.n+n,s:c.s+s};
  if(!v.n&&!v.s) delete v.at; if(v.n||v.s||v.rd) m[key]=v; else delete m[key]; saveSoon(flushStats,STATS_SAVE_MS); }
export const newToday=()=>(stats.days[dayStr(today())]||{}).nw||0;   // сколько новых карточек сегодня уже начато
/* Порция «Повторения» по умолчанию - медиана числа ответов в день за последние 14 дней (сегодняшний неполный день не считается),
   15-50, кратно 5. Меньше 3 дней с занятиями - 20. */
export const PORTION={days:14,active:3,dflt:20,min:15,max:50};
export function dayPortion(days=stats.days){
  const t=today(), a=[...Array(PORTION.days)].map((_,k)=>(days[dayStr(t-1-k)]||{}).n||0).filter(n=>n>0).sort((x,y)=>x-y), m=a.length>>1;
  if(a.length<PORTION.active) return PORTION.dflt;
  return Math.min(PORTION.max,Math.max(PORTION.min,Math.round((a.length%2?a[m]:(a[m-1]+a[m])/2)/5)*5));
}
export function flushStats(){ if(Object.values(statsPend).every(x=>!Object.keys(x).length)) return; const p=statsPend; statsPend=noPend(); store.saveStats(p); }
export function streak(){ let n=0, d=today(); if(!stats.days[dayStr(d)]) d--; while(stats.days[dayStr(d)]?.n){ n++; d--; } return n; }

// статистика с сервера (из подписки) + ответы, ещё не дошедшие до сервера; statsReady - для страницы статистики
let statsDone; export let statsReady=Promise.resolve();
export function loadStats(cur){ statsReady=new Promise(r=>statsDone=r); const done=statsDone;
  store.getStats().then(s=>{ if(!cur()) return; const days={...(s.days||{})}, cal={...(s.cal||{})};
    for(const [d,v] of Object.entries(statsPend.days)) bumpDay(days,d,v.n,v.ok,v.nw);
    for(const [k,v] of Object.entries(statsPend.cal)) bumpCal(cal,k,v.n,v.ok);
    setStats({days,daily:{...(s.daily||{})},cal}); },e=>console.warn("статистика",e)).finally(done); }
