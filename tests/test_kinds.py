"""Типы наборов (поле lang): китайский, английский, другой язык, «не язык».

Создание набора каждого типа с автоподсказкой, подписи полей, китайские функции только в китайских наборах,
озвучка нужным языком, нестрогая проверка английского ввода, смешанное занятие (варианты не смешиваются),
старые наборы без типа работают как раньше. На ширине компьютера и iPhone (390 px). Запуск: python tests/test_kinds.py
"""
import asyncio, json, re, sys
from playwright.async_api import async_playwright
from helpers import (DESKTOP, IPHONE, OVERFLOW, SETS_KEY, Checks, demo_page, goto, launch, put_set, server)

check = Checks()
HAN = re.compile(r"[㐀-鿿]")

ZH = "人 - rén - человек\n大 - dà - большой\n中国 - zhōngguó - Китай\n水 - shuǐ - вода\n火 - huǒ - огонь"
EN = "apple - яблоко\nhouse - дом\nto run - бегать\nwater - вода\nfire - огонь"
DE = "der Hund - собака\ndas Haus - дом\nlaufen - бегать\ndie Katze - кошка\nund - и"
NONE = "Периметр - сумма длин всех сторон\nФотосинтез - образование веществ на свету\n1812 - Бородинское сражение\nПлощадь - мера поверхности"


async def stored(pg, sid):
    return await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))[{json.dumps(sid)}]")


async def create(pg, url, name, title, text, want_kind, want_lang, accept=True, choose=None):
    """Новый набор: вставка списка → подсказка типа → принять (или отклонить и выбрать самому) → сохранить."""
    await goto(pg, url, "#/new")
    await pg.fill("#ti", title)
    if text.count(" - ") > text.count("\n") * 1.5: await pg.click("#cols button[data-c='3']")   # три столбца
    await pg.fill("#tx", text); await pg.wait_for_timeout(200)
    sug = await pg.inner_text("#sug")
    check(want_kind in sug, f"[{name}] {title}: подсказка типа «{want_kind}» ({sug.strip()[:60]})")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] {title}: редактор с подсказкой не шире экрана")
    if accept:
        await pg.click("#sugy"); await pg.wait_for_timeout(150)
        check(not await pg.inner_text("#sug"), f"[{name}] {title}: после «Выбрать» подсказка скрыта")
    else:
        await pg.click("#sugn"); await pg.wait_for_timeout(150)
        check(not await pg.inner_text("#sug"), f"[{name}] {title}: подсказку можно отклонить")
        await pg.click(f"#kd [data-v='{choose}']"); await pg.wait_for_timeout(150)
    await pg.click("#sv"); await pg.wait_for_timeout(500)
    sid = (await pg.evaluate("location.hash")).split("/")[2]
    s = await stored(pg, sid)
    check(s["lang"] == want_lang, f"[{name}] {title}: сохранён тип lang={s['lang']} (нужно {want_lang})")
    return sid


async def text_of(pg, sel):
    el = await pg.query_selector(sel)
    return (await el.inner_text()) if el else ""


