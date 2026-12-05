"""Полный обход сайта в демо-режиме на ширине компьютера и iPhone (390 px).

Каждый маршрут и тренажёр: открывается без ошибок в консоли и не вылезает за край; тренажёры - от «Начать»
до итога, «Повторить» и «Назад»; создание, правка и удаление набора и карточек; импорт файла и вставка
с «плохими» данными; экспорт CSV; резервная копия и восстановление; пустые и «кривые» наборы;
сохранение настроек после перезагрузки; статистика поверх занятия; ежедневный тест в обоих режимах.

    python tests/test_full.py
"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from helpers import (Checks, DESKTOP, IPHONE, OVERFLOW, PROG_KEY, SETS_KEY, answer_all, demo_page, goto, launch,
                     make_set, put_set, server)

CARDS = "\n".join(["水=shuǐ — вода", "火=huǒ — огонь", "山=shān — гора", "口=kǒu — рот", "日=rì — солнце",
                   "月=yuè — луна", "木=mù — дерево", "人=rén — человек", "大=dà — большой // 大人 - взрослый"])
MODES = ["cards", "test", "write", "listen", "tones", "match", "exam", "endless", "review"]
check = Checks()


async def page_ok(pg, name, what):
    """Нет ошибок в консоли и горизонтальной прокрутки; ошибки сбрасываются после проверки."""
    check(not pg.errs, f"[{name}] {what}: нет ошибок в консоли {pg.errs[:2]}")
    check(not await pg.evaluate(OVERFLOW), f"[{name}] {what}: помещается по ширине")
    pg.errs.clear()


async def play_match(pg):
    """Собирает все пары в «Подборе» по данным набора из хранилища."""
    m = await pg.evaluate(f"Object.fromEntries(Object.values(JSON.parse(localStorage.getItem('{SETS_KEY}'))).flatMap(s=>s.cards).filter(c=>c&&c.t).map(c=>[String(c.t),c.d]))")
    for _ in range(3):
        tiles = await pg.evaluate("[...document.querySelectorAll('.mt:not(.done)')].map(b=>{ const c=b.cloneNode(true); c.querySelectorAll('.hw,.hwb').forEach(x=>x.remove()); return [b.dataset.k,c.innerText.trim()]; })")
        if not tiles: break
        defs = {txt: k for k, txt in tiles if txt not in m}
        for k, txt in tiles:
            if txt in m and m[txt] in defs:
                await pg.click(f".mt[data-k='{k}']"); await pg.click(f".mt[data-k='{defs[m[txt]]}']"); await pg.wait_for_timeout(40)
        await pg.wait_for_timeout(900)


async def run_trainer(pg, url, name, sid, mode):
    """От экрана «Начать» до итога; «Повторить» запускает тот же тренажёр; «Назад» - на страницу набора."""
    await goto(pg, url, f"#/study/{sid}/{mode}")
    await page_ok(pg, name, f"{mode}: начальный экран")
    if await pg.query_selector("#go"): await pg.click("#go"); await pg.wait_for_timeout(250)
    if mode == "cards":
        for _ in range(12):
            if not await pg.query_selector("#no"): break
            await pg.click("#no"); await pg.wait_for_timeout(60)
    elif mode == "review":
        for _ in range(20):
            if not await pg.query_selector("#sh"): break
            await pg.click("#sh"); await pg.wait_for_timeout(60); await pg.click("[data-g='2']"); await pg.wait_for_timeout(60)
    elif mode == "match":
        await play_match(pg)
    elif mode == "endless":
        for _ in range(5):
            await answer_all(pg, 2)
        await pg.click("#stop"); await pg.wait_for_timeout(250)
    else:
        await answer_all(pg)
        if mode == "exam" and await pg.query_selector("#mg"):
            await pg.click("#mg"); await pg.wait_for_timeout(250); await play_match(pg)
    text = await pg.inner_text("main")
    check(any(w in text for w in ["Результат", "итог", "Итог", "Круг пройден", "Готово", "Отлично", "Время", "%"]), f"[{name}] {mode}: доходит до итога")
    await page_ok(pg, name, f"{mode}: итог")
    if mode != "review":
        check(await pg.query_selector("#ag") is not None, f"[{name}] {mode}: на итоге есть «Повторить»")
        if await pg.query_selector("#ag"):
            await pg.click("#ag"); await pg.wait_for_timeout(300)
            check(f"/{mode}" in await pg.evaluate("location.hash") and not await pg.query_selector("#ag"), f"[{name}] {mode}: «Повторить» - снова тот же тренажёр")
    back = await pg.query_selector(f"main a[href='#/set/{sid}']")
    check(back is not None, f"[{name}] {mode}: есть ссылка «Назад» к набору")
    if back:
        await back.click(); await pg.wait_for_timeout(400)
        check(await pg.evaluate("location.hash") == f"#/set/{sid}" and await pg.query_selector(".mode") is not None, f"[{name}] {mode}: «Назад» ведёт на страницу набора")


async def run(browser, url, name, viewport, mobile):
    ctx, pg = await demo_page(browser, viewport, mobile)
    await pg.goto(url + "#/"); await pg.wait_for_timeout(500)
    await page_ok(pg, name, "главная (пусто)")

    # ---------- создание, правка, удаление набора и карточек ----------
    sid = await make_set(pg, url, "Полный", CARDS)
    check(len(sid) > 4 and await pg.query_selector(".mode") is not None, f"[{name}] набор создан, открыта страница набора")
    await page_ok(pg, name, "страница набора")
    await goto(pg, url, f"#/edit/{sid}")
    await page_ok(pg, name, "редактор")
    await pg.fill("#ti", "Полный (правка)")
    await pg.fill("#tx", await pg.input_value("#tx") + "\n天=tiān — небо")
    await pg.click("#sv"); await pg.wait_for_timeout(500)
    s = await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))['{sid}']")
    check(s["title"] == "Полный (правка)" and len(s["cards"]) == 10, f"[{name}] правка набора: название и новая карточка ({len(s['cards'])})")
    # карточка на странице набора: добавить, изменить, удалить
    await goto(pg, url, f"#/set/{sid}")
    await pg.click("#addc"); await pg.wait_for_timeout(150)
    await pg.fill(".e-t", "雨"); await pg.fill(".e-p", "yǔ"); await pg.fill(".e-d", "дождь"); await pg.click(".e-save"); await pg.wait_for_timeout(400)
    n1 = len((await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))['{sid}']"))["cards"])
    check(n1 == 11, f"[{name}] карточка добавлена на странице набора ({n1})")
    await pg.click("#ctab tr[data-cid]:last-child [data-edit]"); await pg.wait_for_timeout(150)
    await pg.fill(".e-d", "дождь (ливень)"); await pg.click(".e-save"); await pg.wait_for_timeout(400)
    cards = (await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))['{sid}']"))["cards"]
    check(any(c["d"] == "дождь (ливень)" for c in cards), f"[{name}] карточка изменена")
    await pg.click("#ctab tr[data-cid]:last-child [data-edit]"); await pg.wait_for_timeout(150)
    await pg.click(".e-del"); await pg.wait_for_timeout(400)
    cards = (await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))['{sid}']"))["cards"]
    check(len(cards) == 10 and not any(c["t"] == "雨" for c in cards), f"[{name}] карточка удалена")
    await page_ok(pg, name, "правка карточек")
    # удаление набора
    tmp = await make_set(pg, url, "Удалить меня", "一=yī — один\n二=èr — два")
    await goto(pg, url, f"#/set/{tmp}")
    await pg.click("#dl"); await pg.wait_for_timeout(500)
    check(await pg.evaluate("location.hash") in ("#/", "") and tmp not in await pg.evaluate(f"localStorage.getItem('{SETS_KEY}')"), f"[{name}] набор удалён")
    check("Удалить меня" not in await pg.inner_text("main"), f"[{name}] удалённого набора нет на главной")

    # ---------- вставка с плохими данными и импорт файлов ----------
    await goto(pg, url, "#/new")
    await pg.click("#cols button[data-c='3']")
    await pg.fill("#tx", "﻿书=shū — книга\nбез разделителя\n\n笔=bǐ — ручка\n — только перевод\n纸=zhǐ — бумага")
    await pg.wait_for_timeout(150)
    ph, pv = await pg.inner_text("#ph"), await pg.inner_text("#pv")
    check("3 карточки" in ph, f"[{name}] вставка: распознаны 3 карточки из 5 строк ({ph})")
    check("Не распознаны строки: 2, 5" in pv, f"[{name}] вставка: плохие строки перечислены ({pv[:80]})")
    first = await pg.evaluate("document.querySelector('#pv table td:nth-child(2)').innerText")
    check(first.startswith("书"), f"[{name}] вставка: BOM не попадает в иероглиф ({first!r})")
    # CSV со старыми заголовками, BOM, пустыми ячейками и лишним столбцом
    csv = "﻿Термин,Произношение,Определение,Заметка\n车,chē,машина,\n,,,\n马,mǎ,лошадь,пример\n路,,дорога,\n"
    await pg.set_input_files("#impf", files=[{"name": "words.csv", "mimeType": "text/csv", "buffer": csv.encode("utf-8")}])
    await pg.wait_for_timeout(800)
    ph = await pg.inner_text("#ph")
    check("3 карточки" in ph, f"[{name}] импорт CSV: 3 карточки ({ph})")
    tx = await pg.input_value("#tx")
    check("﻿" not in tx and "Термин" not in tx and "пример" in tx, f"[{name}] импорт CSV: без BOM и заголовка, заметка сохранена")
    # Excel: файл собираем той же библиотекой SheetJS прямо в странице
    xlsx = await pg.evaluate("""new Promise(res=>{ const sc=document.createElement('script'); sc.src='xlsx.mini.min.js'; sc.onload=()=>{
        const ws=XLSX.utils.aoa_to_sheet([['Иероглиф','Пиньинь','Перевод'],['鱼','yú','рыба'],[123,'','число'],['','',''],['鸟','niǎo','птица']]);
        const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Лист'); res([...new Uint8Array(XLSX.write(wb,{bookType:'xlsx',type:'array'}))]); };
      document.head.appendChild(sc); })""")
    await pg.set_input_files("#impf", files=[{"name": "words.xlsx", "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "buffer": bytes(xlsx)}])
    await pg.wait_for_timeout(900)
    ph = await pg.inner_text("#ph")
    check("3 карточки" in ph, f"[{name}] импорт Excel: пустые строки пропущены, число в ячейке принято ({ph})")
    await page_ok(pg, name, "импорт")
    await pg.fill("#ti", "Импорт"); await pg.click("#sv"); await pg.wait_for_timeout(500)
    sid_imp = (await pg.evaluate("location.hash")).split("/")[2]

    # ---------- экспорт CSV: формулы не выполняются ----------
    await goto(pg, url, "#/new")
    await pg.fill("#ti", "Формулы"); await pg.click("#cols button[data-c='2']"); await pg.select_option("#sp", "tab")
    await pg.fill("#tx", "=1+1\t=SUM(A1)\n@x\t+7 человек"); await pg.click("#sv"); await pg.wait_for_timeout(500)
    async with pg.expect_download() as dl:
        await pg.click("#xc")
    data = open(await (await dl.value).path(), encoding="utf-8-sig").read()
    check("'=SUM(A1)" in data and "'+7 человек" in data and "'=1+1" in data and "'@x" in data, f"[{name}] экспорт CSV: значения-формулы экранированы {data[:120]!r}")

    # ---------- резервная копия и восстановление со всеми полями прогресса ----------
    ids = [c["id"] for c in (await pg.evaluate(f"JSON.parse(localStorage.getItem('{SETS_KEY}'))['{sid}']"))["cards"]]
    prog = {"known": ids[:2], "srs": {ids[0]: {"reps": 2, "int": 3, "ease": 2.5, "lapses": 0, "due": 1}},
            "fsrs": {ids[1]: {"due": 1, "stab": 5, "diff": 5, "reps": 2, "lapses": 1, "state": 2, "last": 1}},
            "miss": {ids[1]: 2}, "missAt": {ids[1]: 20000}, "starred": [ids[2]]}
    await pg.evaluate(f"(()=>{{ const a=JSON.parse(localStorage.getItem('{PROG_KEY}')||'{{}}'); a['{sid}']={json.dumps(prog)}; localStorage.setItem('{PROG_KEY}',JSON.stringify(a)); }})()")
    await goto(pg, url, "#/")
    async with pg.expect_download() as dl:
        await pg.click("#bk")
    backup = json.load(open(await (await dl.value).path(), encoding="utf-8"))
    bp = next(x for x in backup["sets"] if x["title"] == "Полный (правка)")["progress"]
    check(bp.get("fsrs") == prog["fsrs"] and bp.get("missAt") == prog["missAt"], f"[{name}] резервная копия: сохраняет fsrs и даты ошибок")
    before = set(json.loads(await pg.evaluate(f"localStorage.getItem('{SETS_KEY}')")))
    await pg.set_input_files("#rsf", files=[{"name": "backup.json", "mimeType": "application/json", "buffer": json.dumps(backup).encode()}])
    await pg.wait_for_timeout(1200)
    after = json.loads(await pg.evaluate(f"localStorage.getItem('{SETS_KEY}')"))
    new = [k for k in after if k not in before and after[k]["title"] == "Полный (правка)"]
    rp = (await pg.evaluate(f"JSON.parse(localStorage.getItem('{PROG_KEY}'))")).get(new[0] if new else "", {})
    check(len(new) == 1 and rp.get("fsrs") == prog["fsrs"] and rp.get("missAt") == prog["missAt"] and rp.get("starred") == prog["starred"],
          f"[{name}] восстановление из копии: набор и весь прогресс (fsrs, даты ошибок, звёздочки)")
    # сброс прогресса очищает и FSRS, и даты ошибок, звёздочки остаются
    if new:
        await goto(pg, url, f"#/set/{new[0]}")
        await pg.click("#rp"); await pg.wait_for_timeout(600)
        rp = (await pg.evaluate(f"JSON.parse(localStorage.getItem('{PROG_KEY}'))")).get(new[0], {})
        check(not rp.get("fsrs") and not rp.get("missAt") and not rp.get("srs") and not rp.get("known") and rp.get("starred") == prog["starred"],
              f"[{name}] «Сбросить прогресс» очищает srs, fsrs, даты ошибок; звёздочки остаются")
    await page_ok(pg, name, "копия и сброс")

    # ---------- пустые и «кривые» наборы ----------
    await pg.evaluate(put_set("emptyset1", [], "Пустой"))
    await pg.evaluate(put_set("badset1", [{"id": "a", "t": 42, "d": "число"}, {"id": "b", "t": "好"}, None, {"id": "c", "t": "坏", "d": "плохой", "p": None},
                                          {"t": "猫", "d": "кошка"}], "Кривой"))
    for h, what in [("#/set/emptyset1", "пустой набор: страница"), ("#/study/emptyset1/test", "пустой набор: тренажёр"),
                    ("#/study/emptyset1/cards", "пустой набор: карточки"), ("#/set/badset1", "кривой набор: страница"),
                    ("#/study/badset1/test", "кривой набор: тест"), ("#/study/badset1/endless", "кривой набор: бесконечный")]:
        await goto(pg, url, h)
        await page_ok(pg, name, what)
    await goto(pg, url, "#/study/emptyset1/test")
    check("нет карточек" in await pg.inner_text("main"), f"[{name}] пустой набор: понятное сообщение в тренажёре")
    await goto(pg, url, "#/set/badset1")
    rows = await pg.evaluate("document.querySelectorAll('#ctab tr[data-cid]').length")
    check(rows == 3, f"[{name}] кривой набор: карточки без иероглифа или перевода отброшены ({rows})")
    await goto(pg, url, "#/")
    await pg.fill("#q", "кошка") if await pg.query_selector("#q") else None
    await pg.wait_for_timeout(300)
    await page_ok(pg, name, "поиск по кривому набору")

    # ---------- все тренажёры: от начала до итога, «Повторить», «Назад» ----------
    for mode in MODES:
        await run_trainer(pg, url, name, sid, mode)
    # несколько наборов сразу и «только ★»
    await goto(pg, url, f"#/study/{sid},{sid_imp}/test"); await page_ok(pg, name, "тест по двум наборам")
    await goto(pg, url, f"#/study/all/cards"); await page_ok(pg, name, "все наборы: карточки")
    await goto(pg, url, f"#/study/{sid_imp}/test/star")
    check("Отмеченных карточек нет" in await pg.inner_text("main"), f"[{name}] «только ★» без звёздочек - сообщение")

    # ---------- статистика поверх занятия ----------
    await goto(pg, url, f"#/study/{sid}/test")
    await pg.click("#go"); await pg.wait_for_timeout(250)
    h0 = await pg.evaluate("location.hash")
    await pg.click("#hstats"); await pg.wait_for_timeout(500)
    check(await pg.query_selector("#sheet") is not None and await pg.evaluate("location.hash") == h0, f"[{name}] статистика открывается поверх занятия, маршрут не меняется")
    await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
    check(await pg.query_selector("#qp") is not None, f"[{name}] после статистики занятие продолжается")
    await page_ok(pg, name, "статистика поверх занятия")

    # ---------- остальные маршруты ----------
    for h in ["#/", "#/login", "#/stats", "#/numbers", "#/numbers/cards", "#/numbers/build", "#/numbers/read", "#/numbers/choice",
              "#/numbers/endless", "#/daily", "#/set/nonexistent", "#/study/nonexistent/test", "#/nowhere"]:
        await goto(pg, url, h, 500)
        await page_ok(pg, name, f"маршрут {h}")
        check("Загрузка…" not in await pg.inner_text("main"), f"[{name}] {h}: страница загрузилась")
    for m in ["build", "read", "choice"]:
        await goto(pg, url, f"#/numbers/{m}")
        if await pg.query_selector("#go"): await pg.click("#go"); await pg.wait_for_timeout(200)
        await answer_all(pg)
        check(await pg.query_selector("#ag") is not None, f"[{name}] числа {m}: доходит до итога с «Повторить»")
        await page_ok(pg, name, f"числа {m}: итог")

    # ---------- ежедневный тест: обычный и бета ----------
    for beta in [False, True]:
        await pg.evaluate(f"localStorage.setItem('kartochki_settings', JSON.stringify({{...JSON.parse(localStorage.getItem('kartochki_settings')||'{{}}'), beta:{str(beta).lower()}}}))")
        await pg.reload(); await pg.wait_for_timeout(300)
        await goto(pg, url, "#/daily", 700)
        await pg.click("#go"); await pg.wait_for_timeout(250)
        await answer_all(pg, 800)   # ошибки возвращаются (до 3 раз) - вопросов может быть много
        text = await pg.inner_text("main")
        check("Ежедневный тест" in text and "%" in text, f"[{name}] ежедневный тест ({'бета' if beta else 'обычный'}): доходит до итога")
        await page_ok(pg, name, f"ежедневный тест ({'бета' if beta else 'обычный'})")
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), beta:false}))")

    # ---------- настройки сохраняются после перезагрузки ----------
    await goto(pg, url, f"#/study/{sid}/test")
    await pg.click("[data-o='nOpts'][data-v='8']"); await pg.wait_for_timeout(100)
    await pg.click("[data-o='hwMode'][data-v='swap']") if await pg.query_selector("[data-o='hwMode'][data-v='swap']") else None
    await pg.wait_for_timeout(100)
    await pg.reload(); await pg.wait_for_timeout(600)
    st = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings'))")
    on = await pg.evaluate("[...document.querySelectorAll('[data-o=nOpts].on')].map(b=>b.dataset.v)")
    check(st.get("nOpts") in (8, "8") and on == ["8"], f"[{name}] настройка «вариантов: 8» сохраняется после перезагрузки")
    await pg.click("#go"); await pg.wait_for_timeout(250)
    check(await pg.evaluate("document.querySelectorAll('.opt').length") == 8, f"[{name}] после перезагрузки в вопросе 8 вариантов")

    await ctx.close()


async def main():
    with server() as url:
        async with async_playwright() as p:
            browser = await launch(p)
            for name, vp, mobile in [DESKTOP, IPHONE]:
                await run(browser, url, name, vp, mobile)
            await browser.close()
    sys.exit(check.finish("ИТОГ (полный обход)"))

if __name__ == "__main__":
    asyncio.run(main())
