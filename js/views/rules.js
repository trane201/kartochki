/* ---------- Раздел «Правила» #/rules ----------
   Записи правил с занятий: только чтение, без оценок и тренажёров. #/rules - список, #/rules/new и #/rules/edit/РАЗДЕЛ/ПРАВИЛО - форма.
   Данные и оформление - notes.js. Свои разделы можно править, выданные администратором («от преподавателя») - только читать. */
import { askConflict } from "../conflict.js";
import { EX_MAX, TEXT_MAX, TITLE_MAX, deleteRule, deleteSection, examplesText, findRules, getDraft, nRules, newRule, parseExamples, putDraft, renameSection, ruleHtml, saveRule, titleFrom, wireRules } from "../notes.js";
import { setHs, setLeaveGuard } from "../router.js";
import { alive, isAdmin, setCleanup, store, user } from "../state.js";
import { loading, openSheet, tipBtn } from "../ui.js";
import { $, LS, app, calm, errText, esc, plural, toast } from "../util.js";

const VIEW_KEY="kartochki_rules_view";   // {sec: "" - все разделы или id, short: только названия, last: раздел последнего своего правила}
const view=()=>{ const v=LS.get(VIEW_KEY,{}); return v&&typeof v==="object"?v:{}; }, setView=p=>LS.set(VIEW_KEY,{...view(),...p});
let showId=null;   // только что сохранённое правило: список откроется на нём
const back=`<p class="small"><a href="#/">← Все наборы</a></p>`;
const errHtml=e=>e.code==="permission-denied"
  ?`<div class="panel"><b>Раздел «Правила» ещё не включён.</b><p class="muted" style="margin-bottom:0">${isAdmin()?"Опубликуйте новые правила базы: Firebase Console → Firestore Database → Rules, вставьте текст файла <code>firestore.rules</code> и нажмите Publish. После этого обновите страницу.":"Он заработает, когда администратор обновит настройки базы. Всё остальное на сайте работает как обычно."}</p></div>`
  :`<div class="err">Правила не загрузились: ${esc(errText(e))}. Попробуйте ещё раз, когда появится связь.</div>`;

