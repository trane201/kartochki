import { loadDeck } from "./deck.js";
import { cleanup, setAfterLogin, setCleanup, store, user } from "./state.js";
import { flushStats } from "./stats.js";
import { setCache } from "./store.js";
import { closeSheet, loading, openSheet } from "./ui.js";
import { $, app, errText, esc, toast } from "./util.js";
import { viewHome } from "./views/home.js";

/* Страницы и тренажёры загружаются по требованию: на первом экране (главная) их код не нужен */
// пока модуль грузится, пользователь мог уйти на другую страницу - тогда не показываем
const lazy=(path,name)=>(...a)=>{ const live=alive(); return import(path).then(m=>live()?m[name](...a):undefined); };
const viewLogin=lazy("./views/login.js","viewLogin"), viewEditor=lazy("./views/editor.js","viewEditor"),
  viewSet=lazy("./views/set.js","viewSet"), viewStats=lazy("./views/stats.js","viewStats"),
  viewDaily=lazy("./trainers/daily.js","viewDaily"), viewNumbers=lazy("./trainers/numbers.js","viewNumbers");
// режим занятия -> [модуль, функция]
const TRAINERS={cards:["cards","viewCards"],test:["basic","viewTest"],write:["basic","viewWrite"],listen:["basic","viewListen"],tones:["basic","viewTones"],
  review:["review","viewReview"],match:["match","viewMatch"],exam:["exam","viewExam"],endless:["endless","viewEndless"]};
const loadTrainer=mode=>{ const [f,fn]=TRAINERS[mode]||TRAINERS.cards; return import(`./trainers/${f}.js`).then(m=>m[fn]); };

/* ---------- Шапка ---------- */
export const inSession=()=>/^#\/(study\/|numbers\/[a-z]|daily)/.test(location.hash);
export const openStats=()=>openSheet(root=>viewStats(root),null,{title:"Статистика",note:"",x:true,wide:true});
export function renderHeader(){
  if(!store) return;   // события online/offline могут прийти до запуска хранилища
  const h=$("#hdr");
  const off=navigator.onLine?"":`<span class="badge warn" title="Изменения сохранятся, когда появится интернет">офлайн</span>`;
  const statsLink=(user||store.demo)?`<a class="btn ghost small" href="#/stats" id="hstats">Статистика</a>`:"";
  if(store.demo) h.innerHTML=`${off}${statsLink}<span class="badge">демо</span>`;
  else if(user) h.innerHTML=`${off}${statsLink}<span class="who">${esc(user.email)}</span><button class="btn ghost small" id="out">Выйти</button>`;
  else h.innerHTML=`${off}<a class="btn small" href="#/login">Войти</a>`;
  // во время занятия статистика открывается поверх него, занятие не прерывается
  const hst=$("#hstats"); if(hst) hst.onclick=e=>{ if(!inSession()) return; e.preventDefault(); e.stopPropagation(); openStats(); };
  const o=$("#out"); if(o) o.onclick=async()=>{
    if(cleanup){ try{ cleanup(); }catch{} setCleanup(null); }   // дописываем прогресс и статистику, пока пользователь ещё вошёл
    flushStats(); o.disabled=true;
    try{ if(await store.signOut()===false){ o.disabled=false; return; } }catch(e){ o.disabled=false; return toast(`Не удалось выйти: ${errText(e)}`); }
    setCache.clear(); location.hash="#/"; };
}
window.addEventListener("online",()=>{ renderHeader(); toast("Снова онлайн - изменения синхронизируются"); });
window.addEventListener("offline",()=>{ renderHeader(); toast("Нет интернета - можно заниматься дальше, прогресс сохранится позже"); });
/* ---------- Маршруты ---------- */
export let routeId=0;
export const alive=()=>{ const r=routeId; return ()=>r===routeId; };   // отложенные действия выполняются, только если страница не сменилась
export let leaveGuard=null, curHash=location.hash;   // leaveGuard() -> true, если на странице есть несохранённые изменения
export const setLeaveGuard=f=>{ leaveGuard=f; };
window.addEventListener("beforeunload",e=>{ if(leaveGuard&&leaveGuard()){ e.preventDefault(); e.returnValue=""; } });
/* Состояние страницы хранится в её записи истории (history.state): выбранные наборы, прокрутка, откуда пришли.
   «Назад» (кнопка браузера или ссылка «←») возвращает страницу в том виде, в каком с неё ушли;
   новый переход (логотип, ссылка вперёд) - это новая запись, страница открывается в начальном виде. */
