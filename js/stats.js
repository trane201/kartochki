import { store } from "./state.js";
import { STATS_SAVE_MS, dayStr, today } from "./util.js";

/* ---------- Статистика занятий ---------- */
export let stats={days:{},daily:{}}, statsPend={}, statsDirty=null;   // statsPend - ответы, ещё не отправленные на сервер
export const setStats=v=>{ stats=v; };
export const resetStatsPend=()=>{ statsPend={}; };
export function bumpDay(days,d,n,ok){ const c=days[d]||{n:0,ok:0}; days[d]={n:c.n+n,ok:c.ok+ok}; }
export function recordAnswer(ok, fix){                    // fix - «засчитать»: ответ уже учтён как неверный, добавляем только «верно»
  const d=dayStr(today()), n=fix?0:1, k=ok?1:0;
  bumpDay(stats.days,d,n,k); bumpDay(statsPend,d,n,k);
  clearTimeout(statsDirty); statsDirty=setTimeout(flushStats,STATS_SAVE_MS);
}
export function flushStats(){ clearTimeout(statsDirty); statsDirty=null; if(!Object.keys(statsPend).length) return; const p=statsPend; statsPend={}; store.saveStats(p); }
export function streak(){ let n=0, d=today(); if(!stats.days[dayStr(d)]) d--; while(stats.days[dayStr(d)]?.n){ n++; d--; } return n; }

// статистика с сервера (из подписки) + ответы, ещё не дошедшие до сервера; statsReady - для страницы статистики
let statsDone; export let statsReady=Promise.resolve();
export function loadStats(cur){ statsReady=new Promise(r=>statsDone=r); const done=statsDone;
  store.getStats().then(s=>{ if(!cur()) return; const days={...(s.days||{})};
    for(const [d,v] of Object.entries(statsPend)) bumpDay(days,d,v.n,v.ok);
    setStats({days,daily:{...(s.daily||{})}}); },e=>console.warn("статистика",e)).finally(done); }
