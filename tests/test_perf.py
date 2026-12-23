"""Простой замер скорости (исходная точка для сравнения): набор из 500 карточек, демо-режим,
Chromium без ограничений сети и процессора, медиана 3 прогонов. Время - от действия до появления
нужного элемента на странице. Падает, только если что-то не открылось или заняло больше LIMIT_MS.

    python tests/test_perf.py
"""
import asyncio, statistics, sys, time
from playwright.async_api import async_playwright
from helpers import DESKTOP, IPHONE, Checks, demo_page, launch, put_set, server

N = 500
LIMIT_MS = 5000   # явно сломано, если дольше
RUNS = 3
check = Checks()
SID = "perf500"
CARDS = [{"id": f"c{i}", "t": chr(0x4E00 + i * 7), "p": ["mā", "má", "mǎ", "mà"][i % 4] + str(i), "d": f"слово {i}"} for i in range(N)]


async def timed(pg, action, selector):
    t = time.perf_counter()
    await action()
    await pg.wait_for_selector(selector, timeout=LIMIT_MS)
    return (time.perf_counter() - t) * 1000


async def measure(browser, url, name, vp, mobile):
    ctx, pg = await demo_page(browser, vp, mobile)
    await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
    await pg.evaluate(put_set(SID, CARDS, "500 карточек"))
    res = {}
    def add(k, v): res.setdefault(k, []).append(v)
    for _ in range(RUNS):
        await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(200)
        add("Открытие сайта (главная, перезагрузка)", await timed(pg, lambda: pg.reload(), ".setcard"))
        add("Главная → страница набора из 500 карточек", await timed(pg, lambda: pg.click(f".setcard[data-id='{SID}']"), "#ctab tr[data-cid='c49']"))
        add("Прокрутка набора до последней карточки", await timed(pg, lambda: pg.evaluate("(()=>{ const f=()=>{ if(!document.querySelector('#ctab')) return; scrollTo(0,1e7); if(document.querySelectorAll('#ctab tr[data-cid]').length<%d) setTimeout(f,16); }; f(); })()" % N), f"#ctab tr[data-cid='c{N-1}']"))
        add("Страница набора → тест (экран «Начать»)", await timed(pg, lambda: pg.evaluate(f"location.hash='#/study/{SID}/test'"), "#go"))
        add("Тест: «Начать» → первый вопрос", await timed(pg, lambda: pg.click("#go"), ".opt"))
        add("Переход → «Карточки»", await timed(pg, lambda: pg.evaluate(f"location.hash='#/study/{SID}/cards'"), "#card"))
        add("Переход → «Повторение»", await timed(pg, lambda: pg.evaluate(f"location.hash='#/study/{SID}/review'"), "#go"))
        add("Переход → статистика", await timed(pg, lambda: pg.evaluate("location.hash='#/stats'"), 'main:has-text("серия занятий подряд")'))
        add("Переход → главная", await timed(pg, lambda: pg.evaluate("location.hash='#/'"), ".setcard"))
        await pg.wait_for_timeout(200)
    check(not pg.errs, f"[{name}] нет ошибок в консоли {pg.errs[:2]}")
    await ctx.close()
    return {k: statistics.median(v) for k, v in res.items()}


async def main():
    out = {}
    with server() as url:
        async with async_playwright() as p:
            browser = await launch(p)
            for name, vp, mobile in [DESKTOP, IPHONE]:
                try:
                    out[name] = await measure(browser, url, name, vp, mobile)
                except Exception as e:
                    check(False, f"[{name}] замер не прошёл: {e}")
            await browser.close()
    if out:
        names = list(out)
        print("\n| Действие | " + " | ".join(names) + " |\n|---|" + "---|" * len(names))
        for k in out[names[0]]:
            print(f"| {k} | " + " | ".join(f"{out[n][k]:.0f} мс" for n in names) + " |")
            check(all(out[n][k] < LIMIT_MS for n in names), f"{k}: меньше {LIMIT_MS} мс")
    sys.exit(check.finish("ИТОГ (скорость)"))

if __name__ == "__main__":
    asyncio.run(main())
