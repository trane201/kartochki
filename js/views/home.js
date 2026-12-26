import { dailyTile } from "../daily.js";
import { addDue, progDue } from "../deck.js";
import { hz } from "../hanzi.js";
import { setKind, setLabel } from "../kinds.js";
import { pHtml, pinyinKey } from "../pinyin.js";
import { hs, route, setHs } from "../router.js";
import { settings } from "../settings.js";
import { isAdmin, store, user, alive } from "../state.js";
import { openFeedback } from "../router.js";
import { ALL, hasList, loadLists, starCounter, starLists } from "../stars.js";
import { statsReady } from "../stats.js";
import { PH_PROG, getSetC, localProg, mySetsC, sharedSetsC } from "../store.js";
import { ALL_MODES, STAR_MODES, betaToggle, demoNote, loading, starPanel, tipBtn, wireStarPanel } from "../ui.js";
import { $, $$, SEARCH_MAX, app, errText, esc, homeNums, plural, toast, today } from "../util.js";

/* ---------- Главная ---------- */
export let homeSel=null, homeGm=null, homeGs="";   // homeSel: null - обычный режим, Set - выбор наборов; homeGm - режим, homeGs - какие карточки: "" - все, ALL или id списка звёздочек
export const saveHomeState=()=>setHs({selMode:!!homeSel,sel:homeSel?[...homeSel]:[],gm:homeGm,gs:homeGs});
export async function viewHome(fromRoute){
  if(fromRoute){ const hst=hs(); homeSel=hst.selMode?new Set(hst.sel||[]):null; homeGm=hst.gm||null; homeGs=hst.gs===true?ALL:hst.gs||""; }   // при «назад» - как было
  const keepY=fromRoute?0:scrollY;   // перерисовка при выборе наборов не прыгает наверх
  if(!user){ app.innerHTML=guestHtml(localProg.list()); bindRemove(); return; }
  loading(); const lv=alive();
  const x=await loadHome(); if(!lv()) return;
  if(isAdmin()) x.mine.filter(s=>s.shared!==true).forEach(s=>store.saveSet(s).catch(e=>console.warn("набор администратора",s.id,e)));   // старые наборы администратора делаем общими
  if(homeGs&&homeGs!==ALL&&!hasList(homeGs)) homeGs="";   // список удалён
  app.innerHTML=homeHtml(x);
  bindRemove(); wireSelection(x); wireStarPanel("all",x.stars);
  if(keepY) window.scrollTo(0,keepY);
  bindFootLinks(); wireHome(x); if(!store.demo) setTimeout(()=>{ if(lv()) homeSel?paintLesson(homeNums(user.uid).lesson):fillLinks(x); },0);   // при выборе наборов страница рисуется на каждое нажатие - хватит прежних чисел
  // приветствие (один раз) или «Что нового» - только на главной, когда она показана
  if(fromRoute&&!homeSel) import("../onboard.js").then(m=>{ if(lv()) m.maybeOnboard({hasSets:x.mine.length>0,hasShared:x.shared.length>0}); }).catch(e=>console.warn("приветствие",e));
}
/* Что загружается уже после показа главной: ближайший урок (lesson.js) и пары «Что я путаю». До загрузки - числа, сохранённые на устройстве */
const PAIRS_MIN=3;   // строка на главной - только если пар накопилось
const linksHtml=()=>{ if(store.demo) return ""; const n=homeNums(user.uid).mix||0;
  return `<div class="hlinks"><a href="#/mix" id="mixl"${n<PAIRS_MIN?" hidden":""}>Что я путаю: ${plural(n,"пара","пары","пар")}</a><a href="#/lesson/new" id="lesl" hidden>Подготовиться к уроку</a></div>`; };
