import { HW_MODES, hasPron, isZhCard, zhHan } from "./hanzi.js";
import { MODE_TIPS, settingTip } from "./help-texts.js";
import { labels } from "./kinds.js";
import { toneable } from "./pinyin.js";
import { saveSettings, settings } from "./settings.js";
import { ALL, extraLists, getPick, listName, setCur, setPick, starLists } from "./stars.js";
import { store } from "./state.js";
import { canHear, canSpeak } from "./tts.js";
import { $, $$, LOADING_SHOW_MS, MOTION, anim, app, calm, errText, esc, onAttr, setOn, toast } from "./util.js";

/* ---------- Звёздочки, заметки ---------- */
/* Итог занятия (вызывать сразу после вывода): процент набегает, блоки проявляются по очереди */
const COUNT_MS=400, STEP_MS=50;
export function resultIn(){
  if(calm()) return;
  [...app.children].slice(0,6).forEach((el,k)=>anim(el,[{opacity:0,translate:"0 8px"},{opacity:1,translate:"none"}],{delay:k*STEP_MS,fill:"backwards"}));
  const s=$(".score",app), n=s&&/^\d+%$/.test(s.textContent)?parseInt(s.textContent):0; if(!n) return;
  const t0=performance.now(), f=()=>{ if(!s.isConnected) return; const x=Math.min(1,(performance.now()-t0)/COUNT_MS); s.textContent=Math.round(n*(1-(1-x)**3))+"%"; if(x<1) requestAnimationFrame(f); };
  f(); }
/* Звёздочка: ★ - карточка в текущем списке, ☆ с точкой - только в других, ☆ - ни в одном (stars.js). Нажатие - в текущий список или из него;
   удержание (HOLD_MS) или правая кнопка мыши - панель со всеми списками (starsheet.js). */
const HOLD_MS=450, HOLD_MOVE=10, STAR_TOAST_MS=5000;
const starState=(deck,c)=>{ const on=deck.isStar(c), many=deck.lists&&extraLists().length>0, other=many&&!on&&deck.isStar(c,ALL), name=many?` «${listName(deck.starId())}»`:"";
  return {on,other,title:many?(on?`Убрать из списка${name}`:`Добавить в список${name}`):on?"Снять отметку":"Отметить как трудную",
    label:many?`Отметка: список${name}${other?" (есть в другом списке)":""}`:"Отметить как трудную"}; };
export const starHtml=(deck,c)=>{ const x=starState(deck,c); return `<button class="starb ${x.on?"on":x.other?"other":""}" aria-pressed="${x.on}" title="${esc(x.title)}" aria-label="${esc(x.label)}">${x.on?"★":"☆"}</button>`; };
export function paintStar(b,deck,c){ const x=starState(deck,c); setOn(b,x.on); b.classList.toggle("other",x.other); b.textContent=x.on?"★":"☆"; b.title=x.title; b.setAttribute("aria-label",x.label); }
const starSheet=(b,deck,c)=>import("./starsheet.js").then(m=>m.openStarSheet(deck,c,()=>{ if(b.isConnected) paintStar(b,deck,c); }),e=>toast(`Списки не открылись: ${errText(e)}`));
export function switchStar(b, deck, c){ const on=deck.toggleStar(c); paintStar(b,deck,c); anim(b,[{scale:1},{scale:1.3},{scale:1}]);
  if(!deck.lists||!extraLists().length) return toast(on?"Отмечено ★":"Отметка снята");
  toast(`${on?"Добавлено в":"Убрано из"} «${listName(deck.starId())}»`,STAR_TOAST_MS,{label:"Другой список",run:()=>starSheet(b,deck,c)}); }
