import { parseCards, readTableFile } from "../files.js";
import { hasPron } from "../hanzi.js";
import { toneHtml } from "../pinyin.js";
import { alive, setLeaveGuard } from "../router.js";
import { isAdmin, store, user } from "../state.js";
import { getSetC, mySetsC, setCache } from "../store.js";
import { LANGS } from "../tts.js";
import { loading, noteHtml } from "../ui.js";
import { $, $$, MAX_CARDS, PREVIEW_ROWS, app, esc, plural, toast } from "../util.js";

/* ---------- Редактор набора ---------- */
export async function viewEditor(id){
  let s={title:"",description:"",folder:"",lang:"auto",cards:[],public:false};
  loading(); const lv=alive();
  const mine=await mySetsC();
  if(id){ const x=await getSetC(id); if(!lv()) return;
    if(!x||x.ownerId!==user.uid){ app.innerHTML=`<div class="err">Набор не найден или вы не его автор</div>`; return; } s={...s,...x}; }
  if(!lv()) return;
  const folders=[...new Set(mine.map(x=>(x.folder||"").trim()).filter(Boolean))].sort();
  const cols0=hasPron(s.cards)?3:2;
  const useTab=s.cards.some(c=>/\s[-–—]\s|[–—]/.test(c.t+" "+(c.p||"")));
  const j=useTab?"\t":" - ";
  const text=s.cards.map(c=>(cols0===3?c.t+j+(c.p||"")+j+c.d:c.t+j+c.d)+(c.n?" // "+c.n:"")).join("\n");
  app.innerHTML=`<h1>${id?"Изменить набор":"Новый набор"}</h1>
  <div class="panel">
    <label for="ti">Название</label><input type="text" id="ti" maxlength="200" value="${esc(s.title)}" placeholder="Например: Китайский - урок 1">
    <label for="de">Описание <span class="muted small">(необязательно)</span></label><input type="text" id="de" maxlength="500" value="${esc(s.description)}">
    <div class="row" style="align-items:flex-start">
      <div style="flex:1;min-width:200px"><label for="fo">Папка <span class="muted small">(необязательно)</span></label>
        <input type="text" id="fo" maxlength="80" list="fl" value="${esc(s.folder)}" placeholder="Например: Китайский"><datalist id="fl">${folders.map(f=>`<option value="${esc(f)}">`).join("")}</datalist></div>
      <div style="flex:1;min-width:200px"><label for="lg">Язык озвучки</label>
        <select id="lg">${LANGS.map(([v,l])=>`<option value="${v}" ${s.lang===v?"selected":""}>${l}</option>`).join("")}</select></div>
    </div>
    <label for="tx">Карточки - по одной на строку</label>
    <div class="row" style="margin:0 0 8px"><span class="small muted">Формат строки:</span>
      <span class="seg" id="cols"><button data-c="2">иероглиф - перевод</button><button data-c="3">иероглиф - пиньинь - перевод</button></span></div>
    <p class="muted small" style="margin:0 0 8px" id="fh"></p>
    <p class="muted small" style="margin:0 0 8px">Заметку или пример можно добавить в конце строки через <code> // </code>: <code>人=rén — человек // 我是中国人 - я китаец</code></p>
    <div class="row" style="margin:0 0 8px"><button class="btn small" type="button" id="impb">Загрузить из файла (Excel, CSV, TXT)</button><input type="file" id="impf" accept=".xlsx,.csv,.tsv,.txt" hidden><span class="muted small" id="impi"></span></div>
    <textarea id="tx">${esc(text)}</textarea>
    <div class="row" style="margin-top:10px"><span class="small muted">Разделитель:</span>
      <select id="sp" style="width:auto"><option value="auto">Определить автоматически</option><option value="tab">Табуляция (Excel, Quizlet)</option>
      <option value="dash">Тире  -  или  —</option><option value="eq">Знак =</option><option value="semicolon">Точка с запятой ;</option><option value="colon">Двоеточие :</option><option value="comma">Запятая ,</option></select></div>
    ${isAdmin()?`<div class="note" style="margin-top:16px">Вы администратор: набор будет виден всем пользователям в разделе «Общие наборы». Изменять его можете только вы, прогресс у каждого свой.</div><input type="checkbox" id="pb" checked hidden>`
      :`<label class="check"><input type="checkbox" id="pb" ${s.public?"checked":""}><span>Доступ по ссылке<br><span class="muted small">Любой, у кого есть ссылка, сможет учить этот набор. Изменять его можете только вы.</span></span></label>`}
  </div>
  <h2 id="ph">Предпросмотр</h2><div id="pv"></div>
  <div class="row" style="margin-top:18px"><button class="btn primary" id="sv">Сохранить</button><a class="btn" href="${id?"#/set/"+id:"#/"}">Отмена</a></div><div id="e"></div>`;
  if(useTab) $("#sp").value="tab";
  let cols=cols0;
  const setCols=c=>{ cols=c; $$("#cols button").forEach(b=>b.classList.toggle("on",+b.dataset.c===c));
    $("#fh").innerHTML=c===3?"Например: <code>丁=dīng — гвоздь</code> или <code>中国 - zhōngguó - Китай</code>. Тоны можно писать цифрами: <code>ding1</code>. Пиньинь необязательно. Из Excel - три столбца.":"Например: <code>人 - человек</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).";
    $("#tx").placeholder=c===3?"丁=dīng — гвоздь\n土=tǔ — земля\n工=gōng — работа":"人 - человек\n大 - большой\n中国 - Китай"; };
  $$("#cols button").forEach(b=>b.onclick=()=>{ setCols(+b.dataset.c); upd(); });
  setCols(cols);
  const upd=()=>{
    const {cards,bad}=parseCards($("#tx").value,$("#sp").value,cols);
    $("#ph").textContent="Предпросмотр: "+plural(cards.length,"карточка","карточки","карточек");
    $("#pv").innerHTML=(bad.length?`<div class="err">Не распознаны строки: ${bad.slice(0,15).join(", ")}${bad.length>15?"…":""}. Проверьте разделитель между иероглифом и переводом.</div>`:"")+
      (cards.length?`<div class="panel" style="padding:4px 8px"><table>${cards.slice(0,PREVIEW_ROWS).map((c,i)=>`<tr><td class="n">${i+1}</td><td>${esc(c.t)}</td>${cols===3?`<td class="muted">${toneHtml(c.p||"")}</td>`:""}<td>${esc(c.d)}${noteHtml(c)}</td></tr>`).join("")}</table>${cards.length>300?`<p class="muted small center">…и ещё ${cards.length-300}</p>`:""}</div>`:"");
    return {cards,bad};
  };
  $("#tx").oninput=upd; $("#sp").onchange=upd; upd();
  const snap=()=>["#ti","#de","#fo","#lg","#tx","#sp"].map(x=>$(x).value).join("\u0001")+$("#pb").checked+cols;
  const snap0=snap(); setLeaveGuard(()=>!!$("#tx")&&snap()!==snap0);
  $("#impb").onclick=()=>$("#impf").click();
  $("#impf").onchange=async ev=>{
    const f=ev.target.files[0]; if(!f) return; ev.target.value="";
    try{
      $("#impi").textContent="Читаю файл…";
      const r=await readTableFile(f);
      if(r.text!=null){ $("#tx").value=r.text; }
      else{
        if(!r.rows.length) throw new Error("в файле нет строк");
        const three=r.rows.some(x=>x.length>=3&&(x[2]||"").trim());
        $("#tx").value=r.rows.map(x=>(three?[x[0]||"",x[1]||"",x[2]||""]:[x[0]||"",x[1]||""]).join("\t")+((three?x[3]:x[2])?" // "+(three?x[3]:x[2]):"")).join("\n");
        setCols(three?3:2); $("#sp").value="tab";
      }
      upd(); $("#impi").textContent=`Загружено из «${f.name}». Проверьте предпросмотр и сохраните.`;
    }catch(x){ $("#impi").textContent=""; toast("Не удалось прочитать файл: "+(x.message||x)); }
  };
  $("#sv").onclick=async()=>{
    const {cards}=upd(), title=$("#ti").value.trim(), e=$("#e"); e.innerHTML="";
    // сохраняем прежние id карточек, чтобы не терялся прогресс при правке
    const byTD=new Map(), byT=new Map(), used=new Set();
    (s.cards||[]).forEach(c=>{ byTD.set(c.t+"\u0001"+c.d,c.id); (byT.get(c.t)||byT.set(c.t,[]).get(c.t)).push(c.id); });
    cards.forEach((c,k)=>{ let pid=byTD.get(c.t+"\u0001"+c.d); if(!pid||used.has(pid)) pid=(byT.get(c.t)||[]).find(x=>!used.has(x)); if(pid&&!used.has(pid)) c.id=pid; if(used.has(c.id)) c.id=c.id+"_"+k; used.add(c.id); });
    if(!title) return e.innerHTML=`<div class="err">Введите название</div>`;
    if(!cards.length) return e.innerHTML=`<div class="err">Добавьте хотя бы одну карточку</div>`;
    if(cards.length>MAX_CARDS) return e.innerHTML=`<div class="err">Максимум ${MAX_CARDS} карточек в наборе - разделите на несколько</div>`;
    $("#sv").disabled=true;
    try{ setLeaveGuard(null); const nid=await store.saveSet({...s,id,title,description:$("#de").value.trim(),folder:$("#fo").value.trim(),lang:$("#lg").value,cards,public:$("#pb").checked});
      setCache.delete(nid); toast(navigator.onLine?"Сохранено":"Сохранено на устройстве - отправится, когда появится интернет"); location.hash="#/set/"+nid; }
    catch(x){ $("#sv").disabled=false; setLeaveGuard(()=>!!$("#tx")&&snap()!==snap0); e.innerHTML=`<div class="err">Не удалось сохранить: ${esc(x.message)}</div>`; }
  };
}

