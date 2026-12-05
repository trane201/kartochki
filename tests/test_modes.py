"""Настройки и поведение тренажёров (демо-режим, ширина iPhone 390 px): ввод иероглифов, переключатель научного режима,
научный режим во всех тренажёрах.

    python tests/test_modes.py
"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from helpers import IPHONE, OVERFLOW, Checks, demo_page, launch, put_set, server

check = Checks()
WORDS = [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("口", "kǒu", "рот"), ("人", "rén", "человек"),
         ("大", "dà", "большой"), ("小", "xiǎo", "маленький"), ("月", "yuè", "луна")]
ZH = [{"id": f"z{i}", "t": t, "p": p, "d": d} for i, (t, p, d) in enumerate(WORDS)]
EN = [{"id": f"e{i}", "t": t, "d": d} for i, (t, d) in enumerate([("water", "вода"), ("fire", "огонь"), ("mountain", "гора"), ("mouth", "рот")])]
SETS = put_set("zh", ZH, "Китайский", lang="zh") + ";" + put_set("en", EN, "Английский", lang="en")


async def page(browser, settings=None, extra=""):
    name, vp, mobile = IPHONE
    ctx, pg = await demo_page(browser, vp, mobile)
    init = f"if(!sessionStorage.__x){{sessionStorage.__x=1;{SETS};{extra}"
    if settings is not None: init += f"localStorage.setItem('kartochki_settings',{json.dumps(json.dumps(settings))});"
    await ctx.add_init_script(init + "}")
    return ctx, pg


async def go(pg, url, h, sel=None):
    if not pg.url.startswith(url): await pg.goto(url + h)
    else: await pg.evaluate(f"location.hash={json.dumps(h)}")
    if sel: await pg.wait_for_selector(sel, timeout=10000)
    await pg.wait_for_timeout(300)


async def run_collect(pg, limit=60):
    """Отвечает на вопросы до итога; возвращает виды вопросов (data-qt) по порядку."""
    qts = []
    for _ in range(limit):
        qp = await pg.query_selector("#qp")
        if await pg.query_selector("#nx"):
            await pg.click("#nx"); await pg.wait_for_timeout(30); continue
        if qp:
            qts.append(await qp.get_attribute("data-qt"))
        if await pg.query_selector("#rshow"):
            await pg.click("#rshow"); await pg.click("[data-rg='2']"); await pg.wait_for_timeout(30); continue
        if await pg.query_selector(".opt:not([disabled])"):
            await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(30)
            if await pg.query_selector("#examnx"): await pg.click("#examnx")
            continue
        if await pg.query_selector("#ans"):
            await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(30); continue
        break
    return qts


async def hz_input_tests(browser, url):
    # новый пользователь: выключено по умолчанию
    ctx, pg = await page(browser)
    await go(pg, url, "#/study/zh/write", "#go")
    s = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')||'{}')")
    check(s.get("hzInput") is False, f"ввод иероглифов: по умолчанию выключен ({s.get('hzInput')})")
    b = await pg.query_selector("[data-o='dir'][data-v='wdt']")
    check(b is not None and await b.is_disabled(), "«Ввод»: кнопка «перевод → иероглиф» неактивна")
    check(await pg.query_selector("[data-hzgo]") is not None and await pg.query_selector("#hzin") is not None, "«Ввод»: подсказка «включите ввод иероглифов в настройках» и сама настройка")
    await pg.click("[data-hzgo]"); await pg.wait_for_timeout(500)
    check(await pg.evaluate("document.querySelector('#hzin').getBoundingClientRect().top<innerHeight"), "подсказка: ссылка ведёт к настройке")
    check(not await pg.evaluate(OVERFLOW), "390 px: «Ввод» не вылезает за край")
    await pg.click("#go"); await pg.wait_for_selector("#qp")
    qts = await run_collect(pg)
    check(qts and "wdt" not in qts, f"«Ввод»: нет вопросов с вводом иероглифа {sorted(set(qts))}")
    # экзамен и бесконечный
    await go(pg, url, "#/study/zh/exam", "#go")
    check("Ввод: иероглиф" not in await pg.inner_text(".panel") and await pg.query_selector("[data-hzgo]") is not None, "экзамен: без «Ввод: иероглиф», есть подсказка")
    await pg.click("[data-o='n'][data-v='all']"); await pg.wait_for_timeout(200)
    await pg.click("#go"); await pg.wait_for_selector("#qp")
    qts = await run_collect(pg, 200)
    check(qts and "wdt" not in qts, f"экзамен: нет ввода иероглифа ({len(qts)} вопросов)")
    await go(pg, url, "#/study/zh/endless", "#go")
    b = await pg.query_selector("[data-m='wdt']")
    check(b is not None and await b.is_disabled(), "бесконечный: «ввод иероглифа» неактивен")
    await pg.click("[data-mg='write']"); await pg.wait_for_timeout(200)
    on = await pg.evaluate("[...document.querySelectorAll('[data-m].on')].map(b=>b.dataset.m)")
    check("wdt" not in on, f"бесконечный: «выбрать все» не включает ввод иероглифа {on}")
    # английский набор: «ввод слова» доступен всегда
    await go(pg, url, "#/study/en/write", "#go")
    b = await pg.query_selector("[data-o='dir'][data-v='wdt']")
    check(b is not None and not await b.is_disabled() and await pg.query_selector("#hzin") is None, "английский набор: ввод слова доступен, настройки ввода иероглифов нет")
    # включение настройкой
    await go(pg, url, "#/study/zh/write", "#go")
    await pg.click("#hzin [data-v='true']"); await pg.wait_for_timeout(200)
    b = await pg.query_selector("[data-o='dir'][data-v='wdt']")
    check(not await b.is_disabled() and await pg.query_selector("[data-hzgo]") is None, "включили - «перевод → иероглиф» доступен")
    await b.click(); await pg.wait_for_timeout(200); await pg.click("#go"); await pg.wait_for_selector("#qp")
    qts = await run_collect(pg)
    check(qts and set(qts) == {"wdt"}, f"включено: вопросы с вводом иероглифа {sorted(set(qts))}")
    check(not pg.errs, f"ввод иероглифов: нет ошибок {pg.errs[:2]}")
    await ctx.close()
    # существующий пользователь с выбранным «вводом иероглифа» - включается сам
    for key, val, what in [("kartochki_write_opts2", {"dir": "wdt", "tonesReq": True}, "«Ввод»"),
                           ("kartochki_endless_opts", {"ts": ["td", "wdt"]}, "бесконечный")]:
        ctx, pg = await page(browser, settings={"nOpts": "6"}, extra=f"localStorage.setItem('{key}',{json.dumps(json.dumps(val))});")
        await go(pg, url, "#/", ".setcard")
        s = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')||'{}')")
        check(s.get("hzInput") is True, f"ввод иероглифов: включён сам у пользователя, выбравшего его в «{what}»")
        await ctx.close()
    ctx, pg = await page(browser, settings={"nOpts": "6"}, extra="localStorage.setItem('kartochki_write_opts2',JSON.stringify({dir:'wtp'}));")
    await go(pg, url, "#/", ".setcard")
    s = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')||'{}')")
    check(s.get("hzInput") is False, "ввод иероглифов: у остальных существующих пользователей выключен")
    await ctx.close()


async def beta_toggle_tests(browser, url):
    ctx, pg = await page(browser)
    await go(pg, url, "#/", ".setcard")
    sw = await pg.query_selector(".betatog .sw")
    order = await pg.evaluate("(()=>{const b=document.querySelector('.betatog'),d=document.querySelector('.dailytile');return !!b&&!!d&&!!(b.compareDocumentPosition(d)&Node.DOCUMENT_POSITION_FOLLOWING)})()")
    check(sw is not None and order, "переключатель «Научный режим» наверху главной, над ежедневным тестом")
    bb = await sw.bounding_box()
    check(bb["width"] >= 32 and bb["height"] >= 32, f"переключатель: зона нажатия не меньше 32×32 ({bb['width']:.0f}×{bb['height']:.0f})")
    check(await pg.query_selector(".betatog .tipb[data-tip='beta']") is not None and "бета" in await pg.inner_text(".betatog"), "переключатель: подпись, метка «бета» и «?»")
    check(not await pg.evaluate(OVERFLOW), "390 px: главная с переключателем не вылезает за край")
    await sw.click(); await pg.wait_for_timeout(600)
    check(await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')).beta===true") and await pg.get_attribute(".betatog .sw", "aria-checked") == "true", "переключатель включает научный режим")
    await go(pg, url, "#/set/zh", ".mode")
    check(await pg.get_attribute(".betatog .sw", "aria-checked") == "true" and "Сегодня к повторению" in await pg.inner_text("main"), "страница набора: переключатель включён (общий параметр), видно расписание FSRS")
    pos = await pg.evaluate("(()=>{const b=document.querySelector('.betatog').getBoundingClientRect(),m=document.querySelector('.modes').getBoundingClientRect(),h=document.querySelector('h1').getBoundingClientRect();return [b.top>=h.bottom-1,b.bottom<=m.top+1,b.right<=innerWidth]})()")
    check(all(pos), f"страница набора: переключатель под заголовком, над тренажёрами, в пределах экрана {pos}")
    await pg.click(".betatog .betal"); await pg.wait_for_timeout(600)
    check("Сегодня к повторению" not in await pg.inner_text("main") and await pg.get_attribute(".betatog .sw", "aria-checked") == "false", "страница набора: выключение сразу видно на странице")
    check(not await pg.evaluate(OVERFLOW), "390 px: страница набора с переключателем не вылезает за край")
    await go(pg, url, "#/stats", ".tile")
    check(await pg.query_selector(".betatog, [data-o='beta']") is None, "в статистике переключателя нет")
    check(not pg.errs, f"переключатель: нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with server() as url:
            await hz_input_tests(browser, url)
            await beta_toggle_tests(browser, url)
        await browser.close()
    sys.exit(check.finish("ИТОГ (тренажёры и настройки)"))

if __name__ == "__main__":
    asyncio.run(main())