export async function viewRules(sub,sec,id){
  if(sub==="new"||sub==="edit") return viewForm(sub==="edit"?{sec,id}:null);
  if(sub){ if(sub==="sec"&&sec) setView({sec}); location.replace("#/rules"); return; }   // rules/sec/{id} - сразу нужный раздел
  const quiet=loading.quiet, q0=quiet?$("#rq")?.value||"":""; loading(); const lv=alive();
  const d=await store.getNotes(); if(!lv()) return;
  if(d.err&&!d.granted.length){ app.innerHTML=`${back}<h1>Правила</h1>${errHtml(d.err)}`; return; }
  const all=[...d.own.map(n=>({...n,own:true})),...d.granted], total=all.reduce((n,s)=>n+s.items.length,0), v=view(), draft=getDraft("new");
  const cur=all.find(s=>s.id===v.sec)||null, opt=s=>`<option value="${esc(s.id)}"${s===cur?" selected":""}>${esc(s.title)} (${s.items.length})</option>`, own=all.filter(s=>s.own);
  app.innerHTML=`${back}<div class="row rhead"><h1>Правила${tipBtn("rules")}</h1><a class="btn primary" href="#/rules/new" id="radd">+ Правило</a></div>
    ${draft?`<div class="note row rdraft"><span>Есть незаконченное правило${draft.title?` «${esc(draft.title.slice(0,60))}»`:""}.</span><a class="btn small" href="#/rules/new">Продолжить</a></div>`:""}
    ${all.length?`<div class="rtools"><select id="rsec" aria-label="Раздел"><option value="">Все разделы (${total})</option>${d.granted.length?`${own.length?`<optgroup label="Мои">${own.map(opt).join("")}</optgroup>`:""}<optgroup label="От преподавателя">${all.filter(s=>!s.own).map(opt).join("")}</optgroup>`:own.map(opt).join("")}</select>
      <input type="search" id="rq" placeholder="Поиск" aria-label="Поиск по правилам" value="${esc(q0)}"></div>
    <div class="row rbar"><label class="check rshort"><input type="checkbox" id="rshort"${v.short?" checked":""}><span>Только названия</span></label>
      ${cur&&cur.own?`<span class="row" style="gap:4px"><button class="btn small ghost" id="rren">Переименовать раздел</button><button class="btn small ghost danger" id="rdel">Удалить</button></span>`:""}</div>
    <div id="rlist"></div>`
    :`<div class="panel center rempty"><p><b>Здесь будут правила с ваших занятий</b></p><p class="muted">Запишите правило своими словами и добавьте примеры - потом его легко найти и перечитать.</p><a class="btn primary" href="#/rules/new">Записать первое правило</a></div>`}`;
  if(!all.length) return;
  const list=$("#rlist"), draw=()=>{ const q=$("#rq").value, short=$("#rshort").checked&&!q.trim();
    const secs=(cur?[cur]:all).map(s=>({s,items:findRules(s.items,q)})).filter(x=>x.items.length||!q.trim());
    list.innerHTML=secs.map(({s,items})=>`<section class="rsec">${cur&&cur.own?"":`<h2>${esc(s.title)}${s.own?"":` <span class="badge">от преподавателя</span>`}</h2>`}
      ${items.length?items.map(r=>ruleHtml(s,r,{edit:s.own,short})).join(""):`<p class="muted">В этом разделе пока нет правил.</p>`}</section>`).join("")||`<div class="panel muted">Ничего не найдено</div>`; };
  draw(); wireRules(list);
  let tm; $("#rq").oninput=()=>{ clearTimeout(tm); tm=setTimeout(()=>{ if(lv()) draw(); },150); };
  $("#rshort").onchange=e=>{ setView({short:e.target.checked}); draw(); };
  $("#rsec").onchange=e=>{ setView({sec:e.target.value}); setHs({scroll:0}); viewRules(); };
  const ren=$("#rren"); if(ren) ren.onclick=()=>renameSheet(cur);
  const del=$("#rdel"); if(del) del.onclick=async()=>{ if(!confirm(`Удалить раздел «${cur.title}» и все его правила (${cur.items.length})? Это нельзя отменить.`)) return;
    try{ await deleteSection(cur.id); setView({sec:""}); toast("Раздел удалён"); }catch(e){ toast(`Не удалось удалить: ${errText(e)}`,4000); } if(lv()) viewRules(); };
  if(showId){ const el=$(`.rule[data-r="${CSS.escape(showId)}"]`,list); showId=null; if(el) requestAnimationFrame(()=>el.scrollIntoView({block:"center",behavior:calm()?"auto":"smooth"})); }
}
function renameSheet(sec){
  openSheet(root=>{ root.innerHTML=`<form class="slform" autocomplete="off"><input type="text" maxlength="${TITLE_MAX}" aria-label="Название раздела" value="${esc(sec.title)}"><button class="btn primary">Сохранить</button></form>`;
    const f=$("form",root), i=$("input",f); i.focus(); i.select();
    f.onsubmit=async e=>{ e.preventDefault(); const t=i.value.trim(); if(!t) return i.focus(); $("button",f).disabled=true;
      try{ await renameSection(sec.id,t); toast("Раздел переименован"); }catch(x){ $("button",f).disabled=false; return toast(`Не удалось сохранить: ${errText(x)}`,4000); }
      $("#shok")?.click(); if(location.hash==="#/rules") viewRules(); }; },null,{title:"Название раздела",note:"",x:true});
}

/* ---------- Форма ----------
   Текст сохраняется на устройстве при каждом изменении: случайный уход, закрытие вкладки и потеря сети его не теряют. at - {sec, id} правки или null */
