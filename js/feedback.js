import { isAdmin, store, user } from "./state.js";
import { closeSheet, loading, openSheet, seg } from "./ui.js";
import { $, $$, APP_VERSION, LS, app, errText, esc, toast } from "./util.js";

/* ---------- Обратная связь: «Сообщить об ошибке / предложить идею» ----------
   Сообщение - документ feedback/{id} (правила - firestore.rules): тип, текст до 2000 символов, необязательный скриншот
   (сжимается в браузере до ~300 КБ JPEG и хранится в документе как data-URL), автор (uid, почта), версия сайта, браузер,
   устройство, страница, время. Содержимое наборов не прикладывается. Не больше FB_PER_HOUR сообщений в час с аккаунта. */
export const FB_TEXT_MAX = 2000, FB_SHOT_MAX = 420000, FB_PER_HOUR = 5;
export const FB_TYPES = [["bug","Ошибка"],["idea","Идея"],["other","Другое"]];
export const FB_STATUS = [["new","Новое"],["work","В работе"],["done","Сделано"]];
const sentKey = () => "kartochki_fb_sent_" + (user ? user.uid : "guest");
export const sentLastHour = () => LS.get(sentKey(), []).filter(t => Date.now() - t < 3600e3);

// скриншот → JPEG data-URL не длиннее FB_SHOT_MAX: сначала снижаем качество, затем размер
export async function compressShot(file){
  const url = URL.createObjectURL(file);
  try{
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("это не картинка")); i.src = url; });
    let w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h));
    const cv = document.createElement("canvas"), cx = cv.getContext("2d");
    for(let step = 0; step < 8; step++){
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
      for(const q of [0.82, 0.7, 0.55, 0.4]){ const d = cv.toDataURL("image/jpeg", q); if(d.length <= FB_SHOT_MAX) return d; }
      k *= 0.75;
    }
    throw new Error("картинка слишком большая");
  } finally { URL.revokeObjectURL(url); }
}
// устройство - коротко: система, экран, «на экране Домой»
export const deviceInfo = () => {
  const ua = navigator.userAgent, os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "другое";
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  return `${os}; экран ${screen.width}×${screen.height}, окно ${innerWidth}×${innerHeight}; ${devicePixelRatio}x${standalone ? "; на экране «Домой»" : ""}`.slice(0, 200);
};

// pre - заполнить заранее: {type, text, diag:true - сведения об ошибке из плашки «Произошла ошибка» (errors.js)}
export function openFeedback(pre = {}){
  const page = (location.hash || "#/").slice(0, 300);   // страница, с которой открыли форму
  const f = { type: pre.type || "bug", text: (pre.text || "").slice(0, FB_TEXT_MAX) }; let shot = null, sending = false;
  openSheet((root, redraw) => {
    if(!user){ root.innerHTML = `<p>Чтобы отправить сообщение, <a href="#/login" id="fblogin">войдите</a> - так мы сможем вам ответить.</p>`;
      $("#fblogin", root).onclick = () => closeSheet(); return; }
    const left = FB_PER_HOUR - sentLastHour().length;
    root.innerHTML = `${store.demo ? `<div class="note" style="margin-top:10px">Демо-режим: сообщение сохранится в этом браузере и никуда не отправится.</div>` : ""}
      <label>Что случилось</label>${seg(f, "type", FB_TYPES)}
      <label for="fbt">Сообщение</label><textarea id="fbt" maxlength="${FB_TEXT_MAX}" style="min-height:130px" placeholder="Что вы делали, что ожидали и что получилось. Или ваша идея.">${esc(f.text || "")}</textarea>
      <div class="muted small" id="fbn" style="text-align:right">${(f.text || "").length} / ${FB_TEXT_MAX}</div>
      <label>Скриншот <span class="muted small">(необязательно)</span></label>
      <div class="row"><button class="btn small" type="button" id="fbsb">${shot ? "Заменить" : "Прикрепить картинку"}</button>${shot ? `<button class="btn small ghost" type="button" id="fbsx">Убрать</button>` : ""}<input type="file" id="fbsf" accept="image/*" hidden></div>
      ${shot ? `<img src="${shot}" alt="Скриншот" class="fbshot">` : ""}
      <p class="muted small">Вместе с сообщением отправятся ваша почта (чтобы ответить), версия сайта ${esc(APP_VERSION)}, браузер, устройство и страница, где вы были. ${pre.diag ? "В тексте - сведения об ошибке: карточка, вид вопроса и ваш прогресс по этой карточке, их можно дополнить." : "Наборы карточек не отправляются."}</p>
      ${left > 0 ? "" : `<div class="err">Можно отправить не больше ${FB_PER_HOUR} сообщений в час. Попробуйте позже.</div>`}
      <div class="row" style="margin-top:12px"><button class="btn primary" id="fbgo" ${left > 0 && !sending ? "" : "disabled"}>${sending ? "Отправляю…" : "Отправить"}</button></div>`;
    $$("[data-o]", root).forEach(b => b.onclick = () => { f.type = b.dataset.v; f.text = $("#fbt", root).value; redraw(); });
    const t = $("#fbt", root); t.oninput = () => { f.text = t.value; $("#fbn", root).textContent = `${t.value.length} / ${FB_TEXT_MAX}`; };
    $("#fbsb", root).onclick = () => $("#fbsf", root).click();
    $("#fbsf", root).onchange = async e => { const file = e.target.files[0]; if(!file) return; f.text = t.value;
      try{ shot = await compressShot(file); }catch(x){ toast("Не удалось прочитать картинку: " + (x.message || x)); } redraw(); };
    const sx = $("#fbsx", root); if(sx) sx.onclick = () => { shot = null; f.text = t.value; redraw(); };
    $("#fbgo", root).onclick = async () => {
      const text = t.value.trim(); f.text = t.value;
      if(!text) return toast("Напишите сообщение");
      if(sending || sentLastHour().length >= FB_PER_HOUR) return;
      sending = true; redraw();
      const doc = { type: f.type, text: text.slice(0, FB_TEXT_MAX), version: APP_VERSION, ua: navigator.userAgent.slice(0, 500), device: deviceInfo(), page, ...(shot ? { screenshot: shot } : {}) };
      try{
        const r = await store.sendFeedback(doc);
        LS.set(sentKey(), [...sentLastHour(), Date.now()]);
        if(root.isConnected) closeSheet();   // форму могли закрыть и открыть другую панель, пока сообщение отправлялось
        toast(store.demo ? "Сохранено в браузере - в демо-режиме не отправляется" : r === "later" ? "Сообщение отправится, когда появится интернет. Спасибо!" : "Спасибо! Сообщение отправлено", 4000);
      }catch(x){ sending = false; // eslint-disable-line require-atomic-updates -- повторную отправку не пускает проверка sending выше
        redraw(); toast("Не удалось отправить: " + errText(x), 4000); }
    };
  }, null, { title: "Сообщить об ошибке / предложить идею", note: "", x: true });
}

