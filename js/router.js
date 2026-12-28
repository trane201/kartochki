import { loadDeck } from "./deck.js";
import { alive, cleanup, nextPage, setAfterLogin, setCleanup, store, user } from "./state.js";
import { settings } from "./settings.js";
import { loadFSRS } from "./srs.js";
import { flushSaves } from "./saver.js";
import { ALL } from "./stars.js";
import { setCache } from "./store.js";
import { closeSheet, loading, openSheet } from "./ui.js";
import { $, PREFETCH_DELAY_MS, SOFT_REFRESH_MS, app, errText, esc, inSession, toast, sheetOpen } from "./util.js";
import { viewHome } from "./views/home.js";

/* Страницы и тренажёры загружаются по требованию: на первом экране (главная) их код не нужен */
// пока модуль грузится, пользователь мог уйти на другую страницу - тогда не показываем
const lazy=(path,name)=>(...a)=>{ const live=alive(); return import(path).then(m=>live()?m[name](...a):undefined); };
const viewLogin=lazy("./views/login.js","viewLogin"), viewEditor=lazy("./views/editor.js","viewEditor"),
  viewSet=lazy("./views/set.js","viewSet"), viewStats=lazy("./views/stats.js","viewStats"),
  viewDaily=lazy("./trainers/daily.js","viewDaily"), viewNumbers=lazy("./trainers/numbers.js","viewNumbers"), viewPhrases=lazy("./trainers/phrases.js","viewPhrases"),
  viewHelp=lazy("./views/help.js","viewHelp"), viewAdmin=lazy("./admin.js","viewAdmin"),
  viewImport=lazy("./views/import.js","viewImport"), viewRules=lazy("./views/rules.js","viewRules"),
  viewPairs=lazy("./views/pairs.js","viewPairs"), viewPairsGo=lazy("./trainers/pairs.js","viewPairsGo"),
  viewLesson=lazy("./views/lesson.js","viewLesson"), viewLessonGo=lazy("./trainers/lesson.js","viewLessonGo");
export const openFeedback=pre=>import("./feedback.js").then(m=>m.openFeedback(pre&&pre.text?pre:{}));
// режим занятия -> [модуль, функция]
const TRAINERS={cards:["cards","viewCards"],test:["basic","viewTest"],write:["basic","viewWrite"],listen:["basic","viewListen"],tones:["basic","viewTones"],
  review:["review","viewReview"],match:["match","viewMatch"],exam:["exam","viewExam"],endless:["endless","viewEndless"]};
const loadTrainer=mode=>{ const [f,fn]=TRAINERS[mode]||TRAINERS.cards; return import(`./trainers/${f}.js`).then(m=>m[fn]); };

