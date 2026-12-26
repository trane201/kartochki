"""Расписания повторения (SM-2 и FSRS): единое правило учёта ответа во всех тренажёрах. Демо-режим, часы страницы - свои.

    python tests/test_schedule.py            # все части
    python tests/test_schedule.py p1 p3      # только указанные
"""
import asyncio, datetime, json, sys
from playwright.async_api import async_playwright
from helpers import IPHONE, OVERFLOW, PROG_KEY, Checks, answer_q, demo_page, launch, put_set, server
from settle import next_q, settle

check = Checks()
AT = datetime.datetime(2026, 6, 10, 12, 0, tzinfo=datetime.timezone.utc)
MS, DAY = int(AT.timestamp() * 1000), 86400000
T = MS // DAY   # номер дня (тесты идут в поясе UTC)
STATS_KEY = "kartochki_stats_v1"
en = lambda n, a=0: [{"id": f"c{i}", "t": f"word{i}", "d": f"слово {i}"} for i in range(a, a + n)]
fs = lambda last, stab, **x: {"due": MS + (last + stab) * DAY, "stab": stab, "diff": 5, "reps": 3, "lapses": 0, "state": 2, "last": MS + last * DAY, "step": 0, **x}
sm = lambda due, i, **x: {"reps": 3, "int": i, "ease": 2.5, "lapses": 0, "due": T + due, **x}
def new(r):
    """Запись новой логики: метка версии алгоритма (без неё длинные сроки при чтении ограничиваются)."""
    return {**r, "v": f"2:{r['due']}"}
fday = lambda x: x["due"] // DAY - T
FS_DAYS = lambda p: {k: fday(x) for k, x in p.get("fsrs", {}).items()}
SM_DAYS = lambda p: {k: x["due"] - T for k, x in p.get("srs", {}).items()}


async def page(b, url, cards, beta=False, prog=None, stats=None, settings=None, **ls):
    b2 = b.new_context
    async def nc(**k): return await b2(**{**k, "timezone_id": "UTC"})
    b.new_context = nc
    try: ctx, pg = await demo_page(b, IPHONE[1], IPHONE[2])
    finally: b.new_context = b2
    await pg.clock.set_system_time(AT)
    init = {"kartochki_settings": {"beta": beta, "sound": False, **(settings or {})}, **ls}
    if prog: init[PROG_KEY] = {"s1": {"known": [], **prog}}
    if stats: init[STATS_KEY] = stats
    await pg.goto(url + "#/help")
    await pg.evaluate("o=>{ for(const [k,v] of Object.entries(o)) localStorage.setItem(k,JSON.stringify(v)); }", init)
    await pg.evaluate(put_set("s1", cards, "Набор", lang="en"))
    await pg.goto(url + "#/"); await pg.reload(); await settle(pg)
    return ctx, pg


async def prog(pg):
    await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())")
    return json.loads(await pg.evaluate(f"localStorage.getItem('{PROG_KEY}')") or "{}").get("s1", {})


async def tick(pg, sec):
    """Прошло sec секунд на часах страницы."""
    await pg.clock.set_system_time(datetime.datetime.fromtimestamp(await pg.evaluate("Date.now()") / 1000 + sec, datetime.timezone.utc))


async def begin(pg, h, wait="#qp", opts=None):
    if await pg.evaluate("location.hash") == h: await pg.evaluate("location.hash='#/'"); await settle(pg)
    await pg.evaluate(f"location.hash={json.dumps(h)}"); await pg.wait_for_selector("#go"); await settle(pg)
    for sel in opts or []:
        if await pg.query_selector(sel): await pg.click(sel); await settle(pg)
    await pg.click("#go"); await pg.wait_for_selector(wait)

yes = lambda c: True


async def p1(b, url):
    ctx, pg = await page(b, url, en(10), beta=True)
    await begin(pg, "#/study/s1/endless")
    for _ in range(80): await answer_q(pg, yes)
    await pg.click("#stop"); d = FS_DAYS(await prog(pg))
    check(len(d) == 10 and all(1 <= x <= 3 for x in d.values()), f"1. научный «Бесконечный»: 10 новых, 80 верных за день - показ через 1-3 дня {sorted(d.values())}")
    d = SM_DAYS(await prog(pg)); check(len(d) == 10 and set(d.values()) == {1}, f"1. то же по обычному расписанию - завтра {sorted(d.values())}")
    check(not pg.errs, f"1. без ошибок {pg.errs[:1]}"); await ctx.close()