async def run(browser, url, name, viewport, mobile):
    ctx, pg = await demo_page(browser, viewport, mobile)
    await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
    await pg.evaluate("sessionStorage.setItem('__voiceLangs', JSON.stringify(['zh-CN','en-US','en-GB','ru-RU']))")
    await pg.reload(); await pg.wait_for_timeout(600)

    # ---------- главная без китайских наборов: нейтральные тексты, без «Чисел по-китайски» ----------
    sid_en = await create(pg, url, name, "Английский", EN, "Английский", "en")
    sid_dec = await create(pg, url, name, "Отклонено", EN, "Английский", "none", accept=False, choose="none")
    await goto(pg, url, "#/", 500)
    home = await pg.inner_text("#app")
    check("Числа по-китайски" not in home, f"[{name}] главная: без китайских наборов нет «Чисел по-китайски»")
    check(not HAN.search(home) and "иероглиф" not in home.lower() and "пиньин" not in home.lower(),
          f"[{name}] главная: нет китайских подсказок, пока нет китайских наборов")
    check("Английский" in home, f"[{name}] главная: метка типа на плитке набора")
    await pg.click("#selmode"); await pg.wait_for_timeout(200)
    modes = await pg.evaluate("[...document.querySelectorAll('#gm option')].map(o=>o.value)")
    check("tones" not in modes, f"[{name}] главная: в выборе режимов нет «Тонов» без китайских наборов")
    await pg.click("#selmode"); await pg.wait_for_timeout(200)

    # ---------- создание наборов остальных типов ----------
    sid_zh = await create(pg, url, name, "Китайский", ZH, "Китайский", "zh")
    sid_de = await create(pg, url, name, "Немецкий", DE, "Немецкий", "de")
    sid_none = await create(pg, url, name, "Понятия", NONE, "Не язык", "none")
    await goto(pg, url, "#/", 500)
    check("Числа по-китайски" in await pg.inner_text("#app"), f"[{name}] главная: с китайским набором есть «Числа по-китайски»")

    # ---------- подписи в редакторе по типу ----------
    await goto(pg, url, f"#/edit/{sid_en}")
    cols = await pg.evaluate("[...document.querySelectorAll('#cols button')].filter(b=>!b.hidden).map(b=>b.textContent)")
    check(cols == ["слово - перевод", "слово - транскрипция - перевод"], f"[{name}] редактор: формат английского ({cols})")
    check(await pg.evaluate("!!document.querySelector('#kd [data-v=en].on')"), f"[{name}] редактор: тип можно изменить, выбран «Английский»")
    await goto(pg, url, f"#/edit/{sid_none}")
    cols = await pg.evaluate("[...document.querySelectorAll('#cols button')].filter(b=>!b.hidden).map(b=>b.textContent)")
    check(cols == ["термин - определение"], f"[{name}] редактор: «Не язык» - только термин и определение ({cols})")
    check(not await pg.query_selector("#vo"), f"[{name}] редактор: у «Не языка» нет флажка озвучки")
    await goto(pg, url, f"#/edit/{sid_zh}")
    cols = await pg.evaluate("[...document.querySelectorAll('#cols button')].map(b=>b.textContent)")
    check(cols == ["иероглиф - перевод", "иероглиф - пиньинь - перевод"], f"[{name}] редактор: китайский - как раньше ({cols})")
    # другой язык: выбор из списка
    await goto(pg, url, f"#/edit/{sid_de}")
    check(await pg.evaluate("document.querySelector('#ol')&&document.querySelector('#ol').value") == "de",
          f"[{name}] редактор: «Другой язык» - выбран язык из списка")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] редактор: не шире экрана")

    # ---------- страница набора: подписи и китайские функции ----------
    await goto(pg, url, f"#/set/{sid_zh}", 700)
    t = await pg.inner_text("#app")
    check("Китайский" in t and "Тоны" in t and await pg.query_selector("#dcp") and await pg.query_selector("#hwc"),
          f"[{name}] китайский набор: метка, «Тоны», разбор и пропись")
    check(await pg.evaluate("document.querySelectorAll('#ctab .hw').length") > 0, f"[{name}] китайский набор: пропись иероглифов")
    check(await pg.evaluate("document.querySelectorAll('#ctab .pron span[class^=t]').length") > 0, f"[{name}] китайский набор: тоны раскрашены")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] китайский набор: не шире экрана")

    await goto(pg, url, f"#/set/{sid_en}", 700)
    t = await pg.inner_text("#app")
    check("Английский" in t and "Тоны" not in t and not await pg.query_selector("#dcp") and not await pg.query_selector("#hwc"),
          f"[{name}] английский набор: без «Тонов», разбора и прописи")
    check("Аудирование" in t, f"[{name}] английский набор: есть аудирование")
    check(await pg.evaluate("document.querySelectorAll('#ctab .hw').length") == 0, f"[{name}] английский набор: без прописи")
    await pg.click("#addc"); await pg.wait_for_timeout(150)
    ph = await pg.evaluate("[...document.querySelectorAll('.cedit input')].map(i=>i.placeholder)")
    check(ph[0] == "Слово" and ph[1].startswith("Транскрипция") and ph[2] == "Перевод", f"[{name}] английский набор: поля карточки ({ph})")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] английский набор: не шире экрана")
    # озвучка английским голосом; британский вариант - по настройке
    await goto(pg, url, f"#/set/{sid_en}", 700)
    await pg.evaluate("window.__said=[]"); await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    said = await pg.evaluate("window.__said")
    check(len(said) == 1 and said[0]["voice"] == "en-US", f"[{name}] озвучка английского - en-US ({said})")
    await pg.click("#envo [data-v='en-GB']"); await pg.wait_for_timeout(100)
    await pg.evaluate("window.__said=[]"); await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    said = await pg.evaluate("window.__said")
    check(len(said) == 1 and said[0]["voice"] == "en-GB", f"[{name}] озвучка английского - можно выбрать en-GB ({said})")
    await pg.click("#envo [data-v='en-US']"); await pg.wait_for_timeout(100)
    await goto(pg, url, f"#/set/{sid_zh}", 700)
    await pg.evaluate("window.__said=[]"); await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    said = await pg.evaluate("window.__said")
    check(len(said) == 1 and said[0]["voice"] == "zh-CN", f"[{name}] озвучка китайского - zh-CN ({said})")
    # немецкий: голоса нет - кнопки скрыты, подсказка
    await goto(pg, url, f"#/set/{sid_de}", 900)
    check(await pg.evaluate("document.querySelectorAll('#ctab .spk').length") == 0 and "нет голоса" in await text_of(pg, "#novoice"),
          f"[{name}] немецкий без голоса: кнопки озвучки скрыты, есть подсказка")
    check("Аудирование" not in await pg.inner_text(".modes"), f"[{name}] немецкий без голоса: нет аудирования")
    # «не язык»: без озвучки, аудирования, тонов
    await goto(pg, url, f"#/set/{sid_none}", 700)
    t = await pg.inner_text("#app")
    check("Не язык" in t and "Аудирование" not in t and "Тоны" not in t and await pg.evaluate("document.querySelectorAll('.spk').length") == 0,
          f"[{name}] «не язык»: без озвучки, аудирования и тонов")
    await pg.click("#addc"); await pg.wait_for_timeout(150)
    ph = await pg.evaluate("[...document.querySelectorAll('.cedit input')].map(i=>i.placeholder)")
    check(ph == ["Термин", "Определение"], f"[{name}] «не язык»: поля карточки ({ph})")

    # ---------- тренажёры: подписи и настройки ----------
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({n:'all',dir:'td'}))")
    await goto(pg, url, f"#/study/{sid_en}/test")
    segs = await pg.evaluate("[...document.querySelectorAll('[data-o=dir]')].map(b=>b.textContent)")
    check("Слово → перевод" in segs and "Перевод → слово" in segs, f"[{name}] тест английского: подписи ({segs})")
    form = await pg.inner_text("#app")
    check("пропись" not in form.lower() and "Иероглиф" not in form, f"[{name}] тест английского: нет настроек прописи")
    await pg.click("#go"); await pg.wait_for_timeout(200)
    head = await text_of(pg, "#qp .muted.small")
    check(head == "Слово" and "Выберите перевод" in await pg.inner_text("#app"), f"[{name}] вопрос английского: «Слово», «Выберите перевод» ({head})")
    check(not await pg.query_selector("#qp .hwb, #qp .hw"), f"[{name}] вопрос английского: без кнопки прописи")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] вопрос английского: не шире экрана")
    await goto(pg, url, f"#/study/{sid_zh}/test")
    segs = await pg.evaluate("[...document.querySelectorAll('[data-o=dir]')].map(b=>b.textContent)")
    check("Иероглиф → перевод" in segs and "Иероглиф → пиньинь" in segs, f"[{name}] тест китайского: подписи как раньше ({segs})")
    check("пропись" in (await pg.inner_text("#app")).lower(), f"[{name}] тест китайского: настройка прописи есть")
    await goto(pg, url, f"#/study/{sid_none}/test")
    segs = await pg.evaluate("[...document.querySelectorAll('[data-o=dir]')].map(b=>b.textContent)")
    check(segs[:2] == ["Термин → определение", "Определение → термин"], f"[{name}] тест «не языка»: подписи ({segs})")
    await goto(pg, url, f"#/study/{sid_en}/tones")
    check("Тоны" in await pg.inner_text("#app") and not await pg.query_selector("#go"), f"[{name}] «Тоны» для английского недоступны")
    await goto(pg, url, f"#/study/{sid_none}/listen")
    check(not await pg.query_selector("#go"), f"[{name}] аудирование для «не языка» недоступно")
    # шестерёнка «Карточек»: без китайских настроек у английского
    await goto(pg, url, f"#/study/{sid_en}/cards"); await pg.click("#gear"); await pg.wait_for_timeout(200)
    sh = await pg.inner_text("#sheet")
    check("Цвета тонов" not in sh and "пропись" not in sh.lower() and "Разбор" not in sh and "Английское произношение" in sh,
          f"[{name}] карточки английского: без китайских настроек, есть выбор произношения")
    await pg.keyboard.press("Escape")
    await goto(pg, url, f"#/study/{sid_zh}/cards"); await pg.click("#gear"); await pg.wait_for_timeout(200)
    sh = await pg.inner_text("#sheet")
    check("Цвета тонов" in sh and "Разбор иероглифов" in sh, f"[{name}] карточки китайского: китайские настройки на месте")
    await pg.keyboard.press("Escape")
    # экзамен английского: без тонов и пиньиня в названиях
    await goto(pg, url, f"#/study/{sid_en}/exam")
    badges = await pg.evaluate("[...document.querySelectorAll('.badge')].map(b=>b.textContent)")
    check(badges and not any("иероглиф" in b or "Тоны" in b or "пиньинь" in b for b in badges), f"[{name}] экзамен английского: виды вопросов ({badges})")

    # ---------- нестрогий английский ввод ----------
    await pg.evaluate("localStorage.setItem('kartochki_write_opts2', JSON.stringify({n:'all',dir:'wdt',tonesReq:true}))")
    await goto(pg, url, f"#/study/{sid_en}/write"); await pg.click("#go"); await pg.wait_for_timeout(150)
    tr = {"яблоко": "The  APPLE", "дом": "a house", "бегать": "run", "вода": "watr", "огонь": " Fire"}
    oks, notes = [], []
    for _ in range(5):
        ask = (await text_of(pg, "#qp")).strip().split("\n")[-1].strip()
        await pg.fill("#ans", tr.get(ask, "?")); await pg.click("#chk"); await pg.wait_for_timeout(120)
        oks.append(await pg.evaluate("document.querySelector('#qp').classList.contains('right')"))
        notes.append(await text_of(pg, "#fb"))
        await pg.click("#nx"); await pg.wait_for_timeout(120)
    check(all(oks), f"[{name}] английский ввод: регистр, пробелы, артикли и «to» не ошибка ({oks})")
    check(any("Почти верно" in n and "water" in n for n in notes), f"[{name}] английский ввод: опечатка в одну букву - «почти верно» с правильным написанием")
    r = await pg.evaluate("""import('./js/quiz.js').then(m=>[
      m.checkWrite({dir:'dt',ans:'cat',card:{kind:'en'}},'cot').ok,
      m.checkWrite({dir:'dt',ans:'to run',card:{kind:'en'}},'the run').ok,
      m.checkWrite({dir:'dt',ans:'apple',card:{kind:'en'}},'aplpe').ok,
      m.checkWrite({dir:'dt',ans:'Периметр',card:{kind:'none'}},'периметр!').ok,
      m.checkWrite({dir:'dt',ans:'der Hund',card:{kind:'de'}},'Der  hund.').ok])""")
    check(r == [False, True, False, True, True], f"[{name}] проверка ответа: короткое слово строго, «не язык» и другие языки - без регистра и знаков ({r})")

    # ---------- смешанное занятие: китайский + английский, варианты не смешиваются ----------
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({n:'all',dir:'dt'}))")
    await goto(pg, url, f"#/study/{sid_zh},{sid_en}/test"); await pg.click("#go"); await pg.wait_for_timeout(150)
    mixed_ok, n = True, 0
    for _ in range(10):
        opts = await pg.evaluate("[...document.querySelectorAll('.opt .ot')].map(o=>o.textContent)")
        if not opts: break
        kinds = {bool(HAN.search(o)) for o in opts}
        if len(kinds) != 1: mixed_ok = False
        n += 1
        await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(80); await pg.click("#nx"); await pg.wait_for_timeout(80)
    check(n >= 8 and mixed_ok, f"[{name}] смешанное занятие: варианты только из наборов того же типа ({n} вопросов)")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] смешанное занятие: не шире экрана")
    # ежедневный тест со всеми типами - вопросы строятся без ошибок
    await goto(pg, url, "#/daily", 600)
    if await pg.query_selector("#go"):
        await pg.click("#go"); await pg.wait_for_timeout(200)
        heads = []
        for _ in range(12):
            if await pg.query_selector(".opt:not([disabled])"):
                opts = await pg.evaluate("[...document.querySelectorAll('.opt .ot')].map(o=>o.textContent)")
                if len({bool(HAN.search(o)) for o in opts}) != 1 and any(HAN.search(o) for o in opts): mixed_ok = False
                await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(60)
            if await pg.query_selector("#nx"): await pg.click("#nx"); await pg.wait_for_timeout(60)
        check(mixed_ok, f"[{name}] ежедневный тест: варианты не смешивают китайский и другие наборы")

    # ---------- старые наборы без типа ----------
    old_zh = [{"id": "a", "t": "人", "p": "rén", "d": "человек"}, {"id": "b", "t": "大", "p": "dà", "d": "большой"}, {"id": "c", "t": "水", "p": "shuǐ", "d": "вода"}]
    old_en = [{"id": "a", "t": "dog", "d": "собака"}, {"id": "b", "t": "cat", "d": "кошка"}, {"id": "c", "t": "bird", "d": "птица"}]
    await pg.evaluate(put_set("oldzh", old_zh, "Старый китайский"))
    s = await stored(pg, "oldzh"); s.pop("lang"); await pg.evaluate(f"(()=>{{ const a=JSON.parse(localStorage.getItem('{SETS_KEY}')); a.oldzh={json.dumps(s, ensure_ascii=False)}; localStorage.setItem('{SETS_KEY}',JSON.stringify(a)); }})()")
    await pg.evaluate(put_set("oldoff", old_en, "Старый без озвучки", lang="off"))
    await pg.evaluate(put_set("oldfr", [{"id": "a", "t": "chat", "d": "кошка"}, {"id": "b", "t": "maison", "d": "дом"}], "Старый французский", lang="fr-FR"))
    await goto(pg, url, "#/set/oldzh", 700)
    t = await pg.inner_text("#app")
    check("Китайский" in t and "Тоны" in t and await pg.query_selector("#hwc"), f"[{name}] старый набор без lang с иероглифами - китайский, всё как раньше")
    await pg.evaluate("window.__said=[]"); await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    check((await pg.evaluate("window.__said"))[0]["voice"] == "zh-CN", f"[{name}] старый китайский набор: озвучка китайским голосом")
    await goto(pg, url, "#/set/oldoff", 700)
    t = await pg.inner_text("#app")
    check("Английский" in t and "без озвучки" in t and await pg.evaluate("document.querySelectorAll('.spk').length") == 0,
          f"[{name}] старый набор «без озвучки» с английскими словами - английский, озвучка выключена")
    await goto(pg, url, "#/set/oldfr", 700)
    check("Французский" in await pg.inner_text("#app"), f"[{name}] старый набор с голосом fr-FR - французский")
    check("lang" not in await stored(pg, "oldzh") and (await stored(pg, "oldoff"))["lang"] == "off",
          f"[{name}] данные старых наборов не переписаны")
    # старый «без озвучки» сохраняется с типом и voice:false
    await goto(pg, url, "#/edit/oldoff")
    check(await pg.evaluate("document.querySelector('#vo')&&!document.querySelector('#vo').checked"), f"[{name}] редактор: у старого «без озвучки» флажок озвучки снят")
    await pg.click("#sv"); await pg.wait_for_timeout(400)
    s = await stored(pg, "oldoff")
    check(s["lang"] == "en" and s.get("voice") is False, f"[{name}] сохранение: lang=en и voice:false ({s['lang']}, {s.get('voice')})")

    check(not pg.errs, f"[{name}] без ошибок в консоли ({pg.errs[:3]})")
    await ctx.close()


async def main():
    with server() as url:
        async with async_playwright() as p:
            browser = await launch(p)
            for name, vp, mobile in (DESKTOP, IPHONE):
                await run(browser, url, name, vp, mobile)
            await browser.close()
    sys.exit(check.finish("Типы наборов"))

asyncio.run(main())