/* ---------- Шапка ---------- */
export const openStats=()=>openSheet(root=>viewStats(root),null,{title:"Статистика",note:"",x:true,wide:true});
const STATS_SVG=`<svg class="hic" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`;
const OUT_SVG=`<svg class="hic" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 17l5-5-5-5M21 12H9"/></svg>`;
export function renderHeader(){
  if(!store) return;   // события online/offline могут прийти до запуска хранилища
  const h=$("#hdr");
  const off=navigator.onLine?"":`<span class="badge warn" title="Изменения сохранятся, когда появится интернет">офлайн</span>`;
  // на узком экране (до 440 px) «Статистика» и «Выйти» - значки (.hic), чтобы шапка была в одну строку
  const statsLink=(user||store.demo)?`<a class="btn ghost small hbtn" href="#/stats" id="hstats" title="Статистика" aria-label="Статистика"><span class="htx">Статистика</span>${STATS_SVG}</a>`:"";
  const help=`<a class="iconb helpb" href="#/help" id="hhelp" title="Как пользоваться" aria-label="Как пользоваться">?</a>`;   // помощь - рядом со статистикой
  if(store.demo) h.innerHTML=`${off}${statsLink}${help}<span class="badge">демо</span>`;
  else if(user) h.innerHTML=`${off}${statsLink}${help}<span class="who">${esc(user.email)}</span><button class="btn ghost small hbtn" id="out" title="Выйти" aria-label="Выйти"><span class="htx">Выйти</span>${OUT_SVG}</button>`;
  else h.innerHTML=`${off}${help}<a class="btn small" href="#/login">Войти</a>`;
  // во время занятия статистика открывается поверх него, занятие не прерывается
  const hst=$("#hstats"); if(hst) hst.onclick=e=>{ if(!inSession()) return; e.preventDefault(); e.stopPropagation(); openStats(); };
  const o=$("#out"); if(o) o.onclick=async()=>{
    runCleanup();   // дописываем прогресс и статистику, пока пользователь ещё вошёл
    o.disabled=true;
    try{ if(await store.signOut()===false){ o.disabled=false; return; } }catch(e){ o.disabled=false; return toast(`Не удалось выйти: ${errText(e)}`); }
    setCache.clear(); location.hash="#/"; };
}
window.addEventListener("online",()=>{ renderHeader(); toast("Снова онлайн - изменения синхронизируются"); });
window.addEventListener("offline",()=>{ renderHeader(); toast("Нет интернета - можно заниматься дальше, прогресс сохранится позже"); });
/* ---------- Маршруты ---------- */
// уход со страницы: снять обработчики, дописать прогресс; ошибка здесь не должна мешать переходу, но в журнал попадает
export function runCleanup(){ const f=cleanup; setCleanup(null); if(f) try{ f(); }catch(e){ console.error("уход со страницы",e); } flushSaves(); }
export let leaveGuard=null, curHash=location.hash;   // leaveGuard() -> true (или текст вопроса), если на странице есть несохранённые изменения
export const setLeaveGuard=f=>{ leaveGuard=f; };
window.addEventListener("beforeunload",e=>{ if(leaveGuard&&leaveGuard()){ e.preventDefault(); e.returnValue=""; } });
/* Состояние страницы хранится в её записи истории (history.state): выбранные наборы, прокрутка, откуда пришли.
   «Назад» (кнопка браузера или ссылка «←») возвращает страницу в том виде, в каком с неё ушли;
   новый переход (логотип, ссылка вперёд) - это новая запись, страница открывается в начальном виде. */
export const hs=()=>history.state||{};
export function setHs(patch){ try{ history.replaceState({...hs(),...patch},""); }catch{ /* Safari: не чаще 100 раз за 30 с - потеряется только прокрутка */ } }   // URL не меняется
export let scrollT=null;
window.addEventListener("scroll",()=>{ clearTimeout(scrollT); scrollT=setTimeout(()=>setHs({scroll:Math.round(scrollY)}),150); },{passive:true});
document.addEventListener("click",e=>{
  const a=e.target.closest&&e.target.closest("a[href^='#']"); if(!a) return;
  clearTimeout(scrollT); setHs({scroll:Math.round(scrollY)});   // прокрутку запоминаем до перехода
  // «←» туда, откуда пришли, - это шаг назад по истории, а не новая страница
  if(a.textContent.trim().startsWith("←")&&hs().from===a.getAttribute("href")&&history.length>1){ e.preventDefault(); history.back(); }
},true);
// страница перезагружается или закрывается: прерванная загрузка модуля страницы - не ошибка
let unloading=false; window.addEventListener("pagehide",()=>{ unloading=true; }); window.addEventListener("pageshow",()=>{ unloading=false; });
// несохранённые изменения (редактор, импорт): true - пользователь решил остаться
function stays(){
  const lg=leaveGuard&&location.hash!==curHash&&leaveGuard();
  if(!lg||confirm(typeof lg==="string"?lg:"Изменения в наборе не сохранены. Уйти без сохранения?")) return false;
  history.replaceState(null,"",curHash||"#/"); return true;
}
// закрыть всё, что осталось от прежней страницы: панель, приветствие, обработчики, несохранённые ответы
function leavePage(){
  leaveGuard=null; closeSheet(); clearTimeout(scrollT);
  const onb=document.getElementById("onb"); if(onb){ onb.remove(); document.documentElement.classList.remove("sheet-open"); }
  nextPage(); loading.quiet=false; runCleanup();
  loading.fade=!!app.firstElementChild&&!app.firstElementChild.classList.contains("skel");   // первый показ сайта - без проявления
}
// прокрутка «как было»: длинный список дорисовывается частями - повторяем, пока страница не станет достаточно длинной
function restoreScroll(y,live){
  if(!(y>0)) return; let n=0, was=0;
  const f=()=>{ if(!live()) return; window.scrollTo(0,y);
    const h=document.documentElement.scrollHeight; if(h>was){ was=h; n=0; }   // список ещё растёт - ждём, сколько нужно
    if(Math.abs(scrollY-y)>2&&++n<30) setTimeout(f,50); };
  requestAnimationFrame(f);
}
/* Адрес → страница: [показать(части адреса), кому, {scroll:true}]. Кому: "all" - без входа, "auth" - после входа (иначе - страница входа).
   scroll - при «назад» вернуть прокрутку. Пустой или незнакомый адрес - главная. */
