import { WELCOME } from "./help-texts.js";
import { store, user } from "./state.js";
import { $, $$, APP_VERSION, LS, esc, verCmp } from "./util.js";

/* ---------- Приветствие и «Что нового» ----------
   Отметки - в профиле (users/{uid}/meta/prefs: welcomeSeen, seenVersion; в демо - localStorage) и копией в браузере
   (kartochki_onb_<uid>), чтобы не показать дважды, пока запись не дошла до сервера. Показываются только на главной,
   не во время занятия и не вместе: сначала приветствие (после него текущая версия считается просмотренной), потом -
   при новой версии - «Что нового» с пунктами всех непросмотренных версий. */
const LKEY = () => "kartochki_onb_" + (user ? user.uid : "");
const onHome = () => !location.hash || location.hash === "#/" || location.hash === "#";
let busy = false;
export function markSeen(p){ LS.set(LKEY(), { ...LS.get(LKEY(), {}), ...p }); store.savePrefs(p); }

export async function maybeOnboard(o = {}){
  if(!user || busy || document.getElementById("onb") || document.getElementById("sheet")) return;
  busy = true;
  try{
    const local = LS.get(LKEY(), {});
    let pr = { ...(await store.getPrefs()), ...local };
    // на новом устройстве кэш профиля может быть пуст - решаем по данным с сервера (нет связи - не показываем)
    const needSure = !pr.welcomeSeen || !pr.seenVersion || verCmp(APP_VERSION, pr.seenVersion) > 0;
    if(needSure && !store.demo){ const s = await store.prefsSure(); if(s == null && !pr.welcomeSeen) return; if(s) pr = { ...pr, ...s }; }
    if(!user || !onHome() || document.getElementById("onb") || document.getElementById("sheet")) return;
    if(!pr.welcomeSeen) return showWelcome(o);
    if(!pr.seenVersion){ markSeen({ seenVersion: APP_VERSION }); return; }
    if(verCmp(APP_VERSION, pr.seenVersion) > 0) return showWhatsNew(pr.seenVersion);
  } finally { busy = false; } // eslint-disable-line require-atomic-updates -- второй вызов отсекает проверка busy в начале
}

/* ---------- Иллюстрации (SVG, цвета - из темы) ---------- */
const ART = {
  sets: `<rect x="40" y="38" width="120" height="76" rx="10" class="a2" transform="rotate(-8 100 76)"/><rect x="40" y="38" width="120" height="76" rx="10" class="a1" transform="rotate(5 100 76)"/>
    <rect x="40" y="38" width="120" height="76" rx="10" class="a0"/><rect x="62" y="62" width="76" height="10" rx="5" class="ac"/><rect x="74" y="82" width="52" height="8" rx="4" class="am"/>
    <rect x="170" y="44" width="30" height="52" rx="6" class="a0"/><rect x="176" y="52" width="18" height="30" rx="2" class="am"/><rect x="2" y="50" width="30" height="40" rx="4" class="a0"/><rect x="0" y="92" width="34" height="4" rx="2" class="am"/>`,
  create: `<rect x="36" y="22" width="128" height="104" rx="10" class="a0"/>${[0,1,2,3].map(k => `<rect x="50" y="${38+k*20}" width="${[40,52,34,46][k]}" height="8" rx="4" class="ac"/><rect x="${96+[0,12,-6,6][k]}" y="${38+k*20}" width="12" height="8" rx="4" class="am"/><rect x="${114+[0,12,-6,6][k]}" y="${38+k*20}" width="${[34,24,40,30][k]}" height="8" rx="4" class="am"/>`).join("")}
    <circle cx="168" cy="118" r="18" class="ok"/><path d="M160 118h16M168 110v16" class="wl"/>`,
  train: `<rect x="20" y="30" width="72" height="90" rx="10" class="a0"/><rect x="36" y="60" width="40" height="12" rx="6" class="ac"/><rect x="36" y="80" width="40" height="8" rx="4" class="am"/>
    <rect x="108" y="30" width="76" height="20" rx="6" class="a0"/><rect x="108" y="56" width="76" height="20" rx="6" class="okf"/><rect x="108" y="82" width="76" height="20" rx="6" class="a0"/><rect x="108" y="108" width="76" height="20" rx="6" class="a0"/>
    <path d="M118 66l5 5 9-10" class="wl"/>`,
  daily: `<rect x="30" y="28" width="140" height="100" rx="10" class="a0"/><rect x="30" y="28" width="140" height="22" rx="10" class="ac"/>
    ${[0,1,2,3,4,5,6].map(k => `<circle cx="${48+k*17.5}" cy="${72+(k>4?0:0)}" r="6" class="${k<5?"okf":"am"}"/>`).join("")}${[0,1,2,3,4,5,6].map(k => `<circle cx="${48+k*17.5}" cy="98" r="6" class="${k<3?"okf":"am"}"/>`).join("")}`,
  go: `<rect x="24" y="40" width="70" height="70" rx="10" class="a0"/><rect x="36" y="60" width="46" height="8" rx="4" class="ac"/><rect x="36" y="76" width="30" height="8" rx="4" class="am"/>
    <path d="M104 75h44" class="al"/><path d="M140 63l14 12-14 12" class="al"/><circle cx="176" cy="75" r="18" class="ok"/><path d="M168 75l6 6 10-12" class="wl"/>`
};
const art = k => `<svg class="onb-art" viewBox="0 0 200 150" aria-hidden="true">${ART[k] || ""}</svg>`;

