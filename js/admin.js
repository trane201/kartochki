import { viewFeedbackAdmin } from "./feedback.js";
import { isAdmin, store, alive } from "./state.js";
import { loading } from "./ui.js";
import { $, $$, app, dayStr, errText, esc, onAttr, plural, setOn, toast, today } from "./util.js";

/* ---------- Панель администратора #/admin ----------
   Вкладки: «Пользователи» (#/admin, #/admin/users/UID - карточка пользователя), «Мои наборы» (#/admin/sets), «Отзывы» (#/admin/feedback).
   Все данные читаются по запросу при открытии вкладки (store.admin*), ошибки - понятным сообщением.
   Доступ к общим наборам: access/{uid}.sets - выданные наборы, revoked - забранные (их прогресс сохраняется, но набор не показывается). */
const TABS=[["users","Пользователи"],["sets","Мои наборы"],["feedback","Отзывы"]];
export const adminHead=tab=>`<p class="small"><a href="#/">← Все наборы</a></p><h1>Администрирование</h1>
  <div class="seg admintabs" role="tablist">${TABS.map(([k,l])=>`<a role="tab" href="#/admin/${k}" class="${k===tab?"on":""}" aria-selected="${k===tab}">${l}</a>`).join("")}</div>`;
const fmtD=ms=>ms?new Date(ms).toLocaleDateString("ru-RU",{day:"numeric",month:"short",year:"numeric"}):"-";
const fmtDT=ms=>ms?new Date(ms).toLocaleString("ru-RU",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"-";
const errBox=(what,e)=>`<div class="err">Не удалось загрузить ${what}: ${esc(errText(e))}. Проверьте интернет и что правила базы (firestore.rules) опубликованы, затем обновите страницу.</div>`;
// серия ежедневного теста по meta/stats пользователя
export function streakOf(st){ const runs=d=>(st&&st.daily&&st.daily[d]&&st.daily[d].runs)||[];
  let n=0, d=today(); if(!runs(dayStr(d)).length) d--; while(runs(dayStr(d)).length){ n++; d--; } return n; }

export async function viewAdmin(tab="users",arg){
  if(!isAdmin()&&!store.demo){ app.innerHTML=`<div class="panel">Эта страница - только для администратора.</div><p><a href="#/">На главную</a></p>`; return; }
  if(tab==="feedback") return viewFeedbackAdmin(adminHead("feedback"));
  if(store.demo){ app.innerHTML=adminHead(tab)+`<div class="note" style="margin-top:14px">В демо-режиме пользователей и выдачи наборов нет - эта вкладка работает только с базой Firebase.</div>`; return; }
  if(tab==="users"&&arg) return viewUser(arg);
  if(tab==="sets") return viewSets();
  return viewUsers();
}

/* ---------- Пользователи ---------- */
let usersCache=null;   // список на время сеанса страницы: из карточки пользователя «Назад» не грузит заново
async function loadUsers(force){
  if(usersCache&&!force) return usersCache;
  const list=await store.adminUsers(); list.forEach(u=>{ u.streak=streakOf(u.stats); });
  usersCache=list; // eslint-disable-line require-atomic-updates -- каждый вызов возвращает свой список, кэш - последний загруженный
  return list; }
async function viewUsers(){
  loading(); const lv=alive();
  let list; try{ list=await loadUsers(true); }catch(e){ if(lv()) app.innerHTML=adminHead("users")+errBox("пользователей",e); return; }
  if(!lv()) return;
  const f={q:"",sort:"login"};
  const draw=()=>{
    const q=f.q.trim().toLowerCase();
    const shown=list.filter(u=>!q||(u.email||"").toLowerCase().includes(q)||u.uid.toLowerCase().includes(q))
      .sort((a,b)=>f.sort==="login"?(b.lastLogin||0)-(a.lastLogin||0):(a.email||"~").localeCompare(b.email||"~","ru"));
    $("#ul").innerHTML=shown.length?shown.map(u=>`<a class="panel urow" href="#/admin/users/${encodeURIComponent(u.uid)}" data-uid="${esc(u.uid)}">
      <b class="uemail">${u.email?esc(u.email):`<span class="muted">${esc(u.uid)}</span>`}</b>
      ${u.profile?"":`<span class="badge warn">ещё не входил после обновления</span>`}
      <span class="ucells small"><span><span class="muted">регистрация</span> ${fmtD(u.created)}</span><span><span class="muted">вход</span> ${fmtDT(u.lastLogin)}</span>
      <span><span class="muted">свои наборы</span> ${u.ownSets??"?"}</span><span><span class="muted">серия</span> ${plural(u.streak||0,"день","дня","дней")}</span><span><span class="muted">отзывы</span> ${u.feedback??"?"}</span></span></a>`).join("")
      :`<div class="panel muted">${list.length?"Никого не нашлось.":"Пользователей пока нет. Если сайт работает давно - нажмите «Выдать текущие наборы существующим пользователям» на вкладке «Мои наборы»."}</div>`;
  };
  app.innerHTML=adminHead("users")+`<p class="muted small">${plural(list.length,"пользователь","пользователя","пользователей")} · нажмите на строку, чтобы открыть</p>
    <div class="row" style="gap:8px;margin-bottom:10px"><input type="search" id="uq" aria-label="Поиск по e-mail" placeholder="Поиск по e-mail" style="flex:1;min-width:0">
    <span class="seg"><button type="button" data-us="login" ${onAttr(true)}>По входу</button><button type="button" data-us="email" ${onAttr(false)}>По e-mail</button></span></div>
    <div id="ul"></div>`;
  $("#uq").oninput=e=>{ f.q=e.target.value; draw(); };
  $$("[data-us]").forEach(b=>b.onclick=()=>{ f.sort=b.dataset.us; $$("[data-us]").forEach(x=>setOn(x,x===b)); draw(); });
  draw();
}

const NO_NOTES=`<p class="muted small" style="margin:8px 0">Раздел «Правила» не загрузился - опубликуйте новые правила базы (firestore.rules).</p>`;
const noNotes=e=>{ console.warn("правила",e); return null; }, nRules=items=>plural(items.length,"правило","правила","правил");
async function viewUser(uid){
  loading(); const lv=alive();
  let u, d, adm;
  let secs=null, mySecs=null;   // разделы «Правил»: пользователя и свои; null - не загрузились (правила базы ещё не опубликованы)
  try{ [u,d,adm,secs,mySecs]=await Promise.all([loadUsers().then(l=>l.find(x=>x.uid===uid)||{uid}),store.adminUser(uid),store.adminSets(),
    store.adminNotes(uid).catch(noNotes),store.getNotes().then(n=>n.err?noNotes(n.err):n.own,noNotes)]); }
  catch(e){ if(lv()) app.innerHTML=adminHead("users")+errBox("данные пользователя",e); return; }
  if(!lv()) return;
  const granted=new Set(d.access.sets||[]), grantedN=new Set(d.access.notes||[]);
  const draw=()=>{
    app.innerHTML=adminHead("users")+`<p class="small"><a href="#/admin/users">← Все пользователи</a></p>
      <div class="panel"><h2 style="margin:0 0 6px;word-break:break-all">${u.email?esc(u.email):esc(uid)}</h2>
        ${u.profile===false?`<p><span class="badge warn">ещё не входил после обновления</span></p>`:""}
        <p class="small muted" style="margin:0">Регистрация: ${fmtD(u.created)} · последний вход: ${fmtDT(u.lastLogin)} · серия: ${plural(u.streak||0,"день","дня","дней")} · отзывов: ${u.feedback??"?"}</p>
        <p class="small muted" style="margin:6px 0 0;word-break:break-all">uid: ${esc(uid)}</p></div>
      <h2>Общие наборы - доступ</h2>
      <div class="panel"><div class="row" style="gap:8px;margin-bottom:8px"><button class="btn small" id="gall">Выдать все</button><button class="btn small ghost" id="rall">Забрать все</button></div>
        ${adm.length?adm.map(s=>`<label class="row acc" style="justify-content:space-between;gap:8px;margin:0;padding:8px 0;border-top:1px solid var(--line)">
          <span>${esc(s.title)} <span class="muted small">${plural(s.cards.length,"карточка","карточки","карточек")}</span></span>
          <input type="checkbox" data-acc="${esc(s.id)}" ${granted.has(s.id)?"checked":""} style="width:24px;height:24px;flex:none"></label>`).join(""):`<p class="muted">У вас нет общих наборов.</p>`}
        <p class="muted small" style="margin-bottom:0">Изменения сохраняются сразу. Если забрать набор, прогресс пользователя по нему сохраняется, а сам набор он больше не видит.</p></div>
      <h2>Правила - доступ</h2>
      <div class="panel">${mySecs===null?NO_NOTES:mySecs.length?mySecs.map(s=>`<label class="row acc" style="justify-content:space-between;gap:8px;margin:0;padding:8px 0;border-top:1px solid var(--line)">
          <span>${esc(s.title)} <span class="muted small">${nRules(s.items)}</span></span>
          <input type="checkbox" data-accn="${esc(s.id)}" ${grantedN.has(s.id)?"checked":""} style="width:24px;height:24px;flex:none"></label>`).join("")+`<p class="muted small" style="margin-bottom:0">Выданный раздел пользователь видит в «Правилах» с пометкой «от преподавателя», изменить его не может.</p>`:`<p class="muted" style="margin:0">У вас нет разделов правил - создайте их на странице <a href="#/rules">«Правила»</a>.</p>`}</div>
      <h2>Изучает</h2>
      <div class="panel" style="padding:4px 12px">${d.progress.length?`<table>${d.progress.sort((a,b)=>(b.opened||0)-(a.opened||0)).map(p=>`<tr><td>${esc(p.title||p.id)}</td><td class="small muted">${p.opened?fmtD(p.opened):"-"}</td><td class="small">выучено ${p.known}</td></tr>`).join("")}</table>`:`<p class="muted">Пока ничего не изучает.</p>`}</div>
      <h2>Прогресс - проверка</h2>
      <div class="panel" id="pchkbox"><p class="small muted" style="margin-top:0">Ищет битые записи прогресса (они могли мешать ответам в тренажёрах): пустые записи, неверные даты, записи по удалённым карточкам, одинаковые id карточек.</p>
        <button class="btn small" id="pchk">Проверить прогресс</button><div id="pchkres"></div></div>
      <h2>Свои наборы</h2>
      <div class="panel" style="padding:4px 12px">${d.own.length?`<table>${d.own.map(s=>`<tr><td>${esc(s.title)}</td><td class="small muted">${plural(s.n,"карточка","карточки","карточек")}</td></tr>`).join("")}</table>`:`<p class="muted">Своих наборов нет.</p>`}</div>`;
    app.insertAdjacentHTML("beforeend",`<h2>Свои правила</h2><div class="panel" style="padding:4px 12px">${secs===null?NO_NOTES:secs.length?`<table>${secs.map((s,k)=>`<tr><td><button type="button" class="linkb" data-sec="${k}">${esc(s.title)}</button></td><td class="small muted">${nRules(s.items)}</td></tr>`).join("")}</table>`:`<p class="muted">Своих правил нет.</p>`}</div>`);
    $$("[data-sec]").forEach(b=>b.onclick=()=>import("./views/rules.js").then(m=>m.openSection(secs[+b.dataset.sec]),e=>toast("Не удалось открыть: "+errText(e),4000)));
    const saveNote=async(id,on)=>{ try{ await store.setNoteAccess(uid,on?[id]:[],on?[]:[id]); if(on) grantedN.add(id); else grantedN.delete(id); toast("Сохранено"); }
      catch(e){ toast("Не удалось сохранить: "+errText(e),4000); } draw(); };
    $$("[data-accn]").forEach(c=>c.onchange=()=>saveNote(c.dataset.accn,c.checked));
    const save=async(add,del)=>{ try{ await store.setAccess(uid,add,del); add.forEach(x=>granted.add(x)); del.forEach(x=>granted.delete(x)); toast("Сохранено"); }
      catch(e){ toast("Не удалось сохранить: "+errText(e),4000); } draw(); };
    $$("[data-acc]").forEach(c=>c.onchange=()=>c.checked?save([c.dataset.acc],[]):save([],[c.dataset.acc]));
    $("#gall").onclick=()=>save(adm.map(s=>s.id).filter(x=>!granted.has(x)),[]);
    $("#pchk").onclick=()=>checkProgress(uid);
    $("#rall").onclick=()=>{ if(granted.size&&confirm("Забрать у пользователя все общие наборы? Его прогресс сохранится.")) save([],[...granted]); };
  };
  draw();
}

/* ---------- Проверка прогресса пользователя: битые записи по наборам и «Исправить» (нормализация progfix.js с записью в базу) ---------- */
const FIX_WORD={reset:"сброшена",fix:"поправлена",drop:"убрана"};
const FIELD_NAME={known:"выучено",starred:"звёздочки",marks:"списки звёздочек",srs:"повторение",fsrs:"научное повторение",miss:"ошибки",missAt:"дата ошибки","":"весь прогресс"};
async function checkProgress(uid){
  const box=$("#pchkres"), btn=$("#pchk"); if(!box) return;
  btn.disabled=true; box.innerHTML=`<p class="muted small">Проверяю…</p>`;
  let list; try{ list=await store.adminCheckProg(uid); }
  catch(e){ box.innerHTML=errBox("прогресс",e); btn.disabled=false; return; }
  btn.disabled=false; if(!$("#pchkres")) return;
  const bad=list.filter(x=>x.issues.length||x.dups.length);
  const cardName=(x,id)=>{ const c=x.cards.find(c=>c.id===id); return c?esc(c.t)+(c.d?` <span class="muted">${esc(c.d)}</span>`:""):id?`<span class="muted">${esc(id)}</span>`:"-"; };
  box.innerHTML=`<p class="small" id="pchksum" style="margin:10px 0 0">${bad.length?`Найдено в ${plural(bad.length,"наборе","наборах","наборах")} из ${list.length}.`:`Проверено ${plural(list.length,"запись","записи","записей")} - битых нет.`}</p>
    ${bad.map(x=>`<div class="pchk" data-pset="${esc(x.id)}" style="border-top:1px solid var(--line);margin-top:10px;padding-top:8px">
      <b>${esc(x.svc?"Предложения":x.title||x.id)}</b>${x.missing?` <span class="badge warn">набора нет</span>`:""}
      ${x.issues.length?`<table class="small" style="margin:6px 0">${x.issues.map(i=>`<tr><td>${cardName(x,i.card)}</td><td class="muted">${esc(FIELD_NAME[i.field]??i.field)}</td><td style="word-break:break-word">${esc(i.what)} - <i>${FIX_WORD[i.fixed]||i.fixed}</i></td></tr>`).join("")}</table>`:""}
      ${x.dups.map(d=>`<p class="small" style="margin:4px 0"><span class="badge warn">одинаковый id</span> ${esc(d.a)} и ${esc(d.b)} (${esc(d.id)}) - общий прогресс; исправляется правкой набора</p>`).join("")}
      ${x.issues.length?`<button class="btn small" data-pfix="${esc(x.id)}">Исправить</button>`:""}</div>`).join("")}`;
  box.querySelectorAll("[data-pfix]").forEach(b=>b.onclick=async()=>{
    const x=list.find(y=>y.id===b.dataset.pfix); b.disabled=true;
    try{ await store.adminFixProg(uid,x.id,x.p); toast("Исправлено"); checkProgress(uid); }
    catch(e){ b.disabled=false; toast("Не удалось исправить: "+errText(e),4000); } });
}

/* ---------- Мои наборы: кому выданы, кто учит, «выдать всем», перенос для старых пользователей ---------- */
async function viewSets(){
  loading(); const lv=alive();
  let sets, use, secs;
  try{ [sets,use,secs]=await Promise.all([store.adminSets(),store.adminUsage(),store.getNotes().then(n=>n.err?noNotes(n.err):n.own,noNotes)]); }
  catch(e){ if(lv()) app.innerHTML=adminHead("sets")+errBox("наборы",e); return; }
  if(!lv()) return;
  app.innerHTML=adminHead("sets")+`<p class="muted small">Общие наборы видят только пользователи, которым вы их выдали. Новым пользователям ничего не выдаётся автоматически.</p>
    ${sets.length?sets.map(s=>`<div class="panel" style="margin-bottom:10px"><b>${esc(s.title)}</b> <span class="muted small">${plural(s.cards.length,"карточка","карточки","карточек")}</span>
      <p class="small" style="margin:6px 0">Выдан: <b>${use.granted[s.id]||0}</b> · учат (есть прогресс): <b>${use.using[s.id]||0}</b></p>
      <button class="btn small" data-gall="${esc(s.id)}">Выдать всем пользователям</button></div>`).join(""):`<div class="panel muted">Общих наборов пока нет - создайте набор, он станет общим.</div>`}
    <h2>Мои правила</h2>
    ${secs===null?`<div class="panel">${NO_NOTES}</div>`:secs.length?secs.map(s=>`<div class="panel" style="margin-bottom:10px"><b>${esc(s.title)}</b> <span class="muted small">${nRules(s.items)}</span>
      <p class="small" style="margin:6px 0">Выдан: <b>${use.notes[s.id]||0}</b></p><button class="btn small" data-gnote="${esc(s.id)}">Выдать всем пользователям</button></div>`).join(""):`<div class="panel muted">Разделов правил пока нет - их можно создать на странице <a href="#/rules">«Правила»</a>.</div>`}
    <h2>Перенос для существующих пользователей</h2>
    <div class="panel"><p class="small" style="margin-top:0">Один раз после обновления: всем, у кого уже есть прогресс или статистика, выдаются все текущие общие наборы. Уже выданное не перезаписывается, повторный запуск ничего не портит.</p>
      <button class="btn primary" id="mig">Выдать текущие наборы существующим пользователям</button><div id="migr" class="small" style="margin-top:8px"></div></div>`;
  $$("[data-gall]").forEach(b=>b.onclick=async()=>{ const s=sets.find(x=>x.id===b.dataset.gall);
    if(!confirm(`Выдать «${s.title}» всем пользователям (${plural(use.users,"пользователь","пользователя","пользователей")})?`)) return;
    b.disabled=true; try{ const n=await store.grantAll(s.id); toast(`Выдано: ${plural(n,"пользователь","пользователя","пользователей")}`); viewSets(); }
    catch(e){ b.disabled=false; toast("Не удалось: "+errText(e),4000); } });
  $$("[data-gnote]").forEach(b=>b.onclick=async()=>{ const s=secs.find(x=>x.id===b.dataset.gnote);
    if(!confirm(`Выдать раздел правил «${s.title}» всем пользователям (${plural(use.users,"пользователь","пользователя","пользователей")})?`)) return;
    b.disabled=true; try{ const n=await store.grantAll(s.id,true); toast(`Выдано: ${plural(n,"пользователь","пользователя","пользователей")}`); viewSets(); }
    catch(e){ b.disabled=false; toast("Не удалось: "+errText(e),4000); } });
  $("#mig").onclick=async()=>{
    if(!sets.length) return toast("Общих наборов нет - выдавать нечего");
    if(!confirm(`Выдать ${plural(sets.length,"общий набор","общих набора","общих наборов")} всем, у кого уже есть прогресс или статистика?`)) return;
    const b=$("#mig"); b.disabled=true; $("#migr").textContent="Выполняется…";
    try{ const r=await store.migrateAccess(sets.map(s=>s.id)); usersCache=null;
      $("#migr").innerHTML=`Готово: обработано ${plural(r.users,"пользователь","пользователя","пользователей")}, наборов - ${r.sets}.`; }
    catch(e){ $("#migr").innerHTML=`<span class="err">Не удалось: ${esc(errText(e))}</span>`; }
    b.disabled=false;
  };
}