const PAGES={
  login:[()=>viewLogin(),"all"], help:[p=>viewHelp(p[1]),"all"],
  feedback:[()=>location.replace("#/admin/feedback"),"all"],   // старый адрес - вкладка «Отзывы» панели
  admin:[p=>viewAdmin(p[1]||"users",p[2]&&decodeURIComponent(p[2])),"auth"],
  new:[()=>viewEditor(null),"auth"], edit:[p=>viewEditor(p[1]),"auth"], import:[()=>viewImport(),"auth"],
  stats:[()=>viewStats(),"all",{scroll:()=>true}], numbers:[p=>viewNumbers(p[1]),"all",{scroll:()=>true}],
  phrases:[p=>viewPhrases(p[1]),"auth",{scroll:p=>!p[1]}], rules:[p=>viewRules(p[1],p[2],p[3]),"auth",{scroll:p=>!p[1]}], daily:[()=>viewDaily(),"auth"],
  mix:[p=>p[1]==="go"?viewPairsGo():viewPairs(),"auth",{scroll:p=>!p[1]}],
  lesson:[p=>p[2]==="go"?viewLessonGo(p[1],p[3]==="quick"):viewLesson(p[1],p[2]),"auth",{scroll:p=>!p[1]}],
  set:[p=>p[2]?location.replace(`#/study/${p[1]}/${p[2]}`):viewSet(p[1]),"all",{scroll:p=>!p[2]}],
  study:[p=>viewStudy(decodeURIComponent(p[1]),p[2]||"cards",p[3]==="star"?p[4]||ALL:""),"all"]
};
const HOME=[async()=>{ await viewHome(true); prefetchLater(); },"all",{scroll:()=>true}];
const pageFor=p=>(p[0]==="set"||p[0]==="study")&&!p[1]?HOME:Object.hasOwn(PAGES,p[0]||"")?PAGES[p[0]]:HOME;
export async function route(){
  if(stays()) return;   // остаёмся в редакторе
  const prevHash=curHash; curHash=location.hash;
  leavePage();
  const hstate=hs(), live=alive();
  if(!hstate.v) setHs({v:1,from:prevHash!==location.hash?prevHash:(hstate.from||null)});   // новая запись: помним, откуда пришли
  window.scrollTo(0,0);
  const p=(location.hash.slice(1)||"/").split("/").filter(Boolean), [show,who,o={}]=pageFor(p);
  try{
    if(who==="auth"&&!needAuth()) return;
    await show(p);
    if(o.scroll&&o.scroll(p)) restoreScroll(hstate.scroll,live);
  }catch(e){
    if(!live()||unloading) return;   // страница уже сменилась или перезагружается (загрузка модуля прервана) - не ошибка
    console.error(e);
    app.innerHTML=`<div class="err">Не удалось открыть страницу: ${esc(e.offline?e.message:errText(e))}${navigator.onLine||e.offline?"":". Попробуйте, когда появится связь"}</div><p><a href="#/">На главную</a></p>`;
  }
}
/* Тихое обновление: данные изменились (другое устройство, сервер прислал свежее) - открытая главная, страница набора
   или статистика перерисовываются на месте, без «Загрузки» и без прыжка прокрутки. Во время занятия, в редакторе,
   при открытой панели, при правке карточки и при вводе текста - не трогаем. */