/* Плитка ближайшего урока. v - числа homeLesson() из lesson.js: {id, day, name, at - на какой день посчитано, n, ready, todo, rest, note} */
const IN_DAY=["в воскресенье","в понедельник","во вторник","в среду","в четверг","в пятницу","в субботу"], WEEK=7;
export const lessonDate=day=>new Date(day*864e5).toLocaleDateString("ru-RU",{day:"numeric",month:"long",timeZone:"UTC"});
export const lessonSoon=(day,t)=>day>=t&&day<t+WEEK;   // день назван словом: «завтра», «во вторник»
export const lessonTitle=(day,t)=>`Урок ${day===t?"сегодня":day===t+1?"завтра":lessonSoon(day,t)?IN_DAY[new Date(day*864e5).getUTCDay()]:lessonDate(day)}`;
export const lessonBar=(ok,n)=>`<div class="progress" role="img" aria-label="Готово ${ok} из ${n}"><i style="width:${n?ok/n*100:0}%"></i></div>`;
const words=n=>plural(n,"слово","слова","слов");
function lessonTile(v){ const t=today(); if(!v||v.none||!(v.day>=t)) return "";
  if(!v.n) return `<section class="panel lestile"><a href="#/lesson" class="les-a"><b>${lessonTitle(v.day,t)}</b><br><span class="muted small">наборов этого урока больше нет - выберите другие</span></a></section>`;
  const now=v.day===t, rest=v.rest||[], more=v.n-v.ready-rest.length;
  return `<section class="panel lestile"><div class="row"><a href="#/lesson" class="les-a"><b>${lessonTitle(v.day,t)}</b>${v.name?`<span class="muted small les-nm">${esc(v.name)}</span>`:"<br>"}<span class="muted small">готово ${v.ready} из ${v.n}${now||v.at!==t?"":v.todo?`, сегодня ${words(v.todo)}`:`, <span class="les-ok">на сегодня всё</span>`}</span></a>
      ${now?`<a class="btn primary" href="#/lesson/${esc(v.id)}/go/quick">Быстро повторить</a>`:v.todo?`<a class="btn primary" href="#/lesson/${esc(v.id)}/go">Начать</a>`:""}</div>
    ${lessonBar(v.ready,v.n)}
    ${now&&rest.length?`<p class="small les-rest"><span class="muted">Не готовы:</span> ${rest.map(([w,k])=>hz(w,k)).join(", ")}${more>0?` <a class="les-more" href="#/lesson">и ещё ${more}</a>`:""}</p>`:""}
    ${now&&v.note?`<p class="small les-rest"><a href="#/rules/sec/${esc(v.note.id)}">Правила: ${esc(v.note.title)}</a></p>`:""}</section>`; }
const lessonBox=()=>store.demo?"":`<div id="lesbox">${lessonTile(homeNums(user.uid).lesson)}</div>`;
function paintLesson(v){ const box=$("#lesbox"), h=lessonTile(v), a=$("#lesl"); if(!box) return; if(box.dataset.h!==h){ box.dataset.h=h; box.innerHTML=h; }
  a.hidden=!(v&&v.none); a.href=v&&v.past?"#/lesson":"#/lesson/new"; }
function fillLinks({mine,shared,avail}){ const uid=user.uid;
  import("../pairs.js").then(m=>m.showPairs($("#mixl"),PAIRS_MIN,[...mine,...shared,...avail])).then(n=>{ if(n!=null) homeNums(uid,{mix:n}); }).catch(e=>console.warn("что с чем перепутано",e));
  paintLesson(homeNums(uid).lesson);
  import("../lesson.js").then(m=>m.homeLesson().then(v=>{ if(!v||!user||user.uid!==uid) return null; homeNums(uid,{lesson:v}); paintLesson(v); return m.settleLessons(); })).catch(e=>console.warn("урок",e)); }
const guestHtml=localSt=>`<div class="panel center" style="padding:32px 20px">
      <h1>Учите с карточками и тестами</h1>
      <p class="muted">Слова любого языка, термины, определения: вставьте список «слово - перевод», учите на телефоне и компьютере, делитесь ссылкой.</p>
      <div class="row" style="justify-content:center;margin-top:16px"><a class="btn primary" href="#/login">Войти или зарегистрироваться</a><a class="btn" href="#/help">Как пользоваться</a></div>
    </div>${localSt.length?`<h2>Открытые по ссылке</h2><div class="grid">${localSt.map(studyCard).join("")}</div>`:""}`;

