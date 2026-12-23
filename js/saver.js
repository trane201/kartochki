/* ---------- Отложенная запись: несколько ответов - одной записью в базу ----------
   Срок отсчитывается от первого несохранённого изменения и следующими ответами НЕ отодвигается - запись наступит всегда.
   Не дожидаясь срока, всё дописывается (flushSaves) на итоге занятия, при переходе на другую страницу, выходе из аккаунта,
   сворачивании и закрытии. Своих записей модуль не делает - только вызывает функции, которые ему передали. */
const jobs=new Map();   // функция записи → таймер

export function saveSoon(flush,ms){ if(!jobs.has(flush)) jobs.set(flush,setTimeout(()=>run(flush),ms)); }
function run(flush){ clearTimeout(jobs.get(flush)); jobs.delete(flush);
  try{ flush(); }catch(e){ console.error("запись прогресса",e); } }   // ошибка одной записи не мешает остальным
export function flushSaves(){ [...jobs.keys()].forEach(run); }

document.addEventListener("visibilitychange",()=>{ if(document.hidden) flushSaves(); });
window.addEventListener("pagehide",flushSaves);