async def p2(b, url):
    ctx, pg = await page(b, url, en(10)); seen = []
    for _ in range(4):
        await begin(pg, "#/daily")
        while await answer_q(pg, yes): pass
        seen.append(max(SM_DAYS(await prog(pg)).values()))
    check(seen == [1, 1, 1, 1], f"2. обычный режим: ежедневный тест 4 раза за день, всё верно - срок завтра {seen}")
    check(not pg.errs, f"2. без ошибок {pg.errs[:1]}"); await ctx.close()


async def p3(b, url):
    for beta in (True, False):
        tag = "научный" if beta else "обычный"
        ctx, pg = await page(b, url, en(6), beta=beta, kartochki_write_opts2={"dir": "wtd", "n": "all"})
        await begin(pg, "#/study/s1/write"); n = 0
        while await pg.query_selector("#ans") and n < 30:
            await pg.fill("#ans", "совсем не то"); await pg.click("#chk"); await next_q(pg, "#ovr"); await settle(pg); n += 1
        txt, p = await pg.inner_text("main"), await prog(pg)
        check(n == 6 and "100%" in txt and "6 из 6" in txt and "Ошибки" not in txt, f"3. {tag}, «Ввод»: «засчитать» на всех - 100%, ошибок и возвратов нет (вопросов {n}, {txt.splitlines()[1:4]})")
        fd, sd = FS_DAYS(p), SM_DAYS(p)
        check(len(fd) == 6 and min(fd.values()) >= 1 and len(sd) == 6 and min(sd.values()) >= 1, f"3. {tag}: на сегодня не осталось ни одной {fd} {sd}")
        check(not any(p.get("miss", {}).values()) and not any(p.get("missAt", {}).values()) and all(x["lapses"] == 0 for x in [*p["srs"].values(), *p["fsrs"].values()]), f"3. {tag}: отметки ошибок сняты {p.get('miss')} {p.get('missAt')}")
        st = json.loads(await pg.evaluate(f"localStorage.getItem('{STATS_KEY}')"))["days"]
        check([(v["n"], v["ok"]) for v in st.values()] == [(6, 6)], f"3. {tag}: в статистике 6 верных из 6 {st}")
        await pg.evaluate("location.hash='#/'"); await settle(pg)
        check("карточек ждут" not in await pg.inner_text("main") and not pg.errs, f"3. {tag}: на главной к повторению 0 {pg.errs[:1]}"); await ctx.close()


async def p4(b, url):
    old = {"fsrs": {"c0": new(fs(-6, 5)), "c1": new(fs(-6, 5))}, "srs": {"c0": new(sm(-1, 5)), "c1": new(sm(-1, 5))}}
    for name, pr, first in (("новая", None, True), ("только что забытая", old, False)):
        got = []
        for how in ("1 с", "30 с", "свёрнут на 10 минут"):
            ctx, pg = await page(b, url, en(2), beta=True, prog=pr, kartochki_test_opts={"dir": "td", "n": "all"})
            await begin(pg, "#/study/s1/test")
            if not first:   # сначала забыли обе, на возврате - верно
                for _ in range(2): await tick(pg, 5); await answer_q(pg, lambda c: False)
            for _ in range(2):
                if how == "свёрнут на 10 минут":
                    await pg.evaluate("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true}); document.dispatchEvent(new Event('visibilitychange'))")
                await tick(pg, {"1 с": 1, "30 с": 30}.get(how, 600))
                await pg.evaluate("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true}); document.dispatchEvent(new Event('visibilitychange'))")
                await answer_q(pg, yes)
            p = await prog(pg); got.append({k: (round(x["stab"], 2), x["state"], fday(x)) for k, x in sorted(p["fsrs"].items())}); await ctx.close()
        check(got[0] == got[1] == got[2] and all(x[1] == 2 and x[2] >= 1 for g in got for x in g.values()), f"4. {name} карточка: ответ через 1 с, 30 с и после 10 минут в фоне - одно и то же, не «на сегодня» {got}")