/* Данные главной: свои наборы (mine), выданные общие (shared), открытые по ссылке (other), прогресс stMap и счётчики */
async function loadHome(){
  const [mine,studying,sh,,php]=await Promise.all([mySetsC(),store.studying(),user&&!store.demo?sharedSetsC():[],statsReady,store.getProgress(PH_PROG),loadLists()]);
  const ids=new Set(mine.map(s=>s.id));
  const shared=sh.filter(s=>!ids.has(s.id)).sort((a,b)=>(a.folder||"").localeCompare(b.folder||"","ru")||a.title.localeCompare(b.title,"ru"));
  const shIds=new Set(shared.map(s=>s.id));
  const other=studying.filter(s=>!ids.has(s.id)&&!shIds.has(s.id)&&s.title).sort((a,b)=>(b.opened||0)-(a.opened||0));
  // наборы, открытые по ссылке: загружаем, чтобы не считать удалённые наборы и карточки; недоступные помечаем
  const otherSets=(await Promise.all(other.map(s=>getSetC(s.id,true)))); other.forEach((s,k)=>{ s.gone=otherSets[k]===null; });
  const avail=otherSets.filter(Boolean), t=today(), stMap=Object.fromEntries(studying.map(x=>[x.id,x]));
  // китайские подсказки и «Числа по-китайски» - только если у пользователя есть китайские наборы (свои, открытые или изучаемые общие)
  const hasZh=[...mine,...avail,...shared.filter(x=>stMap[x.id])].some(x=>setKind(x)==="zh");
  return {mine,shared,other,avail,stMap,t,...countCards([...mine,...shared,...avail],stMap,t),
    anySrs:studying.some(x=>(x.srs&&Object.keys(x.srs).length)||(settings.beta&&x.fsrs&&Object.keys(x.fsrs).length)),
    hasZh,anyZh:hasZh||shared.some(x=>setKind(x)==="zh"),phDue:phDueN(php,t),
    allIds:[...shared,...mine,...other.filter(s=>!s.gone)].map(s=>s.id),   // для «Выбрать все»
    folders:{}};   // «раздел:папка» → наборы, для «выбрать всю папку» (заполняет groupHtml)
}
const dueIn=(s,pr,t)=>s.cards.filter(c=>progDue(pr,c.id,t)).length;
// к повторению сегодня (слово из нескольких наборов - один раз, как в самом «Повторении») и отмеченных звёздочкой (по спискам) - по прогрессу всех наборов
function countCards(sets,stMap,t){
  const due=new Set(), stars=starCounter();
  sets.forEach(s=>{ const pr=stMap[s.id]||{}; addDue(due,s,pr,t); stars.add(pr,s.cards); });
  return {due:due.size,stars:stars.n};
}

/* ---------- Разметка главной ---------- */
function homeHtml(x){
  const {mine,shared,other,hasZh,phDue}=x, any=mine.length+other.length+shared.length;
  return `${demoNote()}
    ${homeHeadHtml(x)}
    ${dueHtml(x)}
    ${lessonBox()}${dailyTile()}${linksHtml()}${hasZh?numbersTile()+phrasesTile(phDue):""}${rulesTile()}
    ${starPanel(x.stars,STAR_MODES)}
    ${any?`<input type="search" id="q" aria-label="Поиск по всем карточкам" placeholder="Поиск по всем карточкам" style="margin-bottom:6px"><div id="sr"></div>`:""}
    ${setsHtml(x)}
    ${footLinks()}
    ${backupHtml(x)}
    ${selbarHtml(x)}`;
}
const homeHeadHtml=({mine,shared,other})=>`<div class="row" style="justify-content:space-between"><h1>${shared.length?"Наборы":"Мои наборы"}</h1>
      <div class="row">${mine.length+other.length+shared.length>1?`<button class="btn" id="selmode">${homeSel?"Отменить выбор":"Выбрать несколько"}</button>`:""}<a class="btn" href="#/import" id="impbtn">Импорт наборов</a><a class="btn primary" href="#/new">+ Новый набор</a></div></div>
    ${betaToggle()}`;
