// Офлайн-режим и быстрый запуск: сайт и библиотеки Firebase кэшируются на устройстве.
// Файлы сайта (APP) отдаются сразу из кэша - страница открывается без ожидания сети. Новую версию service worker
// проверяет в фоне (сообщение "check" от страницы): скачивает files.json (версия и SHA-256 каждого файла), и если файлы сайта
// другие - складывает полный комплект в NEXT и сообщает странице ("update-ready" -> плашка «Доступна новая версия - обновить»).
// Комплект сохраняется, только если сошлись суммы всех файлов: пока GitHub Pages выкладывает новую версию, часть файлов приходит
// старой. Не сошлось - работает прежняя версия, страница повторит проверку ("check-failed", main.js).
// Новая версия включается целиком при следующем открытии страницы (или по кнопке «обновить»), а не посреди занятия.
// Версия сайта приходит в адресе: страница регистрирует sw.js?v=APP_VERSION (js/util.js). Новая версия - новый адрес,
// браузер ставит новый service worker, он кэширует сайт заново в новый кэш, а старые кэши удаляет.
const VERSION = new URL(location).searchParams.get("v") || "0";
const CACHE = "kartochki-" + VERSION;
const NEXT = CACHE + "-next";
// Версия Firebase должна совпадать с FB_VERSION в js/util.js и с адресом в index.html
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
// Рукописный шрифт кайшу (fonts/kaiti/, 46 частей по unicode-range, самые частые знаки - в первых частях):
// CSS и первые 4 части (~600 самых частых иероглифов) сохраняем сразу, остальные части - по мере того, как встречаются знаки.
// Части шрифта берутся из кэша (при изменении шрифта поднять APP_VERSION).
const KAITI = "./fonts/kaiti/";
// Модули приложения (js/) - все, включая тренажёры, которые грузятся по требованию:
// иначе без интернета не открылся бы тренажёр, в который ещё не заходили. Новый модуль - добавить сюда.
const MODULES = ["./js/answers.js","./js/calib.js","./js/daily.js","./js/beta.js","./js/admin.js", "./js/deck.js", "./js/errors.js", "./js/progfix.js", "./js/feedback.js", "./js/files.js", "./js/backup.js", "./js/conflict.js", "./js/size.js", "./js/import.js", "./js/hanzi.js", "./js/help-texts.js", "./js/tips.js", "./js/kinds.js", "./js/main.js", "./js/mix.js", "./js/onboard.js", "./js/pairs.js", "./js/lesson.js", "./js/trainers/lesson.js", "./js/views/lesson.js", "./js/similar.js", "./js/senses.js", "./js/same.js",
  "./js/notes.js", "./js/numbers.js", "./js/phrases.js", "./js/pinyin.js", "./js/quiz.js", "./js/router.js", "./js/saver.js", "./js/settings.js",
  "./js/sfx.js", "./js/srs.js", "./js/stars.js", "./js/starsheet.js", "./js/state.js", "./js/stats.js", "./js/store.js",
  "./js/trainers/basic.js", "./js/trainers/cards.js", "./js/trainers/daily.js", "./js/trainers/endless.js", "./js/trainers/exam.js",
  "./js/trainers/match.js", "./js/trainers/numbers.js", "./js/trainers/pairs.js", "./js/trainers/phrases.js", "./js/trainers/review.js", "./js/tts.js", "./js/ui.js",
  "./js/util.js", "./js/views/editor.js", "./js/views/help.js", "./js/views/home.js", "./js/views/import.js", "./js/views/login.js", "./js/views/pairs.js", "./js/views/rules.js", "./js/views/set.js",
  "./js/views/stats.js"];
