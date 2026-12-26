import { askConflict } from "../conflict.js";
import { dueInfo, forecast7, forecastHtml, fsOf, leech, loadDeck } from "../deck.js";
import { exportCsv, exportXlsx } from "../files.js";
import { HANZI, decompHtml, hasPron, hz, loadHanzi, pronHtml } from "../hanzi.js";
import { kindName, labels, setLabel } from "../kinds.js";
import { route } from "../router.js";
import { saveSettings, settings } from "../settings.js";
import { starCounter, starsOf } from "../stars.js";
import { store, user, alive } from "../state.js";
import { emptyProgress, setCache } from "../store.js";
import { LANG_RU, canSpeak, spkBtn, voiceOk, voicesReady } from "../tts.js";
import { STAR_MODES, betaToggle, bindSeg, hasCJK, loading, modeOk, modesFor, noteHtml, paintStar, seg, starHtml, starPanel, switchStar, tipBtn, wireStarPanel } from "../ui.js";
import { $, $$, SET_ROWS_FIRST, SET_ROWS_PAUSE_MS, SET_ROWS_SCREENS, SET_ROWS_STEP, app, errText, esc, hash, plural, toast } from "../util.js";

/* ---------- Страница набора ---------- */
/* Дорисовка длинного списка (см. SET_ROWS_… в util.js). drawn(таблица) - часть добавлена */
function drawRest(cards,rowsHtml,live,drawn){
  const list=$("#ctab"), page=document.documentElement, byScroll=matchMedia("(hover:none)").matches; let i=0, timer=null;
  const more=()=>{ timer??=setTimeout(step,SET_ROWS_PAUSE_MS); }, stop=()=>window.removeEventListener("scroll",more);
  const step=()=>{ timer=null;
    if(!live()||!list.isConnected) return stop();
    if(byScroll&&page.scrollHeight-scrollY-innerHeight>SET_ROWS_SCREENS*innerHeight) return;   // до конца далеко - ждём прокрутки
    list.insertAdjacentHTML("beforeend",rowsHtml(cards.slice(i,i+SET_ROWS_STEP))); i+=SET_ROWS_STEP; drawn(list.lastElementChild);
    if(i<cards.length) more(); else stop(); };
  window.addEventListener("scroll",more,{passive:true});
  requestAnimationFrame(more); }   // сначала браузер показывает страницу

/* Страница набора. x - всё, что нужно её частям: набор s, колода deck, чей набор (own), подписи полей L, счётчики, живость страницы lv */
export async function viewSet(id){
  // тихое обновление: сразу рисуем столько строк, сколько уже было, - прокрутка остаётся на месте
  const first=loading.quiet?Math.max(SET_ROWS_FIRST,$$("#ctab tr[data-cid]").length):SET_ROWS_FIRST;
  loading(); const lv=alive();
  const deck=await loadDeck(id); if(!lv()||!deck) return;
  const s=deck.sets[0], own=!!user&&s.ownerId===user.uid;
  const x={id,deck,s,own,lv,L:labels(deck.kind),c0:deck.cards[0]||{},N:s.cards.length,di:dueInfo(deck),
    known:deck.cards.filter(deck.isKnown).length,cardById:new Map(deck.cards.map(c=>[c.id,c]))};
  if(!own) store.saveProgress(id,{title:s.title,opened:Date.now()});
  app.innerHTML=topHtml(x)+modesHtml(x)+`<div id="stbox"></div>`+actionsHtml(x)+listHtml(x,first);
  wireVoice(x); wireStars(x); wireCards(x,first); wireActions(x);
  if(user&&!store.demo) { const el=$("#mixl"); import("../pairs.js").then(m=>m.showPairs(el)).catch(e=>console.warn("что с чем перепутано",e)); }
}

