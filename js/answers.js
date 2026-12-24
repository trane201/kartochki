/* ---------- Ответ по карточке: расписания, ошибки, «знаю» ----------
   Общее для колоды наборов (deck.js) и «Предложений» (phrases.js); методы становятся методами колоды.
   progOf(c) - прогресс, где лежит карточка: {known:Set, srs, fsrs, miss, missAt}; mark(c, поле) - отметить изменение для записи в базу.
   cal - собирать счётчики для личной поправки интервалов и считать новые карточки дня (только карточки наборов).
   Само правило учёта - applyAnswer() в srs.js. */
import { calKey, calMult } from "./calib.js";
import { applyAnswer, fsDay, fsrsApi, isNewCard, progFs, progSm } from "./srs.js";
import { recordCal, recordNew } from "./stats.js";
import { today } from "./util.js";

export function answerBook(progOf,mark,cal){
  let last=null;   // последний ответ - для «засчитать»
  const key=c=>c.sid+"\u0001"+c.id, stOf=c=>{ const p=progOf(c); return {srs:p.srs[c.id],fsrs:p.fsrs[c.id]}; };
  const calc=(c,grade)=>applyAnswer(stOf(c),grade,{id:key(c),mult:calMult()});
  function put(c,x){ const p=progOf(c), st=stOf(c);
    for(const f of ["srs","fsrs"]) if(x[f]&&x[f]!==st[f]){ p[f][c.id]=x[f]; mark(c,f); } }
  function setMiss(c,n,at){ const p=progOf(c); p.miss[c.id]=n; if(at!=null) p.missAt[c.id]=at; mark(c,"miss"); }
  return {
    srs:c=>progSm(progOf(c),c.id),            // расписание SM-2: сохранённое или выведенное из FSRS; null - новая карточка
    fsrsState:c=>progFs(progOf(c),c.id),      // то же для FSRS
    isNew:c=>isNewCard(progOf(c),c.id),
    missN:c=>progOf(c).miss[c.id]||0, missAt:c=>progOf(c).missAt[c.id],
    miss(c){ setMiss(c,this.missN(c)+1,today()); },   // только отметка ошибки («Подбор»): расписание не меняется
    setKnown(c,v){ const k=progOf(c).known; if(v) k.add(c.id); else k.delete(c.id); mark(c,"known"); },
    /* Ответ: grade 1-4 (applyAnswer); guess - сколько было вариантов на выбор (0 - ответ не угадать); known - новое значение «знаю»
       (undefined - не менять). this.copies(c) - та же карточка в других наборах: их расписания обновляются вместе с ней. */
    answer(c,grade,{guess=0,known}={}){
      const p=progOf(c), copies=[c,...(this.copies?this.copies(c):[])], ck=cal?calKey(p.fsrs[c.id],guess):null;
      last={c,known,ck,ok:grade>1,wasKnown:p.known.has(c.id),miss:p.miss[c.id]||0,missAt:p.missAt[c.id]||0,was:copies.map(x=>[x,stOf(x)])};
      if(cal){ if(copies.every(x=>isNewCard(progOf(x),x.id))) recordNew(); if(ck) recordCal(ck,1,grade>1); }
      const r=calc(c,grade); put(c,r); copies.slice(1).forEach(x=>put(x,calc(x,grade)));
      if(grade===1) this.miss(c); else if(r.first&&this.missN(c)) setMiss(c,this.missN(c)-1);   // первый верный ответ дня снимает одну ошибку
      if(known!==undefined) this.setKnown(c,known);
    },
    // «Засчитать»: последний ответ отменяется полностью, карточка учитывается как верная (Good); true - получилось
    recount(c){
      if(!last||last.c!==c||last.ok) return false; const l=last, p=progOf(c);
      l.was.forEach(([x,st])=>{ const q=progOf(x); for(const f of ["srs","fsrs"]){ if(st[f]) q[f][x.id]=st[f]; else delete q[f][x.id]; } });
      setMiss(c,l.miss,l.missAt); if(l.wasKnown!==p.known.has(c.id)) this.setKnown(c,l.wasKnown);
      l.was.forEach(([x],k)=>{ const r=calc(x,3); put(x,r); mark(x,"srs"); mark(x,"fsrs"); if(!k&&r.first&&l.miss) setMiss(c,l.miss-1); });
      if(l.known!==undefined) this.setKnown(c,true);
      if(l.ck) recordCal(l.ck,0,true);
      last=null; return true;
    },
    // через сколько дней карточка вернётся при каждой оценке 1-4 (подписи кнопок «Повторения»); beta - по FSRS, иначе по SM-2
    nextDays(c,beta){ const t=today(); return [1,2,3,4].map(g=>{ const r=calc(c,g); return (beta&&fsrsApi()?fsDay(r.fsrs.due):(r.srs||this.srs(c)).due)-t; }); }
  };
}