const dueHtml=({due,anySrs})=>due?`<a class="panel row" href="#/study/all/review" style="justify-content:space-between;margin-bottom:14px;color:var(--text)"><span><b>Повторение на сегодня</b><br><span class="muted small">${plural(due,"карточка ждёт","карточки ждут","карточек ждут")} повторения во всех наборах</span></span><span class="btn primary">Начать</span></a>`
      :anySrs?`<div class="note">На сегодня всё повторено. Новые карточки можно добавить в повторение на странице набора.</div>`:"";
const setsHtml=x=>{ const {mine,shared,other}=x; return `<div id="sets">${shared.length?`<h2>Общие наборы</h2>${groupHtml(x,shared,"s")}<h2 style="margin-top:30px">Мои наборы</h2>`:""}
      ${mine.length?groupHtml(x,mine,"m")
      :`<div class="panel muted">${shared.length?"Здесь появятся ваши собственные наборы. Общие наборы выше можно учить и без них.":"Пока нет наборов. Нажмите «Новый набор» и вставьте список слов."}</div>`}
    ${other.length?`<h2>Открытые по ссылке</h2><div class="grid">${other.map(studyCard).join("")}</div>`:""}</div>`; };
const backupHtml=({mine})=>mine.length?`<div class="row" style="margin-top:14px"><span class="muted small">Резервная копия всех наборов и прогресса:</span><button class="btn small" id="bk">Скачать</button><button class="btn small" id="rsb">Восстановить из файла</button><input type="file" id="rsf" accept=".json,application/json" hidden></div>`:"";
const selbarHtml=({allIds,anyZh})=>homeSel?`<div class="selbar"><span class="small muted">Выбрано: ${homeSel.size}</span><button class="btn small" id="selall">${allIds.every(id=>homeSel.has(id))?"Снять все":"Выбрать все"}</button>${store.demo?"":`<button class="btn small" id="tols"${homeSel.size?"":" disabled"}>К уроку</button>`}<select id="gm" aria-label="Режим занятия" style="width:auto;padding:8px 10px">${ALL_MODES.filter(([m])=>m!=="tones"||anyZh).map(([m,l])=>`<option value="${m}" ${m===homeGm?"selected":""}>${l}</option>`).join("")}</select>
      <select id="gs" aria-label="Какие карточки" style="width:auto;max-width:180px;padding:8px 10px">${[["","Все карточки"],[ALL,"★ Все отмеченные"],...starLists().map(l=>[l.id,"★ "+l.name])].map(([v,l])=>`<option value="${v}"${v===homeGs?" selected":""}>${esc(l)}</option>`).join("")}</select>
      <button class="btn small primary" id="gogo" ${homeSel.size?"":"disabled"}>Начать</button></div>`:"";
// наборы по папкам; единственная группа «без папки» - просто плитками
function groupHtml(x,list,pref){
  const groups={}; list.forEach(s=>{ const f=(s.folder||"").trim(); (groups[f]=groups[f]||[]).push(s); });
  const names=Object.keys(groups).filter(Boolean).sort((a,b)=>a.localeCompare(b,"ru")); if(groups[""]) names.push("");
  names.forEach(f=>x.folders[pref+":"+f]=groups[f]);
  const tiles=sets=>`<div class="grid">${sets.map(s=>setTile(x,s)).join("")}</div>`;
  const useFolders=names.length>1||(names.length===1&&names[0]!=="");
  return useFolders?names.map(f=>`<div class="folder-h"><h3 style="margin:18px 0 8px">${f?esc(f):"Без папки"}</h3>${homeSel?`<a href="#" class="small" data-selfolder="${esc(pref+":"+f)}">выбрать всю папку</a>`:""}</div>
      ${tiles(groups[f])}`).join(""):tiles(list);
}
// в режиме выбора плитка - флажок (для VoiceOver)
const selAttr=id=>homeSel?` role="checkbox" aria-checked="${homeSel.has(id)}"`:"";
function setTile({stMap,t},s){
  const d=dueIn(s,stMap[s.id]||{},t), sel=homeSel;
  return `<a class="panel setcard ${sel&&sel.has(s.id)?"sel":""}"${selAttr(s.id)} href="#/set/${s.id}" data-id="${s.id}">${sel?`<span class="chk"></span>`:""}
      <b>${esc(s.title)}</b><span class="muted small">${plural(s.cards.length,"карточка","карточки","карточек")}</span>
      <span class="badge kind">${setLabel(s)}</span>${s.shared?` <span class="badge">общий</span>`:s.public?` <span class="badge">по ссылке</span>`:""}${d?` <span class="badge warn">повторить ${d}</span>`:""}</a>`;
}

