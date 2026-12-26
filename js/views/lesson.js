import { hz } from "../hanzi.js";
import { LESSON_MAX, LOAD_WARN, NAME_MAX, PAST_MAX, canAdd, dayNum, fromLesson, getLessons, lessonLoad, lessonNote, lessonPlan, lessonWords, lessonsOn, nWords, past, settleLessons, upcoming } from "../lesson.js";
import { mySets } from "../pairs.js";
import { pHtml } from "../pinyin.js";
import { alive, store, user } from "../state.js";
import { getSetC, setCache } from "../store.js";
import { loading, tipBtn } from "../ui.js";
import { $, $$, app, dayStr, errText, esc, homeNums, plural, rid, toast, today } from "../util.js";
import { lessonBar, lessonDate, lessonSoon, lessonTitle } from "./home.js";

/* ---------- «Подготовка к уроку» #/lesson ----------
   Список уроков и форма (new[/наборы], {id}/edit, {id}/again - прошедший урок с новой датой). Расчёт и данные - lesson.js, занятие - trainers/lesson.js. */
const back=`<p class="small"><a href="#/">← Все наборы</a></p>`;
const forget=()=>homeNums(user.uid,{lesson:undefined});   // плитка на главной: прежние числа больше не верны
export function viewLesson(a,b){
  if(!lessonsOn()){ location.replace("#/"); return undefined; }   // демо-режим
  if(a==="new") return viewForm({sets:b?decodeURIComponent(b).split(","):[]});
  if(a&&(b==="edit"||b==="again")) return viewForm({id:a,again:b==="again"});
  if(a){ location.replace("#/lesson"); return undefined; }
  return viewList();
}
async function viewList(){
  loading(); const lv=alive(), t=today(), all=await getLessons(), next=upcoming(all,t), old=past(all,t).slice(0,PAST_MAX);
  const rows=await Promise.all(next.map(async l=>{ const [w,note]=await Promise.all([lessonWords(l),lessonNote(l.note)]); return {l,w,note,p:w.lib?lessonPlan(w.words,l.day,t):null}; })); if(!lv()) return;
  app.innerHTML=`${back}<div class="row rhead"><h1>Подготовка к уроку${tipBtn("lesson","Что это за раздел")}</h1>${next.length&&canAdd(all,t)?`<a class="btn primary" href="#/lesson/new" id="ladd">+ Урок</a>`:""}</div>
    ${rows.map(x=>lessonHtml(x,t)).join("")||`<div class="panel center rempty"><p><b>Когда следующий урок?</b></p><p class="muted">Выберите дату и наборы - сайт разложит слова по дням и покажет, что готово.</p><p><a class="btn primary" href="#/lesson/new" id="ladd">Подготовиться к уроку</a></p></div>`}
    ${old.length?`<h2>Прошедшие</h2><div class="panel lpast">${old.map(pastHtml).join("")}</div>`:""}`;
  settleLessons().then(done=>{ if(!done||!lv()) return; const y=scrollY; loading.quiet=true; viewList().finally(()=>{ loading.quiet=false; window.scrollTo(0,y); }); }).catch(e=>console.warn("итог урока",e));   // итог прошедшего - в фоне
  $$("[data-ldel]").forEach(b=>b.onclick=async()=>{ if(await dropLesson(all.find(x=>x.id===b.dataset.ldel))&&lv()) viewList(); });
}
async function dropLesson(l){ if(!confirm(`Удалить урок ${lessonDate(l.day)}? Наборы и прогресс останутся.`)) return false;
  try{ await store.saveLessons({[l.id]:null}); forget(); toast("Урок удалён"); return true; }catch(e){ toast(`Не удалось удалить: ${errText(e)}`); return false; } }
