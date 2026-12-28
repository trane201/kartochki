import { installErrHandlers } from "./errors.js";
import { renderHeader, route, runCleanup, softRefresh } from "./router.js";
import { saveSettings, settings } from "./settings.js";
import { setStore, setUser, store } from "./state.js";
import { setLists } from "./stars.js";
import { loadStats, resetStatsPend, setStats } from "./stats.js";
import { demoStore, firebaseStore, localProg, moveGuestProgress, setCache } from "./store.js";
import { APP_VERSION, LS, SW_CHECK_DELAY_MS, SW_RECHECK_MS, SW_RETRIES, SW_RETRY_MS, app, errText, esc, firebaseConfig } from "./util.js";


/* ---------- Запуск ---------- */
// офлайн-режим: на https (сайт) и на localhost (проверка автотестом tests/test_offline.py)
installErrHandlers();   // ошибки во время занятия - плашка «Произошла ошибка» (errors.js)
if("serviceWorker" in navigator&&window.isSecureContext) setupSW();
/* Новая версия сайта: service worker отдаёт файлы из кэша сразу, а свежую версию проверяет в фоне - после запуска
   и при возвращении в приложение спустя время. Скачалась - плашка «обновить»; без нажатия новая версия включится
   при следующем открытии сайта. Посреди занятия страница сама не перезагружается.
   Файлы новой версии пришли не все (сайт ещё выкладывается, пропала сеть) - service worker её не сохраняет, сообщает "check-failed",
   пробуем ещё раз через SW_RETRY_MS, до SW_RETRIES раз; потом - при следующем открытии или возвращении в приложение. */
function setupSW(){
  const sw=navigator.serviceWorker, had=!!sw.controller;
  const ask=()=>{ if(sw.controller) sw.controller.postMessage("check"); };
  const reg=()=>sw.register("sw.js?v="+encodeURIComponent(APP_VERSION)).catch(e=>console.warn("service worker",e));   // новая версия сайта - новый service worker и кэш
  let tm=0, tries=0; const again=()=>{ clearTimeout(tm); if(tries<SW_RETRIES) tm=setTimeout(()=>{ tries++; reg(); ask(); },SW_RETRY_MS); };
  reg();
  setTimeout(ask,SW_CHECK_DELAY_MS);
  let hiddenAt=0;
  document.addEventListener("visibilitychange",()=>{ if(document.hidden) hiddenAt=Date.now(); else if(hiddenAt&&Date.now()-hiddenAt>SW_RECHECK_MS){ tries=0; barOff=false; ask(); } });
  sw.addEventListener("message",e=>{ if(e.data==="update-ready") updateBar(); else if(e.data==="check-failed") again(); else if(e.data==="applied") location.reload(); });
  // установился новый service worker: плашка - только если он новее открытой страницы (после «Обновить» страница уже новая)
  sw.addEventListener("controllerchange",()=>{ if(had&&swVersion()!==APP_VERSION) updateBar(); });
}
const swVersion=()=>{ try{ return new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get("v"); }catch{ return null; } };
// после обновления новая версия новее просмотренной - на главной откроется «Что нового» (onboard.js)
let barOff=false;   // плашку закрыли - до перезагрузки или возвращения в приложение не показываем
function updateBar(){
  if(barOff||document.getElementById("upd")) return;
  const d=document.createElement("div"); d.id="upd"; d.setAttribute("role","status");
  d.innerHTML=`<span>Доступна новая версия</span><button class="btn small primary" id="updgo">Обновить</button><button class="iconb" id="updx" aria-label="Позже" title="Позже - обновится при следующем открытии">×</button>`;
  document.body.appendChild(d);
  d.querySelector("#updgo").onclick=()=>{ runCleanup();   // дописываем прогресс
    const c=navigator.serviceWorker.controller; if(c){ c.postMessage("apply"); setTimeout(()=>location.reload(),1500); } else location.reload(); };
  d.querySelector("#updx").onclick=()=>{ barOff=true; d.remove(); };
}
window.addEventListener("hashchange",route);
document.addEventListener("touchstart",()=>{},{passive:true});   // без этого Safari на iPhone не показывает :active (отклик на нажатие)
// настройки из профиля (сейчас - переключатель беты): поменялись - перерисовываем открытую страницу
function loadPrefs(cur){ store.getPrefs().then(pr=>{
  if(cur()&&setLists(pr.starLists)) softRefresh();   // списки звёздочек изменились на другом устройстве
  if(cur()&&Array.isArray(pr.phOff)) import("./phrases.js").then(m=>{ if(String(pr.phOff)!==String([...m.phOff()].sort())) m.setPhOff(pr.phOff,true); });   // «Предложения»: выключенные наборы
  if(cur()&&typeof pr.beta==="boolean"&&pr.beta!==settings.beta){
  settings.beta=pr.beta; saveSettings.beta=pr.beta; LS.set("kartochki_settings",settings); softRefresh(); } },e=>console.warn("настройки профиля",e)); }
(async()=>{
  try{ setStore(/^AIza/.test(firebaseConfig.apiKey)&&firebaseConfig.projectId?await firebaseStore(firebaseConfig):demoStore()); }
  catch(e){ console.error(e); app.innerHTML=`<div class="err">Не удалось подключиться к Firebase: ${esc(errText(e))}. Проверьте интернет и обновите страницу.</div>`; return; }
  let lastUid, authN=0;   // authN - номер смены пользователя: ответы, пришедшие после новой смены, устарели
  store.onAuth(async u=>{ const n=++authN, cur=()=>n===authN;
    setUser(u); setCache.clear(); renderHeader();
    if((u&&u.uid)!==lastUid){ lastUid=u&&u.uid; resetStatsPend(); }   // другой пользователь - его статистика начинается заново
    setStats({days:{},daily:{}});
    // страница показывается сразу; настройки, статистика и перенос гостевого прогресса - в фоне (данные приходят из кэша подписок)
    loadStats(cur); route();
    if(u) loadPrefs(cur);
    if(u&&!store.demo&&localProg.list().length) moveGuestProgress().then(()=>{ if(cur()) softRefresh(); },e=>console.error(e));
  });
  // изменения с другого устройства: статистика пересчитывается, открытая страница (главная, набор, статистика) тихо обновляется
  store.onChange(kind=>{ if(kind==="stats") loadStats(()=>true); else if(kind==="prefs") loadPrefs(()=>true); else if(kind!=="notes"||location.hash==="#/rules") softRefresh(); });
})();