// карточка кнопки: у одиночной - в самой кнопке, в списке набора - у контейнера (starOf: кнопка → [колода, карточка])
const starOf=b=>{ for(let e=b;e&&e!==document.body;e=e.parentElement) if(e.starOf) return e.starOf(b); return null; };
export function wireStar(b, deck, c){ if(!b) return; b.starOf=()=>[deck,c]; b.onclick=e=>{ e.preventDefault(); e.stopPropagation(); switchStar(b,deck,c); }; }
{ let t=0, x0=0, y0=0, held=0;
  const stop=()=>{ clearTimeout(t); t=0; }, open=b=>{ stop(); const x=starOf(b); if(!x||!x[1]||!x[0].lists) return; held=Date.now(); starSheet(b,...x); };
  document.addEventListener("pointerdown",e=>{ stop(); held=0; const b=e.target.closest&&e.target.closest(".starb"); if(!b||e.button) return; x0=e.clientX; y0=e.clientY; t=setTimeout(()=>open(b),HOLD_MS); });
  document.addEventListener("pointermove",e=>{ if(t&&Math.hypot(e.clientX-x0,e.clientY-y0)>HOLD_MOVE) stop(); });
  for(const k of ["pointerup","pointercancel","scroll"]) document.addEventListener(k,stop,{passive:true,capture:true});
  document.addEventListener("contextmenu",e=>{ const b=e.target.closest&&e.target.closest(".starb"); if(!b) return; e.preventDefault(); if(!held) open(b); });
  // нажатие, которым закончилось удержание, - не отметка и не закрытие панели
  document.addEventListener("click",e=>{ if(!held||!e.detail) return; held=0; e.preventDefault(); e.stopImmediatePropagation(); },true); }

/* Панель «отмеченные» на главной и странице набора: список, тренажёр, «Начать», «Списки». n - счётчики (stars.js starCounter) */
export const starPanel=(n,modes)=>{ const p=getPick(); if(!n[ALL]&&!extraLists().length) return "";
  return `<div class="panel stpanel"><span class="sttop"><select id="stlist" aria-label="Список отмеченных карточек">${starListOptions(p.l,n)}</select><button class="btn" id="stedit">Списки</button></span>
    <span class="stgo"><select id="stmode" aria-label="Тренажёр">${modes.map(([m,l])=>`<option value="${m}"${m===p.m?" selected":""}>${l}</option>`).join("")}</select><button class="btn primary" id="stgo"${n[p.l]?"":" disabled"}>Начать</button></span></div>`; };
const starListOptions=(cur,n,all=true)=>[...(all?[{id:ALL,name:"Все отмеченные"}]:[]),...starLists()].map(l=>`<option value="${l.id}"${l.id===cur?" selected":""}>${all?"★ ":""}${esc(l.name)}${n?` (${n[l.id]||0})`:""}</option>`).join("");
// ids - наборы в адресе занятия; onList - выбран другой список (он же становится текущим, кроме «Все отмеченные»)
export function wireStarPanel(ids,n,onList){
  const l=$("#stlist"), m=$("#stmode"), go=$("#stgo"); if(!l) return;
  l.onchange=()=>{ setPick({l:l.value}); if(l.value!==ALL) setCur(l.value); go.disabled=!n[l.value]; if(onList) onList(); };
  m.onchange=()=>setPick({m:m.value});
  go.onclick=()=>{ setPick({l:l.value,m:m.value}); location.hash=`#/study/${ids}/${m.value}/star${l.value===ALL?"":"/"+l.value}`; };
  $("#stedit").onclick=()=>import("./starsheet.js").then(x=>x.openLists(n),e=>toast(`Списки не открылись: ${errText(e)}`)); }
/* Шестерёнка занятия: настройки тренажёра и, если списков несколько, - в какой из них ставит звёздочку одно нажатие */
export function openGear(deck,render,onClose){
  openSheet((root,redraw)=>{ render(root,redraw); if(deck.noStar||!deck.lists||!extraLists().length) return;
    root.insertAdjacentHTML("beforeend",`<label for="gearstar">Звёздочка ☆ добавляет в список</label><select id="gearstar">${starListOptions(deck.starId(),null,false)}</select>`);
    $("#gearstar",root).onchange=e=>{ setCur(e.target.value); deck.starList=null; $$(".study-top .starb").forEach(b=>{ const x=starOf(b); if(x) paintStar(b,...x); }); }; },onClose); }
export const noteHtml = c => c.n ? `<div class="note-txt">${esc(c.n)}</div>` : "";
export const hasCJK = cards => cards.some(c=>zhHan(c));
export const ALL_MODES=[["review","Повторение"],["cards","Карточки"],["test","Тест"],["write","Ввод"],["listen","Аудирование"],["tones","Тоны"],["match","Подбор"],["exam","Экзамен"],["endless","Бесконечный"]];
export const STAR_MODES=[["cards","Карточки"],["test","Тест"],["write","Ввод"],["listen","Аудирование"],["endless","Бесконечный"]];
/* Режимы зависят от типа набора: «Тоны» - только у китайских карточек с пиньинем, «Аудирование» - если язык набора
   можно озвучить (у «не языка» - нет). cards - карточки колоды (с kind/tts из loadDeck). */
