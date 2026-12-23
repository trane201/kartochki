import { askConflict } from "../conflict.js";
import { parseCards, parsePhrases, readTableFile } from "../files.js";
import { IMPORT_HEAD, IMPORT_TEXT_KEY } from "../import.js";
import { hasPron } from "../hanzi.js";
import { KINDS, LANG_LIST, detectKind, isOther, kindName, labels, setKind, setVoice } from "../kinds.js";
import { pHtml } from "../pinyin.js";
import { setLeaveGuard } from "../router.js";
import { isAdmin, store, user, alive } from "../state.js";
import { getSetC, mySetsC, setCache } from "../store.js";
import { addSettingTips, loading, noteHtml, seg } from "../ui.js";
import { $, $$, MAX_CARDS, PREVIEW_ROWS, app, errText, esc, plural, setOn, toast } from "../util.js";

/* ---------- Редактор набора ---------- */
// примеры и подсказки формата по типу набора: h2/p2 - два столбца, h3/p3 - с транскрипцией
const EXAMPLES={
  zh:{h3:"Например: <code>丁=dīng — гвоздь</code> или <code>中国 - zhōngguó - Китай</code>. Тоны можно писать цифрами: <code>ding1</code>. Пиньинь необязательно. Из Excel - три столбца.",
    h2:"Например: <code>人 - человек</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).",
    p3:["丁=dīng — гвоздь","土=tǔ — земля","工=gōng — работа"],p2:["人 - человек","大 - большой","中国 - Китай"],note:"人=rén — человек // 我是中国人 - я китаец"},
  en:{h3:"Например: <code>apple - [ˈæpl] - яблоко</code>. Транскрипция необязательна, скобки можно не писать. Из Excel - три столбца.",
    h2:"Например: <code>apple - яблоко</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).",
    p3:["apple - [ˈæpl] - яблоко","house - [haʊs] - дом","to run - [rʌn] - бегать"],p2:["apple - яблоко","house - дом","to run - бегать"],note:"apple - яблоко // an apple a day - яблоко в день"},
  other:{h3:"Например: <code>слово - транскрипция - перевод</code>. Транскрипция необязательна. Из Excel - три столбца.",
    h2:"Например: <code>слово - перевод</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).",
    p3:["слово - транскрипция - перевод"],p2:["слово - перевод"],note:"слово - перевод // пример с этим словом"},
  de:{p2:["der Hund - собака","das Haus - дом","laufen - бегать"],p3:["der Hund - [hʊnt] - собака","das Haus - [haʊ̯s] - дом"],note:"der Hund - собака // Der Hund schläft. - Собака спит."},
  fr:{p2:["le chat - кошка","la maison - дом","courir - бегать"],p3:["le chat - [ʃa] - кошка","la maison - [mɛzɔ̃] - дом"],note:"le chat - кошка // Le chat dort. - Кошка спит."},
  es:{p2:["el perro - собака","la casa - дом","correr - бегать"],p3:["el perro - [ˈpero] - собака","la casa - [ˈkasa] - дом"],note:"el perro - собака // El perro duerme. - Собака спит."},
  none:{h2:"Например: <code>Периметр - сумма длин всех сторон</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).",
    p2:["Периметр - сумма длин всех сторон","Фотосинтез - образование органических веществ на свету","1812 - Бородинское сражение"],note:"Периметр - сумма длин всех сторон // P = 2(a + b)"},
  any:{h3:"Например: <code>apple - [ˈæpl] - яблоко</code> или <code>中国 - zhōngguó - Китай</code>. Транскрипция необязательна. Из Excel - три столбца.",
    h2:"Например: <code>apple - яблоко</code>, <code>人 - человек</code> или <code>Периметр - сумма длин сторон</code>. Подходит и список из Excel или экспорт из Quizlet (через табуляцию).",
    p3:["apple - [ˈæpl] - яблоко","中国 - zhōngguó - Китай"],p2:["apple - яблоко","人 - человек","Периметр - сумма длин сторон"],note:"apple - яблоко // an apple a day - яблоко в день"},
  // набор фраз: пиньинь необязателен, тире в переводе не мешает, пара - через «|», слова можно разделить пробелами
  phr:{h3:"Например: <code>我叫萨沙。=Wǒ jiào Sàshā. - Меня зовут Саша.</code> Пиньинь необязателен: <code>我叫萨沙。 - Меня зовут Саша.</code> В переводе можно писать тире: <code>认识你很高兴。我也很高兴。 - - Приятно познакомиться. - Мне тоже.</code> Пара «реплика | ответ» - через <code>|</code> и во фразе, и в переводе: <code>你好！| 你好！ - Привет! | Привет!</code> Слова можно разделить пробелами: <code>我 叫 萨沙。</code>",
    p3:["我叫萨沙。=Wǒ jiào Sàshā. - Меня зовут Саша.","认识你很高兴。 - Приятно познакомиться.","你好！| 你好！ - Привет! | Привет!"],note:"我叫萨沙。 - Меня зовут Саша. // 叫 - звать"}
};
["de","fr","es"].forEach(k=>{ EXAMPLES[k]={...EXAMPLES.other,...EXAMPLES[k]}; });
/* reopen - набор изменили на другом устройстве и пользователь выбрал «Открыть новую версию»: {set - новая версия, draft - его правка
   {title, description, folder, text}}; правка не теряется - показана над полями, её можно скопировать или вернуть. */