export const hs=()=>history.state||{};
export function setHs(patch){ try{ history.replaceState({...hs(),...patch},""); }catch{} }   // URL не меняется
export let scrollT=null;
window.addEventListener("scroll",()=>{ clearTimeout(scrollT); scrollT=setTimeout(()=>setHs({scroll:Math.round(scrollY)}),150); },{passive:true});
document.addEventListener("click",e=>{
  const a=e.target.closest&&e.target.closest("a[href^='#']"); if(!a) return;
  clearTimeout(scrollT); setHs({scroll:Math.round(scrollY)});   // прокрутку запоминаем до перехода
  // «←» туда, откуда пришли, - это шаг назад по истории, а не новая страница
  if(a.textContent.trim().startsWith("←")&&hs().from===a.getAttribute("href")&&history.length>1){ e.preventDefault(); history.back(); }
},true);
export async function route(){
  if(leaveGuard&&location.hash!==curHash&&leaveGuard()&&!confirm("Изменения в наборе не сохранены. Уйти без сохранения?")){
    history.replaceState(null,"",curHash||"#/"); return; }   // остаёмся в редакторе
  const prevHash=curHash;
  leaveGuard=null; curHash=location.hash;
  closeSheet(); clearTimeout(scrollT);
  const hstate=hs(), savedScroll=hstate.scroll;
  if(!hstate.v) setHs({v:1,from:prevHash!==location.hash?prevHash:(hstate.from||null)});   // новая запись: помним, откуда пришли
  routeId++;
  if(cleanup){ try{ cleanup(); }catch{} setCleanup(null); }
  const p=(location.hash.slice(1)||"/").split("/").filter(Boolean), live=alive();
  window.scrollTo(0,0);
  const restoreScroll=()=>{ if(live()&&savedScroll>0) requestAnimationFrame(()=>{ if(live()) window.scrollTo(0,savedScroll); }); };
  try{
    if(p[0]==="login") return await viewLogin();
    if(p[0]==="new") return needAuth()&&await viewEditor(null);
    if(p[0]==="edit") return needAuth()&&await viewEditor(p[1]);
    if(p[0]==="stats"){ await viewStats(); return restoreScroll(); }
    if(p[0]==="numbers"){ await viewNumbers(p[1]); return restoreScroll(); }
    if(p[0]==="daily"){ if(!user) return needAuth(); return await viewDaily(); }
    if(p[0]==="set"&&p[1]){ if(p[2]) return location.replace(`#/study/${p[1]}/${p[2]}`); await viewSet(p[1]); return restoreScroll(); }
    if(p[0]==="study"&&p[1]) return await viewStudy(decodeURIComponent(p[1]), p[2]||"cards", p[3]==="star");
    await viewHome(true); return restoreScroll();
  }catch(e){
    console.error(e);
    if(!live()) return;
    app.innerHTML=`<div class="err">Не удалось открыть страницу: ${esc(e.offline?e.message:errText(e))}${navigator.onLine||e.offline?"":". Попробуйте, когда появится связь"}</div><p><a href="#/">На главную</a></p>`;
  }
}
export function needAuth(){ if(user) return true; setAfterLogin(location.hash); location.hash="#/login"; return false; }
export async function viewStudy(ids, mode, star){
  loading(); const lv=alive();
  const [deck,run]=await Promise.all([loadDeck(ids, star),loadTrainer(mode)]); if(!lv()||!deck) return;
  if(!deck.cards.length){ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">В наборе нет карточек - сначала добавьте их.</div>`; return; }
  const prev=cleanup;
  run(deck);
  const inner=cleanup;
  const onHide=()=>{ deck.flushAll(); flushStats(); };
  document.addEventListener("visibilitychange",onHide);
  setCleanup(()=>{ inner&&inner(); prev&&prev(); onHide(); document.removeEventListener("visibilitychange",onHide); });
}