const wordHtml=c=>`<li><span class="lw-t">${hz(c.t,c.kind)}</span>${c.p&&c.kind!=="none"?` <span class="pron">${pHtml(c)}</span>`:""} - ${esc(c.d)}</li>`;
function lessonHtml({l,w,note,p},t){
  const day=l.day===t, titles=w.deck?w.deck.sets.map(s=>s.title).join(", "):"", acts=`<a class="btn ghost" href="#/lesson/${l.id}/edit">Изменить</a>`;
  const why=!w.words.length?w.lost?"Наборы не загрузились - нет связи.":"Наборов этого урока больше нет. Выберите другие.":!p?"Расчёт не загрузился. Откройте страницу, когда появится связь.":"";
  return `<section class="panel les" data-l="${l.id}"><h2>${esc(lessonTitle(l.day,t))}</h2><p class="muted small les-s">${[l.day!==t&&lessonSoon(l.day,t)?lessonDate(l.day):"",l.name,titles].filter(Boolean).map(esc).join(" · ")}</p>
    ${why?`<p>${why}</p>`:`<p class="les-n">Готово ${p.ready} из ${p.n}${day?"":p.todo.length?`, сегодня ${nWords(p.todo.length)}`:`, <span class="les-ok">на сегодня всё</span>`}</p>${lessonBar(p.ready,p.n)}`}
    <div class="row les-b">${why||!p.n?"":!day&&!p.todo.length&&p.n===p.fresh?"":day||!p.todo.length?`<a class="btn${day?" primary":""}" href="#/lesson/${l.id}/go/quick">${day?"Быстро повторить":"Повторить ещё"}</a>`:`<a class="btn primary" href="#/lesson/${l.id}/go">Начать</a>`}${acts}</div>
    ${note?`<p class="les-r"><a href="#/rules/sec/${esc(note.id)}">Правила: ${esc(note.title)}</a></p>`:""}
    ${!why&&p.rest.length?`<details class="les-w"${day?" open":""}><summary>Ещё не готовы: ${p.rest.length}</summary><ul>${p.rest.map(x=>wordHtml(x.c)).join("")}</ul></details>`:""}</section>`;
}
const pastHtml=l=>`<div class="lp"><div><b>${lessonDate(l.day)}</b>${l.name?` · ${esc(l.name)}`:""}<br><span class="muted small">${l.res?l.res.n?`готово ${l.res.ok} из ${l.res.n}`:"наборы удалены":"итог ещё не посчитан"}</span></div>
  <div class="row"><a class="btn small" href="#/lesson/${l.id}/again">Повторить с новой датой</a><button class="btn small ghost danger" data-ldel="${l.id}">Удалить</button></div></div>`;