export const modeOk=(m,cards)=>m==="tones"?cards.some(c=>isZhCard(c)&&toneable(c)):m==="listen"?cards.some(canHear):true;
export const modesFor=(list,cards)=>list.filter(([m])=>modeOk(m,cards));

export const demoNote=()=>store.demo?`<div class="note"><b>Демо-режим.</b> Данные хранятся только в этом браузере. Чтобы включить вход, синхронизацию между iPhone и компьютером и доступ для других людей, подключите Firebase по инструкции.</div>`:"";
/* Загрузка страницы: прежняя страница сразу тускнеет (видно, что нажатие принято), а «Загрузка…» с заготовкой страницы
   появляется, только если данные не пришли за LOADING_SHOW_MS. Из кэша страница открывается раньше - без мигания и без белого экрана.
   loading.quiet - тихое обновление уже открытой страницы: ничего не показываем. */
const SKELETON=`<div class="skel"><div class="spin">Загрузка…</div><i></i><i></i><i class="s"></i><i></i></div>`;
export const loading=()=>{ if(loading.quiet) return; clearTimeout(loading.t);
  if(!app.firstElementChild||app.firstElementChild.classList.contains("skel")){ app.innerHTML=SKELETON; return; }
  app.classList.add("busy"); loading.t=setTimeout(()=>{ if(app.classList.contains("busy")){ app.innerHTML=SKELETON; app.classList.remove("busy"); } },LOADING_SHOW_MS); };
/* Новая страница нарисована - снимаем «загрузку», страница коротко проявляется. loading.fade ставит только переход (router.js): тихое обновление
   и новый вопрос не мигают. Без transform: внутри #app закреплённые элементы («Далее», .selbar) - они сдвинулись бы. */
new MutationObserver(()=>{ const f=app.firstElementChild; if(!f||f.classList.contains("skel")) return; clearTimeout(loading.t); app.classList.remove("busy");
  if(loading.fade){ loading.fade=false; anim(app,[{opacity:.4},{opacity:1}],{duration:MOTION.norm}); } }).observe(app,{childList:true});
// vals: [значение, подпись, неактивна?] - неактивную кнопку нельзя выбрать (например, «ввод иероглифа» при выключенной настройке)
export const seg=(obj,key,vals)=>`<span class="seg">${vals.map(([v,l,off])=>`<button data-o="${key}" data-v="${v}" ${onAttr(String(obj[key])===String(v)&&!off)}${off?" disabled":""}>${l}</button>`).join("")}</span>`;
export const GLOBAL_KEYS=new Set(["hwMode","beta","hzInput","hand","front","pron","shuffle","onlyNew","revFront","nOpts","sound","showPron","sayAsk","toneSound","tones","autoSpeak","decomp","enVoice"]);   // общие настройки хранятся в settings
export const bindSeg=(obj,onChange,root=document)=>$$("[data-o]",root).forEach(b=>b.onclick=()=>{ const k=b.dataset.o, v=b.dataset.v, val=v==="true"?true:v==="false"?false:v;
  const target=GLOBAL_KEYS.has(k)?settings:obj; target[k]=val; if(target===settings) saveSettings(); onChange(k); });