// Файлы сайта - одна версия: обновляются только все вместе. Изменился любой из них - пересобрать files.json: python tools/build_files.py
const LIST = "./files.json";
const APP = ["./", "./index.html", "./css/app.css", "./config.js", "./icon-180.png", "./ts-fsrs.umd.js", "./changelog.json", LIST, ...MODULES];
// Библиотеки, банк и первые части шрифта - тоже сразу при установке, но по одному: сайт работает и без них (банк «Предложений» - тоже: он не в APP,
// но новая версия сайта ставит новый кэш и скачивает его заново)
const EXTRA = [FB + "firebase-app.js", FB + "firebase-auth.js", FB + "firebase-firestore.js",
  "./data/phrases.json", KAITI + "kaiti.css", KAITI + "kaiti-00.woff2", KAITI + "kaiti-01.woff2", KAITI + "kaiti-02.woff2", KAITI + "kaiti-03.woff2"];
const APP_URLS = new Set(APP.map(u => new URL(u, location).href));
// Всегда с сервера: уникальный адрес (?_=метка) мимо сети доставки GitHub Pages (CDN до 10 минут отдаёт старые копии) и мимо
// HTTP-кэша браузера. В кэш файл кладётся под обычным адресом.
async function origin(u, stamp) {
  const url = new URL(u, location); url.searchParams.set("_", stamp);
  const r = await fetch(new Request(url, { cache: "no-store" }));
  if (!r.ok) throw new Error(u);
  return r;
}
const sum = async r => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.clone().arrayBuffer()))].map(x => x.toString(16).padStart(2, "0")).join("");
/* Файл сайта хранится и отдаётся с «no-cache» вместо «max-age=600» GitHub Pages: иначе после «Обновить» браузер берёт уже загруженные модули из
   своей памяти, мимо service worker'а, - и новые файлы снова работают вместе со старыми */
const own = r => r.headers.get("Cache-Control") === "no-cache" ? r : new Response(r.body, { headers: { "Content-Type": r.headers.get("Content-Type") || "", "Cache-Control": "no-cache" } });
// список файлов с сервера: {text, version, files: {адрес: сумма}}
async function getList(stamp) {
  const text = await (await origin(LIST, stamp)).text(), { version, files } = JSON.parse(text);
  if (!version || !files || !files["./"]) throw new Error(LIST);
  return { text, version, files };
}
// есть ли в кэше name все файлы списка с верными суммами
async function fits(name, list) {
  if (!(await caches.has(name))) return false;
  const c = await caches.open(name);
  for (const [u, want] of Object.entries(list.files)) { const r = await c.match(u); if (!r || await sum(r) !== want) return false; }
  return true;
}
/* Полный комплект по списку → кэш name. Файл, который уже есть на устройстве с верной суммой, не скачивается. Хотя бы один не скачался или не
   сошёлся - исключение, и ничего не сохраняется. files.json - последним: кэш без него - неоконченный */
async function saveSet(name, list, stamp) {
  const have = await Promise.all((await caches.keys()).filter(k => k.startsWith("kartochki-")).map(k => caches.open(k)));
  const set = await Promise.all(Object.entries(list.files).map(async ([u, want]) => {
    for (const c of have) { const r = await c.match(u); if (r && await sum(r) === want) return [u, r]; }
    const r = await origin(u, stamp); if (await sum(r) !== want) throw new Error("не та версия: " + u);
    return [u, r]; }));
  await caches.delete(name);
  try {
    const c = await caches.open(name);
    await Promise.all(set.map(([u, r]) => c.put(u, own(r))));
    await c.put(LIST, new Response(list.text, { headers: { "Content-Type": "application/json" } }));
  } catch (e) { await caches.delete(name); throw e; }   // кончилось место
}
const tell = async msg => { for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage(msg); };

const OTHER = "на сервере другая версия";
/* Установка. Тот же адрес (?v=) у работающего service worker'а - изменился только код sw.js, а файлы этой версии уже есть и, возможно, открыты:
   их не трогаем, новую версию найдёт check(). Иначе нужен полный комплект своей версии: не сошёлся - установка не удалась, работает прежний
   service worker со своим кэшем, страница попробует ещё раз (main.js). На сервере уже другая версия - пробовать незачем: её найдёт check() */