/* ---------- Приветствие: экраны с листанием (смахивание, стрелки ← →), точки, «Далее» и «Пропустить» ---------- */
export function showWelcome(o = {}){
  if(document.getElementById("onb")) return;
  const hasSets = o.hasSets != null ? o.hasSets : false, hasShared = !!o.hasShared;
  let i = 0;
  const w = document.createElement("div"); w.id = "onb"; w.className = "onb";
  w.innerHTML = `<div class="onb-bg"></div><div class="onb-card" role="dialog" aria-modal="true" aria-label="Приветствие"><div id="onbs"></div></div>`;
  document.body.appendChild(w); document.documentElement.classList.add("sheet-open");
  const N = WELCOME.length;
  const done = () => { markSeen({ welcomeSeen: true, seenVersion: APP_VERSION }); close(); };
  const close = () => { w.remove(); document.documentElement.classList.remove("sheet-open"); document.removeEventListener("keydown", key, true); };
  const draw = dir => {
    const s = WELCOME[i], last = i === N - 1;
    $("#onbs").innerHTML = `<div class="onb-slide ${dir ? "from-" + (dir > 0 ? "r" : "l") : ""}">${art(s.art)}<h2>${esc(s.title)}</h2>
      ${s.text ? `<p>${esc(s.text)}</p>` : ""}${s.list ? `<ul class="onb-list">${s.list.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${last ? `<div class="onb-final">${hasSets ? `<button class="btn primary" id="onbmine">К моим наборам</button>` : `<button class="btn primary" id="onbnew">Создать первый набор</button>`}
        ${hasShared ? `<a href="#/" id="onbshared">Посмотреть общие наборы</a>` : ""}</div>` : ""}</div>
      <div class="onb-dots" aria-label="Экран ${i + 1} из ${N}">${WELCOME.map((_, k) => `<button class="${k === i ? "on" : ""}" data-dot="${k}" aria-label="Экран ${k + 1}"></button>`).join("")}</div>
      <div class="onb-nav">${last ? `<span></span>` : `<button class="btn ghost" id="onbskip">Пропустить</button>`}
        <span class="row" style="gap:6px">${i ? `<button class="btn" id="onbprev" aria-label="Назад">←</button>` : ""}${last ? "" : `<button class="btn primary" id="onbnext">Далее</button>`}</span></div>`;
    const b = id => $("#" + id, w);
    if(b("onbskip")) b("onbskip").onclick = done;
    if(b("onbnext")) b("onbnext").onclick = () => go(1);
    if(b("onbprev")) b("onbprev").onclick = () => go(-1);
    $$("[data-dot]", w).forEach(d => d.onclick = () => { const k = +d.dataset.dot; if(k !== i){ const dd = k > i ? 1 : -1; i = k; draw(dd); } });
    if(b("onbmine")) b("onbmine").onclick = done;
    if(b("onbnew")) b("onbnew").onclick = () => { done(); location.hash = "#/new"; };
    if(b("onbshared")) b("onbshared").onclick = e => { e.preventDefault(); done(); const h = [...document.querySelectorAll("#sets h2")].find(x => /Общие/.test(x.textContent)); if(h) h.scrollIntoView({ block: "start" }); };
    const f = b("onbnext") || b("onbmine") || b("onbnew"); try{ f && f.focus({ preventScroll: true }); }catch{ /* фокус - удобство */ }
  };
  const go = d => { const k = i + d; if(k < 0 || k >= N) return; i = k; draw(d); };
  const key = e => { if(e.key === "ArrowRight"){ e.preventDefault(); go(1); } else if(e.key === "ArrowLeft"){ e.preventDefault(); go(-1); } else if(e.key === "Escape"){ e.preventDefault(); e.stopImmediatePropagation(); done(); } };
  document.addEventListener("keydown", key, true);
  // смахивание
  const card = $(".onb-card", w); let x0 = null, y0 = 0;
  card.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  card.addEventListener("touchend", e => { if(x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if(Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1); });
  draw(0);
}

/* ---------- «Что нового»: пункты всех версий новее просмотренной ---------- */
// null - не удалось загрузить (нет сети): тогда версия не отмечается просмотренной, окно покажется в следующий раз
export async function loadChangelog(){ try{ const r = await fetch("changelog.json"); return r.ok ? await r.json() : null; }catch{ return null; } }
export async function showWhatsNew(seen){
  const all = await loadChangelog(); if(!all) return;
  const list = all.filter(v => verCmp(v.version, seen) > 0 && verCmp(v.version, APP_VERSION) <= 0);
  if(!list.length || !onHome() || document.getElementById("onb") || document.getElementById("sheet")){ if(!list.length) markSeen({ seenVersion: APP_VERSION }); return; }
  const w = document.createElement("div"); w.id = "onb"; w.className = "onb onb-small";
  w.innerHTML = `<div class="onb-bg"></div><div class="onb-card" role="dialog" aria-modal="true" aria-label="Что нового">
    <h2 style="margin-top:0">Что нового</h2>
    ${list.map(v => `<div class="wn-v"><b>Версия ${esc(v.version)}</b> <span class="muted small">${esc(fmtDate(v.date))}</span><ul>${(v.items || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}
    <div class="row" style="justify-content:flex-end;margin-top:8px"><a class="btn ghost" href="#/help/changes" id="wnall">Вся история</a><button class="btn primary" id="wnok">Понятно</button></div></div>`;
  document.body.appendChild(w); document.documentElement.classList.add("sheet-open");
  const close = () => { markSeen({ seenVersion: APP_VERSION }); w.remove(); document.documentElement.classList.remove("sheet-open"); document.removeEventListener("keydown", key, true); };
  const key = e => { if(e.key === "Escape"){ e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  document.addEventListener("keydown", key, true);
  $("#wnok", w).onclick = close; $("#wnall", w).onclick = close; $(".onb-bg", w).onclick = close;
  try{ $("#wnok", w).focus({ preventScroll: true }); }catch{ /* фокус - удобство */ }
}
export const fmtDate = d => { const x = new Date(d + "T12:00:00"); return isNaN(x) ? d : x.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }); };
