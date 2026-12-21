import { today, tzMs } from "./util.js";

/* ---------- Научное повторение: FSRS (ts-fsrs, параллельно с SM-2) ----------
   Оба расписания живут рядом: srs{} - SM-2 (как раньше), fsrs{} - FSRS. FSRS обновляется при каждом ответе в любом тренажёре,
   в том числе повторном в тот же день и на возврате ошибки внутри занятия (короткие шаги FSRS_STEPS: ошибка - повтор через 10 мин,
   верный ответ после неё - на будущие дни); SM-2 - там же, где раньше. Переключатель settings.beta выбирает,
   по какому расписанию отбирать карточки («к повторению», «Повторение», ежедневный тест). */
export const FSRS_RETENTION=0.9;        // request_retention
export const FSRS_NEW_PER_DAY=10;       // новых карточек в ежедневном тесте (бета)
export const FSRS_LEECH=6;              // «пиявка» - столько и больше провалов (lapses)
export const FSRS_FAMILIAR_S=3;         // знакомая карточка - стабильность от 3 дней
export const FSRS_STEPS=["10m"];        // шаги изучения и переучивания: один шаг - один верный ответ после ошибки переносит карточку на завтра и дальше
export let FSL=null, FSX=null;          // библиотека и планировщик (ts-fsrs грузится отдельным скриптом, loadFSRS)
export const FSRS_JS="ts-fsrs.umd.js";
let fsrsP=null;
/* ts-fsrs (40 КБ) нужен только тренажёрам: грузится при первом занятии или в фоне, когда главная уже показана.
   Ошибка загрузки (нет сети и нет в кэше) не мешает занятию - FSRS просто не обновится (fsrsApi() вернёт null). */
export function loadFSRS(){ if(window.FSRS) return Promise.resolve();
  return fsrsP||=new Promise(r=>{ const s=document.createElement("script"); s.src=FSRS_JS; s.async=true;
    s.onload=()=>r(); s.onerror=()=>{ fsrsP=null; s.remove(); r(); }; document.head.appendChild(s); }); }
export function fsrsApi(){ if(!FSX&&window.FSRS){ FSL=window.FSRS; FSX=FSL.fsrs(FSL.generatorParameters({request_retention:FSRS_RETENTION,enable_fuzz:true,enable_short_term:true,learning_steps:FSRS_STEPS,relearning_steps:FSRS_STEPS})); } return FSX; }
export const dayMs=d=>d*864e5+tzMs();                      // начало локального дня (номер дня → мс)
export const fsDay=ms=>Math.floor((ms-tzMs())/864e5);      // мс → номер локального дня
export const r4=x=>Math.round(x*1e4)/1e4;
// компактное хранение: due/last - мс, stab - стабильность (дни), diff - сложность 1-10, state 0 новая/1 изучение/2 повторение/3 переучивание
/* Дата последнего повторения (last) никогда не позже текущего момента - ни при чтении, ни при записи.
   ts-fsrs считает прошедшие дни по календарным датам UTC и на last «из будущего» бросает «Invalid delta_t "-1"».
   Так было с переносом из SM-2 (last = полдень дня ответа): к востоку от UTC утром (UTC+10 - до 10:00) полдень сегодняшнего
   дня приходится на следующую дату UTC - ответ в тренажёре «замерзал». */
const notAfterNow=t=>Math.min(t,Date.now());
export const fsToCard=x=>({due:new Date(x.due),stability:x.stab,difficulty:x.diff,elapsed_days:0,scheduled_days:0,reps:x.reps||0,lapses:x.lapses||0,
  state:x.state,learning_steps:x.step||0,last_review:x.last?new Date(notAfterNow(x.last)):undefined});
export const fsFromCard=c=>({due:+c.due,stab:r4(c.stability),diff:r4(c.difficulty),reps:c.reps,lapses:c.lapses,state:c.state,last:c.last_review?notAfterNow(+c.last_review):null,step:c.learning_steps||0});
// перенос из SM-2: при удержании 0.9 вероятность вспомнить падает до 0.9 ровно через «стабильность» дней,
// поэтому стабильность ≈ текущему интервалу; сложность - из коэффициента лёгкости (2.5 → 5, 1.3 → 9, 3.0 → 3.3)
export function fsFromSm2(r){
  const int=Math.max(0,r.int||0), stab=Math.max(0.5,int||0.5), diff=Math.min(10,Math.max(1,5+(2.5-(r.ease||2.5))*10/3));
  return {due:dayMs(r.due),stab:r4(stab),diff:r4(diff),reps:r.reps||0,lapses:r.lapses||0,state:r.reps&&int>=1?2:1,last:notAfterNow(dayMs(r.due-int)+432e5),step:0};   // время ответа в SM-2 неизвестно - полдень, но не позже «сейчас»
}
// оценка ответа: неверно - Again; верно медленно (выбор > 10 с, ввод > 20 с) или после подсказки - Hard; быстро (< 3 с / < 6 с) - Easy; иначе Good
export function fsRating(ok,ms,kind,hint){
  if(!ok) return 1; if(hint) return 2;
  const slow=kind==="write"?20000:10000, fast=kind==="write"?6000:3000;
  return ms>slow?2:ms<fast?4:3;
}
export const fsRetr=x=>{ const f=fsrsApi(); if(!f||!x) return 1; try{ return f.retrievability(fsToCard(x),new Date(),false); }catch{ return 1; } };

/* ---------- Интервальное повторение (упрощённый SM-2) ---------- */
export function nextSrs(prev, grade){                   // grade: 0 не помню, 1 трудно, 2 помню, 3 легко
  prev={reps:0,int:0,ease:2.5,lapses:0,...(prev||{})};
  if(grade===0) return {reps:0,int:0,ease:Math.max(1.3,prev.ease-0.2),lapses:prev.lapses+1,due:today()};
  let int;
  if(prev.reps===0) int=[0,1,1,3][grade];
  else if(prev.reps===1) int=[0,2,3,5][grade];
  else int=Math.round(prev.int*[0,1.2,prev.ease,prev.ease*1.3][grade]);
  int=Math.max(1,Math.min(int,3650));
  if(prev.reps>=1&&int<=prev.int&&grade>=2) int=prev.int+1;
  return {reps:prev.reps+1,int,ease:Math.max(1.3,prev.ease+[0,-0.15,0,0.15][grade]),lapses:prev.lapses,due:today()+int};
}
export const ivLabel = d => d<=0?"сейчас":d<7?d+" д":d<30?Math.round(d/7)+" нед":d<365?Math.round(d/30)+" мес":(d/365).toFixed(1).replace(".0","")+" г";

