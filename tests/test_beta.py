"""Научный режим (FSRS) и счётчик «Повторение на сегодня» - с поддельным Firebase.

    python tests/test_beta.py
"""
import asyncio, datetime, sys, time
from playwright.async_api import async_playwright
from helpers import Checks, OVERFLOW, answer_all, answer_q, launch
from fakefb import device, fake_site, server_get, uid_of

check = Checks()
EMAIL = "beta@example.com"
UID = uid_of(EMAIL)
NOW = int(time.time() * 1000)
DAY = 864e5
WORDS = [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("口", "kǒu", "рот"), ("人", "rén", "человек"),
         ("大", "dà", "большой"), ("小", "xiǎo", "маленький"), ("月", "yuè", "луна"), ("日", "rì", "солнце"), ("木", "mù", "дерево")]
DUE = 5   # столько карточек ждут повторения


def seed(beta, due=DUE):
    cards = [{"id": f"c{i}", "t": t, "p": p, "d": d} for i, (t, p, d) in enumerate(WORDS)]
    srv = {"sets/s1": {"title": "Набор", "description": "", "folder": "", "lang": "zh", "cards": cards, "public": False, "shared": False,
                       "ownerId": UID, "createdAt": 1, "updatedAt": 2},
           f"users/{UID}/meta/prefs": {"beta": beta, "welcomeSeen": True, "seenVersion": "999"},
           f"users/{UID}/meta/stats": {"days": {}, "daily": {}}}
    # первые due карточек - изученные, срок вчера (и по FSRS, и по SM-2); остальные - тоже изученные, срок через неделю
    fs = {f"c{i}": {"due": NOW - DAY if i < due else NOW + 7 * DAY, "stab": 5, "diff": 5, "reps": 3, "lapses": 0, "state": 2,
                    "last": NOW - 6 * DAY, "step": 0} for i in range(len(cards))}
    today = int((NOW + datetime.datetime.now().astimezone().utcoffset().total_seconds() * 1000) // DAY)   # номер локального дня, как today()
    sm = {f"c{i}": {"reps": 3, "int": 5, "ease": 2.5, "lapses": 0, "due": today - 1 if i < due else today + 7} for i in range(len(cards))}
    srv[f"users/{UID}/progress/s1"] = {"known": [c["id"] for c in cards], "srs": sm, "fsrs": fs, "miss": {}, "missAt": {}, "starred": []}
    return srv


async def home(pg, url):
    await pg.evaluate("location.hash='#/'") if pg.url.startswith(url) else await pg.goto(url + "#/")
    await pg.wait_for_selector("#sets, .setcard", timeout=10000); await pg.wait_for_timeout(500)
    txt = await pg.inner_text("main")
    badges = await pg.evaluate("[...document.querySelectorAll('.setcard .badge.warn')].map(b=>b.innerText).filter(t=>/повторить/.test(t))")
    return txt, badges


async def do_review(pg, grades=None):
    """«Повторение» по всем наборам: grades - список оценок по порядку (0 не помню ... 3 легко), дальше - «Помню»."""
    await pg.evaluate("location.hash='#/study/all/review'"); await pg.wait_for_selector("#go")
    if await pg.get_attribute("#go", "disabled") is not None: return 0
    await pg.click("#go"); n = 0
    for k in range(60):
        if not await pg.query_selector("#sh"): break
        await pg.click("#sh"); await pg.wait_for_selector("[data-g]")
        g = grades[k] if grades and k < len(grades) else 2
        await pg.click(f"[data-g='{g}']"); await pg.wait_for_timeout(60); n += 1
    await pg.wait_for_timeout(300)
    return n


async def scenario_review(browser, url, beta):
    tag = "научный режим" if beta else "обычный режим"
    ctx, pg = await device(browser, url, seed(beta), EMAIL, {"beta": beta})
    txt, badges = await home(pg, url)
    check("Повторение на сегодня" in txt and f"{DUE} карточек ждут" in txt and badges, f"[{tag}] на главной {DUE} карточек к повторению и метка набора {badges}")
    n = await do_review(pg, [0])   # первая - «Не помню», потом она вернётся и получит «Помню»
    check(n == DUE + 1, f"[{tag}] «Повторение»: {DUE} карточек + возврат ошибки ({n})")
    txt, badges = await home(pg, url)
    check("Повторение на сегодня" not in txt and "всё повторено" in txt and not badges, f"[{tag}] после «Повторения» на главной «всё повторено», меток нет {badges}")
    await pg.reload(); txt, badges = await home(pg, url)
    check("всё повторено" in txt and not badges, f"[{tag}] после перезагрузки - тоже")
    srv = await server_get(pg)
    p = srv.get(f"users/{UID}/progress/s1", {})
    if beta:
        fs = p.get("fsrs", {})
        check(all(fs[f"c{i}"]["due"] > NOW + DAY / 2 for i in range(DUE)), f"[{tag}] FSRS: повторённые карточки перенесены на будущие дни")
        lap = sum(x.get("lapses", 0) for x in fs.values())
        check(lap == 1, f"[{tag}] FSRS: ошибка добавила один провал, верный ответ на возврате - нет ({lap})")
    check(not pg.errs, f"[{tag}] нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def scenario_daily(browser, url, beta):
    """Ежедневный тест с ошибками → «Повторение» с верными ответами → счётчик пуст (и после перезагрузки)."""
    tag = "научный режим" if beta else "обычный режим"
    ctx, pg = await device(browser, url, seed(beta, due=0), EMAIL, {"beta": beta})
    await home(pg, url)
    await pg.evaluate("location.hash='#/daily'"); await pg.wait_for_selector("#go"); await pg.click("#go")
    # две карточки - каждый раз неверно (и на возвратах), остальные - верно
    while await answer_q(pg, lambda c: c not in ("c0", "c1")): pass
    await pg.wait_for_timeout(400)
    srv = await server_get(pg)
    miss = srv.get(f"users/{UID}/progress/s1", {}).get("miss", {})
    check(any(v > 0 for v in miss.values()), f"[{tag}] ежедневный тест: были ошибки ({sum(miss.values())})")
    txt, badges = await home(pg, url)
    check("Повторение на сегодня" in txt, f"[{tag}] после теста с ошибками есть «Повторение на сегодня»")
    n = await do_review(pg)
    txt, badges = await home(pg, url)
    check(n > 0 and "Повторение на сегодня" not in txt and not badges, f"[{tag}] ошибки теста повторены верно ({n}) - счётчик пуст, меток нет")
    await pg.reload(); txt, badges = await home(pg, url)
    check("Повторение на сегодня" not in txt and not badges, f"[{tag}] после перезагрузки счётчик пуст")
    check(not pg.errs, f"[{tag}] нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def scenario_trainer(browser, url, mode):
    """Научный режим: тренажёр с ошибками и верными ответами на возвратах → счётчик «на сегодня» пуст;
    карточка, на которую так и не ответили верно, остаётся в счётчике."""
    ctx, pg = await device(browser, url, seed(True), EMAIL, {"beta": True, "hzInput": True})
    await home(pg, url)
    for never in (None, "c1"):
        await pg.evaluate(f"location.hash='#/study/s1/{mode}'")
        if mode == "cards":
            await pg.wait_for_selector("#card")
            for k in range(len(WORDS)):   # первые две - «Не вспомнил», затем «Повторить невыученные» - «Вспомнил»
                await pg.click(f"[data-cg='{1 if k < 2 else 3}']"); await pg.wait_for_timeout(30)
            await pg.click("#ag"); await pg.wait_for_timeout(100)
            while await pg.query_selector("[data-cg]"):
                await pg.click("[data-cg='3']"); await pg.wait_for_timeout(30)
            n = len(WORDS) + 2
        else:
            await pg.wait_for_selector("#go")
            b = await pg.query_selector("[data-o='n'][data-v='all']")
            if b: await b.click()
            await pg.click("#go"); await pg.wait_for_selector("#qp")
            seen = {}
            def decide(c):
                seen[c] = seen.get(c, 0) + 1
                if c == never: return False
                return not (int(c[1:]) < DUE and seen[c] == 1)   # просроченные - сначала ошибка, на возврате верно
            n = 0
            for _ in range(60 if mode == "endless" else 200):
                if not await answer_q(pg, decide): break
                n += 1
            if mode == "endless": await pg.click("#stop")
        await pg.wait_for_timeout(500)
        txt, badges = await home(pg, url)
        if never:
            check("Повторение на сегодня" in txt and "1 карточка ждёт" in txt, f"[{mode}] карточка без верного ответа осталась в «Повторении на сегодня»")
        else:
            check(n > 0 and "Повторение на сегодня" not in txt and not badges, f"[{mode}] после занятия с ошибками и верными возвратами ({n} ответов) счётчик пуст, меток нет")
        if mode == "cards": break
    check(not pg.errs, f"[{mode}] нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with fake_site() as url:
            for beta in (True, False):
                await scenario_review(browser, url, beta)
                await scenario_daily(browser, url, beta)
            for mode in ("test", "write", "tones", "endless", "cards"):
                await scenario_trainer(browser, url, mode)
        await browser.close()
    sys.exit(check.finish("ИТОГ (научный режим)"))

if __name__ == "__main__":
    asyncio.run(main())
