/* ---------- Отложенная запись: несколько ответов - одной записью в базу ----------
   Срок отсчитывается от первого несохранённого изменения и следующими ответами НЕ отодвигается - запись наступит всегда.
   Не дожидаясь срока, всё дописывается (flushSaves) на итоге занятия, при переходе на другую страницу, выходе из аккаунта,
   сворачивании и закрытии. Своих записей модуль не делает - только вызывает функции, которые ему передали. */
const jobs=new Map();   // функция записи → {timer, at - когда запишем}

// срок может только приблизиться: звёздочка (STAR_SAVE_MS) записывается сразу вместе с накопленными ответами
export function saveSoon(flush,ms){
  const at=Date.now()+ms, j=jobs.get(flush); if(j&&j.at<=at) return;
  if(j) clearTimeout(j.timer);
  jobs.set(flush,{at,timer:setTimeout(()=>run(flush),ms)}); }
function run(flush){ clearTimeout(jobs.get(flush)?.timer); jobs.delete(flush);
  try{ flush(); }catch(e){ console.error("запись прогресса",e); } }   // ошибка одной записи не мешает остальным
export function flushSaves(){ [...jobs.keys()].forEach(run); }

document.addEventListener("visibilitychange",()=>{ if(document.hidden) flushSaves(); });
window.addEventListener("pagehide",flushSaves);
