// Офлайн-режим и быстрый запуск: сайт и библиотеки Firebase кэшируются на устройстве.
// Файлы сайта (APP) отдаются сразу из кэша - страница открывается без ожидания сети. Новую версию service worker
// проверяет в фоне (сообщение "check" от страницы): скачивает все файлы сайта, и если что-то изменилось -
// складывает полный комплект в NEXT и сообщает странице ("update-ready" -> плашка «Доступна новая версия - обновить»).
// Новая версия включается целиком при следующем открытии страницы (или по кнопке «обновить»), а не посреди занятия,
// и старые файлы не смешиваются с новыми.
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
const MODULES = ["./js/answers.js","./js/calib.js","./js/daily.js","./js/beta.js","./js/admin.js", "./js/deck.js", "./js/errors.js", "./js/progfix.js", "./js/feedback.js", "./js/files.js", "./js/backup.js", "./js/conflict.js", "./js/size.js", "./js/import.js", "./js/hanzi.js", "./js/help-texts.js", "./js/tips.js", "./js/kinds.js", "./js/main.js", "./js/mix.js", "./js/onboard.js", "./js/pairs.js", "./js/lesson.js", "./js/trainers/lesson.js", "./js/views/lesson.js", "./js/similar.js",
  "./js/notes.js", "./js/numbers.js", "./js/phrases.js", "./js/pinyin.js", "./js/quiz.js", "./js/router.js", "./js/saver.js", "./js/settings.js",
  "./js/sfx.js", "./js/srs.js", "./js/stars.js", "./js/starsheet.js", "./js/state.js", "./js/stats.js", "./js/store.js",
  "./js/trainers/basic.js", "./js/trainers/cards.js", "./js/trainers/daily.js", "./js/trainers/endless.js", "./js/trainers/exam.js",
  "./js/trainers/match.js", "./js/trainers/numbers.js", "./js/trainers/pairs.js", "./js/trainers/phrases.js", "./js/trainers/review.js", "./js/tts.js", "./js/ui.js",
  "./js/util.js", "./js/views/editor.js", "./js/views/help.js", "./js/views/home.js", "./js/views/import.js", "./js/views/login.js", "./js/views/pairs.js", "./js/views/rules.js", "./js/views/set.js",
  "./js/views/stats.js"];
// файлы сайта - одна версия: обновляются только все вместе
const APP = ["./", "./index.html", "./css/app.css", "./config.js", "./icon-180.png", "./ts-fsrs.umd.js", "./changelog.json", ...MODULES];
// Всё, без чего сайт не запустится без интернета, сохраняем сразу при установке (банк «Предложений» - тоже: он не в APP,
// но новая версия сайта ставит новый кэш и скачивает его заново)
const PRECACHE = [...APP, FB + "firebase-app.js", FB + "firebase-auth.js", FB + "firebase-firestore.js",
  "./data/phrases.json", KAITI + "kaiti.css", KAITI + "kaiti-00.woff2", KAITI + "kaiti-01.woff2", KAITI + "kaiti-02.woff2", KAITI + "kaiti-03.woff2"];
const APP_URLS = new Set(APP.map(u => new URL(u, location).href));
// мимо HTTP-кэша браузера (GitHub Pages разрешает хранить файлы 10 минут): условный запрос, без изменений - короткий ответ 304.
// Годится только для вопроса «изменилось ли что-то»: сеть доставки GitHub Pages (CDN) после публикации ещё до 10 минут может
// отдавать часть файлов в старом виде, и комплект смешался бы (новая страница настроек со старым модулем).
const fresh = u => new Request(u, { cache: "no-cache" });
// Для сохранения в кэш - всегда с сервера: уникальный адрес (?_=метка) мимо CDN и мимо HTTP-кэша браузера.
// В кэш файл кладётся под обычным адресом.
async function origin(u, stamp) {
  const url = new URL(u, location); url.searchParams.set("_", stamp);
  const r = await fetch(new Request(url, { cache: "no-store" }));
  if (!r.ok) throw new Error(u);
  return r;
}

self.addEventListener("install", e => {
  self.skipWaiting();
  // по одному файлу: если какой-то не скачался, остальные всё равно сохранятся
  const stamp = Date.now();
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(PRECACHE.map(u => (u.startsWith("http") ? c.add(u) : origin(u, stamp).then(r => c.put(u, r))).catch(() => {})))));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== NEXT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// скачанная в фоне новая версия становится текущей (при открытии страницы или по кнопке «обновить»)
async function applyNext() {
  if (!(await caches.has(NEXT))) return false;
  const next = await caches.open(NEXT), live = await caches.open(CACHE);
  const reqs = await next.keys();
  await Promise.all(reqs.map(async r => live.put(r, await next.match(r))));
  await caches.delete(NEXT);
  return true;
}

// проверка новой версии: все файлы сайта - условными запросами; изменилось хоть что-то (или какого-то файла нет в кэше) -
// полный комплект заново с сервера (origin, мимо CDN) в NEXT. Ни один файл не попадает в текущий кэш по отдельности.
let checking = null;
function check() {
  return checking ||= (async () => {
    const got = await Promise.all(APP.map(async u => { const r = await fetch(fresh(u)); if (!r.ok) throw new Error(u); return [u, r]; }));
    const live = await caches.open(CACHE);
    let changed = false;
    for (const [u, r] of got) {
      const old = await live.match(u);
      if (!old || await old.text() !== await r.text()) { changed = true; break; }
    }
    if (!changed) return;
    const stamp = Date.now();
    const set = await Promise.all(APP.map(async u => [u, await origin(u, stamp)]));
    // CDN мог отдать старую копию, а в кэше уже новая - тогда обновлять нечего
    let same = true;
    for (const [u, r] of set) { const old = await live.match(u); if (!old || await old.text() !== await r.clone().text()) { same = false; break; } }
    if (same) return;
    await caches.delete(NEXT);
    const next = await caches.open(NEXT);
    await Promise.all(set.map(([u, r]) => next.put(u, r)));
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage("update-ready");
  })().catch(() => {}).finally(() => { checking = null; });
}

self.addEventListener("message", e => {
  if (e.data === "check") e.waitUntil(check());
  else if (e.data === "apply") e.waitUntil(applyNext().then(() => e.source && e.source.postMessage("applied")));
});

// из кэша; нет в кэше - из сети с сохранением; без сети - страница вместо страницы, остальное - ошибка
async function fromCache(req, refresh) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req, { ignoreSearch: true });
  const net = () => fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; });
  if (hit) { if (refresh) net().catch(() => {}); return hit; }
  return net().catch(async () => {
    if (req.mode === "navigate") { const r = await c.match("./"); if (r) return r; }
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
    else if (req.mode === "navigate" && APP_URLS.has(url.origin + url.pathname)) e.respondWith(applyNext().catch(() => {}).then(() => fromCache(new Request("./"), false)));
    else if (APP_URLS.has(url.origin + url.pathname)) e.respondWith(fromCache(req, false));     // версия сайта обновляется целиком (check)
    else e.respondWith(fromCache(req, true));   // остальное (hanzi.json, xlsx и др.): из кэша, в фоне - свежая копия
  } else if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    // версия библиотеки зашита в адрес, поэтому можно брать из кэша
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});