/* ---------- Разметка ---------- */
function topHtml({s,deck,c0,N,known,di}){ return `<p class="small"><a href="#/">← Все наборы</a>${s.folder?` <span class="muted">· ${esc(s.folder)}</span>`:""}</p>
    <h1>${esc(s.title)}</h1><p class="row" style="gap:6px;margin:-6px 0 10px"><span class="badge">${s.phrases?setLabel(s):kindName(deck.kind)}</span>${deck.kind!=="none"&&!c0.voice?`<span class="badge">без озвучки</span>`:""}${s.phrases?`<a class="btn small" href="#/phrases" id="tophr">Учить в «Предложениях»</a>`:""}</p>
    <div id="novoice"></div>${s.description?`<p class="muted">${esc(s.description)}</p>`:""}${betaToggle()}
    <div class="panel"><div class="row" style="justify-content:space-between"><span>${plural(N,"карточка","карточки","карточек")}</span><span class="muted small">знаю ${known} из ${N} · в долгой памяти ${di.long}</span></div>
    <div class="progress"><i style="width:${N?di.long/N*100:0}%"></i><i class="b" style="width:${N?Math.max(0,known-di.long)/N*100:0}%"></i></div>
    ${settings.beta?`<p class="small" style="margin:10px 0 4px"><b>Сегодня к повторению: ${di.due}</b> <span class="badge">бета</span></p>${forecastHtml(forecast7(deck.cards.map(c=>fsOf(deck,c))))}`:""}</div>
`; }
function modesHtml({id,deck,di,L}){ return `<div class="modes">
      <a class="panel mode" href="#/study/${id}/review"><b>Повторение${tipBtn("review")}</b><span class="muted small">${di.due?`<span class="badge warn">${di.due} к повторению</span> `:""}${di.fresh?`новых: ${di.fresh}`:di.due?"":"на сегодня всё"}</span></a>
      <a class="panel mode" href="#/study/${id}/cards"><b>Карточки${tipBtn("cards")}</b><span class="muted small">Переворачивайте и отмечайте, что знаете</span></a>
      <a class="panel mode" href="#/study/${id}/test"><b>Тест${tipBtn("test")}</b><span class="muted small">Выбор ответа из вариантов</span></a>
      <a class="panel mode" href="#/study/${id}/write"><b>Ввод${tipBtn("write")}</b><span class="muted small">Напишите ответ сами${hasPron(deck.cards)?" - в том числе "+L.pa:""}</span></a>
      ${modeOk("listen",deck.cards)?`<a class="panel mode" href="#/study/${id}/listen"><b>Аудирование${tipBtn("listen")}</b><span class="muted small">Слушайте и выбирайте, что прозвучало</span></a>`:""}
      ${modeOk("tones",deck.cards)?`<a class="panel mode" href="#/study/${id}/tones"><b>Тоны${tipBtn("tones")}</b><span class="muted small">Выберите пиньинь с правильными тонами</span></a>`:""}
      <a class="panel mode" href="#/study/${id}/match"><b>Подбор${tipBtn("match")}</b><span class="muted small">Соедините пары на время</span></a>
      <a class="panel mode" href="#/study/${id}/exam"><b>Экзамен${tipBtn("exam")}</b><span class="muted small">Все тренажёры вперемешку, оценка в конце</span></a>
      <a class="panel mode" href="#/study/${id}/endless"><b>Бесконечный${tipBtn("endless")}</b><span class="muted small">Выбранные тренажёры по кругу, пока не остановитесь</span></a>
    </div>
`; }
function actionsHtml({id,deck,own,known,di}){ return `<div class="row">
      ${own?`<button class="btn" id="sh">Поделиться</button><a class="btn" href="#/edit/${id}">Изменить</a>`:""}
      ${!own&&user?`<button class="btn" id="cp">Скопировать к себе</button>`:""}
      ${known||di.due||di.long||Object.keys(deck.progs[id].srs).length?`<button class="btn ghost" id="rp">Сбросить прогресс</button>`:""}
      ${own?`<button class="btn ghost danger" id="dl">Удалить</button>`:""}
      ${user&&!store.demo?`<a class="btn" href="#/lesson/new/${id}" id="tols">К уроку</a>`:""}
      <a class="btn ghost plain" href="#/mix" id="mixl" hidden></a>
    </div>
    <div class="row" style="margin-top:10px"><span class="muted small">Скачать набор:</span><button class="btn small" id="xx">Excel</button><button class="btn small" id="xc">CSV</button></div>`; }
