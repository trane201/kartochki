"""Скорость на больших данных: 50 наборов, один из них на 2000 карточек, прогресс по всем - «iPhone», процессор ×4, сеть Slow 4G.

Меряется то, что чувствует человек: LCP (главное на экране нарисовано), INP (отклик на нажатие - самое медленное из взаимодействий),
CLS (прыжки страницы) и задачи дольше 50 мс. Firebase - поддельный (tests/fake_firebase/), как в test_perf_fb.py.

    python tests/test_vitals.py            # таблица замеров
    python tests/test_vitals.py 1          # один прогон вместо трёх (быстрая проверка)
    python tests/test_vitals.py --check    # то же + проверка пределов (.claude/rules/speed.md): первый запуск, повторный, INP, CLS
"""
import asyncio, json, shutil, statistics, sys
from playwright.async_api import async_playwright
from helpers import Checks, launch, server
from test_perf_fb import UID, new_iphone, site_copy

check = Checks()
RUNS = next((int(a) for a in sys.argv[1:] if a.isdigit()), 3)
FIRST_BASE = 6490   # LCP первого запуска прошлой версии (3.0), мс; новая может быть медленнее на 0,5 с
LIMITS = {"Первый запуск": FIRST_BASE + 500, "Повторный запуск": 1500, "INP": 200, "CLS": 0.1}

OBSERVE = """
window.__v={lcp:0,cls:0,ev:[],long:[],at:[]};
const o=(t,f,x={})=>{ try{ new PerformanceObserver(l=>l.getEntries().forEach(f)).observe({type:t,buffered:true,...x}); }catch{} };
o('largest-contentful-paint',e=>{ window.__v.lcp=e.startTime; window.__v.el=(e.element&&(e.element.id||e.element.className||e.element.tagName))||''; });
o('layout-shift',e=>{ if(!e.hadRecentInput) window.__v.cls+=e.value; });
o('event',e=>{ if(e.interactionId) window.__v.ev.push([e.name,Math.round(e.duration),Math.round(e.processingStart-e.startTime),Math.round(e.processingEnd-e.processingStart),Math.round(e.startTime)]); },{durationThreshold:16});
o('longtask',e=>{ window.__v.long.push(Math.round(e.duration)); window.__v.at.push(Math.round(e.startTime)); });
"""


