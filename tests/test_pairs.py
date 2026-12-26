"""«Что я путаю» (версия 3.1, js/pairs.js, js/views/pairs.js, js/trainers/pairs.js) - поддельный Firebase.

1. page: список пар (китайский, английский, «не язык»), удалённое слово, «Больше не путаю», ссылки на главной, странице набора и в статистике.
2. go: тренажёр - два варианта, счётчики, разбор ошибки, расписания не меняются, пара записана один раз, ошибка у карточки, статистика поверх занятия.
3. plain: второе слово пары в обычном тесте и в ежедневном тесте (оба режима), верное различение записывается вместе со статистикой.
4. sync: другое устройство, пара удалена там; без сети; демо-режим и гость - раздела нет.
5. looks: 390 px и компьютер, светлая и тёмная тема - ничего не вылезает за край.

    python tests/test_pairs.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import DESKTOP, IPHONE, OVERFLOW, Checks, answer_q, demo_page, launch, put_set, server
from fakefb import device, fake_site, server_get, uid_of

check = Checks()
SHOTS = os.environ.get("SHOTS")
A = "mix@example.com"; U = uid_of(A); M = f"users/{U}/meta/mix"
ZH = [("那", "nà", "тот, та"), ("哪", "nǎ", "какой, который"), ("买", "mǎi", "покупать"), ("卖", "mài", "продавать"), ("他", "tā", "он"), ("她", "tā", "она"),
      ("请", "qǐng", "просить; пожалуйста"), ("情", "qíng", "чувство"), ("老师", "lǎoshī", "учитель"), ("老实", "lǎoshi", "честный"), ("狗", "gǒu", "собака"), ("茶", "chá", "чай"), ("它", "tā", "он; оно"), ("山", "shān", "гора")]
EN = [("affect", "əˈfekt", "влиять"), ("effect", "ɪˈfekt", "результат, эффект"), ("dog", "dɒɡ", "собака"), ("house", "haʊs", "дом"), ("cat", "kæt", "кот"), ("tree", "triː", "дерево")]
NO = [("Стрептококк", "", "грамположительный кокк, образует цепочки"), ("Стафилококк", "", "грамположительный кокк, образует гроздья"), ("Рим", "", "столица Италии"), ("Осло", "", "столица Норвегии")]
cards = lambda rows, pre: [{"id": f"{pre}{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(rows)]
sset = lambda title, lang, rows, pre, **x: {"title": title, "lang": lang, "ownerId": U, "public": False, "shared": False, "createdAt": 1, "updatedAt": 1, "cards": cards(rows, pre), **x}
TODAY = "import('./js/util.js').then(m=>m.today())"
key = lambda a, b: "|".join(sorted([a, b]))


def pair(a, b, k="zh", n=2, s=0, at=0, **x):
    a, b = sorted([a, b]); return {f"{a}|{b}": {"a": a, "b": b, "k": k, "n": n, "s": s, "at": at, **x}}


def base(today, *pairs):
    d = {"sets/z": sset("Китайский", "zh", ZH, "z"), "sets/z2": sset("Ещё китайский", "zh", ZH[:2], "y"), "sets/e": sset("English", "en", EN, "e"), "sets/n": sset("Медицина", "none", NO, "n"),
         f"users/{U}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
    if pairs: d[M] = {"pairs": {k: v for p in pairs for k, v in p.items()}}
    return d


async def day(b, url):
    ctx, pg = await demo_page(b, IPHONE[1], True); await pg.goto(url); t = await pg.evaluate(TODAY); await ctx.close(); return t


def all_pairs(t):
    return [pair("那", "哪", n=4, s=1, at=t, ), pair("买", "卖", n=1, at=t - 1), pair("他", "她", n=2, at=t - 2, r=1, rd=t - 1), pair("请", "情", n=3, at=t - 3, r=2, rd=t - 1),
            pair("affect", "effect", "en", n=3, s=2, at=t - 4), pair("Стрептококк", "Стафилококк", "none", n=2, at=t - 5), pair("他", "它", n=2, at=t - 6),
            # не показываются: разные слова с одной ошибкой, снятая, старая, слова больше нет, другой тип
            pair("狗", "茶", n=1, at=t), pair("老师", "老实", n=5, s=5, at=t - 9, r=3, rd=t - 1), pair("山", "茶", n=9, s=9, at=t - 60), pair("那", "鱼", n=5, at=t), pair("那", "哪里", "ja", n=5, at=t)]


async def shot(pg, name, full=False):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await settle(pg); await pg.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=full)


async def go(pg, url, h, sel=None):
    await pg.evaluate("h=>{ location.hash=h; }", h) if pg.url.startswith(url.rsplit("/", 1)[0]) else await pg.goto(url + h)
    if sel: await pg.wait_for_selector(sel)
    await settle(pg)


async def flush(pg):
    await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(250); return await server_get(pg)


async def part_page(b, url, t):
    ctx, pg = await device(b, url, base(t, *all_pairs(t)), user=A)
    await go(pg, url, "#/", ".setcard"); await pg.wait_for_selector("#mixl:not([hidden])"); txt = await pg.inner_text("#mixl"); check(txt == "Что я путаю: 7 пар", f"строка на главной: {txt!r}")
    await pg.reload(); await pg.wait_for_selector(".setcard"); check(await pg.evaluate("document.querySelector('#mixl')?.textContent") == "Что я путаю: 7 пар", "после перезагрузки строка - сразу, с прошлым числом")
    await pg.click("#mixl"); await pg.wait_for_selector(".pair"); await settle(pg)
    got = await pg.evaluate("[...document.querySelectorAll('.pair')].map(p=>p.dataset.p)")
    check(got == [key("那", "哪"), key("买", "卖"), key("他", "她"), key("请", "情"), "affect|effect", key("Стрептококк", "Стафилококк"), key("他", "它")], f"только активные пары с существующими словами, свежие раньше {got}")
    rows = await pg.evaluate("[...document.querySelectorAll('.pair')].map(p=>({n:p.querySelector('.pr-n')?.textContent||'',own:[...p.querySelectorAll('.own')].map(x=>x.firstChild.textContent.trim()).join(),x:p.querySelectorAll('.pr-x').length,spk:p.querySelectorAll('.spk').length,f:p.querySelector('.pr-f span').textContent}))")
    check(rows[0]["n"] == "Тон: 3-й и 4-й" and rows[0]["own"] == "口", f"那 / 哪: {rows[0]}"); check(rows[1]["own"] == "十", f"买 / 卖: {rows[1]}")
    check(rows[2]["n"] == "Звучат одинаково" and "верно: 1 из 3" in rows[2]["f"], f"他 / 她: {rows[2]}"); check(rows[4]["x"] == 0 and rows[4]["spk"] == 2, f"английский - без разбора {rows[4]}"); check(rows[5]["x"] == 0 and rows[5]["spk"] == 0, f"«не язык» - без разбора и озвучки {rows[5]}")
    check("вопросов не будет" in rows[6]["n"] and "вопросов не будет" not in rows[2]["n"] + rows[5]["n"], f"他 / 它 - только для просмотра {rows[6]['n']}")
    check(await pg.evaluate("[...document.querySelectorAll('.pair')].every(p=>{ const [a,b]=p.querySelectorAll('.pr-d'); return Math.abs(a.getBoundingClientRect().top-b.getBoundingClientRect().top)<2; })"), "строки колонок на одной высоте")
    await shot(pg, "список", True)
    await pg.click(".pair >> nth=0 >> .pr-del"); await pg.wait_for_function("document.querySelectorAll('.pair').length===6"); await pg.wait_for_timeout(200); s = (await server_get(pg))[M]["pairs"]
    check(key("那", "哪") not in s and len(s) == 11, "«Больше не путаю»: удалена только эта пара")
    await go(pg, url, "#/set/z", "#ctab"); await pg.wait_for_selector("#mixl:not([hidden])"); check(await pg.inner_text("#mixl") == "Что я путаю: 6 пар", "ссылка на странице набора"); await shot(pg, "набор", True)
    await go(pg, url, "#/stats", ".tiles"); await pg.wait_for_selector("#mixs:not([hidden])"); await pg.click("#mixs"); await pg.wait_for_selector(".pair"); check(True, "ссылка в статистике")
    for _ in range(4): await pg.click(".pair >> nth=0 >> .pr-del"); await settle(pg)
    await go(pg, url, "#/", ".setcard"); await pg.wait_for_function("document.querySelector('#mixl')?.textContent.includes('2 пары')"); check(await pg.evaluate("document.querySelector('.hlinks').offsetHeight") == 0 or await pg.query_selector("#mixl[hidden]") is not None, "меньше трёх пар - строки на главной нет")
    await go(pg, url, "#/mix", ".pair")
    for _ in range(2): await pg.click(".pair >> nth=0 >> .pr-del"); await settle(pg)
    check(await pg.query_selector(".rempty") is not None and await pg.query_selector("#pgo") is None, "пустой список"); await shot(pg, "пусто")
    await go(pg, url, "#/mix/go"); check(await pg.evaluate("location.hash") == "#/mix", "занятие без пар - возврат к списку")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_go(b, url, t):
    d = base(t, *all_pairs(t)); prog = {f"z{k}": {"reps": 2, "int": 3, "ease": 2.5, "lapses": 0, "due": t, "ed": 0, "v": 2} for k in range(8)}
    d[f"users/{U}/progress/z"] = {"known": [], "srs": prog, "title": "x"}
    ctx, pg = await device(b, url, d, user=A); await go(pg, url, "#/mix", ".pair"); await pg.click("#pgo"); await pg.wait_for_selector("#qp"); await settle(pg)
    before = (await server_get(pg))[f"users/{U}/progress/z"]; seen, wrong, last, shown = {}, None, None, 0
    for i in range(60):
        q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');if(!e)return null;const q=e.__q;return {id:q.card.id,t:q.card.t,type:q.type,opts:q.options,pair:[q.it.x.a.t,q.it.x.b.t],cnt:document.querySelector('#qcnt').textContent}})()")
        if not q: break
        if len(q["opts"]) != 2 or q["pair"] == last: check(False, f"вопрос {i}: {q}")
        if set(q["pair"]) == {"他", "她"} and q["type"] == "lt": check(False, "одинаково звучащие слова - на слух")
        if set(q["pair"]) == {"他", "它"}: check(False, "пара без вопросов попала в занятие")
        last = q["pair"]; seen.setdefault(tuple(last), []).append((q["t"], q["type"]))
        bad = wrong is None and set(last) == {"买", "卖"}
        if bad: wrong = (i, q); await shot(pg, "вопрос")
        await answer_q(pg, lambda c: not bad, nxt=False); await settle(pg)
        if bad:
            fb = await pg.evaluate("({n:document.querySelectorAll('#fb .pr .pr-c').length,own:[...document.querySelectorAll('#fb .own')].map(x=>x.firstChild.textContent.trim()).join(),mx:document.querySelectorAll('#fb .mx-h').length,first:document.querySelector('#fb .pr-t .hzp')?.textContent,txt:document.querySelector('#fb').innerText})")
            check(fb["n"] == 2 and fb["own"] == "十" and not fb["mx"] and fb["first"] == q["t"], f"после ошибки - оба слова рядом с отличием, без «Вы выбрали» {fb}"); await shot(pg, "разбор-ошибки")
        elif not shown: shown = 1; check(not await pg.query_selector("#fb .pr"), "верный ответ - без разбора пары"); await shot(pg, "верно")
        if i == 3:
            await pg.click("#hstats"); await pg.wait_for_selector("#sheet .tiles"); await settle(pg); check(await pg.query_selector("#qp") is not None and await pg.evaluate("location.hash") == "#/mix/go", "статистика открылась поверх занятия"); await pg.click("#shok")
        await next_q(pg); await pg.wait_for_timeout(30)
    await settle(pg); n = sum(map(len, seen.values()))
    check(await pg.query_selector(".score") is not None and 18 <= n <= 24, f"итог после {n} вопросов"); check(len(seen) == 6 and all(len({t for t, _ in v}) == 2 for v in seen.values()), f"все пары, о каждом слове спросили {seen}"); await shot(pg, "итог")
    s = await flush(pg); p = s[M]["pairs"]; after = s[f"users/{U}/progress/z"]
    check(after.get("srs") == before["srs"] and not after.get("fsrs"), "оба расписания не изменились"); check(after.get("miss") == {wrong[1]["id"]: 1} and after.get("missAt") == {wrong[1]["id"]: t}, f"ошибка отмечена у карточки {after.get('miss')}")
    k = key("买", "卖"); check(p[k]["n"] == 2 and p[k]["s"] == 0 and p[k]["at"] == t and not (p[k].get("rd", 0) > t), f"пара при ошибке записана один раз {p[k]}")
    k = key("那", "哪"); check(p[k]["n"] == 4 and "r" not in p[k], f"сегодня ошибались - день в счёт не идёт {p[k]}"); k = key("他", "她"); check([p[k]["n"], p[k]["at"], p[k]["r"], p[k]["rd"]] == [2, t - 2, 2, t], f"верный день прибавлен {p[k]}")
    k = key("请", "情"); check(p[k]["r"] == 3, "третий день - пара снята"); st = s[f"users/{U}/meta/stats"]["days"]; check(list(st.values())[0]["n"] == n and list(st.values())[0].get("nw") is None, f"ответы - в общей статистике {st}")
    check(await pg.evaluate("performance.now()>0") and len([1 for x in await pg.evaluate("window.__fsLog.filter(x=>x.op==='write').length") * [0]]) <= 4, "записей в базу мало")
    await pg.click("a[href='#/mix'] >> nth=-1"); await pg.wait_for_selector(".pair"); check(len(await pg.query_selector_all(".pair")) == 6, "снятая пара ушла из списка")
    await pg.click("#pgo"); await pg.wait_for_selector("#qp"); await pg.go_back(); await pg.wait_for_selector(".pair"); check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_plain(b, url, t):
    for beta in (False, True):
        ctx, pg = await device(b, url, base(t, pair("那", "哪", n=2, at=t - 1), pair("他", "她", n=2, at=t - 1)), user=A, settings={"beta": beta, "nOpts": "4"})
        await go(pg, url, "#/study/z/test", "#go"); await pg.wait_for_timeout(300); await pg.click(".seg [data-v='all']"); await pg.click("#go"); await pg.wait_for_selector("#qp"); hit = 0
        for _ in range(14):
            q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');if(!e)return null;const q=e.__q;return {t:q.card.t,type:q.type,opts:q.options}})()")
            if not q: break
            if q["t"] in "那哪":
                o = dict((x[0], x) for x in ZH)["哪" if q["t"] == "那" else "那"]; hit += o[{"td": 2, "dt": 0, "tp": 1, "pt": 0}[q["type"]]] in q["opts"]
            await answer_q(pg, lambda c: True)
        check(hit == 2, f"научный {beta}: второе слово пары - среди вариантов ({hit} из 2)"); s = (await flush(pg))[M]["pairs"][key("那", "哪")]; check([s["n"], s["at"], s.get("r"), s.get("rd")] == [2, t - 1, 1, t], f"обычный вопрос засчитал верный день {s}")
        await go(pg, url, "#/daily", "#go"); await pg.wait_for_timeout(200); await pg.click("#go"); await pg.wait_for_selector("#qp"); bad = 0
        for _ in range(80):
            q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');if(!e)return null;const q=e.__q;return {t:q.card.t,type:q.type,riv:(q.rivals||[]).map(x=>x.t),opts:q.options||[]}})()")
            if not q: break
            if q["t"] in ("那", "哪") and q["type"] in ("td", "dt", "tp", "pt", "lt") and len(q["riv"]) != 1: bad += 1
            if q["t"] in ("他", "她") and q["type"] == "lt" and q["riv"]: bad += 1
            await answer_q(pg, lambda c: True)
        check(bad == 0, f"ежедневный тест, научный {beta}: пара учтена, на слух одинаковые не добавлены"); check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_sync(b, url, t):
    ctx, pg = await device(b, url, base(t, *all_pairs(t)), user=A); await go(pg, url, "#/mix", ".pair")
    doc = (await server_get(pg))[M]; doc["pairs"].pop(key("那", "哪")); await pg.evaluate("([p,d])=>window.__fakeRemote(p,d)", [M, doc]); await pg.wait_for_function("document.querySelectorAll('.pair').length===6"); check(True, "пара удалена на другом устройстве - ушла из списка")
    s = (await server_get(pg))["sets/z"]; s["cards"] = [c for c in s["cards"] if c["t"] != "卖"]; s["updatedAt"] = 5; await pg.evaluate("d=>window.__fakeRemote('sets/z',d)", s); await pg.wait_for_function("document.querySelectorAll('.pair').length===5"); check(True, "слово удалено из набора - пары нет")
    await pg.click("#pgo"); await pg.wait_for_selector("#qp"); await go(pg, url, "#/mix", ".pair")   # код занятия - уже на устройстве, как у установленного сайта
    await ctx.set_offline(True); await pg.click("#pgo"); await pg.wait_for_selector("#qp"); await answer_q(pg, lambda c: True); await answer_q(pg, lambda c: False); await go(pg, url, "#/mix", ".pair"); check(True, "без сети занятие и список открываются")
    await ctx.set_offline(False); await pg.wait_for_timeout(700); check(not [e for e in pg.errs if "ERR_INTERNET" not in e], f"без ошибок {pg.errs[:2]}"); await ctx.close()
    # гость: страница просит войти; демо - раздела нет
    d = base(t, *all_pairs(t)); d["sets/z"]["public"] = True
    ctx, pg = await device(b, url, d); await go(pg, url, "#/set/z", "#ctab"); await pg.wait_for_timeout(200); check(await pg.query_selector("#mixl:not([hidden])") is None, "гость: ссылки нет"); await go(pg, url, "#/mix"); check(await pg.evaluate("location.hash") == "#/login", "гость: сначала вход"); check(not pg.errs, f"гость: без ошибок {pg.errs[:2]}"); await ctx.close()
    with server() as demo:
        ctx, pg = await demo_page(b, IPHONE[1], True); await pg.goto(demo); await pg.evaluate(put_set("z", cards(ZH, "z"), lang="zh")); await pg.evaluate("p=>localStorage.setItem('kartochki_mix_v1',JSON.stringify(p))", doc["pairs"]); await pg.reload(); await settle(pg)
        check(await pg.query_selector("#mixl") is None, "демо: строки нет"); await go(pg, demo, "#/mix"); check(await pg.evaluate("location.hash") == "#/", "демо: страница ведёт на главную"); await go(pg, demo, "#/mix/go"); check(await pg.evaluate("location.hash") == "#/", "демо: занятие тоже")
        await go(pg, demo, "#/study/z/test", "#go"); await pg.click("#go"); await answer_q(pg, lambda c: False); await go(pg, demo, "#/set/z", "#ctab"); check(not pg.errs, f"демо: без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_looks(b, url, t):
    long_ = [("乒乓球拍子", "pīngpāngqiú pāizi", "ракетка для настольного тенниса (дословно - лопатка)"), ("乒乓球桌子", "pīngpāngqiú zhuōzi", "стол для настольного тенниса")]
    for name, vp, scheme in (("390", IPHONE, "light"), ("390-тёмная", IPHONE, "dark"), ("компьютер", DESKTOP, "light"), ("компьютер-тёмная", DESKTOP, "dark")):
        d = base(t, *all_pairs(t), pair(long_[0][0], long_[1][0], n=3, at=t)); d["sets/z"]["cards"] += cards(long_, "l")
        ctx, pg = await device(b, url, d, user=A, viewport=vp); await pg.emulate_media(color_scheme=scheme)
        await go(pg, url, "#/", ".setcard"); await pg.wait_for_selector("#mixl:not([hidden])"); ok = not await pg.evaluate(OVERFLOW); await shot(pg, f"главная-{name}")
        await go(pg, url, "#/mix", ".pair"); ok = ok and not await pg.evaluate(OVERFLOW); cut = await pg.evaluate("[...document.querySelectorAll('.pr-c,.pr-c *')].filter(e=>e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).display!=='inline').length"); await shot(pg, f"список-{name}", True)
        await pg.click("#pgo"); await pg.wait_for_selector("#qp"); await answer_q(pg, lambda c: False, nxt=False); await settle(pg); ok = ok and not await pg.evaluate(OVERFLOW); await shot(pg, f"ошибка-{name}")
        check(ok and not cut and not pg.errs, f"{name}: ничего не вылезает за край ({cut}) {pg.errs[:1]}"); await ctx.close()


PARTS = {"page": part_page, "go": part_go, "plain": part_plain, "sync": part_sync, "looks": part_looks}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            t = await day(b, url)
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url, t)
        await b.close()
    sys.exit(check.finish("Что я путаю"))

if __name__ == "__main__": asyncio.run(main())