/* ---------- Форма ---------- */
const DAYS_DFLT=7, DAYS_MAX=365;
async function viewForm({id,again,sets=[]}){
  loading(); const lv=alive(), t=today(), [all,avail,notes]=await Promise.all([getLessons(),mySets(),store.getNotes().catch(()=>null)]); if(!lv()) return;
  const src=id?all.find(l=>l.id===id):null; if(id&&!src){ location.replace("#/lesson"); return; }
  const edit=src&&!again?src:null, was=edit||{name:"",day:t+DAYS_DFLT,sets:[],note:"",...(src?{name:src.name,sets:src.sets,note:src.note}:{sets})};
  if(!edit&&!canAdd(all,t)){ app.innerHTML=`<p class="small"><a href="#/lesson">← Подготовка к уроку</a></p><h1>Новый урок</h1><div class="panel"><p>Одновременно можно готовиться к ${LESSON_MAX} урокам. Удалите один из них или измените его дату и наборы.</p><a class="btn primary" href="#/lesson">К урокам</a></div>`; return; }
  const on=new Set(was.sets), list=[...avail].sort((x,y)=>on.has(y.id)-on.has(x.id)), secs=notes?[...notes.own,...notes.granted]:[], kept=[];
  for(const x of was.sets) if(!avail.some(s=>s.id===x)){ setCache.delete(x); if(await getSetC(x,true)===undefined) kept.push(x); } if(!lv()) return;   // набор не загрузился - не теряем, удалён - убираем
  if(!avail.length){ app.innerHTML=`<p class="small"><a href="#/lesson">← Подготовка к уроку</a></p><h1>Новый урок</h1><div class="panel">Сначала добавьте набор слов к уроку. <a href="#/new">Новый набор</a></div>`; return; }
  app.innerHTML=`<p class="small"><a href="#/lesson">← Подготовка к уроку</a></p><h1>${edit?"Изменить урок":"Новый урок"}</h1>
    <form class="panel rform lform" autocomplete="off"><label for="ld">Дата урока</label><input type="date" id="ld" required min="${dayStr(t)}" max="${dayStr(t+DAYS_MAX)}" value="${dayStr(was.day)}">
      <fieldset><legend>Наборы</legend><div class="lsets">${list.map(s=>`<label class="check"><input type="checkbox" value="${esc(s.id)}"${on.has(s.id)?" checked":""}><span>${esc(s.title)} <span class="muted small">${s.cards.length}</span></span></label>`).join("")}</div></fieldset>
      <div id="ll" aria-live="polite"></div>
      <label for="ln">Название <span class="muted small">(необязательно)</span></label><input type="text" id="ln" maxlength="${NAME_MAX}" placeholder="Например: тема «В магазине»" value="${esc(was.name)}">
      ${secs.length?`<label for="lr">Прочитать перед уроком <span class="muted small">(раздел «Правил»)</span></label><select id="lr"><option value="">Не нужно</option>${secs.map(n=>`<option value="${esc(n.id)}"${n.id===was.note?" selected":""}>${esc(n.title)}</option>`).join("")}</select>`:""}
      <div id="le" role="alert"></div><div class="row rbtns"><button class="btn primary" id="lok">Сохранить</button><a class="btn" href="#/lesson">Отмена</a>${edit?`<button class="btn ghost danger" type="button" id="ldel">Удалить урок</button>`:""}</div></form>`;
  const dayEl=$("#ld"), read=()=>[...$$(".lsets input:checked").map(x=>x.value),...kept], err=m=>{ $("#le").innerHTML=m?`<div class="err">${m}</div>`:""; };
  const del=$("#ldel"); if(del) del.onclick=async()=>{ if(await dropLesson(edit)&&lv()) location.hash="#/lesson"; };
  let run=0;
  const load=async()=>{ err(""); const n=++run, day=dayNum(dayEl.value), ids=read(), box=$("#ll"); if(day==null||day<t||!ids.length){ box.innerHTML=""; return; }
    try{ const w=await lessonWords({day,sets:ids}); if(n===run&&lv()) box.innerHTML=loadHtml(lessonLoad(w.words,day,t)); }catch(e){ console.warn("нагрузка урока",e); if(n===run&&lv()) box.innerHTML=""; } };
  dayEl.onchange=load; $(".lsets").onchange=load; load();
  $(".lform").onsubmit=async e=>{ e.preventDefault(); const day=dayNum(dayEl.value), ids=read(), now=today();
    if(day==null||day<now||day>now+DAYS_MAX){ err("Выберите дату: сегодня или позже."); return dayEl.focus(); }
    if(!ids.length){ err("Выберите хотя бы один набор."); return $(".lsets input").focus(); }
    const v=fromLesson({name:$("#ln").value.trim(),day,sets:ids,note:$("#lr")?$("#lr").value:was.note}), old=edit&&fromLesson({...edit,res:null});
    const patch=edit?Object.fromEntries(Object.entries(v).filter(([k,x])=>JSON.stringify(x)!==JSON.stringify(old[k]))):{...v,from:dayStr(now)};
    try{ if(!edit&&!canAdd(await getLessons(),now)) return err(`Одновременно можно готовиться к ${LESSON_MAX} урокам.`);
      if(Object.keys(patch).length) await store.saveLessons({[edit?edit.id:rid()]:patch}); forget(); }catch(x){ return lv()&&err(`Не удалось сохранить: ${esc(errText(x))}`); }
    toast(edit?"Урок изменён":"Урок добавлен"); if(lv()) location.hash="#/lesson"; return undefined; };
}
export function loadHtml({n,fresh,days,perDay,max}){
  if(!n) return `<div class="note">В этих наборах нет слов.</div>`;
  const of=fresh===n?nWords(n):`${nWords(n)}, из них новых ${fresh}`, txt=!fresh?"новых нет, только повторение":days<2||perDay>=fresh?"все новые сегодня":`примерно ${plural(perDay,"новое","новых","новых")} в день`;
  const many=max>LOAD_WARN;
  return `<div class="note${many?" warnn":""}"><b>${of}, ${plural(days,"день","дня","дней")} - ${txt}.</b>${max?` До ${plural(max,"вопроса","вопросов","вопросов")} в день${many?" - это много. Выберите меньше наборов или дату позже.":"."}`:""}</div>`; }