export const optsSeg=()=>`<label>Вариантов ответа</label>${seg(settings,"nOpts",[["4","4"],["6","6"],["8","8"]])}`;
/* Блоки настроек - общие для экранов «Начать», бесконечного режима и панели-шестерёнки во время занятия */
const noZh=deck=>!!deck&&deck.hasZh===false;
export const SB={
  showPron:deck=>hasPron(deck.cards)?`<label>${labels(deck.kind).P} под ${labels(deck.kind).ti}</label>${seg(settings,"showPron",[[true,"Показывать"],[false,"Скрыть"]])}`:"",
  sayAsk:(note=true)=>canSpeak?`<label>Озвучка в вопросе</label>${seg(settings,"sayAsk",[[true,"Вкл"],[false,"Выкл"]])}${note?`<p class="muted small" style="margin:6px 0 0">Если выключить, слово прозвучит только после ответа - чтобы звук не подсказывал.</p>`:""}`:"",
  tonesReq:(o,deck)=>noZh(deck)?"":`<label>Тоны во «Вводе» пиньиня</label>${seg(o,"tonesReq",[[true,"Проверять"],[false,"Не проверять"]])}
      <p class="muted small" style="margin:8px 0 0">Пиньинь можно вводить с цифрами тонов: <code>ding1</code>, <code>zhong1guo2</code>, <code>lv4</code> - это то же, что <code>dīng</code>, <code>zhōngguó</code>, <code>lǜ</code>. Пробелы не важны.</p>`,
  toneSound:deck=>canSpeak&&!noZh(deck)?`<label>Тоны: подсказка звуком</label>${seg(settings,"toneSound",[[false,"Без звука"],[true,"Озвучивать слово"]])}<p class="muted small" style="margin:6px 0 0">Со звуком тренируется слух, без звука - память.</p>`:"",
  toneColors:deck=>noZh(deck)?"":`<label>Цвета тонов</label>${seg(settings,"tones",[[true,"Цветом"],[false,"Без цвета"]])}`,
  beta:()=>`<label>Научное повторение (бета)</label>${seg(settings,"beta",[[false,"Выкл"],[true,"Вкл"]])}
    <p class="muted small" style="margin:6px 0 0">Интервальное повторение FSRS, режим «вспомни сам», похожие варианты ответов. Тестовый режим.</p>`,
  // ввод иероглифов: только если в колоде есть китайские карточки; id="hzin" - сюда ведёт подсказка у неактивного вида вопроса
  hzInput:(deck,group=true)=>deck&&deck.cards&&!deck.cards.some(isZhCard)?"":`<div id="hzin"${group?" data-sgroup":""}><label>Ввод иероглифов с клавиатуры</label>${seg(settings,"hzInput",[[false,"Выкл"],[true,"Вкл"]])}
    <p class="muted small" style="margin:6px 0 0">Нужна китайская раскладка (пиньинь) на телефоне или компьютере. Выключено - вопросов с вводом иероглифа нет.</p></div>`,
  enVoice:deck=>canSpeak&&deck&&deck.byKind&&deck.byKind.has("en")?`<label>Английское произношение</label>${seg(settings,"enVoice",[["en-US","Американское"],["en-GB","Британское"]])}`:"",
  hand:deck=>noZh(deck)?"":`<label>Иероглифы: печатный и пропись</label>${seg(settings,"hwMode",HW_MODES.map(([v,l,t])=>[v,`${l} <span class="small">${t.toLowerCase()}</span>`]))}`
};
/* Переключатель «Научный режим» (бета) наверху главной и страницы набора: один общий параметр settings.beta (сохраняется в профиле).
   Нажатие сразу перерисовывает открытую страницу (softRefresh), остальные страницы читают settings.beta при показе. */
export const betaToggle=()=>`<div class="betatog"><button type="button" class="sw${settings.beta?" on":""}" role="switch" aria-checked="${!!settings.beta}" data-betasw aria-label="Научный режим (бета)"><i></i></button>
  <span class="betal" data-betasw>Научный режим</span><span class="badge">бета</span>${tipBtn("beta","Что такое научный режим")}</div>`;
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("[data-betasw]"); if(!b) return; e.preventDefault();
  settings.beta=!settings.beta; saveSettings();
  $$(".betatog .sw").forEach(x=>{ x.classList.toggle("on",settings.beta); x.setAttribute("aria-checked",String(settings.beta)); });
  toast(settings.beta?"Научный режим включён":"Научный режим выключен");
  import("./router.js").then(m=>m.softRefresh()); });
export const GEAR_SVG=`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 000-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 00-1.7-1L15 3.3h-4l-.4 2.6a7.4 7.4 0 00-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 000 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 001.7 1l.4 2.6h4l.4-2.6a7.4 7.4 0 001.7-1l2.5 1 2-3.5L19.4 13zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z" transform="translate(-1 0)"/></svg>`;
/* ---------- Шапка занятия ----------
   Одна строка: слева «← название» (обрезается многоточием, полное - в title), справа одной группой без переноса ☆, счётчик, ⚙, «Стоп».
   Название обрезано - счётчики с data-short показываются коротко («28 · ✓25»), если так название помещается целиком
   или оно уже TOP_LINK_MIN px; иначе счётчик полный, название с многоточием. */
