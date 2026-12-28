import { calText } from "../calib.js";
import { LONG_DAYS, copyGroups, dueCount, forecast7, forecastHtml } from "../deck.js";
import { pronHtml } from "../hanzi.js";
import { needAuth } from "../router.js";
import { setKind } from "../kinds.js";
import { ALG } from "../progfix.js";
import { settings } from "../settings.js";
import { isNewCard, loadFSRS, progFs, progSm } from "../srs.js";
import { store, user, alive } from "../state.js";
import { flushStats, stats, statsReady, streak } from "../stats.js";
import { getSetC, mySetsC } from "../store.js";
import { closeSheet, loading } from "../ui.js";
import { bindFootLinks, footLinks } from "./home.js";
import { $, app, dayStr, esc, fmtDay, plural, today } from "../util.js";

/* ---------- Статистика ---------- */
// root - контейнер панели поверх занятия; без него - отдельная страница #/stats
// сравнение режимов по ежедневным тестам: число тестов, точность первого ответа, вопросов в тесте, удержание (повтор через 3+ дня)
// считаются только тесты с нынешней логикой учёта ответов (v): прежние результаты с ними несравнимы
export function compareHtml(){
  const runs=Object.values(stats.daily||{}).flatMap(x=>x.runs||[]).filter(x=>x.v>=ALG); if(!runs.length) return "";
  const row=(mode,l)=>{ const r=runs.filter(x=>x.mode===mode); if(!r.length) return `<tr><td>${l}</td><td colspan="4" class="muted">тестов ещё не было</td></tr>`;
    const avg=f=>Math.round(r.reduce((a,x)=>a+(f(x)||0),0)/r.length), rn=r.reduce((a,x)=>a+(x.retN||0),0), ro=r.reduce((a,x)=>a+(x.retOk||0),0);
    return `<tr><td>${l}</td><td>${r.length}</td><td>${avg(x=>x.acc)}%</td><td>${avg(x=>x.n)}</td><td>${rn?Math.round(ro/rn*100)+"%":"-"}${rn?` <span class="muted small">(${rn})</span>`:""}</td></tr>`; };
  return `<h2>Сравнение режимов</h2><div class="panel cmp" tabindex="0" role="region" aria-label="Сравнение режимов" style="padding:4px 8px;overflow-x:auto"><table><tr><th>Режим</th><th>Тестов</th><th>Точность</th><th>Вопросов</th><th>Удержание</th></tr>
    ${row("normal","Обычный")}${row("beta","Научный (бета)")}</table>
    <p class="muted small" style="margin:6px 4px">Точность - доля правильных первых ответов. Удержание - доля правильных первых ответов по карточкам, которые повторялись через 3 дня и больше: главный показатель, что материал запоминается надолго.</p></div>`;
}
export async function viewStats(root){
  if(!user) return needAuth();
  const box=root||app;
  if(root) root.innerHTML=`<div class="spin">Загрузка…</div>`; else loading();
  flushStats(); const lv=root?()=>root.isConnected:alive();
  const [mine,studying]=await Promise.all([mySetsC(),store.studying(),statsReady,settings.beta?loadFSRS():null]);
  const ids=new Set(mine.map(s=>s.id));
  const others=(await Promise.all(studying.filter(x=>!ids.has(x.id)).map(x=>getSetC(x.id,true)))).filter(Boolean);
  if(!lv()) return;
  const pm=Object.fromEntries(studying.map(x=>[x.id,x])), t=today();
  let total=0, known=0, long=0, inSrs=0; const hard=[], due=dueCount([...mine,...others],s=>pm[s.id]||{},t), begun=[];   // due и прогноз (begun - начатые карточки) - копии слова один раз, как на главной
  for(const s of [...mine,...others]){ const p=pm[s.id]||{}, kn=new Set(p.known||[]), miss=p.miss||{}, kind=setKind(s);
    for(const c of s.cards){ total++; if(kn.has(c.id)) known++; if(!isNewCard(p,c.id)){ inSrs++; if(!settings.beta&&progSm(p,c.id).int>=LONG_DAYS) long++; }
      if(settings.beta){ const x=progFs(p,c.id); if(!isNewCard(p,c.id)) begun.push({t:c.t,d:c.d,kind,x}); if(x&&x.stab>=LONG_DAYS) long++; }
      if(miss[c.id]) hard.push({c,s,n:miss[c.id]}); } }
  hard.sort((a,b)=>b.n-a.n);
  const days=[...Array(14)].map((_,k)=>t-13+k), vals=days.map(d=>stats.days[dayStr(d)]?.n||0), mx=Math.max(1,...vals);
  const week=days.slice(7).reduce((a,d)=>a+(stats.days[dayStr(d)]?.n||0),0), tdv=stats.days[dayStr(t)]||{n:0,ok:0};
  const wk=["вс","пн","вт","ср","чт","пт","сб"];
  box.innerHTML=`${root?"":`<p class="small"><a href="#/">← Все наборы</a></p><h1>Статистика</h1>`}
    <div class="tiles" style="${root?"margin-top:12px":""}">
      <div class="panel tile"><b>${plural(streak(),"день","дня","дней")}</b><span class="muted small">серия занятий подряд</span></div>
      <div class="panel tile"><b>${tdv.n}</b><span class="muted small">ответов сегодня${tdv.n?`, верно ${Math.round(tdv.ok/tdv.n*100)}%`:""}</span></div>
      <div class="panel tile"><b>${week}</b><span class="muted small">ответов за 7 дней</span></div>
      <div class="panel tile"><b>${due}</b><span class="muted small">${settings.beta?"сегодня к повторению (FSRS)":"к повторению сейчас"}</span></div>
      <div class="panel tile"><b>${known} / ${total}</b><span class="muted small">карточек «знаю»</span></div>
      <div class="panel tile"><b>${long}</b><span class="muted small">в долгой памяти (интервал от 3 недель)</span></div>
    </div>
    ${settings.beta?`<h2>Прогноз повторений на 7 дней <span class="badge">бета</span></h2><div class="panel">${forecastHtml(forecast7(copyGroups(begun).map(all=>all.map(c=>c.x).filter(Boolean).reduce((a,b)=>a&&a.due<=b.due?a:b,null))))}
      <p class="muted small" id="calib" style="margin:10px 0 0">${esc(calText(stats.cal))}</p></div>`:""}
    ${compareHtml()}
    <h2>Активность за 2 недели</h2>
    <div class="panel"><div class="bars">${vals.map((v,k)=>`<div class="${v?"":"z"}" style="height:${v?Math.max(4,v/mx*100):2}%" title="${fmtDay(days[k])}: ${v}"></div>`).join("")}</div>
      <div class="bars-l">${days.map(d=>`<span>${wk[new Date(d*864e5).getUTCDay()]}</span>`).join("")}</div></div>
    <div class="row" style="justify-content:space-between"><h2>Самые трудные карточки</h2><a class="btn small" href="#/mix" id="mixs" hidden></a></div>
    ${hard.length?`<div class="panel" style="padding:4px 8px"><table>${hard.slice(0,15).map(h=>`<tr><td>${esc(h.c.t)}${pronHtml(h.c)}</td><td>${esc(h.c.d)}<br><span class="muted small">${esc(h.s.title)} · ошибок: ${h.n}</span></td></tr>`).join("")}</table></div>`
      :`<div class="panel muted">Пока нет ошибок - или вы ещё не занимались.</div>`}
    <p class="muted small">Учтены ${plural(inSrs,"карточка","карточки","карточек")} в интервальном повторении.</p>${footLinks()}`;
  if(!store.demo) { const el=$("#mixs",box); import("../pairs.js").then(m=>m.showPairs(el,1,[...mine,...others])).catch(e=>console.warn("что с чем перепутано",e)); }
  if(root) $("#mixs",box).addEventListener("click",()=>closeSheet());
  bindFootLinks(); const fl=$(".footlinks",box); if(fl&&root) fl.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>closeSheet()));
}

