import { mark, marked } from "./progfix.js";
import { hash, today, tzMs } from "./util.js";

/* ---------- Расписания повторения: SM-2 (обычный режим) и FSRS (научный, библиотека ts-fsrs) ----------
   Оба расписания живут рядом: srs{} и fsrs{}. Каждый ответ в любом тренажёре учитывает ОДНА функция applyAnswer() и обновляет сразу
   оба, какой бы режим ни был включён. settings.beta выбирает только, по какому расписанию отбирать карточки и показывать сроки. */
export const FSRS_RETENTION=0.9;        // request_retention
export const FSRS_LEECH=6;              // «пиявка» - столько и больше провалов (lapses)
export const FSRS_FAMILIAR_S=3;         // знакомая карточка - стабильность от 3 дней
export const FSRS_STEPS=["10m"];        // шаги изучения и переучивания: один верный ответ после ошибки переносит карточку на будущие дни
export let FSL=null, FSX=null;          // библиотека и планировщик (ts-fsrs грузится отдельным скриптом, loadFSRS)
export const FSRS_JS="ts-fsrs.umd.js";
let fsrsP=null;
/* ts-fsrs (40 КБ) нужен только тренажёрам: грузится при первом занятии или в фоне, когда главная уже показана.
   Ошибка загрузки (нет сети и нет в кэше) не мешает занятию - FSRS просто не обновится (fsrsApi() вернёт null). */
export function loadFSRS(){ if(window.FSRS) return Promise.resolve();
  return fsrsP||=new Promise(r=>{ const s=document.createElement("script"); s.src=FSRS_JS; s.async=true;
    s.onload=()=>r(); s.onerror=()=>{ fsrsP=null; s.remove(); r(); }; document.head.appendChild(s); }); }
export function fsrsApi(){ if(!FSX&&window.FSRS){ FSL=window.FSRS; FSX=FSL.fsrs(FSL.generatorParameters({request_retention:FSRS_RETENTION,enable_fuzz:false,enable_short_term:true,learning_steps:FSRS_STEPS,relearning_steps:FSRS_STEPS})); } return FSX; }
export const dayMs=d=>d*864e5+tzMs();                      // начало локального дня (номер дня → мс)
export const fsDay=ms=>Math.floor((ms-tzMs())/864e5);      // мс → номер локального дня
export const r4=x=>Math.round(x*1e4)/1e4;
/* Компактное хранение: due/last - мс, stab - стабильность (дни), diff - сложность 1-10, state 0 новая/1 изучение/2 повторение/3 переучивание.
   ts-fsrs считает прошедшие дни по календарным датам UTC, поэтому даты передаются ей сдвинутыми на часовой пояс (shift): день - местный.
   Дата последнего повторения (last) никогда не позже текущего момента - иначе библиотека бросает «Invalid delta_t "-1"». */
const shift=ms=>ms-tzMs();
const fsToCard=(x,now)=>({due:new Date(shift(x.due)),stability:x.stab,difficulty:x.diff,elapsed_days:0,scheduled_days:0,reps:x.reps||0,lapses:x.lapses||0,
  state:x.state,learning_steps:x.step||0,last_review:x.last?new Date(shift(Math.min(x.last,now))):undefined});
const NOON=432e5;   // срок FSRS - полдень нужного дня: перевод часов не сдвинет его на соседний день
const notAfterNow=t=>Math.min(t,Date.now());
// перенос из SM-2: при удержании 0.9 вероятность вспомнить падает до 0.9 ровно через «стабильность» дней,
// поэтому стабильность ≈ текущему интервалу; сложность - из коэффициента лёгкости (2.5 → 5, 1.3 → 9, 3.0 → 3.3)
export function fsFromSm2(r){
  const int=Math.max(0,r.int||0), stab=Math.max(0.5,int||0.5), diff=Math.min(10,Math.max(1,5+(2.5-(r.ease||2.5))*10/3));
  return {due:dayMs(r.due)+NOON,stab:r4(stab),diff:r4(diff),reps:r.reps||0,lapses:r.lapses||0,state:r.reps&&int>=1?2:1,last:notAfterNow(Math.max(0,dayMs(r.due-int)+NOON)),step:0};   // время ответа в SM-2 неизвестно - полдень, но не позже «сейчас»
}
/* Обратно: записи SM-2 нет, но карточку изучали (есть FSRS). Лёгкость - из сложности, но не выше начальной 2.5: у новых карточек FSRS
   сложность около 2, и зеркальная формула дала бы интервалы, растущие втрое быстрее обычного. */
