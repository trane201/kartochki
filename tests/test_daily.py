"""«Ежедневный тест» и «Повторение на сегодня» (версия 3.2, js/daily.js, js/trainers/daily.js, dueCount в js/deck.js) - поддельный Firebase.

1. screen: состав перед тестом (пример 26 + 7 + 5 = 38), сумма строк, подсказка, «перейдут на завтра», число вопросов в самом тесте. Оба режима.
2. copies: слово в нескольких наборах - один раз: главная = «Статистика» = «Повторение» = просроченные в тесте; ответ обновляет все копии.
3. looks: 390 px и компьютер, светлая и тёмная тема.
Расчёт - tests/unit/daily.test.mjs.

    python tests/test_daily.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, os, re, sys
from playwright.async_api import async_playwright
from settle import settle
from helpers import DESKTOP, IPHONE, OVERFLOW, Checks, launch
from fakefb import device, fake_site, server_get, uid_of
from test_lesson import ds, go, shot, today
from test_phrases import CARDS

check = Checks()
A = "daily@example.com"; U = uid_of(A)
ROWS = "[...document.querySelectorAll('.dparts>div')].map(x=>[x.querySelector('dt').innerText,+x.querySelector('dd').innerText])"


def progress(t, rows):
    """rows: {id: (срок через … дней, ошибка … дней назад | None)}; оба расписания с одним сроком"""
    p = {"known": [], "srs": {}, "fsrs": {}, "miss": {}, "missAt": {}}
    for i, (due, miss) in rows.items():
        p["srs"][i] = {"reps": 3, "int": 10, "ease": 2.5, "lapses": 0, "due": t + due, "v": 2, "od": t + due - 10}
        p["fsrs"][i] = {"state": 2, "stab": 10, "diff": 5, "reps": 3, "lapses": 0, "step": 0, "last": (t + due - 10) * 864e5 + 432e5, "due": (t + due) * 864e5 + 432e5, "v": 2, "od": t + due - 10}
        if miss is not None: p["miss"][i] = 1; p["missAt"][i] = t - miss
    return p


def sset(title, cards, lang="en", **x): return {"title": title, "lang": lang, "ownerId": U, "public": False, "shared": False, "createdAt": 1, "updatedAt": 1, "cards": cards, **x}


def base(t, due=26, zh=True, new=10):
    """Пример владельца: к повторению 26, ошибок за неделю 23, из них 16 уже к повторению; дневная норма новых выбрана (new)."""
    rows = {f"e{k}": (-1 - k % 4, 2 if k < 16 else None) for k in range(due)} | {f"e{due + k}": (5, 3) for k in range(7)} | {f"e{due + 7 + k}": (20, None) for k in range(40)}
    words = [{"id": f"e{k}", "t": f"word{k}", "d": f"слово {k}"} for k in range(due + 47 + 20)]
    d = {"sets/e": sset("English", words), f"users/{U}/progress/e": progress(t, rows), f"users/{U}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"},
         f"users/{U}/meta/stats": {"days": {ds(t): {"n": new, "ok": new, "nw": new}}}}
    if zh: d["sets/z"] = sset("Китайский", CARDS, "zh"); d[f"users/{U}/progress/z"] = progress(t, {c["id"]: (30, None) for c in CARDS})
    return d


async def head(pg): return int(re.search(r"Сегодня (\d+) вопрос", await pg.inner_text(".dtotal"))[1])


async def part_screen(b, url, t):
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        ctx, pg = await device(b, url, base(t), user=A, settings={"beta": beta}); await go(pg, url, "#/daily", "#go")
        n, rows, txt = await head(pg), await pg.evaluate(ROWS), await pg.inner_text(".panel")
        check(n == 38 and rows == [["Пора повторить", 26], ["Недавние ошибки", 7], ["Предложения", 5]], f"{tag}: 26 + 7 + 5 = 38, строк с нулём нет {n} {rows}")
        check(not re.search("базовых|всего карточек|завтра|undefined", txt) and "Серия: 0 дней" in txt and await pg.is_visible("#betabox"), f"{tag}: лишних пояснений нет, серия и переключатель на месте")
        await pg.click(".dtotal .tipb"); await settle(pg); tip = await pg.inner_text("#tippop")
        check("пора повторить" in tip and "30-50" in tip and not await pg.evaluate(OVERFLOW), f"{tag}: как составляется тест - в подсказке"); await pg.keyboard.press("Escape"); await settle(pg)
        await pg.click("#go"); await pg.wait_for_selector("#qp"); check((await pg.inner_text("#qcnt")).endswith("/38"), f"{tag}: в тесте столько же вопросов")
        check(not pg.errs, f"{tag}: без ошибок {pg.errs[:1]}"); await ctx.close()
    ctx, pg = await device(b, url, base(t, due=62, zh=False), user=A); await go(pg, url, "#/daily", "#go"); txt = await pg.inner_text(".panel")
    check(await head(pg) == 50 and await pg.evaluate(ROWS) == [["Пора повторить", 50]] and "Ещё 12 перейдут на завтра" in txt, f"62 просроченных: 50 вопросов, одна строка про остальные {txt[:120]!r}"); await ctx.close()
    ctx, pg = await device(b, url, base(t, due=51, zh=False), user=A); await go(pg, url, "#/daily", "#go"); check("Ещё 1 перейдёт на завтра" in await pg.inner_text(".panel"), "одна лишняя - «перейдёт»"); await ctx.close()
    ctx, pg = await device(b, url, base(t, due=5, zh=False, new=4), user=A); await go(pg, url, "#/daily", "#go"); rows = await pg.evaluate(ROWS)
    check(await head(pg) == 30 and rows == [["Пора повторить", 5], ["Недавние ошибки", 7], ["Новые слова", 6], ["Закрепление изученных", 12]], f"меньше 30: добавлены изученные {rows}")
    await ctx.close()


async def part_copies(b, url, t):
    """English: 26 к повторению. Копии: word0 - тоже просрочено, word1 - срок ещё не подошёл, word30 (срок через 5 дней) - в копии просрочено, word2 - новая."""
    copy = [{"id": f"k{k}", "t": f" word{k} " if k == 1 else f"word{k}", "d": f"слово {k}"} for k in (0, 1, 2, 30)]
    d = base(t, zh=False) | {"sets/c": sset("Копии", copy), f"users/{U}/progress/c": progress(t, {"k0": (-9, None), "k1": (3, None), "k30": (0, None)})}
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        ctx, pg = await device(b, url, d, user=A, settings={"beta": beta}); await go(pg, url, "#/", ".setcard"); home = await pg.inner_text("main")
        check("27 карточек ждут повторения" in home, f"{tag}: на главной 27 слов, а не 28 карточек")
        tiles = " ".join([await x.inner_text() for x in await pg.query_selector_all(".setcard")]); check(re.search(r"\b26\b", tiles) and re.search(r"\b2\b", tiles), f"{tag}: плитки наборов считают свои карточки: 26 и 2")
        await go(pg, url, "#/stats", ".tiles"); tile = await pg.evaluate("[...document.querySelectorAll('.tile')].find(x=>x.innerText.includes('к повторению')).querySelector('b').innerText"); check(tile == "27", f"{tag}: в «Статистике» то же число {tile}")
        if beta: check(await pg.evaluate("document.querySelector('.fc b').innerText") == "27", "научный: прогноз на сегодня - то же число")
        await go(pg, url, "#/daily", "#go"); rows = dict(await pg.evaluate(ROWS)); check(rows["Пора повторить"] == 27 and rows["Недавние ошибки"] == 6, f"{tag}: в тесте просроченных столько же {rows}")
        await go(pg, url, "#/study/all/review", "#go"); check("К повторению сегодня: 27" in await pg.inner_text(".panel"), f"{tag}: в «Повторении» - тоже")
        await pg.click("[data-o='size'][data-v='1000000']"); await pg.click("#go"); seen = []
        while await pg.query_selector("#sh"): seen.append(re.search(r"word\d+", await pg.inner_text(".face.front"))[0]); await pg.click("#sh"); await pg.click("[data-g='2']"); await settle(pg)
        check(len(seen) == len(set(seen)) == 27, f"{tag}: каждое слово спросили один раз ({len(seen)})")
        await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(250); s = await server_get(pg); e, c = s[f"users/{U}/progress/e"], s[f"users/{U}/progress/c"]
        check(all(x["due"] > t for x in (e["srs"]["e0"], c["srs"]["k0"], c["srs"]["k30"], e["srs"]["e1"], c["srs"]["k2"])) and "k2" in c["fsrs"], f"{tag}: ответ обновил копии")
        await go(pg, url, "#/", ".setcard"); check("Повторение на сегодня" not in await pg.inner_text("main") and not pg.errs, f"{tag}: после повторения на главной пусто, без ошибок {pg.errs[:1]}"); await ctx.close()


async def part_looks(b, url, t):
    for name, vp, scheme in (("390", IPHONE, "light"), ("390-тёмная", IPHONE, "dark"), ("компьютер", DESKTOP, "light"), ("компьютер-тёмная", DESKTOP, "dark")):
        ok = True
        for n, d in (("пример", base(t)), ("много", base(t, due=62)), ("мало", base(t, due=5, new=4))):
            ctx, pg = await device(b, url, d, user=A, viewport=vp); await pg.emulate_media(color_scheme=scheme); await go(pg, url, "#/daily", "#go")
            total = await head(pg); ok = ok and not await pg.evaluate(OVERFLOW) and sum(x[1] for x in await pg.evaluate(ROWS)) == total and not pg.errs
            await shot(pg, f"{n}-{name}"); await ctx.close()
        check(ok, f"{name}: ничего не вылезает за край, сумма строк равна заголовку")


PARTS = {"screen": part_screen, "copies": part_copies, "looks": part_looks}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            t = await today(b, url)
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url, t)
        await b.close()
    sys.exit(check.finish("Ежедневный тест"))

if __name__ == "__main__": asyncio.run(main())
