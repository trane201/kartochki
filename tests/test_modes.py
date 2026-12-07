"""Настройки и поведение тренажёров (демо-режим, ширина iPhone 390 px): ввод иероглифов, переключатель научного режима,
научный режим во всех тренажёрах.

    python tests/test_modes.py
"""
import asyncio, json, sys, time
from playwright.async_api import async_playwright
from helpers import IPHONE, OVERFLOW, Checks, answer_q, demo_page, launch, put_set, server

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
    elif await pg.evaluate("location.hash") == h: await pg.reload()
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


NOW = int(time.time() * 1000)
DAY = 864e5
# прогресс китайского набора: z0, z1 - срок подошёл (z0 почти забыта), z2 - «трудная» (пиявка), z3 - срок через 2 дня, остальные - новые
PROG = {"zh": {"known": ["z0", "z1", "z2", "z3"], "srs": {}, "miss": {}, "missAt": {}, "starred": [], "fsrs": {
    "z0": {"due": NOW - 20 * DAY, "stab": 2, "diff": 5, "reps": 3, "lapses": 0, "state": 2, "last": NOW - 22 * DAY, "step": 0},
    "z1": {"due": NOW - DAY, "stab": 5, "diff": 5, "reps": 3, "lapses": 0, "state": 2, "last": NOW - 6 * DAY, "step": 0},
    "z2": {"due": NOW + 5 * DAY, "stab": 4, "diff": 8, "reps": 12, "lapses": 7, "state": 2, "last": NOW - DAY, "step": 0},
    "z3": {"due": NOW + 2 * DAY, "stab": 9, "diff": 4, "reps": 3, "lapses": 0, "state": 2, "last": NOW - 7 * DAY, "step": 0}}}}


async def beta_page(browser, on):
    extra = f"localStorage.setItem('kartochki_progress_v1',{json.dumps(json.dumps(PROG))});localStorage.setItem('kartochki_demo_prefs',JSON.stringify({{beta:{'true' if on else 'false'},welcomeSeen:true,seenVersion:'999'}}));"
    return await page(browser, settings={"beta": on, "hzInput": True}, extra=extra)


async def reset_prog(pg):
    """Возвращает исходный прогресс (тренажёры выше его меняют)."""
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(300)   # сначала уходим из занятия - оно дописывает прогресс
    await pg.evaluate(f"localStorage.setItem('kartochki_progress_v1',{json.dumps(json.dumps(PROG))})")
    await pg.reload(); await pg.wait_for_timeout(300)


async def quiz_run(pg, decide, limit=80):
    """Отвечает до итога; возвращает список (карточка, верно)."""
    out = []
    for _ in range(limit):
        r = await answer_q(pg, decide)
        if not r: break
        out.append(r)
    return out


