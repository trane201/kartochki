import { HELP } from "../help-texts.js";
import { fmtDate, loadChangelog, showWelcome } from "../onboard.js";
import { isAdmin, store, user } from "../state.js";
import { mySetsC, sharedSetsC } from "../store.js";
import { $, $$, APP_VERSION, app, esc } from "../util.js";

/* ---------- Страница «Как пользоваться» (#/help, #/help/раздел) - доступна без входа ----------
   Тексты - в help-texts.js (общие с подсказками «?»). Якорь раздела - маршрут #/help/id (элемент #h-id). */
const secHtml = (s, lvl) => `<section id="h-${s.id}" class="hsec"><${lvl}>${esc(s.title)}</${lvl}>${s.html || ""}${(s.sub || []).map(x => secHtml(x, "h3")).join("")}</section>`;
export async function viewHelp(section){
  app.innerHTML = `<p class="small"><a href="#/">← На главную</a></p><h1>Как пользоваться</h1>
    <input type="search" id="hq" placeholder="Поиск по странице помощи" aria-label="Поиск по странице помощи" style="margin-bottom:6px"><div class="muted small" id="hqn"></div>
    <nav class="panel toc" aria-label="Оглавление"><b>Содержание</b><ol>${HELP.map(s => `<li><a href="#/help/${s.id}">${esc(s.title)}</a>${s.sub ? `<ul>${s.sub.map(x => `<li><a href="#/help/${x.id}">${esc(x.title)}</a></li>`).join("")}</ul>` : ""}</li>`).join("")}</ol></nav>
    <div id="helpbody">${HELP.map(s => `<div class="panel">${secHtml(s, "h2")}</div>`).join("")}</div>
    <div class="row" style="margin-top:20px"><button class="btn" id="hfb">Сообщить об ошибке / предложить идею</button>${isAdmin() ? `<a class="btn ghost" href="#/admin">Администрирование</a>` : ""}</div>
    <p class="muted small">Версия сайта ${esc(APP_VERSION)}</p>`;
  $("#hfb").onclick = () => import("../feedback.js").then(m => m.openFeedback());
  const rw = $("#rewelcome");
  if(rw){ if(!user) rw.parentNode.remove();
    else rw.onclick = async () => { const [m, sh] = await Promise.all([mySetsC(), store.demo ? [] : sharedSetsC()]); showWelcome({ hasSets: m.length > 0, hasShared: sh.length > 0 }); }; }
  // история изменений - из changelog.json
  loadChangelog().then(list => { const box = $("#chlog"); if(!box) return; box.classList.remove("muted");
    box.innerHTML = list && list.length ? list.map(v => `<div class="wn-v"><b>Версия ${esc(v.version)}</b> <span class="muted small">${esc(fmtDate(v.date))}</span><ul>${(v.items || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("") : `<p class="muted">Не удалось загрузить.</p>`; });
  // поиск: подсветка совпадений
  const q = $("#hq"); let tm;
  q.oninput = () => { clearTimeout(tm); tm = setTimeout(() => find(q.value), 150); };
  const el = section && document.getElementById("h-" + section);
  if(el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
}
function find(qs){
  const body = $("#helpbody"), info = $("#hqn"); if(!body) return;
  $$("mark.hl", body).forEach(m => { const t = document.createTextNode(m.textContent); m.replaceWith(t); });
  body.normalize();
  const q = qs.trim().toLowerCase(); if(q.length < 2){ info.textContent = ""; return; }
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [];
  while(walk.nextNode()) if(walk.currentNode.nodeValue.toLowerCase().includes(q)) nodes.push(walk.currentNode);
  let n = 0;
  for(const node of nodes){
    const v = node.nodeValue, low = v.toLowerCase(), frag = document.createDocumentFragment(); let k = 0, i;
    while((i = low.indexOf(q, k)) >= 0){ frag.append(v.slice(k, i)); const m = document.createElement("mark"); m.className = "hl"; m.textContent = v.slice(i, i + q.length); frag.append(m); k = i + q.length; n++; }
    frag.append(v.slice(k)); node.replaceWith(frag);
  }
  info.textContent = n ? `Найдено: ${n}` : "Ничего не найдено";
  const first = $("mark.hl", body); if(first) first.scrollIntoView({ block: "center" });
}