const NEW="+new";
async function viewForm(at){
  loading(); const lv=alive(), d=await store.getNotes(); if(!lv()) return;
  if(d.err){ app.innerHTML=`<p class="small"><a href="#/rules">← Правила</a></p><h1>Правило</h1>${errHtml(d.err)}`; return; }
  const key=at?`${at.sec}/${at.id}`:"new", uid=user.uid, draft=getDraft(key);
  // черновик помнит, от какого правила он сделан (base): правило изменили на другом устройстве - при сохранении спросим, а не заменим молча
  const src=at&&d.own.find(n=>n.id===at.sec), cur=src&&src.items.find(r=>r.id===at.id), rule=at?draft&&draft.base?{id:at.id,at:draft.base.at,...draft.base}:cur:null, nid=draft&&draft.nid||newRule({}).id;
  if(at&&!rule){ app.innerHTML=`<p class="small"><a href="#/rules">← Правила</a></p><div class="err">Этого правила больше нет - его удалили или перенесли.</div>`; return; }
  const v=view(), start={sec:(src||!at&&d.own.find(n=>n.id===v.sec)||d.own.find(n=>n.id===v.last)||d.own[0]||{id:NEW}).id,secNew:"",title:rule?rule.title:"",text:rule?rule.text:"",ex:rule?examplesText(rule.ex):""};
  const s={...start,...draft}; if(s.sec!==NEW&&!d.own.some(n=>n.id===s.sec)) s.sec=start.sec;
  app.innerHTML=`<p class="small"><a href="#/rules">← Правила</a></p><h1>${at?"Изменить правило":"Новое правило"}</h1>
    ${draft?`<div class="note row rdraft"><span>Показан незаконченный текст с прошлого раза.</span><button class="btn small" type="button" id="fclear">${at?"Вернуть как было":"Начать заново"}</button></div>`:""}
    <form class="panel rform" autocomplete="off"><label for="fs">Раздел</label>
      <select id="fs"${d.own.length?"":" hidden"}>${d.own.map(n=>`<option value="${esc(n.id)}"${n.id===s.sec?" selected":""}>${esc(n.title)}</option>`).join("")}<option value="${NEW}"${s.sec===NEW?" selected":""}>+ Новый раздел…</option></select>
      <input type="text" id="fn" maxlength="${TITLE_MAX}" aria-label="Название нового раздела" placeholder="Название раздела, например: Порядок слов" value="${esc(s.secNew)}"${s.sec===NEW?"":" hidden"}>
      <label for="ft">Название <span class="muted small">(пусто - первая строка текста)</span></label><input type="text" id="ft" maxlength="${TITLE_MAX}" value="${esc(s.title)}">
      <div class="row rlab"><label for="fx">Текст</label><button class="btn small" type="button" id="fb" title="Жирный: выделите слово и нажмите" aria-label="Жирный текст"><b>Ж</b></button></div>
      <textarea id="fx" maxlength="${TEXT_MAX}" placeholder="Вставьте или напишите правило">${esc(s.text)}</textarea>
      <p class="muted small rhint">Строка с «- » в начале станет пунктом списка, **слово** - жирным.</p>
      <label for="fe">Примеры <span class="muted small">(по одному в строке)</span></label><textarea id="fe" placeholder="我明天去。 - wǒ míngtiān qù - Я пойду завтра.&#10;slowly - медленно">${esc(s.ex)}</textarea>
      <div id="fpw"><label>Как это будет выглядеть</label><div id="fp"></div></div>
      <div id="fe2" role="alert"></div>
      <div class="row rbtns"><button class="btn primary" id="fok">Сохранить</button><a class="btn" href="#/rules">Отмена</a>${at?`<button class="btn ghost danger" type="button" id="fdel">Удалить правило</button>`:""}</div></form>`;
  const x=$("#fx"), ex=$("#fe"), secEl=$("#fs"), nameEl=$("#fn"), err=m=>{ $("#fe2").innerHTML=m?`<div class="err">${m}</div>`:""; };
  const read=()=>({sec:secEl.value,secNew:nameEl.value,title:$("#ft").value,text:x.value,ex:ex.value}), changed=()=>{ const r=read(); return Object.keys(start).some(k=>r[k]!==start[k]); };
  let saved=true, done=false;   // saved: черновик записан на устройство; не поместился - при уходе спросим
  const keep=()=>{ if(done) return; saved=changed()?putDraft(key,{...read(),...(rule?{base:{title:rule.title,text:rule.text,ex:rule.ex,at:rule.at}}:{nid})},uid):(putDraft(key,null,uid),true); };
  const ready=()=>{ const e=parseExamples(ex.value), t=titleFrom($("#ft").value,x.value.replace(/\s+$/,""),e); return {...t,ex:e}; };
  const grow=el=>{ const y=scrollY; el.style.height="auto"; el.style.height=Math.min(el.scrollHeight+2,1200)+"px"; if(scrollY!==y) window.scrollTo(0,y); };
  let t1, t2; const preview=()=>{ const r=ready(), on=!!(r.title&&(r.text||r.ex.length)); $("#fpw").hidden=!on; if(on) $("#fp").innerHTML=ruleHtml({id:""},{id:"",...r}); };
  const input=()=>{ if($("#fe2").firstChild) err(""); clearTimeout(t1); clearTimeout(t2); t1=setTimeout(keep,300); t2=setTimeout(()=>{ if(lv()) preview(); },250); };
  [x,ex].forEach(el=>{ el.addEventListener("input",()=>{ grow(el); input(); }); grow(el); }); [$("#ft"),nameEl].forEach(el=>{ el.oninput=input; });
  secEl.onchange=()=>{ nameEl.hidden=secEl.value!==NEW; if(!nameEl.hidden) nameEl.focus(); input(); };
  // «Ж»: выделенное - в **…** (повторно - убрать); ничего не выделено - пара звёздочек, курсор между ними
  const fb=$("#fb"); fb.onpointerdown=e=>e.preventDefault(); fb.onmousedown=e=>e.preventDefault();   // выделение и клавиатура остаются
  fb.onclick=()=>{ x.focus(); let a=x.selectionStart, b=x.selectionEnd; const t=x.value; while(a<b&&/\s/.test(t[a])) a++; while(b>a&&/\s/.test(t[b-1])) b--;
    if(a>=2&&t.slice(a-2,a)==="**"&&t.slice(b,b+2)==="**"){ x.setRangeText(t.slice(a,b),a-2,b+2); x.setSelectionRange(a-2,b-2); }
    else { x.setRangeText(t.slice(a,b).split("\n").map(l=>l.trim()?`**${l}**`:l).join("\n")||"****",a,b); if(a===b) x.setSelectionRange(a+2,a+2); else x.setSelectionRange(a+2,b+2); }
    grow(x); input(); };
  const hide=()=>{ if(document.hidden) keep(); }; document.addEventListener("visibilitychange",hide); window.addEventListener("pagehide",keep);
  setCleanup(()=>{ clearTimeout(t1); clearTimeout(t2); keep(); document.removeEventListener("visibilitychange",hide); window.removeEventListener("pagehide",keep); });
  setLeaveGuard(()=>{ keep(); return !done&&!saved&&"Текст не помещается в память браузера и не сохранён. Уйти без сохранения?"; });
  const fc=$("#fclear"); if(fc) fc.onclick=()=>{ done=true; putDraft(key,null,uid); viewForm(at); };
  preview();
  const finish=(id,sec,msg)=>{ done=true; putDraft(key,null,uid); setLeaveGuard(null); if(id){ showId=id; const w=view(); setView({last:sec,sec:w.sec&&w.sec!==sec?sec:w.sec||""}); } toast(navigator.onLine?msg:msg+" на устройстве - отправится, когда появится интернет"); location.hash="#/rules"; };
  const save=async force=>{ err(""); const r=ready(), to=secEl.value===NEW?{title:nameEl.value.trim()}:{id:secEl.value};
    if(!r.title){ err("Напишите текст правила."); return x.focus(); }
    if(!to.id&&!to.title){ err("Введите название раздела."); return nameEl.focus(); }
    if(r.ex.length>EX_MAX){ err(`Примеров - ${r.ex.length}, а помещается не больше ${EX_MAX}. Разделите правило на несколько.`); return ex.focus(); }
    keep(); const ok=$("#fok"), sent=JSON.stringify(read()); ok.disabled=true;
    const nr=rule?{...rule,title:r.title,text:r.text,ex:r.ex}:newRule(r,nid);
    try{ const sec=await saveRule({rule:nr,was:rule?{sec:at.sec,rule}:null,to,force}); if(lv()) return finish(nr.id,sec,"Правило сохранено");
      const l=getDraft(key,uid); if(l&&JSON.stringify(Object.fromEntries(Object.keys(start).map(k=>[k,l[k]])))===sent) putDraft(key,null,uid); }   // ушли, не дождавшись: сохранено - черновик не нужен
    catch(e){ if(!lv()) return; ok.disabled=false; if(!e.conflict) return err(`Не удалось сохранить: ${esc(errText(e))}. Текст остался на этой странице.`);
      const a=await askConflict({theirs:e.rule||null,title:e.rule?"Правило изменилось":"Правило удалено",saveLabel:"Сохранить мою версию",openLabel:"Оставить как там",
        note:e.rule?`<p>Пока вы правили, это правило изменили на другом устройстве или в другой вкладке. Ваша правка ещё не сохранена.</p><p class="small muted">Там сейчас: «${esc(e.rule.title)}», ${plural(e.rule.text.length,"знак","знака","знаков")}, примеров: ${e.rule.ex.length}.</p>`
          :`<p>Это правило удалили или перенесли в другой раздел на другом устройстве. Ваша правка ещё не сохранена.</p>`}); if(!lv()) return;
      if(a==="mine") save(true); else if(a==="theirs") finish(null,null,"Оставлена версия с другого устройства"); else err("Не сохранено: нажмите «Сохранить», чтобы выбрать версию."); } };
  $(".rform").onsubmit=e=>{ e.preventDefault(); save(false); };
  const del=$("#fdel"); if(del) del.onclick=async()=>{ if(!confirm(`Удалить правило «${rule.title}»? Это нельзя отменить.`)) return; del.disabled=true;
    try{ await deleteRule(at.sec,at.id); if(lv()) finish(null,null,"Правило удалено"); }catch(e){ if(lv()){ del.disabled=false; err(`Не удалось удалить: ${esc(errText(e))}`); } } };
}

/* ---------- Для панели администратора: раздел только для чтения, в панели снизу ---------- */
export const openSection=sec=>openSheet(root=>{ root.innerHTML=`<div class="rsec">${sec.items.map(r=>ruleHtml(sec,r)).join("")||`<p class="muted">Правил нет.</p>`}</div>`; },null,{title:sec.title,note:`${nRules(sec.items.length)}, только чтение`,x:true,wide:true});