PLAN = "fn=>Promise.all([import('./js/daily.js'),import('./js/srs.js').then(m=>m.loadFSRS())]).then(async([m])=>{ const d=await m.loadDailyDeck(), p=m[fn](d); return {N:p.N,ids:p.items.map(x=>x.c.id),parts:p.parts,rest:p.rest}; })"

async def p5(b, url):
    """90 изученных: 40 просрочены (c0 - сильнее всех относительно интервала), у 40 других - старые ошибки (год назад), 10 новых."""
    srs = {f"c{i}": new(sm(-20 if i == 0 else -1 - i % 3, 10 if i == 0 else 20)) for i in range(40)} | {f"c{i}": new(sm(30 + i, 50)) for i in range(40, 90)}
    fsr = {k: new(fs(-x["int"] + x["due"] - T, x["int"])) for k, x in srs.items()}
    miss = {f"c{i}": 9 for i in range(40, 80)} | {"c85": 2}; at = {f"c{i}": T - 300 for i in range(40, 80)} | {"c85": T - 2}
    ctx, pg = await page(b, url, en(100), prog={"srs": srs, "fsrs": fsr, "miss": miss, "missAt": at})
    r = await pg.evaluate(PLAN, "dailyPlanNormal"); ids = r["ids"]; due = [i for i in ids if int(i[1:]) < 40]
    check(len(set(due)) == 40 and ids[0] == "c0", f"5. ежедневный тест, обычный режим: все 40 просроченных в тесте, первая - самая просроченная ({len(set(due))}, {ids[:3]})")
    check(r["N"] == 50 and ids[40] == "c85" and r["parts"] == {"due": 40, "errors": 1, "fresh": 9, "seen": 0} and r["rest"] == 0, f"5. 40 просроченных + 1 недавняя ошибка (сразу после них) + 10 новых, но не больше 50 ({r['N']}, {r['parts']}, {ids[40:]})")
    check(not [i for i in ids if 40 <= int(i[1:]) < 80], "5. карточки со старыми ошибками в тест не попадают вечно")
    await ctx.close()
    few = {k: v for k, v in srs.items() if int(k[1:]) in range(5, 10) or int(k[1:]) >= 40}
    ctx, pg = await page(b, url, en(100), prog={"srs": few, "fsrs": {k: fsr[k] for k in few}, "miss": miss, "missAt": at})
    ids = [int(i[1:]) for i in (await pg.evaluate(PLAN, "dailyPlanNormal"))["ids"]]
    isnew = lambda i: f"c{i}" not in few
    check(set(ids[:5]) == set(range(5, 10)) and ids[5] == 85 and all(map(isnew, ids[6:16])) and ids[16:] == list(range(40, 40 + len(ids) - 16)),
          f"5. порядок: просроченные, недавние ошибки, 10 новых, изученные с ближайшим сроком {ids}")
    check(not pg.errs, f"5. без ошибок {pg.errs[:1]}"); await ctx.close()


async def review(pg, n, g=2):
    out = []
    for _ in range(n):
        if not await pg.query_selector("#sh"): break
        out.append(int((await pg.inner_text(".face.front")).split("word")[1].split()[0]))
        await pg.click("#sh"); await pg.click(f"[data-g='{g}']"); await settle(pg)
    return out


async def p6(b, url):
    """60 просроченных: чем меньше номер, тем срочнее."""
    srs = {f"c{i}": new(sm(-(60 - i), 10)) for i in range(60)}; fsr = {f"c{i}": new(fs(-10 - (60 - i), 10)) for i in range(60)}
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        ctx, pg = await page(b, url, en(70), beta=beta, prog={"srs": srs, "fsrs": fsr})
        await begin(pg, "#/study/s1/review", "#sh", ["[data-o='size'][data-v='20']"])
        a = await review(pg, 100)
        check(len(a) == 20 and sorted(a) == list(range(20)) and a != sorted(a), f"6. «Повторение», {tag}: порция 20 - самые срочные, внутри перемешаны {a[:25]}")
        t = await pg.inner_text("main"); more = await pg.query_selector("#more")
        check("Ещё 40" in t and "На сегодня хватит" in t, f"6. {tag}: в конце порции «Ещё 40, продолжить» и «На сегодня хватит»")
        if more: await more.click(); a = await review(pg, 100); check(sorted(a) == list(range(20, 40)), f"6. {tag}: следующая порция - следующие по срочности")
        check(not pg.errs, f"6. {tag}: без ошибок {pg.errs[:1]}"); await ctx.close()