async def beta_trainer_tests(browser, url):
    # выключен - всё как раньше: случайный порядок, без возвратов, «Знаю / Не знаю»
    ctx, pg = await beta_page(browser, False)
    await go(pg, url, "#/study/zh/test", "#go")
    await pg.click("[data-o='n'][data-v='all']"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    log = await quiz_run(pg, lambda c: False)
    check(len(log) == len(ZH) and await pg.query_selector("#lch") is None, f"обычный режим: тест без возвратов ошибок ({len(log)} вопросов на {len(ZH)} карточек)")
    await go(pg, url, "#/study/zh/cards", "#card")
    check(await pg.query_selector("#yes") is not None and await pg.query_selector("[data-cg]") is None, "обычный режим: «Карточки» - «Знаю / Не знаю»")
    check(not pg.errs, f"обычный режим: нет ошибок {pg.errs[:2]}")
    await ctx.close()

    ctx, pg = await beta_page(browser, True)
    # тест: порядок по приоритету, возврат ошибки через 3-5 вопросов, разбор после ошибки, «трудная карточка»
    await go(pg, url, "#/study/zh/test", "#go")
    await pg.click("[data-o='n'][data-v='all']"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    first = await pg.get_attribute("#qp", "data-c")
    seen = {}
    def wrong_once(c):
        seen[c] = seen.get(c, 0) + 1
        return not (c == "z0" and seen[c] == 1)
    log = []
    for k in range(40):
        if k == 0:
            r = await answer_q(pg, wrong_once, nxt=False)
            fb = await pg.inner_html("#fb")
            voice = await pg.evaluate("speechSynthesis.getVoices().some(v=>/^zh/i.test(v.lang))")
            check("水" in fb and "decomp" in fb and "Загрузка" not in fb and ("spk" in fb or not voice), f"научный режим: после ошибки - правильный ответ с разбором (и озвучкой, если есть голос)")
            await pg.click("#nx"); await pg.wait_for_timeout(40)
            log.append(r); continue
        if await pg.query_selector(".leech"): check(await pg.get_attribute("#qp", "data-c") == "z2", "научный режим: метка «трудная карточка» у пиявки")
        r = await answer_q(pg, wrong_once)
        if not r: break
        log.append(r)
    ids = [c for c, _ in log]
    check(first == "z0" and ids[:3] == ["z0", "z1", "z2"], f"научный режим: порядок - сначала просроченные (почти забытая первой), потом трудные {ids[:4]}")
    back = [k for k, c in enumerate(ids) if c == "z0"]
    check(len(back) == 2 and 4 <= back[1] <= 6, f"научный режим: ошибка вернулась через 3-5 вопросов (позиции {back})")
    check(len(log) == len(ZH) + 1, f"научный режим: {len(ZH)} вопросов + 1 возврат ({len(log)})")
    res = await pg.inner_text("main")
    check("Правильно 7 из 8" in res and await pg.query_selector("#lch") is not None, "научный режим: итог по первым ответам и «Разобрать трудные»")
    await pg.click("#lch"); await pg.wait_for_timeout(300)
    check("Трудные карточки" in await pg.inner_text("main") and "大" not in await pg.inner_text(".panel"), "«Разобрать трудные»: показывает трудную карточку")
    # возвраты - не больше 3
    await reset_prog(pg)
    await go(pg, url, "#/study/zh/test", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    log = await quiz_run(pg, lambda c: c != "z1")
    check(sum(1 for c, _ in log if c == "z1") == 4, f"научный режим: ошибка возвращается не больше 3 раз ({sum(1 for c, _ in log if c == 'z1')} вопроса по карточке)")
    # «Карточки»: 4 оценки, порядок по приоритету
    await reset_prog(pg)
    await go(pg, url, "#/study/zh/cards", "#card")
    btns = await pg.evaluate("[...document.querySelectorAll('[data-cg]')].map(b=>b.innerText)")
    check(btns == ["Не вспомнил", "Трудно", "Вспомнил", "Легко"], f"«Карточки»: 4 оценки {btns}")
    check("水" in await pg.inner_text("#card .front"), "«Карточки»: первой - карточка с самым ранним сроком")
    bb = await pg.evaluate("[...document.querySelectorAll('[data-cg]')].map(b=>{const r=b.getBoundingClientRect();return [r.width,r.height,r.right]})")
    check(all(w >= 32 and h >= 32 and r <= 390 for w, h, r in bb) and not await pg.evaluate(OVERFLOW), "«Карточки»: кнопки оценок на 390 px помещаются")
    for k in range(len(ZH)):
        await pg.click(f"[data-cg='{1 if k == 0 else 3}']"); await pg.wait_for_timeout(30)
    end = await pg.inner_text("main")
    check("Не вспомнил: 1" in end and await pg.query_selector("#lch") is not None, "«Карточки»: итог круга и «Разобрать трудные»")
    prog = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_progress_v1')).zh.fsrs")
    check(prog["z0"]["due"] < NOW + DAY and prog["z1"]["due"] > NOW + DAY, "«Карточки»: «Не вспомнил» - скоро снова, «Вспомнил» - на будущие дни")
    # экзамен: без возвратов и подсказок
    await go(pg, url, "#/study/zh/exam", "#go")
    await pg.click("[data-o='n'][data-v='10']"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    log = await quiz_run(pg, lambda c: False)
    check(len(log) == 10 and await pg.query_selector(".fb") is None, f"экзамен в научном режиме: без возвратов ({len(log)} вопросов из 10)")
    # бесконечный: приоритет и возврат
    await reset_prog(pg)
    await go(pg, url, "#/study/zh/endless", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    first = await pg.get_attribute("#qp", "data-c")
    seen.clear()
    log = []
    for _ in range(12): log.append(await answer_q(pg, lambda c: not (c == first and seen.setdefault(c, 0) == 0)))
    ids = [c for c, _ in log]
    back = [k for k, c in enumerate(ids) if c == first]
    check(first in ("z0", "z1", "z3", "z4", "z5", "z6", "z7") and len(back) >= 2 and 4 <= back[1] <= 6, f"бесконечный в научном режиме: ошибка вернулась через 3-5 вопросов {ids}")
    await pg.click("#stop"); await pg.wait_for_timeout(200)
    check(not pg.errs, f"научный режим в тренажёрах: нет ошибок {pg.errs[:2]}")
    await ctx.close()


BIG = [{"id": f"b{i}", "t": f"word{i}", "d": f"слово {i}"} for i in range(60)]


async def endless_variety(browser, url, on):
    """60 карточек, 60 вопросов бесконечного режима: не меньше 40 разных; одна карточка - не чаще раза в 8 вопросов (кроме возвратов)."""
    tag = "научный" if on else "обычный"
    fs = {}
    for i in range(60):   # 15 просроченных, 10 «трудных», остальные новые
        if i < 15: fs[f"b{i}"] = {"due": NOW - 2 * DAY, "stab": 3, "diff": 5, "reps": 3, "lapses": 1, "state": 2, "last": NOW - 5 * DAY, "step": 0}
        elif i < 25: fs[f"b{i}"] = {"due": NOW + 3 * DAY, "stab": 4, "diff": 9, "reps": 9, "lapses": 7, "state": 2, "last": NOW - DAY, "step": 0}
    prog = {"big": {"known": [], "srs": {}, "miss": {}, "missAt": {}, "starred": [], "fsrs": fs}}
    extra = put_set("big", BIG, "Большой", lang="en") + ";" + f"localStorage.setItem('kartochki_progress_v1',{json.dumps(json.dumps(prog))});" \
        + f"localStorage.setItem('kartochki_endless_opts',JSON.stringify({{ts:['td','dt']}}));localStorage.setItem('kartochki_demo_prefs',JSON.stringify({{beta:{'true' if on else 'false'},welcomeSeen:true,seenVersion:'999'}}));"
    ctx, pg = await page(browser, settings={"beta": on}, extra=extra)
    await go(pg, url, "#/study/big/endless", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    rows = []
    for k in range(60):
        ret = await pg.evaluate("document.querySelector('#qp').__q.retN||0")
        r = await answer_q(pg, lambda c: k % 7 != 3)   # каждая седьмая - ошибка
        rows.append((r[0], ret))
    ids = [c for c, _ in rows]
    bad = []
    for k, (c, ret) in enumerate(rows):
        prev = [j for j in range(k) if ids[j] == c]
        if prev and not ret and k - prev[-1] < 8: bad.append((c, prev[-1], k))
    check(len(set(ids)) >= 40, f"бесконечный ({tag} режим): за 60 вопросов {len(set(ids))} разных карточек из 60")
    check(not bad, f"бесконечный ({tag} режим): карточка не чаще раза в 8 вопросов, кроме возвратов {bad[:3]}")
    if on:
        weak = sum(1 for c in ids[:20] if int(c[1:]) < 15)
        check(weak >= 5, f"бесконечный (научный режим): в начале много карточек к повторению ({weak} из 20)")
    check(not pg.errs, f"бесконечный ({tag}): нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with server() as url:
            await hz_input_tests(browser, url)
            await beta_toggle_tests(browser, url)
            await beta_trainer_tests(browser, url)
            for on in (True, False): await endless_variety(browser, url, on)
        await browser.close()
    sys.exit(check.finish("ИТОГ (тренажёры и настройки)"))

if __name__ == "__main__":
    asyncio.run(main())