/* ---------- Страница администратора #/feedback: список, фильтр по статусу, скриншот, статус, удаление ---------- */
export async function viewFeedbackAdmin(head = ""){
  if(!isAdmin() && !store.demo){ app.innerHTML = `<div class="panel">Эта страница - только для администратора.</div><p><a href="#/">На главную</a></p>`; return; }
  loading();
  let list;
  try{ list = await store.listFeedback(); }
  catch(e){ app.innerHTML = head + `<div class="err">Не удалось загрузить отзывы: ${esc(errText(e))}. Проверьте интернет и обновите страницу.</div>`; return; }
  const flt = { s: "new" };
  const typeName = t => (FB_TYPES.find(x => x[0] === t) || ["", t])[1];
  const fmt = ms => new Date(ms).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const draw = () => {
    const cnt = s => list.filter(x => (x.status || "new") === s).length;
    const shown = list.filter(x => flt.s === "all" || (x.status || "new") === flt.s);
    app.innerHTML = (head || `<p class="small"><a href="#/">← Все наборы</a></p><h1>Обратная связь</h1>`) + `
      ${store.demo ? `<div class="note">Демо-режим: здесь сообщения, сохранённые в этом браузере.</div>` : ""}
      ${seg(flt, "s", [...FB_STATUS.map(([v, l]) => [v, `${l} (${cnt(v)})`]), ["all", `Все (${list.length})`]])}
      <div id="fbl" style="margin-top:14px">${shown.length ? shown.map(x => `<div class="panel fbitem" data-id="${esc(x.id)}">
        <div class="row" style="justify-content:space-between;gap:6px"><span><span class="badge ${x.type === "bug" ? "warn" : ""}">${esc(typeName(x.type))}</span> <span class="muted small">${fmt(x.createdAt)}</span></span>
          ${x.uid && !store.demo ? `<a class="small" href="#/admin/users/${encodeURIComponent(x.uid)}">${esc(x.email || x.uid)}</a>` : `<span class="muted small">${esc(x.email || x.uid || "")}</span>`}</div>
        <div class="fbtext">${esc(x.text)}</div>
        ${x.screenshot ? `<button class="fbthumb" type="button" data-shot aria-label="Открыть скриншот"><img src="${esc(x.screenshot)}" alt="Скриншот"></button>` : ""}
        <div class="muted small fbmeta">Версия ${esc(x.version || "-")} · ${esc(x.page || "")}<br>${esc(x.device || "")}<br>${esc(x.ua || "")}</div>
        <div class="row" style="margin-top:8px">${seg({ st: x.status || "new" }, "st", FB_STATUS)}<button class="btn small ghost danger" type="button" data-del>Удалить</button></div></div>`).join("")
        : `<div class="panel muted">Сообщений нет.</div>`}</div>`;
    $$(".seg [data-o='s']").forEach(b => b.onclick = () => { flt.s = b.dataset.v; draw(); });
    $$(".fbitem").forEach(el => { const id = el.dataset.id, x = list.find(y => y.id === id);
      $$("[data-o='st']", el).forEach(b => b.onclick = async () => { try{ await store.setFeedbackStatus(id, b.dataset.v); x.status = b.dataset.v; draw(); }catch(e){ toast("Не удалось: " + errText(e)); } });
      $("[data-del]", el).onclick = async () => { if(!confirm("Удалить сообщение?")) return;
        try{ await store.deleteFeedback(id); list = list.filter(y => y.id !== id); draw(); }catch(e){ toast("Не удалось: " + errText(e)); } };
      const sh = $("[data-shot]", el); if(sh) sh.onclick = () => openSheet(r => { r.innerHTML = `<img src="${esc(x.screenshot)}" alt="Скриншот" style="max-width:100%;margin-top:10px">`; }, null, { title: "Скриншот", note: "", x: true, wide: true });
    });
  };
  draw();
}