async def p7(b, url):
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        for mode, opts in (("test", {"kartochki_test_opts": {"dir": "td", "n": "all"}}), ("write", {"kartochki_write_opts2": {"dir": "wtd", "n": "all"}}), ("endless", {}), ("cards", {})):
            ctx, pg = await page(b, url, en(6), beta=beta, **opts)
            if mode == "cards":
                await pg.evaluate("location.hash='#/study/s1/cards'"); await pg.wait_for_selector("#card")
                for k in range(6): await pg.click(("[data-cg='3']" if k else "[data-cg='1']") if beta else ("#yes" if k else "#no")); await settle(pg)
            else:
                await begin(pg, f"#/study/s1/{mode}")
                got = set()   # ошибка возвращается и может прийти раньше последних карточек
                while len(got) < 6: got.add((await answer_q(pg, lambda c: c != "c0"))[0])
            p = await prog(pg); s, f = SM_DAYS(p), FS_DAYS(p)
            check(len(s) == len(f) == 6 and s["c0"] == f["c0"] == 0 and all(s[k] >= 1 and f[k] >= 1 for k in s if k != "c0"), f"7. {tag}, {mode}: ответ обновляет оба расписания, ошибка - сегодня {s} {f}")
            check(not pg.errs, f"7. {tag}, {mode}: без ошибок {pg.errs[:1]}"); await ctx.close()


async def p8(b, url):
    ctx, pg = await page(b, url, en(1), prog={"srs": {"c0": new(sm(-1, 5))}, "fsrs": {"c0": new(fs(-6, 5))}})
    await begin(pg, "#/study/s1/review", "#sh"); await review(pg, 4, 0); p = await prog(pg); x, y = p["srs"]["c0"], p["fsrs"]["c0"]
    check(x["lapses"] == 1 and abs(x["ease"] - 2.3) < 1e-9 and x["due"] == T and p["miss"]["c0"] == 4, f"8. 4 ошибки за день: ease и lapses меняет только первая {x}")
    check(y["lapses"] == 1 and fday(y) == 0, f"8. в научном расписании - один провал, карточка на сегодня {y}")
    await review(pg, 1);
    p = await prog(pg); check(p["srs"]["c0"]["due"] == T + 1 and fday(p["fsrs"]["c0"]) >= 1, f"8. после верного ответа - завтра или позже {p['srs']['c0']}")
    check(not pg.errs, f"8. без ошибок {pg.errs[:1]}"); await ctx.close()


async def intro(pg, h="#/study/s1/review"):
    if await pg.evaluate("location.hash") == h: await pg.evaluate("location.hash='#/'"); await settle(pg)
    await pg.evaluate(f"location.hash={json.dumps(h)}"); await pg.wait_for_selector("#go"); await settle(pg)
    return await pg.evaluate("({n:document.querySelector('[data-o=n].on')?.dataset.v,size:document.querySelector('[data-o=size].on')?.dataset.v,go:document.querySelector('#go').innerText,late:!!document.querySelector('#latenote')})")