async function install() {
  const live = self.registration.active, stamp = Date.now();
  if (live && live.scriptURL === location.href && await (await caches.open(CACHE)).match("./")) return;
  try {
    const list = await getList(stamp); if (list.version !== VERSION) throw new Error(OTHER);
    await saveSet(CACHE, list, stamp);
  } catch (e) { if (e.message !== OTHER) await tell("check-failed"); throw e; }
  const c = await caches.open(CACHE);
  await Promise.all(EXTRA.map(async u => { if (!(await c.match(u))) await (u.startsWith("http") ? c.add(u) : origin(u, stamp).then(r => c.put(u, r))); }).map(p => p.catch(() => {})));
}
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(install()); });

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== NEXT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// скачанная в фоне новая версия становится текущей (при открытии страницы или по кнопке «обновить»)
async function applyNext() {
  if (!(await caches.has(NEXT))) return false;
  const next = await caches.open(NEXT), live = await caches.open(CACHE);
  // без files.json - неоконченный комплект или скачанный прежним service worker'ом (до 3.4 суммы не проверялись)
  if (!(await next.match(LIST))) { await caches.delete(NEXT); return false; }
  const reqs = await next.keys();
  await Promise.all(reqs.map(async r => live.put(r, await next.match(r))));
  await caches.delete(NEXT);
  return true;
}

// проверка новой версии: файлы в текущем кэше не такие, как в files.json на сервере, - полный комплект в NEXT.
// Ни один файл не попадает в текущий кэш по отдельности. Не вышло (выкладка не закончена, нет сети) - false: страница спросит ещё раз
let checking = null;
function check() {
  return checking ||= (async () => {
    const stamp = Date.now(), list = await getList(stamp);
    if (await fits(CACHE, list)) { await caches.delete(NEXT); return true; }
    if (!(await (await caches.open(CACHE)).match("./"))) { await saveSet(CACHE, list, stamp); return true; }   // система стёрла кэш: восстанавливаем, обновлять нечего
    if (!(await fits(NEXT, list))) await saveSet(NEXT, list, stamp);
    await tell("update-ready"); return true;
  })().catch(() => false).finally(() => { checking = null; });
}

self.addEventListener("message", e => {
  if (e.data === "check") e.waitUntil(check().then(ok => { if (!ok && e.source) e.source.postMessage("check-failed"); }));
  else if (e.data === "apply") e.waitUntil(applyNext().then(ok => ok || check().then(applyNext)).then(() => e.source && e.source.postMessage("applied")));
});

// из кэша; нет в кэше - из сети с сохранением; без сети - страница вместо страницы, остальное - ошибка.
// Файл сайта (site) по отдельности не сохраняется: он мог быть уже другой версии
async function fromCache(req, refresh, site) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req, { ignoreSearch: true });
  const net = () => fetch(req).then(res => { if (res.ok && !site) c.put(req, res.clone()); return res; });
  if (hit) { if (refresh) net().catch(() => {}); return site ? own(hit) : hit; }
  return net().catch(async () => {
    if (req.mode === "navigate") { const r = await c.match("./"); if (r) return own(r); }
    return new Response("", { status: 504, statusText: "Offline" });
  });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    if (url.pathname.includes("/fonts/kaiti/")) e.respondWith(fromCache(req, false));              // части шрифта не меняются
    else if (url.pathname.includes("/lib/")) e.respondWith(fromCache(req, false));             // библиотеки импорта (Excel .xls, Anki .apkg): грузятся при первом выборе файла, дальше - из кэша, без сети
    else if (req.mode === "navigate" && APP_URLS.has(url.origin + url.pathname)) e.respondWith(applyNext().catch(() => {}).then(() => fromCache(new Request("./"), false, true)));
    else if (APP_URLS.has(url.origin + url.pathname) || /\/(js|css)\/[^?]*$/.test(url.pathname)) e.respondWith(fromCache(req, false, true));     // версия сайта обновляется целиком (check)
    else e.respondWith(fromCache(req, true));   // остальное (hanzi.json, xlsx и др.): из кэша, в фоне - свежая копия
  } else if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    // версия библиотеки зашита в адрес, поэтому можно брать из кэша
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});