const TOP_LINK_MIN=100;
export const topLink=deck=>`<a class="small stl" href="${deck.back}" title="${esc(deck.title)}">← ${esc(deck.title)}</a>`;
let fitBound=false;
export function fitTop(){
  if(!fitBound){ fitBound=true; addEventListener("resize",()=>fitTop()); }
  const t=document.querySelector(".study-top"); if(!t) return;
  const a=t.querySelector(".stl"), cs=[...t.querySelectorAll("[data-short]")];
  cs.forEach(e=>{ if(e.dataset.long==null) e.dataset.long=e.textContent; e.textContent=e.dataset.long; });
  const cut=()=>a.scrollWidth>a.clientWidth+1;
  if(!a||!cs.length||!cut()) return;
  const narrow=a.clientWidth<TOP_LINK_MIN;
  cs.forEach(e=>e.textContent=e.dataset.short);
  if(!narrow&&cut()) cs.forEach(e=>e.textContent=e.dataset.long);   // и с коротким счётчиком не помещается, а места хватает - полный
}
export const gearBtn=()=>`<button class="iconb gearb" id="gear" title="Настройки" aria-label="Настройки">${GEAR_SVG}</button>`;
// render(root, redraw) рисует настройки и навешивает обработчики; изменения действуют со следующего вопроса
/* Выезжающая снизу панель поверх страницы (настройки во время занятия, статистика).
   Маршрут не меняется: занятие под панелью остаётся как было. Пока панель открыта, занятие на паузе:
   горячие клавиши и автоозвучка не срабатывают, таймеры получают событие kartochki:pause / kartochki:resume. */
export function openSheet(render, onClose, o={}){
  closeSheet();
  const from=document.activeElement, title=o.title||"Настройки", note=o.note===undefined?"Изменения действуют со следующего вопроса, счёт сохраняется.":o.note;
  const w=document.createElement("div"); w.id="sheet";
  w.innerHTML=`<div class="sheet-bg"></div><div class="sheet ${o.wide?"wide":""}" role="dialog" aria-modal="true" tabindex="-1" aria-label="${esc(title)}">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:18px">${esc(title)}</b>${o.x?`<button class="btn small ghost sheet-x" id="shok" aria-label="Закрыть" title="Закрыть">✕</button>`:`<button class="btn small primary" id="shok">Готово</button>`}</div>
    ${note?`<p class="muted small" style="margin:6px 0 0">${note}</p>`:""}<div id="shbody"></div></div>`;
  document.body.appendChild(w); document.documentElement.classList.add("sheet-open");
  document.dispatchEvent(new Event("kartochki:pause"));
  const body=w.querySelector("#shbody"), redraw=()=>{ render(body,redraw); groupSettings(body); };
  redraw();
  const close=()=>{ closeSheet(); onClose&&onClose(); };
  w.querySelector("#shok").onclick=close; w.querySelector(".sheet-bg").onclick=close;
  // свайп вниз закрывает (когда содержимое панели прокручено к началу)
  const sh=w.querySelector(".sheet"); let y0=null, dy=0;
  sh.addEventListener("touchstart",e=>{ y0=sh.scrollTop<=0?e.touches[0].clientY:null; dy=0; sh.style.transition="none"; },{passive:true});
  sh.addEventListener("touchmove",e=>{ if(y0==null) return; dy=e.touches[0].clientY-y0;
    if(dy>0){ if(e.cancelable) e.preventDefault(); sh.style.transform=`translateY(${dy}px)`; } else { y0=null; sh.style.transform=""; } },{passive:false});
  sh.addEventListener("touchend",()=>{ if(y0==null) return; y0=null; sh.style.transition="";
    if(dy>90) close(); else sh.style.transform=""; });
  closeSheet.cur=close; closeSheet.from=from&&from!==document.body?from:null;
  if(!w.contains(document.activeElement)) sh.focus({preventScroll:true});
}
export function closeSheet(){ closeTip(); const w=$("#sheet"); if(!w) return; w.remove(); document.documentElement.classList.remove("sheet-open"); closeSheet.cur=null;
  const f=closeSheet.from; closeSheet.from=null; if(f&&f.isConnected) f.focus({preventScroll:true});   // фокус - туда, откуда открыли панель
  document.dispatchEvent(new Event("kartochki:resume")); }
