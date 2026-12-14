"""Настройки и поведение тренажёров (демо-режим, ширина iPhone 390 px): ввод иероглифов, переключатель научного режима,
научный режим во всех тренажёрах.

    python tests/test_modes.py
"""
import asyncio, json, random, sys, time
from playwright.async_api import async_playwright
from helpers import IPHONE, OVERFLOW, Checks, answer_all, answer_q, demo_page, launch, put_set, server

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


NUMKEY = {"零": "0", "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "七": "7", "八": "8", "九": "9", "十": "t", "百": "b"}


async def num_page(browser, opts=None):
    extra = f"localStorage.setItem('kartochki_numbers_opts',{json.dumps(json.dumps(opts))});" if opts else ""
    return await page(browser, extra=extra)


async def numbers_settings_tests(browser, url):
    ctx, pg = await num_page(browser, {"lv": ["1", "2", "3", "4"]})
    await go(pg, url, "#/numbers", "#nummodes")
    t = await pg.inner_text("main")
    check("Уровни" in t and "Количество заданий" not in t and "какие режимы" not in t.lower() and "Направление" not in t, "«Числа»: на странице только описание, уровни и плитки режимов")
    check(not await pg.evaluate(OVERFLOW), "390 px: страница «Числа» не вылезает за край")
    want = {"build": (["Количество заданий", "Перемешивать кнопки", "Озвучивать ответ", "Пиньинь на кнопках", "Пропись", "Звуки"], ["Направление", "Как подавать"]),
            "read": (["Количество заданий", "Как подавать число", "Пропись", "Звуки"], ["Направление", "Перемешивать", "Пиньинь"]),
            "choice": (["Количество заданий", "Направление", "Пиньинь в вариантах", "Пропись", "Звуки"], ["Как подавать", "Перемешивать"]),
            "endless": (["Режимы", "Сборка", "Обратный", "Выбор из вариантов", "Как подавать число", "Направление", "Общие"], ["Количество заданий"])}
    for m, (yes, no) in want.items():
        await go(pg, url, f"#/numbers/{m}", "#go")
        t = await pg.inner_text("main")
        miss = [x for x in yes if x.lower() not in t.lower()] + [x for x in no if x.lower() in t.lower()]
        check(not miss, f"«Числа» {m}: свой экран настроек с «Начать» - только нужные настройки {miss}")
        check(await pg.evaluate("document.querySelectorAll('#nform .sgroup').length") >= 3 and await pg.query_selector("#nform .tipb") is not None, f"«Числа» {m}: группы с разделителями и «?»")
        check(not await pg.evaluate(OVERFLOW), f"390 px: настройки «Числа» {m} не вылезают за край")
    # общие значения: направление в «Выборе» - то же в «Бесконечном»
    await go(pg, url, "#/numbers/choice", "#go")
    await pg.click("[data-o='dir'][data-v='zc']"); await pg.wait_for_timeout(150)
    await go(pg, url, "#/numbers/endless", "#go")
    check(await pg.get_attribute("#nform [data-o='dir'][data-v='zc']", "class") == "on", "«Числа»: настройка из «Выбора» видна в «Бесконечном» (значения общие)")
    # шестерёнка во время занятия: те же настройки без количества, действуют со следующего задания
    await go(pg, url, "#/numbers/choice", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    check(await pg.query_selector("#qp .numbig") is None, "«Выбор»: китайский → число")
    await pg.click("#gear"); await pg.wait_for_selector("#sheet [data-o='dir']")
    t = await pg.inner_text("#sheet")
    check("Направление" in t and "Количество заданий" not in t, "шестерёнка в «Числах»: настройки режима без количества заданий")
    await pg.click("#sheet [data-o='dir'][data-v='cz']"); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
    await pg.click(".opt >> nth=0"); await pg.click("#nx"); await pg.wait_for_timeout(200)
    check(await pg.query_selector("#qp .numbig") is not None, "шестерёнка: изменение действует со следующего задания")
    await go(pg, url, "#/numbers/endless", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    await pg.click("#gear"); await pg.wait_for_selector("#sheet [data-nm='modes']")
    check("Количество заданий" not in await pg.inner_text("#sheet") and not await pg.evaluate(OVERFLOW), "шестерёнка бесконечного: какие режимы, без количества; 390 px")
    check(not pg.errs, f"«Числа»: нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def build_run(pg, n_q, keyboard=False, pause=0):
    """Отвечает верно на n_q заданий сборки; возвращает порядок кнопок в каждом задании."""
    orders = []
    for _ in range(n_q):
        await pg.wait_for_selector("[data-nk]")
        orders.append(await pg.evaluate("[...document.querySelectorAll('[data-nk]')].map(b=>b.dataset.nk).join('')"))
        n = int(await pg.inner_text(".numbig"))
        zh = await pg.evaluate(f"kartochkiNumbers.hanzi({n})")
        for ch in zh:
            if keyboard: await pg.keyboard.press(NUMKEY[ch])
            else: await pg.click(f"[data-nk='{ch}']")
        await pg.click("#chk"); await pg.wait_for_timeout(120 + pause)
        if "right" not in await pg.get_attribute("#qp", "class"): orders.append("WRONG " + zh)
        await pg.click("#nx"); await pg.wait_for_timeout(80)
    return orders


async def numbers_build_tests(browser, url):
    base = {"lv": ["4"], "n": "10"}
    # по умолчанию: порядок кнопок постоянный, озвучка ответа - по кнопке
    ctx, pg = await num_page(browser, base)
    await go(pg, url, "#/numbers/build", "#go"); await pg.click("#go")
    orders = await build_run(pg, 3)
    check(len(set(orders)) == 1 and not any(o.startswith("WRONG") for o in orders), f"сборка: по умолчанию кнопки не перемешиваются {set(orders)}")
    await pg.wait_for_selector("[data-nk]"); await pg.click("[data-nk='百']"); await pg.click("#chk"); await pg.wait_for_timeout(200)
    said = await pg.evaluate("window.__said.length")
    check(await pg.query_selector("#fb .spk") is not None, "сборка: после ответа - кнопка озвучки правильного числа")
    check(said == 0, f"сборка: без автоозвучки ответ сам не озвучивается ({said})")
    await pg.click("#fb .spk"); await pg.wait_for_timeout(1200)   # озвучка начинается после звука ответа
    s = await pg.evaluate("window.__said.map(x=>x.text)")
    check(len(s) == 1 and s[0] != "百", f"кнопка озвучки читает правильное число {s}")
    await ctx.close()
    # перемешивание и автоозвучка
    ctx, pg = await num_page(browser, {**base, "shuffleKeys": True, "buildSay": True})
    await go(pg, url, "#/numbers/build", "#go")
    check(await pg.get_attribute("#nform [data-o='shuffleKeys'][data-v='true']", "class") == "on", "сборка: настройка «Перемешивать кнопки» на экране «Начать»")
    await pg.click("#go")
    orders = await build_run(pg, 4, keyboard=True, pause=900)   # озвучка начинается после звука ответа
    check(len(set(o for o in orders if not o.startswith("WRONG"))) >= 3, f"сборка: при перемешивании порядок кнопок меняется между заданиями ({len(set(orders))})")
    check(not any(o.startswith("WRONG") for o in orders), f"сборка: ввод с клавиатуры собирает правильное число при перемешанных кнопках {[o for o in orders if o.startswith('WRONG')]}")
    n_said = await pg.evaluate("window.__said.length")
    check(n_said >= 4, f"сборка: «Озвучивать ответ автоматически» - ответ озвучивается после проверки ({n_said})")
    check(not await pg.evaluate(OVERFLOW), "390 px: сборка с перемешанными кнопками")
    await ctx.close()
    # бесконечный: сборка там тоже с перемешиванием и кнопкой озвучки
    ctx, pg = await num_page(browser, {**base, "shuffleKeys": True, "modes": ["build"]})
    await go(pg, url, "#/numbers/endless", "#go")
    check(await pg.query_selector("#nform [data-o='shuffleKeys']") is not None, "бесконечный «Чисел»: настройки сборки в группе «Сборка»")
    await pg.click("#go")
    orders = await build_run(pg, 4)
    check(len(set(orders)) >= 3 and await pg.query_selector("[data-nk]") is not None, "бесконечный «Чисел»: сборка с перемешанными кнопками")
    await pg.click("[data-nk='百']"); await pg.click("#chk"); await pg.wait_for_timeout(150)
    check(await pg.query_selector("#fb .spk") is not None, "бесконечный «Чисел»: кнопка озвучки после сборки")
    check(not pg.errs, f"сборка: нет ошибок {pg.errs[:2]}")
    await ctx.close()
    # шестерёнка во время занятия: включить перемешивание - со следующего задания порядок меняется; выключить - снова исходный
    plain = "".join(["一", "二", "三", "四", "五", "六", "七", "八", "九", "零", "十", "百"])
    for mode, opts in (("build", {}), ("endless", {"modes": ["build", "read", "choice"]})):
        ctx, pg = await num_page(browser, {**base, "n": "30", **opts})
        await go(pg, url, f"#/numbers/{mode}", "#go"); await pg.click("#go")
        async def gear(v):
            await pg.click("#gear"); await pg.wait_for_selector("[data-o='shuffleKeys']")
            await pg.click(f"[data-o='shuffleKeys'][data-v='{v}']"); await pg.wait_for_timeout(150)
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
        async def builds(k):
            """Порядок кнопок в следующих k заданиях сборки (остальные виды заданий бесконечного пропускаются)."""
            got = []
            for _ in range(120):
                if len(got) >= k: break
                await pg.click("#idk, .opt >> nth=0"); await pg.wait_for_timeout(60); await pg.click("#nx"); await pg.wait_for_timeout(80)
                if await pg.query_selector("[data-nk]"):
                    got.append(await pg.evaluate("[...document.querySelectorAll('[data-nk]')].map(b=>b.dataset.nk).join('')"))
            return got
        await pg.wait_for_selector("#qp")
        await gear("true")
        on = await builds(4)
        check(len(on) == 4 and len(set(on)) >= 3 and plain not in on[1:], f"{mode}: включили «Перемешивать кнопки» в шестерёнке - со следующего задания порядок меняется {on}")
        await gear("false")
        off = await builds(3)
        check(len(off) == 3 and set(off) == {plain}, f"{mode}: выключили в шестерёнке - порядок снова исходный {off}")
        if mode == "endless":   # все ответы неверные: возвраты не больше 3 раз, новые задания продолжают приходить
            rets = []
            for _ in range(30):
                rets.append(await pg.evaluate("document.querySelector('#qp').__q.retN||0"))
                await pg.click("#idk, .opt >> nth=0"); await pg.wait_for_timeout(60); await pg.click("#nx"); await pg.wait_for_timeout(80)
            check(max(rets) <= 3 and rets.count(0) >= 5 and rets[-15:].count(0) >= 1, f"бесконечный «Чисел»: ошибка возвращается не больше 3 раз, новые задания приходят {rets}")
        await pg.reload(); await pg.wait_for_selector("#go")
        check(await pg.get_attribute("#nform [data-o='shuffleKeys'][data-v='false']", "class") == "on", f"{mode}: после перезагрузки настройка сохранена")
        check(not pg.errs, f"{mode}: шестерёнка - нет ошибок {pg.errs[:2]}")
        await ctx.close()


# ---------- Научный режим и «искусственные» колоды: «Числа» (noBeta) и «Предложения» ----------
async def at_result(pg):
    return await pg.evaluate("!!document.querySelector('#ag,.score')||/Круг пройден/.test(document.body.innerText)")


async def beta_artificial_tests(browser, url):
    print("\n--- научный режим: «Числа» и «Предложения» ---")
    from test_phrases import CARDS as PH_CARDS, answer as ph_answer, qinfo as ph_qinfo
    ctx, pg = await page(browser, {"beta": True}, put_set("ph", PH_CARDS, "Слова урока", lang="zh") + ";")
    await go(pg, url, "#/", ".setcard")
    # защита beta.js и deck.js: колода без fsrsState/setFsrs - расписания нет, ошибок нет
    r = await pg.evaluate("""(async()=>{ const b=await import('./js/beta.js'), d=await import('./js/deck.js'); const cs=[{id:'a'},{id:'b'}], k={cards:cs,srs:()=>null};
      try{ return {prio:b.fsPrio(k,cs[0]), order:b.fsOrder({},cs,true).length, fam:b.familiar({},cs[0]), leech:b.isLeech({},cs[0]), due:d.isDue({},cs[0]),
        info:d.dueInfo(k), next:d.nextDueDay(k), on:b.beta({}), off:b.beta({noBeta:true})}; }catch(e){ return {err:String(e)}; } })()""")
    if "err" in r: check(False, f"научный режим: колода без fsrsState - ошибка {r['err']}"); r = {"prio": [3, 0], "order": 2, "fam": 0, "leech": 0, "due": 0, "info": {"fresh": 2}, "next": None, "on": 1, "off": 0}
    check(r["prio"] == [3, 0] and r["order"] == 2 and not r["fam"] and not r["leech"] and not r["due"] and r["info"]["fresh"] == 2 and r["next"] is None,
          f"научный режим: колода без fsrsState - карточки новые, без ошибок {r}")
    check(r["on"] and not r["off"], "научный режим: колода с noBeta в нём не участвует")
    # «Числа»: все режимы до итога
    await go(pg, url, "#/numbers/cards"); await pg.wait_for_timeout(500)
    check(await pg.query_selector("#card") is not None, f"«Числа» → «Карточки 0-10» открываются в научном режиме {pg.errs[:1]}")
    check(await pg.query_selector("[data-cg]") is None and await pg.query_selector("#yes") is not None,
          "«Числа» → «Карточки 0-10» в научном режиме: обычные «Знаю / Не знаю», без 4 оценок")
    for _ in range(30):
        if not await pg.query_selector("#yes"): break
        await pg.click("#yes"); await pg.wait_for_timeout(60)
    check(await at_result(pg), "«Числа» → «Карточки 0-10»: пройдены до итога")
    for mode in ("build", "read", "choice"):
        await go(pg, url, f"#/numbers/{mode}", "#go"); await pg.click("#go"); await pg.wait_for_timeout(200)
        await answer_all(pg)
        check(await at_result(pg), f"«Числа» → {mode} в научном режиме: пройден до итога")
    await go(pg, url, "#/numbers/endless", "#go"); await pg.click("#go"); await pg.wait_for_timeout(200)
    for _ in range(12):
        if await pg.query_selector(".nbuild"):   # сборка числа: одна кнопка и «Проверить» (ошибка - возвращается)
            await pg.click("#af .keypad button >> nth=0"); await pg.click("#chk"); await pg.wait_for_timeout(40); await pg.click("#nx"); await pg.wait_for_timeout(40)
        elif not await answer_q(pg, lambda c: random.random() < 0.7): break
    await pg.click("#stop"); await pg.wait_for_timeout(300)
    check(await at_result(pg), "«Числа» → «Бесконечный» в научном режиме: «Стоп» и итог")
    # «Предложения»: каждый вид задания до итога (ошибки возвращаются - научный режим)
    for t in ("build", "tr", "listen", "reply"):
        await pg.evaluate(f"localStorage.setItem('kartochki_phrases_opts',JSON.stringify({{types:['{t}'],n:'5',known:'sets'}}))")
        await go(pg, url, "#/phrases/go"); await pg.wait_for_timeout(900)
        seen, n = set(), 0
        for n in range(40):
            i = await ph_qinfo(pg)
            if not i: break
            seen.add(i["t"]); await ph_answer(pg, n % 3 != 0)
        check(await at_result(pg) and seen, f"«Предложения» → {t} в научном режиме: пройдено до итога ({n} заданий, {seen})")
    # «Разобрать трудные» на картах «Предложений»: все предложения - «пиявки»
    from test_phrases import BANK as PH_BANK
    fs = {x["id"]: {"due": 0, "stab": 1, "diff": 8, "reps": 10, "lapses": 7, "state": 2, "last": 0, "step": 0} for x in PH_BANK["items"]}
    await pg.evaluate(f"localStorage.setItem('kartochki_progress_v1',{json.dumps(json.dumps({'_phrases': {'known': [], 'srs': {}, 'fsrs': fs, 'miss': {}, 'starred': []}}))})")
    await pg.evaluate("localStorage.setItem('kartochki_phrases_opts',JSON.stringify({types:['tr'],n:'5'}))")
    await pg.reload(); await pg.wait_for_timeout(800)
    await go(pg, url, "#/phrases/go"); await pg.wait_for_timeout(900)
    for _ in range(20):
        if not await ph_qinfo(pg): break
        await ph_answer(pg, True)
    lch = await pg.query_selector("#lch")
    check(lch is not None, "«Предложения»: в итоге «Разобрать трудные»")
    if lch:
        await lch.click(); await pg.wait_for_timeout(400); await pg.click("#rc"); await pg.wait_for_timeout(300)
        for _ in range(12):
            if await pg.query_selector("#rshow"): await pg.click("#rshow"); await pg.click("[data-rg='2']"); await pg.wait_for_timeout(40)
            if await pg.query_selector("#nx"): await pg.click("#nx"); await pg.wait_for_timeout(40)
        check(await at_result(pg), "«Разобрать трудные» в «Предложениях»: «вспомни сам» до итога")
    check(not pg.errs, f"научный режим в «Числах» и «Предложениях»: без ошибок в консоли {pg.errs[:3]}")
    await ctx.close()


# ---------- Вёрстка занятия: шапка в одну строку, иероглиф и пиньинь в вариантах ----------
LAYOUT_WORDS = [("日语", "Rìyǔ", "японский язык"), ("书", "shū", "книга"), ("课本", "kèběn", "учебник"), ("就是", "jiùshì", "именно, как раз"),
                ("留学生", "liúxuéshēng", "иностранный студент"), ("谢谢", "xièxie", "спасибо"), ("学习", "xuéxí", "учить"), ("我们", "wǒmen", "мы")]
LONG_TITLE = ("Китайский язык - урок 4: знакомство, страны и национальности, профессии, семья и возраст; "
              "дополнительные слова из рабочей тетради и аудиозаписей к уроку, повторение лексики уроков 1-3 и упражнения")[:200]
TOP_JS = """(()=>{ const t=document.querySelector('.study-top'); if(!t) return null; const a=t.querySelector('.stl'), r=e=>e.getBoundingClientRect();
  const g=t.lastElementChild, kids=[...g.children].filter(e=>e.offsetParent), stop=t.querySelector('#stop'), cnt=t.querySelector('#qcnt')||g.querySelector('.muted');
  const mid=e=>(r(e).top+r(e).bottom)/2, last=kids[kids.length-1];
  return {h:r(t).height, linkH:a&&r(a).height, title:a&&a.title, cnt:cnt&&cnt.textContent, stop:!!stop,
    same:!!cnt&&kids.every(e=>Math.abs(mid(e)-mid(cnt))<6), inside:!!last&&r(last).right<=innerWidth+1}; })()"""
OPTS_JS = """(()=>{ const lines=e=>{ const g=document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size; };
  return [...document.querySelectorAll('.opts .opt')].map(o=>{ const z=o.querySelector('.ohz'), y=o.querySelector('.opy');
    return {h:Math.round(o.getBoundingClientRect().height), z:!!z, py:y?y.textContent:'', pyLines:y?lines(y):0, pyCut:y?y.scrollWidth>y.clientWidth+1:false,
      below:!!z&&!!y&&y.getBoundingClientRect().top>=z.getBoundingClientRect().bottom-1}; }); })()"""


async def layout_tests(browser, url):
    print("\n--- вёрстка шапки и вариантов ---")
    cards = [{"id": f"l{i}", "t": t, "p": p, "d": d} for i, (t, p, d) in enumerate(LAYOUT_WORDS)]
    for w, h, mob in ((390, 844, True), (320, 640, True), (1280, 860, False)):
        ctx, pg = await demo_page(browser, {"width": w, "height": h}, mob)
        await ctx.add_init_script("localStorage.setItem('kartochki_endless_opts',JSON.stringify({ts:['dt']}));"
                                  "localStorage.setItem('kartochki_settings',JSON.stringify({showPron:true,sayAsk:false,nOpts:6}));")
        await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
        await pg.evaluate(put_set("lt", cards, LONG_TITLE, lang="zh"))
        for route in ("endless", "test", "cards", "review"):
            await go(pg, url, f"#/study/lt/{route}")
            if await pg.query_selector("#go"): await pg.click("#go"); await pg.wait_for_timeout(300)
            await pg.wait_for_selector(".study-top"); await pg.wait_for_timeout(300)
            top = await pg.evaluate(TOP_JS)
            check(top and top["same"] and top["inside"], f"{w}px {route}: {'«Стоп», ' if top and top['stop'] else ''}☆, счётчик и ⚙ на одной строке при длинном названии ({top})")
            if route == "endless": check(top["stop"], f"{w}px: в бесконечном режиме есть «Стоп»")
            check(top and top["h"] <= 44 and top["linkH"] <= 26, f"{w}px {route}: шапка в одну строку, название не переносится")
            check(top and top["title"] == LONG_TITLE, f"{w}px {route}: полное название - в подсказке ссылки")
            check(not await pg.evaluate(OVERFLOW), f"{w}px {route}: ничего не выходит за край")
            if route == "endless":
                check(("✓" in top["cnt"]) == (w == 320), f"{w}px: счётчик {'сокращён' if w == 320 else 'полный'} ({top['cnt']})")
                for _ in range(3):
                    o = await pg.evaluate(OPTS_JS)
                    check(len(o) == 6 and all(x["z"] and x["py"] and x["below"] for x in o), f"{w}px: в каждом варианте иероглиф, под ним пиньинь")
                    check(all(x["pyLines"] == 1 and not x["pyCut"] for x in o), f"{w}px: пиньинь в варианте не переносится и не обрезается ({[x['py'] for x in o]})")
                    check(len({x["h"] for x in o}) == 1, f"{w}px: варианты одной высоты ({[x['h'] for x in o]})")
                    await answer_q(pg, lambda c: True)
        check(not pg.errs, f"{w}px: без ошибок в консоли {pg.errs}")
        await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with server() as url:
            await hz_input_tests(browser, url)
            await beta_toggle_tests(browser, url)
            await beta_trainer_tests(browser, url)
            for on in (True, False): await endless_variety(browser, url, on)
            await numbers_settings_tests(browser, url)
            await numbers_build_tests(browser, url)
            await layout_tests(browser, url)
            await beta_artificial_tests(browser, url)
        await browser.close()
    sys.exit(check.finish("ИТОГ (тренажёры и настройки)"))

if __name__ == "__main__":
    asyncio.run(main())
