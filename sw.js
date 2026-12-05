// Офлайн-режим: сайт и библиотеки Firebase кэшируются на устройстве.
// Страница, стили и модули - «сначала сеть»: при интернете всегда свежая версия, без него - из кэша.
const CACHE = "kartochki-v6";
// Версия Firebase должна совпадать с FB_VERSION в js/util.js
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
// Всё, без чего сайт не запустится без интернета, сохраняем сразу при установке,
// а не при следующем визите: иначе без связи сайт открылся бы в демо-режиме без данных.
// Рукописный шрифт кайшу (fonts/kaiti/, 46 частей по unicode-range, самые частые знаки - в первых частях):
// CSS и первые 4 части (~600 самых частых иероглифов) сохраняем сразу, остальные части - по мере того, как встречаются знаки.
// Части шрифта берутся из кэша (при изменении шрифта увеличить CACHE).
const KAITI = "./fonts/kaiti/";
// Модули приложения (js/) - все, включая тренажёры, которые грузятся по требованию:
// иначе без интернета не открылся бы тренажёр, в который ещё не заходили. Новый модуль - добавить сюда.
const MODULES = ["./js/daily.js", "./js/deck.js", "./js/files.js", "./js/hanzi.js", "./js/main.js",
  "./js/numbers.js", "./js/pinyin.js", "./js/quiz.js", "./js/router.js", "./js/settings.js",
  "./js/sfx.js", "./js/srs.js", "./js/state.js", "./js/stats.js", "./js/store.js",
  "./js/trainers/basic.js", "./js/trainers/cards.js", "./js/trainers/daily.js", "./js/trainers/endless.js", "./js/trainers/exam.js",
  "./js/trainers/match.js", "./js/trainers/numbers.js", "./js/trainers/review.js", "./js/tts.js", "./js/ui.js",
  "./js/util.js", "./js/views/editor.js", "./js/views/home.js", "./js/views/login.js", "./js/views/set.js",
  "./js/views/stats.js"];
const PRECACHE = ["./", "./index.html", "./css/app.css", "./config.js", "./icon-180.png", "./ts-fsrs.umd.js", ...MODULES,
  FB + "firebase-app.js", FB + "firebase-auth.js", FB + "firebase-firestore.js",
  KAITI + "kaiti.css", KAITI + "kaiti-00.woff2", KAITI + "kaiti-01.woff2", KAITI + "kaiti-02.woff2", KAITI + "kaiti-03.woff2"];

self.addEventListener("install", e => {
  self.skipWaiting();
  // по одному файлу: если какой-то не скачался, остальные всё равно сохранятся
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(PRECACHE.map(u => c.add(u).catch(() => {})))));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === location.origin && url.pathname.includes("/fonts/kaiti/")) {
    // части шрифта не меняются - сначала кэш, при отсутствии - сеть и сохранение
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  } else if (url.origin === location.origin) {
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => {
        if (r) return r;
        // страницу подставляем только вместо страницы, а не вместо скриптов и данных
        if (req.mode === "navigate") return caches.match("./");
        return new Response("", { status: 504, statusText: "Offline" });
      }))
    );
  } else if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    // версия библиотеки зашита в адрес, поэтому можно брать из кэша
    e.respondWith(
      caches.match(req).then(r => r || fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }))
    );
  }
});