/* Клавиатура: Tab не уходит из открытой панели или окна на страницу под ними */
document.addEventListener("keydown",e=>{ if(e.key!=="Tab") return;
  const box=$("#onb .onb-card")||$("#sheet .sheet"), at=document.activeElement, tip=$("#tippop"); if(!box||(tip&&tip.contains(at))) return;
  const f=$$("a[href],button,input,select,textarea,summary,[tabindex='0']",box).filter(x=>!x.disabled&&x.offsetParent); if(!f.length) return;
  const first=f[0], last=f[f.length-1], out=!box.contains(at)||at===box;
  if(out||at===(e.shiftKey?first:last)){ e.preventDefault(); (e.shiftKey?last:first).focus(); } },true);
/* После нажатия на переключатель настройки часто рисуются заново - фокус остаётся на той же кнопке */
let kept=null;
const segKey=b=>[...b.attributes].filter(a=>a.name.startsWith("data-")).map(a=>`[${a.name}="${CSS.escape(a.value)}"]`).join("");
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest(".seg button"); kept=b&&b===document.activeElement?[b,segKey(b)]:null; },true);
document.addEventListener("click",()=>{ if(!kept) return; const [b,key]=kept; kept=null; if(b.isConnected||!key) return;
  const n=$(".seg button"+key,$("#sheet")||app); if(n) n.focus({preventScroll:true}); });
document.addEventListener("keydown",e=>{ if(e.key==="Escape"&&closeSheet.cur){ e.preventDefault(); e.stopImmediatePropagation(); closeSheet.cur(); } },true);
/* Раскладывает подряд идущие настройки контейнера по группам .sgroup (линия между ними - в CSS).
   Новая группа - с подписи настройки (label), группы видов вопросов (.etype), заголовка (h3) или [data-sgroup];
   после заголовка h3 («Общие») всё до следующего заголовка - одна группа; подпись без своих кнопок
   («Виды вопросов») объединяется со следующей группой видов. То, что идёт до первой группы, остаётся как есть
   (с prefix:true - тоже становится группой). */
export function groupSettings(root,o={}){
  if(!root) return;
  addSettingTips(root);
  const kids=[...root.childNodes]; if(!kids.some(n=>n.nodeType===1&&n.matches("label:not(.check),.etype,h3,[data-sgroup]"))) return;
  const groups=[]; let cur=null, inH3=false, headOnly=false;
  const start=()=>{ cur=document.createElement("div"); cur.className="sgroup"; groups.push(cur); };
  if(o.prefix) start();
  for(const n of kids){
    if(n.nodeType!==1){ (cur||root).appendChild(n); continue; }
    if(n.classList.contains("sgroup")){ groups.push(n); cur=null; continue; }   // уже разложено
    const h3=n.matches("h3"), et=n.matches(".etype"), lab=n.matches("label:not(.check)"), mark=n.matches("[data-sgroup]");
    if(h3) inH3=true;
    const boundary=h3||mark||et||(lab&&!inH3);
    if(boundary&&!(et&&cur&&headOnly)){ start(); headOnly=lab; } else if(cur) headOnly=false;
    if(cur) cur.appendChild(n); else root.appendChild(n);
  }
  groups.forEach(g=>{ if(!g.parentNode) root.appendChild(g); });
}
export const soundSeg=()=>`<label>Звуки ответа</label>${seg(settings,"sound",[[true,"Вкл"],[false,"Выкл"]])}`;
export const nSeg=(opt,N,vals=["10","20"])=>seg(opt,"n",[...vals.filter(v=>+v<N).map(v=>[v,v]),["all","Все ("+N+")"]]);
export const backLabel=deck=>deck.backLabel||(deck.back==="#/"?"На главную":"К набору");
export const modeHead=(deck,t)=>`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p><h1>${t}</h1>`;
// подсказка у неактивного вида вопроса «ввод иероглифа»: ссылка прокручивает к настройке #hzin в той же панели
export const HZ_OFF_NOTE=`<p class="muted small hzoff" style="margin:6px 0 0">Ввод иероглифа выключен - <a href="#" data-hzgo>включите ввод иероглифов в настройках</a>.</p>`;
document.addEventListener("click",e=>{ const a=e.target.closest&&e.target.closest("[data-hzgo]"); if(!a) return; e.preventDefault();
  const box=a.closest("#sheet,.panel,main")||document, t=$("#hzin",box)||$("#hzin"); if(!t) return;
  t.scrollIntoView({block:"center",behavior:calm()?"auto":"smooth"}); t.classList.add("flash"); setTimeout(()=>t.classList.remove("flash"),1600); });