function listHtml(x,first){ const {deck,own,c0}=x; return `<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>Все карточки</h2>${deck.kind==="en"&&canSpeak&&c0.voice?`<span class="small" id="envo">${seg(settings,"enVoice",[["en-US","US"],["en-GB","UK"]])}</span>`:""}${hasCJK(deck.cards)?`<label class="small" style="display:inline-flex;gap:6px;align-items:center;font-weight:400;margin:0 0 10px"><input type="checkbox" id="dcp" ${settings.decomp?"checked":""}> разбор иероглифов</label><label class="small" style="display:inline-flex;gap:6px;align-items:center;font-weight:400;margin:0 0 10px"><input type="checkbox" id="hwc" ${settings.hwMode!=="print"?"checked":""}> пропись</label>`:""}</div>
    <div class="panel" style="padding:4px 8px"><div id="ctab">${rowsHtml(x,deck.cards.slice(0,first))}</div>
    ${own?`<button class="btn ghost small" id="addc" style="margin:6px 0">+ Добавить карточку</button>`:""}</div>`; }
const rowHtml=({deck,own},c)=>`<tr data-cid="${esc(c.id)}"><td>${hz(c.t,c.kind)}${spkBtn(c,"inline")}${settings.beta&&leech(fsOf(deck,c))?` <span class="badge warn" title="Часто забывается">трудная</span>`:""}${pronHtml(c)}</td><td>${esc(c.d)}${noteHtml(c)}</td><td class="acts">${starHtml(deck,c)}${own?`<button class="iconb" data-edit title="Изменить карточку" aria-label="Изменить">✎</button>`:""}</td></tr>`;
// каждая часть списка - отдельная таблица (ширины колонок заданы в app.css, поэтому одинаковы): иначе браузер
// после каждой добавленной части заново раскладывает все строки
const rowsHtml=(x,cards)=>`<table><tbody>${cards.map(c=>rowHtml(x,c)).join("")}</tbody></table>`;

/* ---------- Озвучка: переключатель US/UK и подсказка, если нет голоса ---------- */
function wireVoice({deck,c0,lv}){
  const envo=$("#envo"), envoBind=()=>bindSeg({},()=>{ envo.innerHTML=seg(settings,"enVoice",[["en-US","US"],["en-GB","UK"]]); envoBind(); },envo); if(envo) envoBind();
  // нет голоса для языка набора - кнопки озвучки скрываются, подсказка - как добавить голос
  if(canSpeak&&c0.voice&&c0.tts) voicesReady.then(()=>{ if(!lv()||voiceOk(c0.tts)) return;
    $$("#ctab .spk").forEach(b=>b.remove()); const nv=$("#novoice"); if(!nv) return;
    const name=LANG_RU[c0.tts.split("-")[0]]||kindName(deck.kind).toLowerCase();
    nv.innerHTML=`<div class="note small">Озвучка скрыта: в системе нет голоса для языка «${esc(name)}». Добавьте голос в настройках речи (iPhone: Настройки → Универсальный доступ → Устный контент → Голоса; Windows: Параметры → Время и язык → Речь) и перезапустите браузер.</div>`; });
}

/* ---------- Панель «отмеченные»: счётчики меняются сразу после нажатия на звёздочку; выбран другой список - меняются звёздочки в списке карточек ---------- */
function wireStars({id,deck,cardById}){
  const box=$("#stbox"), tab=$("#ctab"), paint=()=>$$(".starb",tab).forEach(b=>paintStar(b,...tab.starOf(b)));
  const draw=()=>{ const s=starCounter(); s.add(deck.progs[id],deck.cards); const h=starPanel(s.n,modesFor(STAR_MODES,deck.cards)); box.innerHTML=h; wireStarPanel(id,s.n,paint); };
  tab.starOf=b=>[deck,cardById.get(b.closest("tr[data-cid]")?.dataset.cid)];
  deck.onStar=draw; draw();
}

