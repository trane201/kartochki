import { PROG_ISSUES } from "./progfix.js";
import { APP_VERSION, esc } from "./util.js";

/* ---------- Видимые ошибки во время занятия ----------
   Ошибка в тренажёре (перехваченная в runQuiz - reportErr, или неперехваченная - window error / unhandledrejection)
   не должна проходить молча: внизу экрана - плашка «Произошла ошибка: …» с кнопкой «Отправить разработчику» (форма обратной
   связи с текстом ошибки, стеком, карточкой, видом вопроса, версией и снимком прогресса по карточке). Плашка не мешает занятию.
   Неперехваченные ошибки вне занятия плашку не показывают (там их видно и так). */
let ctx=null;   // текущий вопрос занятия: {deck, q} - ставит runQuiz
export const setErrCtx=c=>{ ctx=c; };
const inSession=()=>/^#\/(study\/|numbers\/[a-z]|phrases\/go|daily)/.test(location.hash);
const msgOf=e=>e&&e.message?String(e.message):String(e??"неизвестная ошибка");
const short=(v,n=160)=>{ let s; try{ s=typeof v==="string"?v:JSON.stringify(v); }catch{ s=String(v); } s=s===undefined?"-":s; return s.length>n?s.slice(0,n)+"…":s; };

// текст для разработчика: ошибка, где, вопрос и карточка, прогресс по карточке, стек (обрезается последним)
export function errReport(e,where){
  const q=ctx&&ctx.q, c=q&&q.card, dk=q&&(q.deck||ctx.deck), lines=[`Ошибка: ${msgOf(e)}`];
  if(where) lines.push(`Где: ${where}`);
  lines.push(`Страница: ${location.hash||"#/"}, версия ${APP_VERSION}`);
  if(q) lines.push(`Вопрос: ${q.type||"-"} (${q.kind||"ввод"})`);
  if(c){ lines.push(`Карточка: ${c.id} «${short(c.t,40)}» ${c.p?short(c.p,30)+" ":""}- ${short(c.d,60)}${c.sid?`, набор ${c.sid}`:""}`);
    const p=dk&&dk.progs&&dk.progs[c.sid];
    if(p) lines.push(`Прогресс: srs ${short(p.srs&&p.srs[c.id])}; fsrs ${short(p.fsrs&&p.fsrs[c.id])}; miss ${short(p.miss&&p.miss[c.id])}; missAt ${short(p.missAt&&p.missAt[c.id])}; known ${p.known&&p.known.has?p.known.has(c.id):"-"}; star ${p.starred&&p.starred.has?p.starred.has(c.id):"-"}`);
    const iss=(PROG_ISSUES.get(c.sid)||[]).filter(x=>x.card===c.id||!x.card);
    if(iss.length) lines.push("Исправлено при чтении: "+iss.map(x=>`${x.field} ${x.what}`).join("; ").slice(0,400)); }
  lines.push(`Браузер: ${navigator.userAgent.slice(0,160)}`);
  const stack=String(e&&e.stack||"").split("\n").map(s=>s.trim()).filter(Boolean).slice(0,12).join("\n");
  const head=lines.join("\n");
  return (head+(stack?`\nСтек:\n${stack}`:"")).slice(0,1900);
}

let shown=0;
export function reportErr(e,where){
  try{ console.error(where?`[${where}]`:"", e); }catch{ /* журнал недоступен - плашка всё равно покажется */ }
  if(!document.body) return;
  const text=errReport(e,where);
  let bar=document.getElementById("errbar");
  if(!bar){ bar=document.createElement("div"); bar.id="errbar"; bar.setAttribute("role","alert"); document.body.appendChild(bar); }
  shown++;
  bar.innerHTML=`<span class="errbar-t">Произошла ошибка: ${esc(short(msgOf(e),140))}${shown>1?` <span class="small">(${shown})</span>`:""}</span>
    <span class="row errbar-b"><button class="btn small" type="button" id="errsend">Отправить разработчику</button><button class="iconb" type="button" id="errx" aria-label="Закрыть" title="Закрыть">×</button></span>`;
  const close=()=>{ bar.remove(); shown=0; document.body.style.paddingBottom=""; };
  bar.querySelector("#errsend").onclick=()=>{ close(); import("./feedback.js").then(m=>m.openFeedback({type:"bug",diag:true,text:"\n\n"+text})); };
  bar.querySelector("#errx").onclick=close;
  // плашка не должна закрывать кнопки: место под ней внизу страницы, «Далее» (появится после ответа) - выше плашки
  setTimeout(()=>{ if(!bar.isConnected) return;
    const h=bar.getBoundingClientRect().height+24; document.body.style.paddingBottom=h+"px";
    const nx=document.getElementById("nx"); if(!nx) return;
    const r=nx.getBoundingClientRect(), top=bar.getBoundingClientRect().top;
    if(r.bottom>top-8) window.scrollBy(0,r.bottom-top+16); },0);
}
// неперехваченные ошибки и отказы промисов - плашка только во время занятия
export function installErrHandlers(){
  window.addEventListener("error",e=>{ if(inSession()&&(e.error||e.message)) reportErr(e.error||e.message); });
  window.addEventListener("unhandledrejection",e=>{ if(inSession()) reportErr(e.reason); });
}
// действие, ошибка которого не должна останавливать тренажёр: плашка и дальше
export const safely=(where,fn)=>{ try{ return fn(); }catch(e){ reportErr(e,where); } };
