"""settle(pg) - ожидание условия вместо фиксированной паузы: страница загрузилась и перестала меняться."""
import time

# готово: нет «Загрузка…», анимации закончились, голоса-заглушки «установлены» (STUB отдаёт их через 300 мс),
# и quiet мс подряд в разметке ничего не менялось; за это время прошли хотя бы 3 кадра - на медленной машине анимация начинается не сразу
JS = """([quiet,max])=>new Promise(done=>{
  const t0=performance.now(); let last=t0, seen=t0, frames=0;
  let raf=true; const step=()=>{ frames++; if(raf) requestAnimationFrame(step); }; requestAnimationFrame(step);
  const mo=new MutationObserver(()=>{ last=performance.now(); }); mo.observe(document,{subtree:true,childList:true,attributes:true,characterData:true});
  const busy=()=>!!document.querySelector('#app.busy,.skel')||(window.__voiceLangs||[]).length>0&&!speechSynthesis.getVoices().length
    ||document.getAnimations().some(a=>a.playState==='running'&&a.effect&&a.effect.getComputedTiming().endTime!==Infinity);
  const look=()=>{ const n=performance.now(); if(busy()) last=n; if(last!==seen){ seen=last; frames=0; }
    if(n-last>=quiet&&frames>=3||n-t0>max){ raf=false; mo.disconnect(); done(n-t0<=max); } else setTimeout(look,10); };
  look(); })"""


def _track(pg):
    """Запросы страницы, которые ещё выполняются (модули страниц грузятся по требованию)."""
    if not hasattr(pg, "_inflight"):
        pg._inflight = set()
        pg.on("request", lambda r: pg._inflight.add(r))
        for e in ("requestfinished", "requestfailed"): pg.on(e, lambda r: pg._inflight.discard(r))
    return pg._inflight


async def settle(pg, quiet=70, limit=5):
    """quiet - сколько мс разметка не должна меняться (больше - если действие отложено, как поиск); limit - предел, с."""
    wait, end = _track(pg), time.time() + limit
    while time.time() < end:
        await pg.evaluate(JS, [quiet, int(limit * 1000)])
        if not wait: return
        await pg.wait_for_timeout(15)


async def next_q(pg, sel="#nx"):
    """«Далее» (или «засчитать» - #ovr) без ожидания: первые 350 мс после ответа нажатие пальцем не считается (защита от двойного нажатия, quiz.js guard),
    программное - как клавиша. Настоящие нажатия проверяет test_next.py."""
    await pg.evaluate("s=>document.querySelector(s).click()", sel)