/* ---------- Обработчики главной ---------- */
// режим «Выбрать несколько»: отмеченные наборы, «все», «вся папка», режим занятия и какие карточки (все или список звёздочек)
function wireSelection({allIds,folders}){
  const redraw=()=>{ saveHomeState(); return viewHome(); };
  const sm=$("#selmode"); if(sm) sm.onclick=()=>{ homeSel=homeSel?null:new Set(); redraw(); };
  const sel=homeSel; if(!sel) return;
  $$(".setcard").forEach(a=>{
    a.onclick=async e=>{ e.preventDefault(); const id=a.dataset.id, focused=a===document.activeElement; sel.has(id)?sel.delete(id):sel.add(id); await redraw();
      const n=focused&&$$(".setcard").find(x=>x.dataset.id===id); if(n) n.focus({preventScroll:true}); };   // страница нарисована заново - фокус на том же наборе
    a.onkeydown=e=>{ if(e.key===" "){ e.preventDefault(); a.click(); } }; });
  $("#selall").onclick=()=>{ if(allIds.every(id=>sel.has(id))) sel.clear(); else allIds.forEach(id=>sel.add(id)); redraw(); };
  $$("[data-selfolder]").forEach(a=>a.onclick=e=>{ e.preventDefault(); (folders[a.dataset.selfolder]||[]).forEach(s=>sel.add(s.id)); redraw(); });
  const gm=$("#gm"), gs=$("#gs"); if(!homeGm) homeGm=gm.value;
  gm.onchange=()=>{ homeGm=gm.value; saveHomeState(); };
  gs.onchange=()=>{ homeGs=gs.value; saveHomeState(); };
  const tl=$("#tols"); if(tl) tl.onclick=()=>{ setHs({scroll:Math.round(scrollY)}); location.hash=`#/lesson/new/${[...sel].join(",")}`; };
  $("#gogo").onclick=()=>{ homeGm=gm.value; homeGs=gs.value; saveHomeState(); setHs({scroll:Math.round(scrollY)});
    location.hash=`#/study/${[...sel].join(",")}/${homeGm}${homeGs?homeGs===ALL?"/star":"/star/"+homeGs:""}`; };
}
// поиск и резервная копия (её код грузится по кнопке - первому запуску он не нужен)
function wireHome({mine,shared,other}){
  const q=$("#q"); if(q){ let tm; q.oninput=()=>{ clearTimeout(tm); tm=setTimeout(()=>search(q.value,[...mine,...shared],other),150); }; }
  const bk=$("#bk"); if(bk) bk.onclick=()=>import("../backup.js").then(m=>m.backupAll()).catch(e=>toast(`Не удалось сделать копию: ${errText(e)}`));
  const rsb=$("#rsb"); if(rsb){ rsb.onclick=()=>$("#rsf").click(); $("#rsf").onchange=e=>{ const f=e.target.files[0]; if(f) import("../backup.js").then(m=>m.restoreBackup(f)).catch(x=>toast(`Не удалось восстановить: ${errText(x)}`)); }; }
}
// ссылки внизу главной и статистики: помощь, обратная связь, у администратора - сообщения
export const footLinks=()=>`<div class="row footlinks" style="margin-top:30px"><a class="btn small ghost" href="#/help">Как пользоваться</a><button class="btn small ghost" type="button" id="fbopen">Сообщить об ошибке / предложить идею</button>${isAdmin()?`<a class="btn small ghost" href="#/admin" id="fbadmin">Администрирование</a>`:""}</div>`;
export const bindFootLinks=()=>{ const b=$("#fbopen"); if(b) b.onclick=openFeedback; };
export const numbersTile=()=>`<a class="panel row numtile" href="#/numbers"><span class="numglyph">一二三</span><span style="flex:1"><b>Числа по-китайски</b>${tipBtn("numbers")}<br><span class="muted small">0-100: карточки, сборка, на слух, выбор</span></span><span class="btn">Открыть</span></a>`;
// «Предложения»: на плитке - сколько предложений ждёт повторения (в общий счётчик «Повторение на сегодня» не входят)
const phDueN=(p,t)=>{ if(!p) return 0; const ids=new Set([...Object.keys(p.srs||{}),...Object.keys(p.fsrs||{})]); let n=0; ids.forEach(id=>{ if(progDue(p,id,t)) n++; }); return n; };
export const phrasesTile=due=>`<a class="panel row numtile" href="#/phrases" id="phtile"><span class="numglyph">我是</span><span style="flex:1"><b>Предложения</b>${tipBtn("phrases")}<br><span class="muted small">${due?`<span class="badge warn">к повторению: ${due}</span>`:"Сборка, перевод, на слух, ответ на реплику"}</span></span><span class="btn">Открыть</span></a>`;
// «Правила»: записи с занятий - для всех, кто вошёл, на любом языке
const NOTE_SVG=`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h3"/></svg>`;
export const rulesTile=()=>`<a class="panel row numtile" href="#/rules" id="rltile"><span class="numglyph">${NOTE_SVG}</span><span style="flex:1"><b>Правила</b>${tipBtn("rules")}<br><span class="muted small">Записи с занятий: правила и примеры</span></span><span class="btn">Открыть</span></a>`;
export const studyCard=s=>`<a class="panel setcard ${homeSel&&homeSel.has(s.id)?"sel":""}"${selAttr(s.id)} href="#/set/${s.id}" data-id="${s.id}">${homeSel?`<span class="chk"></span>`:`<button class="x" data-rm="${s.id}" title="Убрать из списка">×</button>`}
  <b>${esc(s.title||"Набор")}</b><span class="muted small">${s.gone?`<span class="badge warn">недоступен</span> автор удалил набор или закрыл ссылку`:`выучено ${(s.known||[]).length}`}</span></a>`;