/* ---------- Список карточек: дорисовка, звёздочки, разбор иероглифов, пропись, правка ---------- */
function wireCards(x,first){
  const {deck,cardById,lv}=x;
  const showDecomp=(part=$("#ctab"))=>{ $$("tr.dec-row",part).forEach(r=>r.remove()); if(!settings.decomp) return;
    $$("tr[data-cid]",part).forEach(tr=>{ const c=cardById.get(tr.dataset.cid); if(!c) return; const h=decompHtml(c,deck);
      if(h) tr.insertAdjacentHTML("afterend",`<tr class="dec-row"><td colspan="3" style="border-top:0;padding-top:0;font-weight:400">${h}</td></tr>`); }); };
  const hwc=$("#hwc"); if(hwc) hwc.onchange=()=>{ settings.hwMode=hwc.checked?(settings.hwMode==="print"?"both":settings.hwMode):"print"; saveSettings();   // перерисовываем только строки таблицы
    $$("#ctab tr[data-cid]").forEach(tr=>{ const c=cardById.get(tr.dataset.cid); if(c) tr.outerHTML=rowHtml(x,c); }); showDecomp(); };
  const dcp=$("#dcp"); if(dcp){ dcp.onchange=()=>{ settings.decomp=dcp.checked; saveSettings(); if(settings.decomp&&!HANZI) loadHanzi().then(()=>showDecomp()); showDecomp(); }; if(settings.decomp){ if(!HANZI) loadHanzi().then(()=>showDecomp()); showDecomp(); } }
  // один обработчик на весь список: карточек может быть 2000
  $("#ctab").addEventListener("click",e=>{
    const b=e.target.closest(".starb,[data-edit]"), tr=b&&b.closest("tr[data-cid]"), c=tr&&cardById.get(tr.dataset.cid); if(!c) return;
    if(b.classList.contains("starb")) switchStar(b,deck,c); else editRow(x,tr,c); });
  const addc=$("#addc"); if(addc) addc.onclick=()=>{ const tr=document.createElement("tr"), t=document.createElement("table");
    t.appendChild(document.createElement("tbody")).appendChild(tr); $("#ctab").after(t); addc.style.display="none";   // после списка: он ещё может дорисовываться
    editRow(x,tr,null); tr.scrollIntoView({block:"center"}); };
  if(x.N>first) drawRest(deck.cards.slice(first),cards=>rowsHtml(x,cards),lv,part=>{ if(settings.decomp) showDecomp(part); });
}
/* Правка одной карточки вносится в самую свежую версию набора - карточки, изменённые на другом устройстве, остаются.
   Ту же карточку успели изменить или удалить там - выбирает пользователь. was - карточка до правки (null - новая),
   change(карточки) возвращает новый список или null (нельзя). false - не сохранено. */
const sameCard=(a,b)=>["t","p","d","n"].every(k=>(a[k]||"")===(b[k]||""));
async function saveCards({id,s,lv},was,change){
  const latest=await store.latestSet(id), cur=latest===undefined?setCache.get(id)||s:latest;
  const now=was&&cur&&cur.cards.find(x=>x.id===was.id);
  if(!cur||was&&(!now||!sameCard(now,was))){
    if(!lv()){ toast("Правка карточки не сохранена: набор изменили на другом устройстве. Откройте набор и повторите",6000); return false; }   // уже другая страница - вопрос поверх занятия не показываем
    const a=await askConflict({theirs:cur,mine:!cur?"":now?`Эта карточка теперь: ${esc(now.t)} - ${esc(now.d)}.`:"Этой карточки в наборе больше нет.",saveLabel:"Сохранить мою правку",openLabel:"Оставить как там"});
    if(a!=="mine"){ if(a==="theirs"){ if(cur) setCache.set(id,cur); else setCache.delete(id); route(); } return false; } }
  const base=cur||s, cards=change(base.cards); if(!cards) return false;
  const upd={...base,cards}; await store.saveSet(upd); setCache.set(id,{...upd,updatedAt:Date.now()}); return true; }
