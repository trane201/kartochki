export const firebaseConfig = window.FIREBASE_CONFIG || {};

/* Версия сайта - поднимать при каждом выпуске (и добавлять запись в changelog.json). Из неё же - имя кэша service worker
   (sw.js регистрируется как sw.js?v=APP_VERSION: новая версия - новый service worker и новый кэш), «Что нового» и данные обратной связи. */
export const APP_VERSION = "3.4";
// сравнение версий "1.10" > "1.9": >0 - a новее
export const verCmp = (a, b) => { const x=String(a||"0").split(".").map(Number), y=String(b||"0").split(".").map(Number);
  for(let i=0;i<Math.max(x.length,y.length);i++){ const d=(x[i]||0)-(y[i]||0); if(d) return d; } return 0; };
export const FB_VERSION = "10.12.2";
export const ADMIN_EMAIL = "trane201@mail.ru";   // наборы этого пользователя видны всем ("Общие наборы")
export const NEW_PER_DAY = 10;              // новых карточек в день на человека (ежедневный тест и «Повторение» по умолчанию)
export const MAX_CARDS = 2000;              // карточек в наборе - не больше (то же ограничение в firestore.rules)
export const PREVIEW_ROWS = 300;            // строк в предпросмотре редактора
export const SEARCH_MAX = 60;               // результатов поиска по карточкам
// запись в базу (saver.js): предельный срок от первого несохранённого ответа. При темпе 3 с на ответ в 16 с помещается 6 ответов -
// вместе со статистикой выходит не больше 1 записи на 5 ответов
export const PROGRESS_SAVE_MS = 16000, STAR_SAVE_MS = 700;   // звёздочка - редкое отдельное действие, ждать нечего
export const STATS_SAVE_MS = 120000;        // то же для счётчиков статистики (итог и уход со страницы пишут их сразу)
// список карточек на странице набора: первые строки - сразу, остальные - частями: на компьютере подряд в фоне, на телефоне -
// когда до конца нарисованного осталось меньше SET_ROWS_SCREENS экранов (2000 строк подряд занимали бы телефон на несколько секунд)
export const SET_ROWS_FIRST = 50, SET_ROWS_STEP = 50, SET_ROWS_PAUSE_MS = 16, SET_ROWS_SCREENS = 3;
export const MIX_MAX = 300;                  // пар перепутанных карточек храним не больше, лишние - самые старые
export const LOADING_SHOW_MS = 250;         // «Загрузка…» показывается, только если страница не открылась за это время
export const SOFT_REFRESH_MS = 400;         // тихое обновление страницы после изменения данных - не чаще
export const PREFETCH_DELAY_MS = 1500;      // через сколько после показа главной начинать фоновую предзагрузку
export const SW_CHECK_DELAY_MS = 4000;      // проверка новой версии сайта - через столько после запуска (не мешая загрузке данных)
export const SW_RETRY_MS = 2*60*1000;       // новая версия скачалась не целиком (её ещё выкладывают) - ещё раз через столько
export const SW_RETRIES = 5;                 // и не больше стольких раз подряд: сеть доставки GitHub обновляется до 10 минут
export const SW_RECHECK_MS = 30*60*1000;    // и при возвращении в приложение, если оно было свёрнуто дольше
export const $ = (s, r = document) => r.querySelector(s);
// система просит меньше движения: без анимаций и плавной прокрутки
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/* Лёгкие анимации (длительности и кривая - те же, что в app.css, --fast/--norm/--soft/--ease). Только transform и opacity; нажатий не ждут и не
   задерживают. frames - кадры; при «меньше движения» ничего не происходит. */
export const MOTION = {norm:200,soft:280,ease:"cubic-bezier(.2,.8,.2,1)"};
export const anim = (el, frames, o={}) => { if(el&&el.animate&&!calm()) el.animate(frames,{duration:MOTION.soft,easing:MOTION.ease,...o}); };
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const app = $("#app");

