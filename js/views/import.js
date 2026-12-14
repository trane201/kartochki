import { restoreBackup } from "../files.js";
import { IMPORT_EXT, IMPORT_TEXT_KEY, buildPlan, findExisting, guessKind, parseSet, readImportFiles, runPlan, textSource } from "../import.js";
import { LANG_LIST } from "../kinds.js";
import { pHtml } from "../pinyin.js";
import { alive, setLeaveGuard } from "../router.js";
import { isAdmin } from "../state.js";
import { mySetsC, setCache } from "../store.js";
import { loading, noteHtml } from "../ui.js";
import { $, $$, MAX_CARDS, app, esc, plural, toast } from "../util.js";

/* ---------- Импорт нескольких наборов (#/import) ----------
   Текст (поле) и файлы → источники (js/import.js) → предпросмотр: у каждого найденного набора галочка «создать», название,
   папка, тип, число карточек, первые 3 карточки, нераспознанные строки, выбор при совпадении названия, части больше 2000.
   Внизу - итог и «Импортировать»; создание по одному набору с прогрессом, в конце - ссылки на наборы. */
export const IMPORT_EXAMPLE=`# Китайский - урок 5
那=nà - то
谁=shéi - кто
# Учебник / Имена собственные
萨沙=Sàshā - Саша (мужское имя)`;
const PREVIEW_CARDS=3, BAD_SHOWN=10;
const KIND_OPTS=[["zh","Китайский"],["en","Английский"],...LANG_LIST.map(([v,l])=>[v,l]),["none","Не язык"],["phr","Фразы (китайский)"]];
const DUP_OPTS=[["add","добавить новые карточки в существующий"],["new","создать новый"],["skip","пропустить"]];

