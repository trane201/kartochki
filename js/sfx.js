import { settings } from "./settings.js";
import { setSfxEnd } from "./tts.js";

/* ---------- Звуки ответа (без файлов, синтез в браузере) ---------- */
/* iPhone после сворачивания оставляет AudioContext в состоянии "suspended" или "interrupted",
   а иногда - "running", но беззвучным. Поэтому: возобновляем при возврате и при каждом нажатии,
   а если приложение было свёрнуто или контекст не ожил - создаём новый. */
export let actx=null, actxStale=false;
export const AC=window.AudioContext||window.webkitAudioContext;
export function newActx(){ try{ if(actx&&actx.state!=="closed") actx.close(); }catch{ /* уже закрыт системой */ } actx=null; actxStale=false; try{ actx=new AC(); }catch{ /* звука не будет, занятие идёт дальше */ } return actx; }
export function wakeActx(){   // вызывается в обработчике нажатия - там iOS разрешает запуск звука
  if(!AC) return null;
  if(!actx||actx.state==="closed"||actxStale||actx.state==="interrupted") return newActx();
  if(actx.state!=="running"){ const c=actx; try{ c.resume().catch(()=>{ if(actx===c) actxStale=true; }); }catch{ actxStale=true; } }
  return actx;
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){ if(actx) actxStale=true; try{ speechSynthesis.cancel(); }catch{ /* озвучки нет */ } }
  else if(actx&&actx.state!=="running"){ try{ actx.resume().catch(()=>{ actxStale=true; }); }catch{ actxStale=true; } }
});
window.addEventListener("pageshow",e=>{ if(e.persisted&&actx) actxStale=true; });   // страница вернулась из кэша «назад/вперёд»
document.addEventListener("pointerdown",()=>{ if(actx&&(actx.state!=="running"||actxStale)) wakeActx(); },true);
export function sfx(ok){
  if(!settings.sound) return;
  try{
    const ctx=wakeActx(); if(!ctx) return;
    actx=ctx;
    const t0=actx.currentTime+0.01;
    const notes=ok?[[659.3,0,.16],[987.8,.1,.34]]:[[220,0,.2],[164.8,.17,.4]];
    setSfxEnd(Date.now()+(ok?450:600));
    for(const [f,d,len] of notes){
      const o=actx.createOscillator(), g=actx.createGain();
      o.type=ok?"triangle":"sawtooth"; o.frequency.setValueAtTime(f,t0+d);
      g.gain.setValueAtTime(0.0001,t0+d); g.gain.exponentialRampToValueAtTime(ok?0.32:0.1,t0+d+0.015); g.gain.exponentialRampToValueAtTime(0.0001,t0+d+len);
      o.connect(g); g.connect(actx.destination); o.start(t0+d); o.stop(t0+d+len+0.03);
    }
  }catch(e){ console.warn("звук ответа",e); }   // без звука занятие идёт дальше
}