// act {label, run} - кнопка в плашке (тогда она держится дольше)
export function toast(msg, ms=2600, act=null){ const t=$("#toast"); t.textContent=msg; t.classList.toggle("act",!!act);
  if(act){ const s=document.createElement("span"); s.textContent=msg; t.replaceChildren(s); const b=document.createElement("button"); b.type="button"; b.textContent=act.label; b.onclick=act.run; t.append(b); }
  t.classList.add("on"); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove("on"),ms);
  t.onclick=()=>{ clearTimeout(toast.t); t.classList.remove("on"); }; }
// тонкая иконка со скруглёнными концами: d - контур, label - подпись для VoiceOver
export const icon=(d,label)=>`<svg class="ic" viewBox="0 0 24 24" ${label?`role="img" aria-label="${label}"`:'aria-hidden="true"'}><path d="${d}"/></svg>`;
// нажатая кнопка переключателя: вид и состояние для VoiceOver - вместе
export const onAttr = b => `class="${b?"on":""}" aria-pressed="${!!b}"`;
export const setOn = (el, b) => { el.classList.toggle("on",!!b); el.setAttribute("aria-pressed",String(!!b)); };
export function hash(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619);} return (h>>>0).toString(36); }
export function shuffle(a){ a=a.slice(); for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
export function plural(n, one, few, many){ const m10=n%10, m100=n%100; return n+" "+(m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<10||m100>=20)?few:many); }
export const rid = () => Math.random().toString(36).slice(2,10)+Date.now().toString(36);
export const sleep = ms => new Promise(r=>setTimeout(r,ms));
// ошибка Firebase или сети -> короткое объяснение по-русски
const ERR_RU={"permission-denied":"нет прав","unavailable":"нет связи с сервером","resource-exhausted":"превышен дневной лимит бесплатного тарифа - попробуйте завтра",
  "invalid-argument":"неверные данные","deadline-exceeded":"сервер не ответил вовремя","unauthenticated":"нужно войти заново","failed-precondition":"сайт открыт в другой вкладке"};
// ошибка с готовым текстом для пользователя (errText показывает его как есть, и без интернета)
export const userErr = (msg, x={}) => Object.assign(new Error(msg),{ru:true,...x});
export const errText = e => (e&&e.ru&&e.message) || ERR_RU[e&&e.code] || (navigator.onLine?(e&&e.message)||String(e):"нет интернета");
export const LS = {
  get(k, d){ try{ const v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch{ return d; } },
  // false - не записалось (хранилище браузера заполнено или запрещено); для данных пользователя это проверяют и сообщают
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ console.warn("localStorage",k,e); return false; } }
};
// числа для главной, сохранённые на устройстве для пользователя: показываются сразу, пока свежие считаются в фоне. Удаляются при выходе (store.js)
export const homeNums = (uid, patch) => { const k="kartochki_home_"+uid, v={...LS.get(k,{}),...patch}; if(patch) LS.set(k,v); return v; };
export const tzMs = () => new Date().getTimezoneOffset()*6e4;
export const today = () => Math.floor((Date.now()-tzMs())/864e5);              // номер текущего дня (локально)
export const dayStr = n => new Date(n*864e5).toISOString().slice(0,10);         // номер дня -> "2026-11-24"
export const fmtDay = n => new Date(n*864e5).toLocaleDateString("ru-RU",{day:"numeric",month:"short",timeZone:"UTC"});
// идёт занятие: статистика открывается поверх него, тихого обновления нет, об ошибке сообщает плашка (errors.js). Новый адрес занятия - сюда
export const inSession = () => /^#\/(study\/|numbers\/[a-z]|phrases\/go|daily|mix\/go|lesson\/[^/]+\/go)/.test(location.hash);
// открыта ли панель снизу (openSheet в ui.js): пока открыта, горячие клавиши и автоозвучка занятия молчат
export function sheetOpen(){ return !!document.getElementById("sheet"); }