// строка списка превращается в форму; c - карточка или null (новая)
function editRow(x,tr,c){
  const {id,deck,L}=x, isNew=!c;
  tr.innerHTML=`<td colspan="3"><div class="cedit">
    <input type="text" class="e-t" placeholder="${L.T}" value="${esc(c?.t||"")}">
    ${L.p?`<input type="text" class="e-p" placeholder="${L.P} (необязательно)${deck.kind==="zh"?", например ding1 или dīng":""}" value="${esc(c?.p||"")}">`:""}
    <input type="text" class="e-d" placeholder="${L.D}" value="${esc(c?.d||"")}">
    <textarea class="e-n" placeholder="Заметка или пример (необязательно)">${esc(c?.n||"")}</textarea>
    <div class="row"><button class="btn small primary e-save">Сохранить</button><button class="btn small e-cancel">Отмена</button>${isNew?"":`<button class="btn small ghost danger e-del">Удалить карточку</button>`}</div></div></td>`;
  tr.querySelector(".e-t").focus();
  tr.querySelector(".e-cancel").onclick=()=>viewSet(id);
  tr.querySelector(".e-save").onclick=async()=>{
    const t=tr.querySelector(".e-t").value.trim(), pr=(tr.querySelector(".e-p")?.value||c?.p||"").trim(), d=tr.querySelector(".e-d").value.trim(), n=tr.querySelector(".e-n").value.trim();
    if(!t||!d) return toast(`Нужны ${L.t} и ${L.d}`);
    const nc={id:c?.id||hash(t+"\u0001"+d+Date.now()),t,d,...(pr?{p:pr}:{}),...(n?{n}:{})};
    const b=tr.querySelector(".e-save"); b.disabled=true;
    const put=cards=>cards.some(x=>x.id===nc.id)?cards.map(x=>x.id===nc.id?nc:x):[...cards,nc];
    try{ if(!await saveCards(x,c||null,put)){ b.disabled=false; return; } }catch(e){ b.disabled=false; return toast(`Не удалось сохранить: ${errText(e)}`); }
    toast("Сохранено"); if(x.lv()) viewSet(id);   // пока сохраняли, могли открыть другую страницу
  };
  const del=tr.querySelector(".e-del"); if(del) del.onclick=async()=>{ if(!confirm(`Удалить карточку «${c.t}»?`)) return;
    const drop=cards=>{ const rest=cards.filter(x=>x.id!==c.id); if(rest.length) return rest; toast("В наборе должна остаться хотя бы одна карточка"); return null; };
    try{ if(!await saveCards(x,c,drop)) return; }catch(e){ return toast(`Не удалось удалить: ${errText(e)}`); }
    toast("Карточка удалена"); if(x.lv()) viewSet(id); };
}

/* ---------- Кнопки: скачать, поделиться, скопировать, сбросить прогресс, удалить ---------- */
async function shareSet({id,s}){
  if(store.demo) return toast("Делиться можно после подключения Firebase");
  if(!s.public) return toast("Сначала включите «Доступ по ссылке» в настройках набора");
  const url=location.origin+location.pathname+"#/set/"+id;
  if(navigator.share){ try{ await navigator.share({title:s.title,url}); return; }catch(e){ if(e.name==="AbortError") return; } }
  try{ await navigator.clipboard.writeText(url); toast("Ссылка скопирована"); }catch{ prompt("Скопируйте ссылку:",url); }
}
function wireActions({id,s,deck,own}){
  $("#xx").onclick=()=>exportXlsx(s).catch(e=>toast(e.message));
  $("#xc").onclick=()=>exportCsv(s);
  const sh=$("#sh"); if(sh) sh.onclick=()=>shareSet({id,s});
  const cp=$("#cp"); if(cp) cp.onclick=async()=>{ cp.disabled=true;
    try{ const nid=await store.saveSet({title:s.title,description:s.description,folder:"",lang:s.lang,...(s.voice===false?{voice:false}:{}),...(s.phrases?{phrases:true}:{}),cards:s.cards,public:false}); toast("Набор скопирован"); location.hash="#/set/"+nid; }
    catch(e){ cp.disabled=false; toast(`Не удалось скопировать: ${errText(e)}`); } };
  const rp=$("#rp"); if(rp) rp.onclick=async()=>{ if(!confirm("Сбросить прогресс по этому набору (отметки «знаю», интервальное повторение и счётчик ошибок)? Звёздочки останутся.")) return;
    deck.flushAll(); await store.resetProgress(id,{...emptyProgress(...starsOf(deck.progs[id])),...(own?{}:{title:s.title,opened:Date.now()})}); route(); };
  const dl=$("#dl"); if(dl) dl.onclick=async()=>{ if(!confirm(`Удалить набор «${s.title}»? Это нельзя отменить.`)) return; try{ await store.deleteSet(id); }catch(e){ return toast(`Не удалось удалить: ${errText(e)}`); } setCache.delete(id); toast("Набор удалён"); location.hash="#/"; };
}