async def new_day(b, url):
    """Новые - до 10 в день на человека; порция и новые по умолчанию; срок под кнопкой = записанный срок."""
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        ctx, pg = await page(b, url, en(60), beta=beta); r = await intro(pg)
        check(r["n"] == "10" and r["size"] == "20" and r["go"] == "Начать (10)", f"новые, {tag}: по умолчанию 10, порция 20 {r}")
        await pg.click("#go"); await pg.click("#sh"); lab = await pg.evaluate("[...document.querySelectorAll('[data-g] small')].map(x=>x.innerText)")
        c = int((await pg.inner_text(".face.front")).split("word")[1].split()[0]); await pg.click("[data-g='3']"); await settle(pg); p = await prog(pg)
        d = fday(p["fsrs"][f"c{c}"]) if beta else p["srs"][f"c{c}"]["due"] - T
        want = f"{d} д" if d < 7 else f"{round(d / 7)} нед"
        check(lab[3] == want and lab[0] == ("сегодня" if beta else "сейчас"), f"новые, {tag}: под «Легко» - {lab[3]}, записано {d} дн. ({lab})")
        await review(pg, 5); r = await intro(pg); check(r["n"] == "4", f"новые, {tag}: сегодня начато 6 - осталось 4 {r}")
        await pg.click("[data-o='n'][data-v='20']"); r = await pg.inner_text("#go"); check(r == "Начать (20)", f"новые, {tag}: выбрать больше можно ({r})")
        await begin(pg, "#/study/s1/test"); await answer_q(pg, yes); check(not pg.errs, f"новые, {tag}: тест по новому набору не ограничен {pg.errs[:1]}")
        await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())")   # колода теста читает сохранённое: при переходе по сайту это происходит само
        n = await pg.evaluate("fn=>Promise.all([import('./js/daily.js'),import('./js/stats.js')]).then(async([m,s])=>{ const d=await m.loadDailyDeck(), p=m[fn](d); return [new Set(p.items.map(x=>x.c).filter(d.isNew)).size, 10-s.newToday()]; })", "dailyPlanBeta" if beta else "dailyPlanNormal")
        check(n[0] == n[1] <= 4, f"новые, {tag}: ежедневный тест берёт остаток дневной нормы {n}")
        await intro(pg); await pg.click("#go"); await review(pg, n[1]); await intro(pg); r = await intro_state(pg); t = await pg.inner_text("main")
        check(r["n"] == "0" and "Сегодня вы уже начали 10 новых карточек" in t and not await pg.evaluate(OVERFLOW), f"новые, {tag}: норма набрана - есть пояснение, а не просто неактивная кнопка {r}")
        await ctx.close()
    # просрочено больше порции - новые 0 и объяснение; порция - медиана ответов в день
    srs = {f"c{i}": new(sm(-1 - i, 10)) for i in range(50)}; ds = lambda k: (AT - datetime.timedelta(days=k)).strftime("%Y-%m-%d")
    ctx, pg = await page(b, url, en(70), prog={"srs": srs}, stats={"days": {ds(k): {"n": n, "ok": 1} for k, n in ((1, 30), (2, 36), (3, 200))}, "daily": {}}); r = await intro(pg)
    check(r == {"n": "0", "size": "35", "go": "Начать (35)", "late": True}, f"порция - медиана 35, просрочено больше неё: новых 0, есть объяснение {r}")
    check(not await pg.evaluate(OVERFLOW), "настройки «Повторения» помещаются на 390 px")
    await pg.click("[data-o='size'][data-v='1000000']"); r = await intro_state(pg); check(r["go"] == "Начать (60)" and not r["late"], f"порция «Все» - 50 к повторению и 10 новых {r}")
    await pg.click("#go"); kinds = []
    for _ in range(60):
        kinds.append("новая" in await pg.inner_text(".study-top")); await pg.click("#sh"); await pg.click("[data-g='2']")
    at = [i for i, x in enumerate(kinds) if x]; gaps = [b - a for a, b in zip(at, at[1:])]
    check(len(at) == 10 and max(gaps) <= 7 and min(gaps) >= 4 and "Готово!" in await pg.inner_text("main") and not pg.errs, f"новые - равномерно между повторениями {at} {pg.errs[:1]}"); await ctx.close()


intro_state = lambda pg: pg.evaluate("({n:document.querySelector('[data-o=n].on')?.dataset.v,go:document.querySelector('#go').innerText,late:!!document.querySelector('#latenote')})")


