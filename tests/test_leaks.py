"""Утечки: 200 вопросов в «Бесконечном» и 50 переходов между страницами - обработчики document/window, таймеры,
подписки onSnapshot, узлы DOM и память не растут. Поддельный Firebase (tests/fakefb.py).

    python tests/test_leaks.py [endless|pages]
"""
import asyncio, sys
from playwright.async_api import async_playwright
from helpers import DESKTOP, Checks, answer_q, launch
from fakefb import device, fake_site, uid_of
from test_data import A, UA, fs_set, open_page

check = Checks()
# счётчики: разница добавленных и снятых обработчиков document/window, ожидающие таймеры, живые интервалы
COUNT = """
(()=>{ const L=window.__live={h:new Map(),t:new Set(),i:new Set()};
for(const o of [window,document]){ const a=o.addEventListener.bind(o), r=o.removeEventListener.bind(o), key=(t,f,x)=>(o===window?'w:':'d:')+t+':'+(typeof x==='object'?!!(x&&x.capture):!!x);
  const S=new Map();
  o.addEventListener=(t,f,x)=>{ const k=key(t,f,x); if(!S.has(k)) S.set(k,new Set()); S.get(k).add(f); if(x&&x.once){ const g=e=>{ S.get(k).delete(f); f(e); }; L.h.set(k,S.get(k)); return a(t,g,x); } L.h.set(k,S.get(k)); return a(t,f,x); };
  o.removeEventListener=(t,f,x)=>{ const k=key(t,f,x); if(S.has(k)) S.get(k).delete(f); return r(t,f,x); }; }
const st=window.setTimeout.bind(window), ct=window.clearTimeout.bind(window), si=window.setInterval.bind(window), ci=window.clearInterval.bind(window);
window.setTimeout=(f,ms,...a)=>{ const id=st(()=>{ L.t.delete(id); typeof f==='function'?f(...a):0; },ms); L.t.add(id); return id; };
window.clearTimeout=id=>{ L.t.delete(id); ct(id); };
window.setInterval=(f,ms,...a)=>{ const id=si(f,ms,...a); L.i.add(id); return id; }; window.clearInterval=id=>{ L.i.delete(id); ci(id); };
window.__counts=()=>({handlers:[...L.h.values()].reduce((n,s)=>n+s.size,0),timers:L.t.size,intervals:L.i.size,subs:window.__fsSubs?window.__fsSubs():0,nodes:document.getElementsByTagName('*').length}); })();
"""


async def heap(pg):
    """Память после сборки мусора, МБ, и число узлов DOM, которые браузер ещё держит (в том числе оторванных от страницы)."""
    for _ in range(2): await pg.cdp.send("HeapProfiler.collectGarbage")
    m = {x["name"]: x["value"] for x in (await pg.cdp.send("Performance.getMetrics"))["metrics"]}
    return round(m["JSHeapUsedSize"] / 1048576, 1), int(m["Nodes"]), int(m["JSEventListeners"])


async def start(b, url):
    cards = [{"id": f"k{k}", "t": chr(0x4E00 + 41 * k), "p": ["mā", "má", "mǎ", "mà"][k % 4], "d": f"слово {k}"} for k in range(60)]
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, cards=cards), "sets/s2": fs_set(UA, "Второй"), f"users/{UA}/meta/prefs": {"beta": True, "welcomeSeen": True, "seenVersion": "999"}}, user=A, viewport=DESKTOP)
    await ctx.add_init_script(COUNT); pg.cdp = await ctx.new_cdp_session(pg); await pg.cdp.send("Performance.enable")
    await open_page(pg, url, "#/", ".setcard"); await pg.wait_for_timeout(2500); return ctx, pg


def compare(what, a, b, ha, hb):
    check(all(b[k] <= a[k] for k in ("handlers", "intervals", "subs")), f"{what}: обработчики, интервалы, подписки не растут {a} → {b}")
    check(b["timers"] <= a["timers"] + 2 and b["nodes"] <= a["nodes"] * 1.3 + 50, f"{what}: таймеры и узлы страницы не растут")
    check(hb[1] <= ha[1] * 1.5 + 300 and hb[2] <= ha[2] * 1.5 + 100 and hb[0] <= ha[0] + 6, f"{what}: память и оторванные узлы не копятся (МБ, узлы, обработчики) {ha} → {hb}")


async def endless(b, url):
    ctx, pg = await start(b, url); await pg.evaluate("location.hash='#/study/s1/endless'"); await pg.locator("#go").wait_for(); await pg.click("#go"); await pg.locator("#qp").wait_for()
    k = 0
    def dec(_):
        nonlocal k; k += 1; return k % 5 != 0
    for _ in range(20): await answer_q(pg, dec)
    await pg.wait_for_timeout(1200); a, ha = await pg.evaluate("__counts()"), await heap(pg)
    n = 20
    while n < 200 and await answer_q(pg, dec): n += 1
    await pg.wait_for_timeout(1200); compare(f"{n} вопросов в «Бесконечном»", a, await pg.evaluate("__counts()"), ha, await heap(pg))
    check(n == 200 and not pg.errs, f"задано {n} вопросов, без ошибок {pg.errs[:2]}"); await ctx.close()


async def pages(b, url):
    ROUND = [("#/set/s1", ".mode"), ("#/study/s1/cards", "#card"), ("#/study/s1/test", "#go"), ("#/study/s1/match", ".mt"), ("#/stats", ".tile"), ("#/daily", "#go"), ("#/numbers", ".modes, .numtile"),
             ("#/phrases", "h1"), ("#/study/s2/review", "#go"), ("#/", ".setcard")]
    ctx, pg = await start(b, url)
    async def tour():
        for h, sel in ROUND:
            await pg.evaluate(f"location.hash='{h}'"); await pg.locator(sel).first.wait_for(timeout=8000)
            if sel == "#go" and "disabled" not in (await pg.get_attribute("#go", "class") or "") and await pg.is_enabled("#go"): await pg.click("#go"); await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(400)
    await tour(); await pg.wait_for_timeout(1200); a, ha = await pg.evaluate("__counts()"), await heap(pg)
    for _ in range(5): await tour()
    await pg.wait_for_timeout(1200); compare(f"{len(ROUND) * 5} переходов", a, await pg.evaluate("__counts()"), ha, await heap(pg))
    check(not pg.errs, f"переходы: без ошибок {pg.errs[:2]}"); await ctx.close()


PARTS = {"endless": endless, "pages": pages}


async def main():
    with fake_site() as url:
        async with async_playwright() as p:
            b = await launch(p)
            await asyncio.gather(*(PARTS[k](b, url) for k in (sys.argv[1:] or PARTS)))
            await b.close()
    sys.exit(check.finish("ИТОГ (утечки)"))

if __name__ == "__main__": asyncio.run(main())