export function bindRemove(){ $$("[data-rm]").forEach(b=>b.onclick=async e=>{ e.preventDefault(); e.stopPropagation(); await store.removeStudying(b.dataset.rm); route(); }); }

/* ---------- Поиск по всем карточкам ---------- */
export async function search(qs, mine, other){
  const box=$("#sr"), sets=$("#sets"); if(!box) return;
  const q=qs.trim().toLowerCase();
  if(!q){ box.innerHTML=""; sets.style.display=""; return; }
  sets.style.display="none";
  const all=[...mine, ...(await Promise.all(other.map(s=>getSetC(s.id,true)))).filter(Boolean)];
  const qp=pinyinKey(q,false).replace(/\|/g,""), res=[];
  for(const s of all) for(const c of s.cards){
    const hit=c.t.toLowerCase().includes(q)||c.d.toLowerCase().includes(q)||(c.p&&(c.p.toLowerCase().includes(q)||(qp.length>=2&&pinyinKey(c.p,false).replace(/\|/g,"").includes(qp))));
    if(hit){ res.push({s,c}); if(res.length>=SEARCH_MAX) break; }
  }
  if($("#q")?.value.trim().toLowerCase()!==q) return;
  box.innerHTML=res.length?`<div class="panel" style="padding:4px">${res.map(({s,c})=>`<a class="sres" href="#/set/${s.id}"><b>${esc(c.t)}</b>${c.p&&setKind(s)!=="none"?` <span class="pron" style="font-size:14px">${pHtml({...c,kind:setKind(s)})}</span>`:""} - ${esc(c.d)}<br><span class="muted small">${esc(s.title)}</span></a>`).join("")}</div>`
    :`<div class="panel muted">Ничего не найдено</div>`;
}