export async function viewEditor(id,reopen){
  let s={title:"",description:"",folder:"",lang:"auto",cards:[],public:false};
  loading(); const lv=alive();
  const mine=await mySetsC();
  if(id){ const x=reopen?reopen.set:await getSetC(id); if(!lv()) return;
    if(!x||x.ownerId!==user.uid){ app.innerHTML=`<div class="err">Набор не найден или вы не его автор</div>`; return; } s={...s,...x}; }
  if(!lv()) return;
  const folders=[...new Set(mine.map(x=>(x.folder||"").trim()).filter(Boolean))].sort();
  /* Тип набора: у нового - не выбран (при сохранении берётся автоподсказка), у старого - вычисленный по lang и содержимому */
  let kind=id?(s.phrases?"phr":setKind(s)):null, voice=id?setVoice(s):true, other=isOther(kind)?kind:"de", edited=false;
  const dismissed=new Set();   // отклонённые подсказки типа
  const code=()=>kind==="other"?other:kind==="phr"?"zh":kind;   // что пишется в lang (набор фраз - "zh" и phrases:true)
  const kseg=()=>kind&&!["zh","en","none","phr"].includes(kind)?"other":kind;
  const cols0=hasPron(s.cards.map(c=>({...c,kind:kind||"zh"})))?3:2;
  const useTab=s.cards.some(c=>/\s[-–—]\s|[–—]/.test(c.t+" "+(c.p||"")));
  const j=useTab?"\t":" - ";
  const text=s.phrases?s.cards.map(c=>(c.p?`${c.t}=${c.p} - ${c.d}`:`${c.t} - ${c.d}`)+(c.n?" // "+c.n:"")).join("\n"):s.cards.map(c=>(cols0===3?c.t+j+(c.p||"")+j+c.d:c.t+j+c.d)+(c.n?" // "+c.n:"")).join("\n");
  const draft=reopen&&reopen.draft;
  app.innerHTML=`<h1>${id?"Изменить набор":"Новый набор"}</h1>
  ${draft?`<div class="panel" id="draft"><p style="margin-top:0"><b>Открыта новая версия набора.</b> Ваша несохранённая правка - здесь, её можно скопировать целиком или частями.</p>
    <label for="drt">Ваш список карточек</label><textarea id="drt" readonly>${esc(draft.text)}</textarea>
    <div class="row" style="margin-top:8px"><button class="btn small" type="button" id="drb">Вернуть мою правку в поля</button></div></div>`:""}
  <div class="panel">
    <label for="ti">Название</label><input type="text" id="ti" maxlength="200" value="${esc(s.title)}" placeholder="Например: Урок 1">
    <label for="de">Описание <span class="muted small">(необязательно)</span></label><input type="text" id="de" maxlength="500" value="${esc(s.description)}">
    <div class="row" style="align-items:flex-start">
      <div style="flex:1;min-width:200px"><label for="fo">Папка <span class="muted small">(необязательно)</span></label>
        <input type="text" id="fo" maxlength="80" list="fl" value="${esc(s.folder)}" placeholder="Например: Языки"><datalist id="fl">${folders.map(f=>`<option value="${esc(f)}">`).join("")}</datalist></div>
    </div>
    <label>Тип набора</label><div id="kd"></div>
    <div id="sug"></div>
    <label for="tx">Карточки - по одной на строку</label>
    <div class="row" style="margin:0 0 8px" id="colsw"><span class="small muted">Формат строки:</span>
      <span class="seg" id="cols"><button data-c="2"></button><button data-c="3"></button></span></div>
    <p class="muted small" style="margin:0 0 8px" id="fh"></p>
    <p class="muted small" style="margin:0 0 8px" id="nh"></p>
    <div class="row" style="margin:0 0 8px"><button class="btn small" type="button" id="impb">Загрузить из файла (Excel, CSV, TXT)</button><input type="file" id="impf" accept=".xlsx,.csv,.tsv,.txt" hidden><span class="muted small" id="impi"></span></div>
    <div id="multi"></div>
    <textarea id="tx">${esc(text)}</textarea>
    <div class="row" style="margin-top:10px" id="spw"><span class="small muted">Разделитель:</span>
      <select id="sp" aria-label="Чем разделены слова в строке" style="width:auto"><option value="auto">Определить автоматически</option><option value="tab">Табуляция (Excel, Quizlet)</option>
      <option value="dash">Тире  -  или  —</option><option value="eq">Знак =</option><option value="semicolon">Точка с запятой ;</option><option value="colon">Двоеточие :</option><option value="comma">Запятая ,</option></select></div>
    ${isAdmin()?`<div class="note" style="margin-top:16px">Вы администратор: набор будет общим - его увидят пользователи, которым вы его выдадите (Администрирование → «Мои наборы» или карточка пользователя). Изменять его можете только вы, прогресс у каждого свой.</div><input type="checkbox" id="pb" checked hidden>`
      :`<label class="check"><input type="checkbox" id="pb" ${s.public?"checked":""}><span>Доступ по ссылке<br><span class="muted small">Любой, у кого есть ссылка, сможет учить этот набор. Изменять его можете только вы.</span></span></label>`}
  </div>
  <h2 id="ph">Предпросмотр</h2><div id="pv"></div>
  <div class="row" style="margin-top:18px"><button class="btn primary" id="sv">Сохранить</button><a class="btn" href="${id?"#/set/"+id:"#/"}">Отмена</a></div><div id="e"></div>`;
  if(useTab) $("#sp").value="tab";
  let cols=cols0, segFn=null;   // segFn - разбивка фраз на слова (набор фраз)
  const setCols=c=>{ if(kind==="none") c=2; cols=c; const L=labels(kind||"mix"), k=kind==="phr"?"phr":code(), ex=EXAMPLES[k]||(kind?EXAMPLES[kind==="other"||isOther(kind)?"other":kind]:EXAMPLES.any);
    $("#colsw").hidden=$("#spw").hidden=kind==="phr";
    const [b2,b3]=$$("#cols button"); b2.textContent=`${L.t} - ${L.d}`; b3.textContent=`${L.t} - ${L.p} - ${L.d}`; b3.hidden=kind==="none";
    $$("#cols button").forEach(b=>setOn(b,+b.dataset.c===c));
    $("#fh").innerHTML=c===3||kind==="phr"?ex.h3:ex.h2; $("#tx").placeholder=(c===3||kind==="phr"?ex.p3:ex.p2).join("\n");
    $("#nh").innerHTML=`Заметку или пример можно добавить в конце строки через <code> // </code>: <code>${esc(ex.note)}</code>`; };
  $$("#cols button").forEach(b=>b.onclick=()=>{ setCols(+b.dataset.c); upd(); });
  setCols(cols);
  const upd=()=>{
    const {cards,bad}=kind==="phr"?parsePhrases($("#tx").value):parseCards($("#tx").value,$("#sp").value,cols);
    $("#ph").textContent="Предпросмотр: "+plural(cards.length,"карточка","карточки","карточек");
    const L=labels(kind||"mix");
    $("#pv").innerHTML=(bad.length?`<div class="err">Не распознаны строки: ${bad.slice(0,15).join(", ")}${bad.length>15?"…":""}. ${kind==="phr"?"Строка начинается с фразы иероглифами, дальше = пиньинь (необязательно) и тире перед переводом.":`Проверьте разделитель между ${L.ti} и ${kind==="none"?"определением":"переводом"}.`}</div>`:"")+
      (kind==="phr"&&cards.length&&segFn?`<p class="muted small" style="margin:0 0 6px">Слова разделены точками - так фразу разобьёт тренажёр «Предложения». Если неверно, разделите слова пробелами.</p>`:"")+
      (cards.length?`<div class="panel" style="padding:4px 8px"><table>${cards.slice(0,PREVIEW_ROWS).map((c,i)=>`<tr><td class="n">${i+1}</td><td>${kind==="phr"&&segFn?segFn(c.t):esc(c.t)}</td>${cols===3||kind==="phr"?`<td class="muted">${pHtml({...c,kind:kind||"mix"})}</td>`:""}<td>${esc(c.d)}${noteHtml(c)}</td></tr>`).join("")}</table>${cards.length>300?`<p class="muted small center">…и ещё ${cards.length-300}</p>`:""}</div>`:"");
    suggest(cards); multiHint();
    return {cards,bad};
  };
  /* Тип набора: Китайский / Английский / Другой язык (+ язык) / Не язык; озвучка - отдельным флажком */
  const drawKind=()=>{
    $("#kd").innerHTML=seg({k:kseg()},"k",[...KINDS,["phr","Фразы (кит.)"]])+(kseg()==="other"?`<select id="ol" style="margin-top:8px" aria-label="Язык">${LANG_LIST.map(([v,l])=>`<option value="${v}" ${v===other?"selected":""}>${l}</option>`).join("")}</select>`:"")
      +(kind&&kind!=="none"?`<label class="check" style="margin-top:8px"><input type="checkbox" id="vo" ${voice?"checked":""}><span>Озвучка ${kind==="zh"?"иероглифов":"слов"}</span></label>`:"")
      +(kind?"":`<p class="muted small" style="margin:6px 0 0">Можно не выбирать - тип определится по карточкам.</p>`);
    $$("#kd [data-o]").forEach(b=>b.onclick=()=>setKindTo(b.dataset.v==="other"?other:b.dataset.v));
    const ol=$("#ol"); if(ol) ol.onchange=()=>{ other=ol.value; kind=other; setCols(cols); upd(); };
    const vo=$("#vo"); if(vo) vo.onchange=()=>{ voice=vo.checked; };
  };
  const setKindTo=k=>{ kind=k; if(isOther(k)) other=k; drawKind(); setCols(cols); upd(); if(k==="phr") loadSeg(); };
  // разбивка фраз на слова в предпросмотре - как в тренажёре «Предложения» (банк слов грузится при выборе типа)
  const loadSeg=()=>{ if(segFn) return; import("../phrases.js").then(async m=>{ await m.loadBank(); if(!lv()) return; const dict=m.termDict(mine);
    segFn=t=>m.phraseLines(t).map(l=>m.segText(l,dict).filter(w=>!m.PUNCT_RE.test(w)).map(w=>`<span lang="zh-CN">${esc(w)}</span>`).join(" · ")).join(" | "); if($("#tx")) upd(); }).catch(e=>console.warn("разбивка фраз на слова",e)); };
  // строки «# Название» - похоже, здесь несколько наборов: текст переносится в импорт наборов
  function multiHint(){
    const box=$("#multi"); if(!box) return;
    const has=$("#tx").value.split(/\r?\n/).some(l=>IMPORT_HEAD.test(l));
    if(!has){ box.innerHTML=""; return; }
    if($("#tomulti")) return;
    box.innerHTML=`<div class="note row" style="justify-content:space-between;gap:8px;margin:0 0 8px"><span>Похоже, здесь несколько наборов: строки «# …» - их названия.</span>
      <button class="btn small primary" type="button" id="tomulti">Открыть импорт наборов</button></div>`;
    $("#tomulti").onclick=()=>{ try{ sessionStorage.setItem(IMPORT_TEXT_KEY,$("#tx").value); }catch{ return toast("Текст слишком большой - скопируйте его и вставьте на странице «Импорт наборов»",5000); }
      setLeaveGuard(null); location.hash="#/import"; };
  }
  // автоподсказка по полю термина: у нового набора - сразу, у старого - после правки списка; отклонённую не повторяем
  function suggest(cards){
    const box=$("#sug"); if(!box) return;
    const want=(!id||edited)&&cards.length>=(edited?1:3)?detectKind(cards.map(c=>c.t)):null;
    if(!want||want===code()||dismissed.has(want)){ box.innerHTML=""; return; }
    box.innerHTML=`<div class="note row" style="justify-content:space-between;gap:8px;margin:8px 0 0"><span>Похоже, это набор «${esc(kindName(want))}».</span>
      <span class="row" style="gap:6px"><button class="btn small primary" type="button" id="sugy">Выбрать</button><button class="btn small ghost" type="button" id="sugn">Нет</button></span></div>`;
    $("#sugy").onclick=()=>setKindTo(want);
    $("#sugn").onclick=()=>{ dismissed.add(want); box.innerHTML=""; };
  }
  $("#tx").oninput=()=>{ edited=true; upd(); }; $("#sp").onchange=upd;
  drawKind(); setCols(cols); upd(); addSettingTips($(".panel",app)); if(kind==="phr") loadSeg();
  const snap=()=>["#ti","#de","#fo","#tx","#sp"].map(x=>$(x).value).join("\u0001")+$("#pb").checked+cols+kind+code()+voice;
  const snap0=snap(), changed=()=>!!$("#tx")&&(snap()!==snap0||!!$("#draft")); setLeaveGuard(changed);
  if(draft) $("#drb").onclick=()=>{ $("#ti").value=draft.title; $("#de").value=draft.description; $("#fo").value=draft.folder; $("#tx").value=draft.text; $("#sp").value=draft.sep; $("#pb").checked=draft.open;
    kind=draft.kind; if(isOther(kind)) other=kind; voice=draft.voice; drawKind(); edited=true; setCols(draft.cols); $("#draft").remove(); upd(); if(kind==="phr") loadSeg(); };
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
      edited=true; upd(); $("#impi").textContent=`Загружено из «${f.name}». Проверьте предпросмотр и сохраните.`;
    }catch(x){ $("#impi").textContent=""; toast("Не удалось прочитать файл: "+(x.message||x)); }
  };
  // base - updatedAt набора, с которым сравнивается версия на сервере (при открытии или согласие заменить новую)
  const save=async base=>{
    const {cards}=upd(), title=$("#ti").value.trim(), e=$("#e"); e.innerHTML="";
    // сохраняем прежние id карточек, чтобы не терялся прогресс при правке
    const byTD=new Map(), byT=new Map(), used=new Set();
    (s.cards||[]).forEach(c=>{ byTD.set(c.t+"\u0001"+c.d,c.id); (byT.get(c.t)||byT.set(c.t,[]).get(c.t)).push(c.id); });
    cards.forEach((c,k)=>{ let pid=byTD.get(c.t+"\u0001"+c.d); if(!pid||used.has(pid)) pid=(byT.get(c.t)||[]).find(x=>!used.has(x)); if(pid&&!used.has(pid)) c.id=pid; if(used.has(c.id)) c.id=c.id+"_"+k; used.add(c.id); });
    if(!title) return e.innerHTML=`<div class="err">Введите название</div>`;
    if(!cards.length) return e.innerHTML=`<div class="err">Добавьте хотя бы одну карточку</div>`;
    if(cards.length>MAX_CARDS) return e.innerHTML=`<div class="err">Максимум ${MAX_CARDS} карточек в наборе - разделите на несколько</div>`;
    const k=code()||detectKind(cards.map(c=>c.t))||"none", phr=kind==="phr";   // тип не выбран - берём автоподсказку
    if(k==="none") cards.forEach(c=>{ delete c.p; });
    $("#sv").disabled=true;
    try{ const nid=await store.saveSet({...s,id,title,description:$("#de").value.trim(),folder:$("#fo").value.trim(),lang:k,voice:k!=="none"&&!voice?false:undefined,phrases:phr||undefined,cards,public:$("#pb").checked},id&&base!==undefined?{base}:{});
      if(!lv()) return; setLeaveGuard(null);
      setCache.delete(nid); toast(navigator.onLine?"Сохранено":"Сохранено на устройстве - отправится, когда появится интернет"); location.hash="#/set/"+nid; }
    catch(x){ if(!lv()) return; $("#sv").disabled=false;
      if(!x.conflict){ e.innerHTML=`<div class="err">Не удалось сохранить: ${esc(errText(x))}</div>`; return; }
      const theirs=x.theirs, a=await askConflict({theirs,mine:`В вашей правке: ${plural(cards.length,"карточка","карточки","карточек")}.`}); if(!lv()) return;
      if(a==="mine") return save(theirs?theirs.updatedAt||0:undefined);
      if(a==="theirs"&&!theirs){ setLeaveGuard(null); location.hash="#/"; return; }
      if(a==="theirs") return viewEditor(id,{set:theirs,draft:{title:$("#ti").value,description:$("#de").value,folder:$("#fo").value,text:$("#tx").value,sep:$("#sp").value,open:$("#pb").checked,kind,voice,cols}});
      e.innerHTML=`<div class="err">Не сохранено: набор изменён на другом устройстве. Нажмите «Сохранить», чтобы выбрать версию.</div>`; }
  };
  $("#sv").onclick=()=>save(s.updatedAt||0);
}