let softT=null;
export function softRefresh(){ clearTimeout(softT); softT=setTimeout(async()=>{
  const p=(location.hash.slice(1)||"/").split("/").filter(Boolean), ae=document.activeElement;
  if(inSession()||leaveGuard||sheetOpen()||app.querySelector(".cedit")||(ae&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)&&app.contains(ae))) return;
  if(p.length&&!(p[0]==="set"&&p[1]&&!p[2])&&p[0]!=="stats"&&!(["rules","mix","lesson"].includes(p[0])&&!p[1])) return;
  flushSaves();   // звёздочки, отмеченные на этой странице, - до перерисовки из общей копии данных
  const y=scrollY, live=alive(); loading.quiet=true;
  // quiet - до конца обновления: страницы загружаются через import(), и loading() вызывается позже; новый переход его снимает (route)
  try{ await (p[0]==="set"?viewSet(p[1]):p[0]==="stats"?viewStats():p[0]==="rules"?viewRules():p[0]==="mix"?viewPairs():p[0]==="lesson"?viewLesson():viewHome()); }catch(e){ console.error(e); }finally{ if(live()) loading.quiet=false; }
  if(live()&&Math.abs(scrollY-y)>2) window.scrollTo(0,y);
},SOFT_REFRESH_MS); }
/* Предзагрузка в фоне: когда главная показана и браузер свободен, качаем код тренажёров и страницы набора и ts-fsrs -
   первый переход в них не ждёт сети. На медленной сети и при «экономии трафика» - не качаем. */
let prefetched=false;
export function prefetchLater(){
  if(prefetched) return; prefetched=true;
  const c=navigator.connection; if(c&&(c.saveData||/2g/.test(c.effectiveType||""))) return;
  const idle=window.requestIdleCallback||(f=>setTimeout(f,1));
  setTimeout(()=>idle(()=>{ loadFSRS(); Promise.all(PREFETCH.map(f=>import(f).catch(()=>{ /* загрузится при переходе */ }))); if(store.warmNotes) store.warmNotes(); },{timeout:3000}),PREFETCH_DELAY_MS);
}
const PREFETCH=["./answers.js","./views/set.js","./trainers/basic.js","./trainers/cards.js","./trainers/review.js","./quiz.js","./trainers/daily.js","./views/stats.js","./views/rules.js"];
// пока открыт экран «Начать»: признаки карточек для похожих вариантов, карточки всех наборов (другие значения слов) и пары, которые путают; занятие их не ждёт
export const warmDeck=deck=>{ import("./similar.js").then(m=>m.warmFeats(deck.cards)); import("./same.js").then(m=>m.warmSame(deck)).catch(e=>console.warn("другие значения слов",e)); import("./pairs.js").then(m=>m.warmPairs(),e=>console.warn("что с чем перепутано",e)); };
export function needAuth(){ if(user) return true; setAfterLogin(location.hash); location.hash="#/login"; return false; }
export async function viewStudy(ids, mode, star){
  loading(); const lv=alive();
  const [deck,run]=await Promise.all([loadDeck(ids, star),loadTrainer(mode),loadFSRS()]); if(!lv()||!deck) return;
  if(settings.beta){ await (await import("./beta.js")).betaDeck(deck); if(!lv()) return; }   // научный режим: похожие варианты ответов
  if(!deck.cards.length){ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">В наборе нет карточек - сначала добавьте их.</div>`; return; }
  run(deck);
  warmDeck(deck);
}