async def match(b, url):
    """«Подбор»: расписание не меняется, ошибка отмечена, в научном режиме пары - из подошедших и недавно ошибочных."""
    fsr = {f"c{i}": new(fs(-6 if i < 4 else -1, 5)) for i in range(20)}; srs = {k: new(sm(fday(x), 5)) for k, x in fsr.items()}
    ctx, pg = await page(b, url, en(20), beta=True, prog={"srs": srs, "fsrs": fsr, "miss": {"c9": 1, "c12": 3}, "missAt": {"c9": T - 2, "c12": T - 40}}); seen = set()
    for _ in range(3):
        await pg.evaluate("location.hash='#/'"); await settle(pg); await pg.evaluate("location.hash='#/study/s1/match'"); await pg.wait_for_selector(".mt"); await settle(pg)
        t = await pg.evaluate("[...document.querySelectorAll('.mt')].map(x=>x.innerText.trim())"); ids = {int(x[4:]) for x in t if x.startswith("word")}
        check(len(ids) == 6 and {0, 1, 2, 3, 9} <= ids, f"«Подбор», научный: пары - подошедшие и недавно ошибочные {sorted(ids)}"); seen |= ids
    a, c = t.index("word0"), t.index("слово 1"); tiles = pg.locator(".mt"); await tiles.nth(a).click(); await tiles.nth(c).click(); await pg.wait_for_timeout(450)
    for i in sorted(ids): await tiles.nth(t.index(f"word{i}")).click(); await tiles.nth(t.index(f"слово {i}")).click()
    await pg.wait_for_selector("#ag"); p = await prog(pg)
    check(p["srs"] == srs and p["fsrs"] == fsr, "«Подбор»: расписания не изменились")
    check(p["miss"].get("c1", 0) + p["miss"].get("c0", 0) == 1 and T in p["missAt"].values() and not pg.errs, f"«Подбор»: ошибка в паре отмечена {p['miss']} {pg.errs[:1]}"); await ctx.close()


async def stats(b, url):
    """Статистика: сравнение режимов - только тесты новой логики; строка о личной поправке."""
    run = lambda mode, acc, **x: {"mode": mode, "n": 30, "acc": acc, "retN": 10, "retOk": 9, "t": acc, **x}; day = AT.strftime("%Y-%m-%d")
    st = {"days": {day: {"n": 5, "ok": 5}}, "daily": {day: {"runs": [run("normal", 11), run("beta", 77, v=2)]}}, "cal": {"18_0": {"n": 1000, "ok": 840}}}
    old = {"srs": {"c0": sm(60, 63)}, "fsrs": {"c0": fs(-3, 63)}}
    ctx, pg = await page(b, url, en(3), beta=True, stats=st, prog=old); await pg.evaluate("location.hash='#/stats'"); await pg.wait_for_selector(".cmp"); t = await pg.inner_text("main")
    check("77%" in t and "11%" not in t and t.count("тестов ещё не было") == 1, "«Сравнение режимов» - только тесты с новой логикой")
    check("Сайт рассчитывал, что вы вспомните 90%, на деле - 84%. Интервалы сокращены" in t, f"строка о личной поправке {await pg.inner_text('#calib')}")
    p = await prog(pg); check(p["srs"] == old["srs"] and p["fsrs"] == old["fsrs"], "завышенные сроки в базе не переписываются, пока нет ответа")
    r = await pg.evaluate("import('./js/deck.js').then(async m=>{ const d=await m.loadDeck('s1'), c=d.cards[0]; return [d.srs(c).int,d.srs(c).due,d.fsrsState(c).stab]; })")
    check(r == [14, T + 11, 14], f"старая запись при чтении ограничена 14 днями {r}")
    await ctx.close()
    ctx, pg = await page(b, url, en(3), beta=True, stats={**st, "cal": {"18_0": {"n": 100, "ok": 90}}}); await pg.evaluate("location.hash='#/stats'"); await pg.wait_for_selector("#calib"); t = await pg.inner_text("#calib")
    check("Осталось 200" in t and not pg.errs and not await pg.evaluate(OVERFLOW), f"до 300 ответов - сколько осталось: {t}"); await ctx.close()


PARTS = {f.__name__: f for f in (p1, p2, p3, p4, p5, p6, p7, p8, new_day, match, stats)}

async def main():
    names = sys.argv[1:] or list(PARTS)
    async with async_playwright() as p:
        b = await launch(p)
        with server() as url:
            for n in names:
                print(f"--- {n}")
                try: await PARTS[n](b, url)
                except Exception as e: check(False, f"{n}: тест прерван - {type(e).__name__}: {str(e)[:300]}")
        await b.close()
    sys.exit(check.finish("ИТОГ (расписания повторения)"))

if __name__ == "__main__": asyncio.run(main())