export function smFromFs(x){
  const due=fsDay(x.due), ease=Math.min(2.5,Math.max(1.3,2.5-((x.diff||5)-5)*.3)), lapses=x.lapses||0;
  if(x.state!==2) return {reps:0,int:0,ease,lapses,due};
  const int=Math.max(1,x.last?due-fsDay(x.last):Math.round(x.stab));
  return {reps:int>1?Math.max(2,x.reps||0):1,int,ease,lapses,due};
}
// вероятность вспомнить карточку сейчас (0-1)
export const fsRetr=(x,now=Date.now())=>{ const f=fsrsApi(); if(!f||!x) return 1; try{ return f.retrievability(fsToCard(x,now),new Date(shift(now)),false); }catch{ return 1; } };
// расписание карточки из прогресса набора p: сохранённое или выведенное из другого (в базу не пишется, пока не будет ответа); null - новая
export const progFs=(p,id)=>(p.fsrs&&p.fsrs[id])||(p.srs&&p.srs[id]?fsFromSm2(p.srs[id]):null);
export const progSm=(p,id)=>(p.srs&&p.srs[id])||(p.fsrs&&p.fsrs[id]?smFromFs(p.fsrs[id]):null);
export const isNewCard=(p,id)=>!(p.srs&&p.srs[id])&&!(p.fsrs&&p.fsrs[id]);
// на карточку сегодня уже ответили верно (x - запись FSRS): дальше за день - тренировка. День берётся из метки od: last при чтении
// ограничивается текущим моментом, и ответ с устройства со спешащими часами выглядел бы сегодняшним; у записей старых версий od нет
export const passedToday=(x,t=today())=>!!x&&x.state===2&&(marked(x)?x.od===t:!!x.last&&fsDay(x.last)===t);

/* ---------- Интервальное повторение (упрощённый SM-2) ---------- */
export function nextSrs(prev, grade, t=today()){        // grade: 0 не помню, 1 трудно, 2 помню, 3 легко; t - номер дня ответа
  prev={reps:0,int:0,ease:2.5,lapses:0,...(prev||{})};
  if(grade===0) return {reps:0,int:0,ease:Math.max(1.3,prev.ease-0.2),lapses:prev.lapses+1,due:t};
  let int;
  if(prev.reps===0) int=[0,1,1,3][grade];
  else if(prev.reps===1) int=[0,2,3,5][grade];
  else int=Math.round(prev.int*[0,1.2,prev.ease,prev.ease*1.3][grade]);
  int=Math.max(1,Math.min(int,3650));
  if(prev.reps>=1&&int<=prev.int&&grade>=2) int=prev.int+1;
  return {reps:prev.reps+1,int,ease:Math.min(5,Math.max(1.3,prev.ease+[0,-0.15,0,0.15][grade])),lapses:prev.lapses,due:t+int};
}
export const ivLabel = d => d<=0?"сейчас":d<7?d+" д":d<30?Math.round(d/7)+" нед":d<365?Math.round(d/30)+" мес":(d/365).toFixed(1).replace(".0","")+" г";

/* ---------- Учёт ответа - единственное место, где меняются расписания ----------
   st: {srs, fsrs} - сохранённые записи карточки (или undefined); grade: 1 не помню, 2 трудно, 3 помню, 4 легко (сайт проверил сам - только 1 или 3).
   Возвращает {srs, fsrs, first - первый верный ответ дня}; запись не изменилась - тот же объект, а выведенная из другого расписания - записывается.
   - Неверно: карточка к повторению сегодня. Повторная ошибка в тот же день лёгкость, сложность и число провалов не меняет.
   - Верно, а карточка новая или её срок подошёл (после ошибки он - сегодня): новый срок, не раньше завтра.
   - Верно ещё раз в тот же день: тренировка, ничего не меняется.
   - Верно раньше срока в другой день: SM-2 не меняется, FSRS учитывает раннее повторение сам.
   mult - личная поправка интервалов FSRS (calib.js): меняет срок, но не сохранённую стабильность.
   Служебные поля записей: v - метка версии алгоритма (progfix.js); srs.ed - день последней учтённой ошибки;
   fsrs.od - день последнего верного ответа. */