// нет ни одного вида вопроса для этих карточек и настроек
export const noTypes=(deck,t,extra="")=>{ app.innerHTML=modeHead(deck,t)+`<div class="panel">Для этих карточек с текущими настройками не получается составить ни одного вопроса.${extra}</div>`; };
export const needTwo=deck=>{ app.innerHTML=`<p class="small"><a href="${deck.back}">← Назад</a></p><div class="panel">Для этого режима нужно хотя бы 2 карточки.</div>`; };


/* ---------- Подсказки «?» ----------
   tipBtn(key) - у режима (тексты MODE_TIPS в help-texts.js); у настроек кнопка добавляется сама (groupSettings → addSettingTips)
   по тексту подписи (SETTING_TIPS). Нажатие открывает короткую подсказку со ссылкой «Подробнее» на раздел #/help;
   закрывается нажатием вне неё, Esc или повторным нажатием. */
export const tipBtn=(key,label="Подсказка")=>`<span class="tipb" role="button" tabindex="0" data-tip="${esc(key)}" aria-label="${esc(label)}"></span>`;
export function addSettingTips(root){
  $$("label:not(.check)",root).forEach(l=>{ if(l.querySelector(".tipb")||l.closest(".sheet-x")) return;
    const t=l.textContent.trim(); if(!t||l.htmlFor||!settingTip(t)) return;
    l.insertAdjacentHTML("beforeend",`<span class="tipb" role="button" tabindex="0" data-tipl="${esc(t)}" aria-label="Что это: ${esc(t)}"></span>`); });
}
export function closeTip(){ const p=$("#tippop"); if(p){ p.remove(); return true; } return false; }
function openTip(b){
  const was=$("#tippop"); closeTip(); if(was&&was.dataset.for===(b.dataset.tip||b.dataset.tipl)) return;
  const t=b.dataset.tip?MODE_TIPS[b.dataset.tip]:settingTip(b.dataset.tipl); if(!t) return;
  const p=document.createElement("div"); p.id="tippop"; p.className="tippop"; p.setAttribute("role","tooltip"); p.dataset.for=b.dataset.tip||b.dataset.tipl;
  p.innerHTML=`<div>${esc(t[0])}</div><a href="#/help/${esc(t[1])}" class="small">Подробнее</a>`;
  document.body.appendChild(p);
  // над кнопкой (ниже обычно кнопки запуска), не хватает места - под ней; по ширине - в пределах экрана с полями 16 px
  const r=b.getBoundingClientRect(), w=Math.min(300,innerWidth-32); p.style.width=w+"px";
  const left=Math.max(16,Math.min(innerWidth-16-w,r.left+r.width/2-w/2)), h=p.offsetHeight;
  const top=r.top-h-8>8?r.top-h-8:r.bottom+8;
  p.style.left=left+scrollX+"px"; p.style.top=top+scrollY+"px";
  p.querySelector("a").onclick=()=>{ closeTip(); closeSheet(); };
}
document.addEventListener("click",e=>{
  const b=e.target.closest&&e.target.closest(".tipb");
  if(b){ e.preventDefault(); e.stopPropagation(); openTip(b); return; }
  if(!(e.target.closest&&e.target.closest("#tippop"))) closeTip();
},true);
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&$("#tippop")){ e.preventDefault(); e.stopImmediatePropagation(); closeTip(); return; }
  const b=e.target.closest&&e.target.closest(".tipb"); if(b&&(e.key==="Enter"||e.key===" ")){ e.preventDefault(); openTip(b); } },true);
window.addEventListener("hashchange",closeTip);