def seed():
    """50 наборов: 49 по 60 карточек и один на 2000; прогресс SM-2 и FSRS по каждой изученной карточке, год статистики."""
    srv, now = {}, 1_760_000_000_000
    for k in range(50):
        n, sid = (2000 if k == 0 else 60), f"s{k}"
        cards = [{"id": f"{sid}c{i}", "t": chr(0x4E00 + (k * 61 + i) % 6000) + chr(0x4E00 + (k * 7 + i * 5) % 6000), "p": ["mā mà", "má mǎ", "mǎ ma", "mà má"][i % 4],
                  "d": f"слово {i} набора {k}", **({"n": "пример употребления слова в предложении"} if i % 3 == 0 else {})} for i in range(n)]
        srv[f"sets/{sid}"] = {"title": f"Набор {k + 1}", "description": "", "folder": f"Папка {k % 5}" if k % 2 else "", "lang": "zh", "cards": cards, "public": False,
                              "shared": False, "ownerId": UID, "createdAt": 1, "updatedAt": 1000 + (100 if k == 0 else k)}
        done = cards[: n * 3 // 4]
        srv[f"users/{UID}/progress/{sid}"] = {"known": [c["id"] for c in done], "starred": [c["id"] for c in cards[:20]], "miss": {c["id"]: 1 for c in done[::4]}, "missAt": {},
            "srs": {c["id"]: {"reps": 3, "int": 5, "ease": 2.5, "lapses": 0, "due": 20000 + i % 900} for i, c in enumerate(done)},
            "fsrs": {c["id"]: {"due": now + (i % 40 - 20) * 86400000, "stab": 6.1, "diff": 5.2, "reps": 3, "lapses": 0, "state": 2, "last": now - 6 * 86400000, "step": 0} for i, c in enumerate(done)}}
    srv[f"users/{UID}/meta/stats"] = {"days": {f"2026-{m:02d}-{d:02d}": {"n": 40, "ok": 30} for m in range(1, 13) for d in range(1, 29)}, "daily": {}}
    srv[f"users/{UID}/meta/prefs"] = {"beta": True, "welcomeSeen": True, "seenVersion": "999"}
    return srv


async def tap(pg, sel):
    """Нажатие по координатам: поиск элемента средствами Playwright сам занимает замедленную страницу и портит замер."""
    x, y = await pg.evaluate("s=>{ const e=document.querySelector(s), r0=e.getBoundingClientRect(); if(r0.top<0||r0.bottom>innerHeight) e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.x+Math.min(r.width/2,24),r.y+r.height/2]; }", sel)
    await pg.wait_for_timeout(600); await pg.touchscreen.tap(x, y)


async def take(pg, res, name):
    """Забрать взаимодействия и долгие задачи, накопившиеся с прошлого замера."""
    await pg.wait_for_timeout(350)
    v = await pg.evaluate("(()=>{ const v=window.__v, r={ev:v.ev,long:v.long.map((x,k)=>[v.at[k],x]),cls:v.cls,lcp:v.lcp,el:v.el}; v.ev=[]; v.long=[]; v.at=[]; v.cls=0; return r; })()")
    r = res.setdefault(name, {"INP": [], "CLS": [], "long": [], "LCP": [], "el": ""})
    if "-v" in sys.argv: print(name, "события [имя, всего, ожидание, обработка, начало]:", v["ev"], "долгие задачи:", v["long"])
    if v["ev"]: r["INP"].append(max(e[1] for e in v["ev"]))
    r["CLS"].append(v["cls"]); r["long"].append([x[1] for x in v["long"]]); r["LCP"].append(v["lcp"]); r["el"] = v["el"]


async def scenario(browser, url, res):
    ctx, pg = await new_iphone(browser, sw=True); await ctx.add_init_script(OBSERVE)
    await pg.goto(url.replace("index.html", "icon-180.png"))
    await pg.evaluate("([s,u])=>{ localStorage.setItem('__fake_server',s); localStorage.setItem('__fake_user',u); localStorage.setItem('kartochki_settings','{\"beta\":true}'); }",
                      [json.dumps(seed(), ensure_ascii=False), json.dumps({"uid": UID, "email": "perf@example.com"})])
    async def go(name, act, sel, settle=600):
        await act(); await pg.wait_for_selector(sel, timeout=30000); await pg.wait_for_timeout(settle); await take(pg, res, name)
    await go("Первый запуск", lambda: pg.goto(url + "#/"), ".setcard", 3000)
    await go("Повторный запуск", lambda: pg.reload(), ".setcard", 2500)
    await go("Поиск по карточкам на главной", lambda: pg.type("#q", "слово 7", delay=60), "#sets", 500)
    await pg.fill("#q", ""); await pg.wait_for_timeout(400); await take(pg, {}, "-")
    await go("Главная → набор на 2000", lambda: tap(pg, ".setcard[data-id='s0']"), ".mode", 2500)
    await go("Звёздочка в списке", lambda: tap(pg, ".starb"), ".mode")
    await go("Набор 2000 → «Тест»", lambda: tap(pg, "a.mode[href$='/test']"), "#go")
    await go("«Начать»", lambda: tap(pg, "#go"), ".opt")
    for _ in range(4):
        await go("Ответ в тесте", lambda: tap(pg, ".opt"), "#nx", 100); await pg.wait_for_timeout(400)   # защита от двойного нажатия, 350 мс
        await go("«Далее» в тесте", lambda: tap(pg, "#nx"), ".opt:not([disabled])", 100)
    await go("→ бесконечный", lambda: pg.evaluate("location.hash='#/study/s0/endless'"), "#go"); await go("«Начать» бесконечный", lambda: tap(pg, "#go"), "#qp")
    await go("→ «Карточки»", lambda: pg.evaluate("location.hash='#/study/s0/cards'"), "#card"); await go("Перевернуть карточку", lambda: tap(pg, "#card"), "#card")
    await go("Логотип → главная", lambda: tap(pg, "a.logo"), ".setcard")
    await go("Главная → ежедневный тест", lambda: tap(pg, "a.dailytile"), "#go", 1000); await go("«Начать» ежедневный", lambda: tap(pg, "#go"), "#qp")
    await go("→ повторение всех наборов", lambda: pg.evaluate("location.hash='#/study/all/review'"), "#go", 800)
    await go("→ статистика", lambda: pg.evaluate("location.hash='#/stats'"), ".tile", 800)
    await go("→ редактор набора на 2000", lambda: pg.evaluate("location.hash='#/edit/s0'"), "#tx", 1200)
    await go("Буква в редакторе", lambda: pg.type("#ti", "я"), "#tx"); await go("Буква в списке карточек", lambda: pg.type("#tx", "я"), "#tx", 900)
    check(not pg.errs, f"без ошибок в консоли {pg.errs[:2]}")
    await ctx.close()


async def main():
    d = site_copy(); res = {}
    try:
        with server(d) as url:
            async with async_playwright() as p:
                b = await launch(p)
                for _ in range(RUNS): await scenario(b, url, res)
                await b.close()
    finally: shutil.rmtree(d, ignore_errors=True)
    med = lambda a: statistics.median(a) if a else None
    print("\n| Действие | LCP | INP | CLS | задачи дольше 50 мс (медиана: число, самая долгая) |\n|---|---|---|---|---|")
    for name, r in res.items():
        lcp = med(r["LCP"]) if "запуск" in name else None; inp = med(r["INP"]); cls = med(r["CLS"]); n = med([len(x) for x in r["long"]]); mx = med([max(x or [0]) for x in r["long"]])
        print(f"| {name} | {f'{lcp:.0f} мс ({r[chr(101) + chr(108)]})' if lcp else '-'} | {f'{inp:.0f} мс' if inp else '-'} | {cls:.3f} | {n:.0f}, {mx:.0f} мс |")
        if "--check" in sys.argv:
            if lcp: check(lcp <= LIMITS[name], f"{name}: LCP {lcp:.0f} мс - до {LIMITS[name]}")
            if inp: check(inp <= LIMITS["INP"], f"{name}: INP {inp:.0f} мс - до {LIMITS['INP']}")
            check(cls <= LIMITS["CLS"], f"{name}: CLS {cls:.3f} - до {LIMITS['CLS']}")
    sys.exit(check.finish("скорость на больших данных"))

if __name__ == "__main__": asyncio.run(main())