export function applyAnswer(st,grade,{now=Date.now(),id="",mult=1}={}){
  const t=fsDay(now), sm=st.srs||(st.fsrs?smFromFs(st.fsrs):null), fs=st.fsrs||(st.srs?fsFromSm2(st.srs):null), again=!!sm&&sm.ed===t,
    passed=passedToday(fs,t)&&fsDay(fs.due)>t;   // карточка, на которую сегодня уже ответили верно (со сбитым сроком «сегодня» - считается заново)
  const srs=grade===1?smWrong(sm,again,t):!sm||sm.due<=t?smRight(sm,grade,t):st.srs||smRec(sm);
  const f=fsrsApi(); let fsrs=st.fsrs;
  if(f) fsrs=grade===1?fsWrong(f,fs,again,now):passed?st.fsrs||mark({...fs,od:t}):fsRight(f,fs,grade,now,id,mult);
  const first=grade>1&&!passed&&(fs&&fs.od)!==t&&(!!f||srs!==st.srs);   // без библиотеки FSRS - по SM-2
  return {srs,fsrs,first};
}
const smRec=(x,ed)=>mark({reps:x.reps,int:x.int,ease:x.ease,lapses:x.lapses,due:x.due,ed:ed||0});
const smWrong=(sm,again,t)=>smRec(again?{...sm,reps:0,int:0,due:t}:nextSrs(sm,0,t),t);
const smRight=(sm,grade,t)=>smRec(nextSrs(sm,grade-1,t),sm&&sm.ed);
// следующее состояние FSRS; состояние, которое библиотека не принимает (битые данные), - карточка как новая
function fsNext(f,fs,grade,now){
  const d=new Date(shift(now)), empty=()=>FSL.createEmptyCard(d);
  let c; try{ c=f.next(fs?fsToCard(fs,now):empty(),d,grade).card; if(!(c.stability>0)||!Number.isFinite(c.difficulty)) throw new Error("FSRS: не число"); }
  catch(e){ console.warn("FSRS: состояние карточки сброшено",fs,e); c=f.next(empty(),d,grade).card; }
  return {stab:r4(c.stability),diff:r4(c.difficulty),reps:c.reps,lapses:c.lapses,state:c.state,last:now,step:0};
}
function fsWrong(f,fs,again,now){
  if(again&&fs&&fs.state!==2) return fsDay(fs.due)<=fsDay(now)&&marked(fs)?fs:mark({...fs,due:now,od:fs.od||0});   // уже ошиблись сегодня и ещё не ответили верно
  const x=fsNext(f,fs,1,now); if(again&&fs) Object.assign(x,{lapses:fs.lapses,diff:fs.diff,stab:Math.min(x.stab,fs.stab)});
  return mark({...x,due:now,od:fs&&fs.od||0});
}
function fsRight(f,fs,grade,now,id,mult){
  const x=fsNext(f,fs,grade,now), t=fsDay(now);
  // срок завтра, если библиотека оставила карточку на сегодня («Трудно» на новой или забытой) или сегодня уже ответили верно, а потом забыли
  const int=x.state===2&&!(fs&&fs.od===t)?fsInterval(x.stab*mult,`${id}|${t}|${x.reps}`,fs&&fs.state===2?fsDay(fs.due)-t:0):1;
  return mark({...x,state:2,due:dayMs(t+int)+NOON,od:t});
}
/* Интервал в днях = стабильность: при удержании FSRS_RETENTION (90%) это одно и то же по определению стабильности. Небольшой разброс -
   чтобы карточки, выученные вместе, не приходили одной толпой; он зависит от карточки и дня, а не от случая: срок под кнопкой и
   записанный срок - один и тот же. left - сколько дней оставалось до прежнего срока: верный ответ раньше срока не должен приблизить
   показ только из-за разброса. */
const MAX_INT=36500;
function fsInterval(stab,seed,left=0){
  const d=Math.min(MAX_INT,Math.max(1,Math.round(stab))); if(d<2.5) return d;
  const {min_ivl:a,max_ivl:b}=FSL.get_fuzz_range(d,0,MAX_INT), r=parseInt(hash(seed),36)%1e4/1e4;
  return Math.max(1,Math.floor(a+r*(b-a+1)),Math.min(left,b));
}
