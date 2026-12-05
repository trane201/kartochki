import { renderHeader, route } from "./router.js";
import { saveSettings, settings } from "./settings.js";
import { setStore, setUser, store } from "./state.js";
import { bumpDay, flushStats, resetStatsPend, setStats, stats, statsPend } from "./stats.js";
import { demoStore, firebaseStore, moveGuestProgress, setCache } from "./store.js";
import { LS, app, errText, esc, firebaseConfig } from "./util.js";

import "./numbers.js";   // window.kartochkiNumbers - запись чисел для автотеста

/* ---------- Запуск ---------- */
// офлайн-режим: на https (сайт) и на localhost (проверка автотестом tests/test_offline.py)
if("serviceWorker" in navigator&&window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(()=>{});
window.addEventListener("hashchange",route);
window.addEventListener("pagehide",()=>{ try{ flushStats(); }catch{} });
(async()=>{
  try{ setStore(/^AIza/.test(firebaseConfig.apiKey)&&firebaseConfig.projectId?await firebaseStore(firebaseConfig):demoStore()); }
  catch(e){ console.error(e); app.innerHTML=`<div class="err">Не удалось подключиться к Firebase: ${esc(errText(e))}. Проверьте интернет и обновите страницу.</div>`; return; }
  let lastUid, authN=0;   // authN - номер смены пользователя: ответы, пришедшие после новой смены, устарели
  store.onAuth(async u=>{ const n=++authN, cur=()=>n===authN;
    setUser(u); setCache.clear(); renderHeader();
    if((u&&u.uid)!==lastUid){ lastUid=u&&u.uid; resetStatsPend(); }   // другой пользователь - его статистика начинается заново
    setStats({days:{},daily:{}});
    if(u){ try{ const pr=await store.getPrefs(); if(cur()&&typeof pr.beta==="boolean"){ settings.beta=pr.beta; saveSettings.beta=pr.beta; LS.set("kartochki_settings",settings); } }catch{} }
    try{ const s=await store.getStats(); if(!cur()) return; setStats({days:{...(s.days||{})},daily:{...(s.daily||{})}}); }catch{}
    if(!cur()) return;
    for(const [d,v] of Object.entries(statsPend)) bumpDay(stats.days,d,v.n,v.ok);   // ответы, ещё не дошедшие до сервера
    if(u&&!store.demo) await moveGuestProgress();
    if(cur()) route(); });
})();