export async function viewImport(){
  loading(); const lv=alive();
  let mine=await mySetsC(); if(!lv()) return;
  const folders=()=>[...new Set(mine.map(x=>(x.folder||"").trim()).filter(Boolean))].sort();
  let text=""; try{ text=sessionStorage.getItem(IMPORT_TEXT_KEY)||""; sessionStorage.removeItem(IMPORT_TEXT_KEY); }catch{}
  let files=[], textSrc=null, busy=false;
  const over=new Map();   // правки в предпросмотре по ключу набора: {include, title, folder, kind, dup}
  const items=new Map();  // ключ → {raw, include, title, folder, kind, dup, cards, bad}
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Импорт наборов</h1>
  <div class="panel" id="idrop">
    <p style="margin-top:0">Создайте сразу несколько наборов: вставьте текст или выберите файлы - например, разные темы или наборы из другого приложения.</p>
    <label for="itx">Текст</label>
    <p class="muted small" style="margin:0 0 6px">Каждый набор начинается со строки <code># Название</code>, папку можно указать так: <code># Папка / Название</code>.
      Ниже - карточки по одной на строку, как при вставке списка в редакторе. Например:</p>
    <pre class="impex">${esc(IMPORT_EXAMPLE)}</pre>
    <textarea id="itx" placeholder="${esc(IMPORT_EXAMPLE)}">${esc(text)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" id="ifb">Выбрать файлы</button>
      <input type="file" id="iff" multiple accept=".txt,.csv,.tsv,.xlsx,.xls,.apkg,.json" hidden>
      <span class="muted small" id="idh">Можно несколько сразу: Excel (.xlsx, .xls), CSV, текст (.txt), Anki (.apkg), резервная копия (.json).</span></div>
    <div id="ifl"></div>
    ${isAdmin()?`<div class="note" style="margin-top:12px">Вы администратор: наборы будут общими - их увидят пользователи, которым вы их выдадите.</div>`:""}
  </div>
  <div id="ipv"></div><div id="isum"></div>
  <datalist id="ifold">${folders().map(f=>`<option value="${esc(f)}">`).join("")}</datalist>`;
  const sources=()=>[...(textSrc&&textSrc.sets.length?[textSrc]:[]),...files.flatMap(f=>f.sources||[])];
  // набор в предпросмотре: разбор с учётом правок
  const mkItem=raw=>{
    const o=over.get(raw.key)||{}, kind=o.kind||guessKind(raw), r=parseSet(raw,kind);
    const it={raw,key:raw.key,include:o.include??true,title:o.title??raw.title,folder:o.folder??raw.folder,kind,dup:o.dup||"add",cards:r.cards,bad:r.bad};
    items.set(raw.key,it); return it;
  };
  const setOver=(key,k,v)=>{ const o=over.get(key)||{}; o[k]=v; over.set(key,o); };
  const kindSel=it=>`<select data-f="kind" aria-label="Тип набора">${KIND_OPTS.map(([v,l])=>`<option value="${v}" ${v===it.kind?"selected":""}>${esc(l)}</option>`).join("")}</select>`;
  const cardRow=(c,kind)=>`<tr><td>${esc(c.t)}</td>${c.p?`<td class="muted">${pHtml({...c,kind:kind==="phr"?"zh":kind})}</td>`:"<td></td>"}<td>${esc(c.d)}${noteHtml(c)}</td></tr>`;
  // меняющаяся часть набора: совпадение названия, части, карточки, нераспознанные строки
  const dynHtml=it=>{
    const ex=it.include&&it.title.trim()?findExisting(mine,it.folder,it.title):null, n=it.note||{};
    return (it.include&&!it.title.trim()?`<div class="err small">Введите название набора</div>`:"")
      +(ex?`<div class="note small impdup">Набор «${esc(ex.title)}»${ex.folder?` в папке «${esc(ex.folder)}»`:""} уже есть (${plural(ex.cards.length,"карточка","карточки","карточек")}).
        <select data-f="dup" aria-label="Что сделать">${DUP_OPTS.map(([v,l])=>`<option value="${v}" ${v===it.dup?"selected":""}>${l}</option>`).join("")}</select>
        ${it.dup==="add"&&n.added!=null?`<br>Добавится ${plural(n.added,"карточка","карточки","карточек")}${n.skipped?`, повторов пропущено: ${n.skipped}`:""}.${n.rest?` Не помещаются в набор (больше ${MAX_CARDS}): ${n.rest} - будут отдельным набором.`:""}`:""}</div>`:"")
      +(n.parts?`<div class="note small">Больше ${MAX_CARDS} карточек - набор будет разделён на ${n.parts} части: «${esc(it.title)} (1)», «${esc(it.title)} (2)»…</div>`:"")
      +(it.cards.length?`<table class="impcards">${it.cards.slice(0,PREVIEW_CARDS).map(c=>cardRow(c,it.kind)).join("")}</table>${it.cards.length>PREVIEW_CARDS?`<p class="muted small" style="margin:2px 0 0">…и ещё ${it.cards.length-PREVIEW_CARDS}</p>`:""}`
        :`<p class="muted small">Карточки не найдены</p>`)
      +(it.bad.length?`<div class="err small impbad">Не распознаны строки (${it.bad.length}): ${it.bad.slice(0,BAD_SHOWN).map(b=>`${b.n} «${esc(b.s.length>40?b.s.slice(0,40)+"…":b.s)}»`).join(", ")}${it.bad.length>BAD_SHOWN?"…":""}</div>`:"");
  };
  const itemHtml=it=>`<div class="panel impset${it.raw.untitled&&!it.title.trim()?" warnb":""}${it.include?"":" off"}" data-key="${esc(it.key)}">
    <div class="row imphead"><label class="check" style="margin:0"><input type="checkbox" data-f="include" ${it.include?"checked":""}><span>создать</span></label>
      <span class="muted small impn">${plural(it.cards.length,"карточка","карточки","карточек")}</span></div>
    <div class="row impf"><input type="text" data-f="title" maxlength="200" value="${esc(it.title)}" placeholder="${it.raw.untitled?"Без названия - введите название":"Название"}" aria-label="Название">
      <input type="text" data-f="folder" maxlength="80" list="ifold" value="${esc(it.folder)}" placeholder="Папка (необязательно)" aria-label="Папка">${kindSel(it)}</div>
    <div class="impdyn">${dynHtml(it)}</div></div>`;
  const srcHead=src=>src.type==="text"&&src===textSrc?"":`<h3 class="imph">${esc(src.name)}</h3>`;
  // предпросмотр целиком (после разбора текста или файлов)
  function draw(){
    if(!$("#ipv")) return;
    items.clear(); const ss=sources();
    ss.forEach(src=>src.sets.forEach(mkItem));
    $("#ipv").innerHTML=ss.length?`<h2>Найденные наборы</h2>`+ss.map(src=>srcHead(src)+src.sets.map(raw=>itemHtml(items.get(raw.key))).join("")).join(""):"";
    summary();
  }
  // итог и кнопка; заметки к наборам (дубли, части) - из плана
  function summary(){
    const list=[...items.values()], plan=buildPlan(list,mine);
    list.forEach(it=>{ const d=$(`.impset[data-key="${CSS.escape(it.key)}"] .impdyn`); if(d) d.innerHTML=dynHtml(it); });
    const noTitle=list.filter(it=>it.include&&it.cards.length&&!it.title.trim()).length;
    $("#isum").innerHTML=!list.length?"":`<div class="panel impsum"><p style="margin-top:0"><b>Будет создано ${plural(plan.created,"набор","набора","наборов")}, добавлено в существующие ${plan.added}, всего ${plural(plan.cards,"карточка","карточки","карточек")}</b></p>
      ${noTitle?`<p class="err small">Введите название у ${plural(noTitle,"набора","наборов","наборов")} без названия</p>`:""}
      <button class="btn primary" id="igo" ${!plan.ops.length||noTitle||busy?"disabled":""}>Импортировать</button></div>`;
    const go=$("#igo"); if(go) go.onclick=()=>run(plan);
  }
  // изменения в предпросмотре
  $("#ipv").addEventListener("input",e=>{
    const f=e.target.dataset.f, box=e.target.closest(".impset"); if(!f||!box) return;
    const it=items.get(box.dataset.key); if(!it) return;
    if(f==="title"||f==="folder"){ it[f]=e.target.value; setOver(it.key,f,e.target.value); box.classList.toggle("warnb",it.raw.untitled&&!it.title.trim()); summary(); }
  });
  $("#ipv").addEventListener("change",e=>{
    const f=e.target.dataset.f, box=e.target.closest(".impset"); if(!f||!box) return;
    const it=items.get(box.dataset.key); if(!it) return;
    if(f==="include"){ it.include=e.target.checked; setOver(it.key,f,it.include); box.classList.toggle("off",!it.include); summary(); }
    else if(f==="dup"){ it.dup=e.target.value; setOver(it.key,f,it.dup); summary(); }
    else if(f==="kind"){ setOver(it.key,f,e.target.value); const n=mkItem(it.raw); box.outerHTML=itemHtml(n); summary(); }
  });
  // текст: разбор после паузы в наборе
  let tm=null;
  const parseText=()=>{ const v=$("#itx").value; textSrc=v.trim()?textSource(v,"","","t"):null; draw(); };
  $("#itx").oninput=()=>{ clearTimeout(tm); tm=setTimeout(()=>{ if(lv()) parseText(); },300); };
  // файлы: выбор и перетаскивание
  const drawFiles=()=>{ $("#ifl").innerHTML=files.map((f,k)=>`<div class="row impfile"><span>${esc(f.name)}</span><span class="muted small">${f.err?`<span class="err-t">${esc(f.err)}</span>`:f.sources?plural(f.sources.reduce((a,s)=>a+s.sets.length,0),"набор","набора","наборов"):"читаю…"}</span>
    <button class="iconb" type="button" data-rm="${k}" title="Убрать файл" aria-label="Убрать файл">×</button></div>`).join("");
    $$("#ifl [data-rm]").forEach(b=>b.onclick=()=>{ files.splice(+b.dataset.rm,1); drawFiles(); draw(); }); };
  async function addFiles(list){
    list=[...list]; const bad=list.filter(f=>!IMPORT_EXT.test(f.name)); list=list.filter(f=>IMPORT_EXT.test(f.name));
    if(bad.length) toast("Не подходит: "+bad.map(f=>f.name).join(", "));
    const backup=list.filter(f=>/\.json$/i.test(f.name)); list=list.filter(f=>!/\.json$/i.test(f.name));
    for(const f of backup) await restoreBackup(f);   // резервная копия - в существующее восстановление
    const add=list.map(f=>({name:f.name,file:f})); files.push(...add); drawFiles();
    for(const x of add){ const r=await readImportFiles([x.file]); if(!lv()) return;
      x.sources=r.sources; if(r.errors.length) x.err=r.errors[0].msg; drawFiles(); draw(); }
  }
  $("#ifb").onclick=()=>$("#iff").click();
  $("#iff").onchange=e=>{ const l=[...e.target.files]; e.target.value=""; if(l.length) addFiles(l); };
  const drop=$("#idrop");
  drop.addEventListener("dragover",e=>{ if([...e.dataTransfer.types].includes("Files")){ e.preventDefault(); drop.classList.add("drag"); } });
  drop.addEventListener("dragleave",e=>{ if(!drop.contains(e.relatedTarget)) drop.classList.remove("drag"); });
  drop.addEventListener("drop",e=>{ e.preventDefault(); drop.classList.remove("drag"); if(e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
  setLeaveGuard(()=>!busy&&!!$("#ipv")&&items.size>0);
  if(text) parseText();
  // создание
  async function run(plan){
    busy=true; setLeaveGuard(null); summary();
    $$("#idrop textarea, #idrop button, #ipv input, #ipv select").forEach(x=>x.disabled=true);
    const res=await runPlan(plan,(k,n,o)=>{ if($("#isum")) $("#isum").innerHTML=`<div class="panel impsum"><p style="margin-top:0">Создаю ${k+1} из ${n}: «${esc(o.title)}»…</p>
      <div class="progress"><i style="width:${Math.round(k/n*100)}%"></i></div></div>`; });
    setCache.clear(); busy=false; if(!lv()) return;
    const ok=res.filter(r=>r.ok), err=res.filter(r=>!r.ok);
    app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Импорт наборов</h1>
      <div class="panel impdone"><p style="margin-top:0"><b>Готово: ${plural(ok.filter(r=>r.type==="create").length,"набор создан","набора создано","наборов создано")}${ok.some(r=>r.type==="add")?`, в ${ok.filter(r=>r.type==="add").length} существующих добавлены карточки`:""}.</b></p>
      <ul class="implist">${ok.map(r=>`<li><a href="#/set/${esc(r.id)}">${esc(r.folder?r.folder+" / ":"")}${esc(r.title)}</a> <span class="muted small">${r.type==="add"?`+${plural(r.cards.length,"карточка","карточки","карточек")}`:plural(r.cards.length,"карточка","карточки","карточек")}</span></li>`).join("")}</ul>
      ${err.length?`<div class="err">Не удалось: ${err.map(r=>`«${esc(r.title)}» - ${esc(r.err)}`).join("; ")}</div>`:""}
      <div class="row" style="margin-top:12px"><a class="btn primary" href="#/">К наборам</a><button class="btn" id="imore">Импортировать ещё</button></div></div>`;
    $("#imore").onclick=()=>viewImport();
  }
}
