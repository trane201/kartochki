"""«Подготовка к уроку» (версия 3.1, js/lesson.js, js/views/lesson.js, js/trainers/lesson.js, плитка в js/views/home.js) - поддельный Firebase.

1. form: кнопки на главной и странице набора, форма и нагрузка, запись, правка только изменениями, предел 3 урока, удаление.
2. go: занятие - порция, ошибки возвращаются, ответ обновляет все копии, порция за день не растёт, норма новых слов, ежедневный тест не засчитан.
3. day: день урока, следующий день - «Прошедшие» и итог один раз, «Повторить с новой датой», старые удаляются, смена дня во время занятия.
4. sync: два устройства, удалённый набор и раздел правил, без сети, без библиотеки, FSRS и урок не грузятся до главной, демо и гость.
5. backup: копия и восстановление, повтор не удваивает; пары «Что я путаю» - тоже.
6. looks: 390 px и компьютер, светлая и тёмная тема; панель выбора - не выше двух строк.

    python tests/test_lesson.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from settle import settle
from helpers import DESKTOP, IPHONE, OVERFLOW, Checks, answer_q, demo_page, launch, put_set, server
from fakefb import device, fake_site, server_get, uid_of
from test_pairs import EN, NO, ZH, all_pairs, cards, sset, U as _U

check = Checks()
SHOTS = os.environ.get("SHOTS")
A = "mix@example.com"; U = uid_of(A); assert U == _U
LES = f"users/{U}/meta/lesson"; MANY = [(chr(0x4E00 + 7 * k), "mā", f"слово номер {k}") for k in range(40)]
UTIL = "import('./js/util.js')"


def base(items=None, **x):
    d = {"sets/z": sset("Урок 5: в магазине", "zh", ZH, "z"), "sets/z2": sset("Местоимения", "zh", [ZH[0], ZH[1], ZH[4], ZH[5]], "y"), "sets/e": sset("English", "en", EN, "e"), "sets/n": sset("Медицина", "none", NO, "n"),
         "sets/m": sset("Сорок слов", "zh", MANY, "m"), "notes/r1": {"title": "Порядок слов", "ownerId": U, "createdAt": 1, "updatedAt": 1, "items": [{"id": "q1", "title": "Время - перед глаголом", "text": "我明天去。", "ex": [], "at": 1}]},
         f"users/{U}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
    if items is not None: d[LES] = {"items": items}
    return {**d, **x}


async def today(b, url):
    ctx, pg = await demo_page(b, IPHONE[1], True); await pg.goto(url); t = await pg.evaluate(UTIL + ".then(m=>m.today())"); await ctx.close(); return t


def ds(n):
    import datetime; return (datetime.date(1970, 1, 1) + datetime.timedelta(days=n)).isoformat()


def item(t, d, sets=("z",), **x): return {"name": "", "day": ds(t + d), "sets": list(sets), "note": "", "from": ds(t - 3), **x}


# запись карточки, которую знают (стабильность stab дней, последний ответ last)
def fs(last, stab): noon = last * 864e5 + 432e5; return {"state": 2, "stab": stab, "diff": 5, "reps": 5, "lapses": 0, "last": noon, "due": noon + round(stab) * 864e5, "od": last, "step": 0}


def prog(t, ids, stab=60, last=-2): return {"known": [], "srs": {}, "fsrs": {i: fs(t + last, stab) for i in ids}, "miss": {}, "missAt": {}}


async def shot(pg, name, full=False):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await settle(pg); await pg.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=full)


async def go(pg, url, h, sel=None):
    await pg.evaluate("h=>{ location.hash=h; }", h) if pg.url.startswith(url.rsplit("/", 1)[0]) else await pg.goto(url + h)
    if sel: await pg.wait_for_selector(sel)
    await settle(pg)


async def saved(pg):
    await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(250); return await server_get(pg)


async def items_of(pg): return (await saved(pg)).get(LES, {}).get("items", {})
Q = "(()=>{const e=document.querySelector('#qp');if(!e)return null;const q=e.__q;return {id:q.card.id,sid:q.card.sid,t:q.card.t,type:q.type,ret:!!q.dm?.ret}})()"


async def play(pg, good=lambda c: True, limit=120):
    log = []
    for _ in range(limit):
        q = await pg.evaluate(Q)
        if not q: break
        q["ok"] = good(q); log.append(q); await answer_q(pg, lambda c: q["ok"])
    return log


async def part_form(b, url, t):
    ctx, pg = await device(b, url, base(), user=A); await go(pg, url, "#/", ".setcard"); await pg.wait_for_selector("#lesl:not([hidden])"); check(await pg.inner_text("#lesl") == "Подготовиться к уроку" and not await pg.query_selector(".lestile"), "главная без уроков: ссылка, плитки нет"); await shot(pg, "главная-пусто")
    await pg.click("#selmode"); await pg.wait_for_selector(".selbar"); check(await pg.is_disabled("#tols"), "ничего не выбрано - «К уроку» недоступна"); await pg.click(".setcard[data-id=z]"); await pg.wait_for_selector(".setcard.sel"); await pg.click(".setcard[data-id=z2]"); await pg.wait_for_function("document.querySelectorAll('.setcard.sel').length===2"); await settle(pg)
    rows = await pg.evaluate("new Set([...document.querySelectorAll('.selbar>*')].map(e=>{const r=e.getBoundingClientRect();return Math.round((r.top+r.height/2)/12)})).size"); check(rows == 2, f"панель выбора на 390 px - две строки ({rows})"); await shot(pg, "панель-выбора")
    await pg.click("#tols"); await pg.wait_for_selector(".lform"); on = await pg.evaluate("[...document.querySelectorAll('.lsets input:checked')].map(x=>x.value).sort()"); check(on == ["z", "z2"], f"выбранные наборы отмечены {on}")
    await pg.wait_for_selector("#ll .note"); txt = await pg.inner_text("#ll"); check("14 слов, 7 дней - примерно 3 новых в день" in txt, f"нагрузка (одинаковые слова - один раз): {txt!r}")
    await pg.fill("#ld", ds(t + 6)); await pg.uncheck(".lsets input[value=z]"); await pg.uncheck(".lsets input[value=z2]"); await pg.check(".lsets input[value=m]"); await pg.wait_for_function("document.querySelector('#ll').innerText.startsWith('40 слов, 6 дней')"); txt = await pg.inner_text("#ll"); check("примерно 8 новых в день" in txt and "много" not in txt, f"нагрузка из задания: {txt!r}"); await shot(pg, "форма", True)
    await pg.fill("#ld", ds(t + 1)); await pg.wait_for_function("document.querySelector('#ll').innerText.includes('сегодня')"); txt = await pg.inner_text("#ll"); check("это много" in txt, f"больше 40 вопросов в день - предупреждение: {txt!r}"); await shot(pg, "форма-много")
    await pg.uncheck(".lsets input[value=m]"); await pg.click("#lok"); await pg.wait_for_selector("#le .err"); check("хотя бы один набор" in await pg.inner_text("#le"), "без наборов не сохраняется")
    await pg.check(".lsets input[value=z]"); await pg.fill("#ld", ds(t + 3)); await pg.fill("#ln", "В магазине"); await pg.select_option("#lr", "r1"); await pg.click("#lok"); await pg.wait_for_selector(".les"); it = await items_of(pg); k = list(it)[0]
    check(it == {k: {"name": "В магазине", "day": ds(t + 3), "sets": ["z"], "note": "r1", "from": ds(t)}}, f"запись урока {it}"); await shot(pg, "список-один", True)
    await pg.click(f"a[href='#/lesson/{k}/edit']"); await pg.wait_for_selector(".lform"); check(await pg.input_value("#ln") == "В магазине" and await pg.input_value("#lr") == "r1", "правка: прежние значения"); await pg.evaluate("window.__fsLog.length=0"); await pg.fill("#ln", "Рынок"); await pg.click("#lok"); await pg.wait_for_selector(".les")
    it2 = await items_of(pg); w = await pg.evaluate("window.__fsLog.filter(x=>/meta.lesson/.test(JSON.stringify(x))&&x.op==='write')"); check(it2 == {k: {**it[k], "name": "Рынок"}}, f"правка: изменилось только название {it2}"); check(len(w) <= 1, f"одна запись {w}")
    await go(pg, url, "#/set/e", "#ctab"); await pg.click("#tols"); await pg.wait_for_selector(".lform"); check(await pg.evaluate("[...document.querySelectorAll('.lsets input:checked')].map(x=>x.value).join()") == "e", "со страницы набора - он отмечен")
    await pg.click("#lok"); await pg.wait_for_selector(".les >> nth=1"); await pg.click("#ladd"); await pg.wait_for_selector(".lform"); await pg.check(".lsets input[value=n]"); await pg.click("#lok"); await pg.wait_for_selector(".les >> nth=2"); check(await pg.query_selector("#ladd") is None, "три урока - кнопки «Урок» нет"); await go(pg, url, "#/lesson/new/z"); check("Одновременно" in await pg.inner_text("#app") and not await pg.query_selector(".lform"), "четвёртый урок - объяснение")
    await go(pg, url, f"#/lesson/{k}/edit", ".lform"); await pg.click("#ldel"); await pg.wait_for_selector(".les"); await pg.wait_for_function("document.querySelectorAll('.les').length===2"); check(k not in await items_of(pg) and len(await items_of(pg)) == 2, "урок удалён, остальные на месте")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_go(b, url, t):
    d = base({"L": item(t, 5, ["z", "z2"]), "M": item(t, 9, ["e"])}); d[f"users/{U}/progress/z"] = prog(t, ["z2", "z3"]); d[f"users/{U}/progress/z"]["fsrs"]["z6"] = fs(t - 4, 1)
    ctx, pg = await device(b, url, d, user=A); await go(pg, url, "#/", ".setcard"); await pg.wait_for_selector(".lestile .btn"); txt = await pg.inner_text(".lestile"); check("готово 2 из 14, сегодня 4 слова" in txt, f"плитка: {txt!r}")
    top = await pg.evaluate("document.querySelector('.lestile').getBoundingClientRect().top<document.querySelector('.dailytile').getBoundingClientRect().top"); check(top and len(await pg.query_selector_all(".lestile")) == 1, "одна плитка - ближайший урок, выше ежедневного теста"); await shot(pg, "главная-плитка")
    await pg.click(".lestile .btn"); await pg.wait_for_selector("#qp"); seen = []; log = await play(pg, lambda q: q["t"] in seen or seen.append(q["t"]) or len(seen) != 2); first = [q for q in log if not q["ret"]]
    check(len(first) == 4 and "请" in [q["t"] for q in first] and len({q["t"] for q in first}) == 4, f"порция - 4 разных слова {[q['t'] for q in first]}"); check(all(q["type"] in ("td", "dt", "tp", "pt", "tone", "lt") for q in log), "виды вопросов - как в ежедневном тесте"); bad = [q for q in log if not q["ok"]][0]; check(any(q["ret"] and q["t"] == bad["t"] for q in log), "ошибка вернулась")
    await pg.wait_for_selector(".score"); await settle(pg); txt = await pg.inner_text("#app"); check("На сегодня всё" in txt and "Готово к уроку" in txt, f"итог {txt[:200]!r}"); await shot(pg, "итог")
    s = await saved(pg); pz, py = s[f"users/{U}/progress/z"], s.get(f"users/{U}/progress/z2", {}); both = {"那": ("z0", "y0"), "哪": ("z1", "y1"), "他": ("z4", "y2"), "她": ("z5", "y3")}; asked = [both[q["t"]] for q in first if q["t"] in both]
    check(bool(asked) and all(x in pz["fsrs"] and y in py.get("fsrs", {}) for x, y in asked), f"ответ обновил обе копии {asked}"); st = s[f"users/{U}/meta/stats"]; day = st["days"][ds(t)]; check(day["nw"] == 3 and day["n"] == len(log), f"начатые слова - в норме дня, ответы - в статистике {day}"); check(not st.get("daily"), "ежедневный тест не засчитан")
    check(s[LES] == d[LES], "запись урока занятием не меняется"); await go(pg, url, "#/", ".setcard"); await pg.wait_for_function("document.querySelector('.lestile')?.innerText.includes('на сегодня всё')"); check(not await pg.query_selector(".lestile .btn") and "готово" in await pg.inner_text(".lestile"), "порция выполнена - «на сегодня всё»"); await shot(pg, "плитка-всё")
    await go(pg, url, "#/lesson/L/go"); check(await pg.evaluate("location.hash") == "#/lesson", "порция выполнена - занятие не начинается заново"); await shot(pg, "список", True)
    await pg.click("a[href='#/lesson/L/go/quick']"); await pg.wait_for_selector("#qp"); new = await pg.evaluate("document.querySelector('#qcnt').textContent"); check("/6" in new, f"«Повторить ещё» - только начатые слова, новых сверх порции нет {new}"); await pg.click("#hstats"); await pg.wait_for_selector("#sheet .tiles"); check(await pg.query_selector("#qp") is not None and "go/quick" in await pg.evaluate("location.hash"), "статистика - поверх занятия"); await pg.click("#shok")
    # научный режим: занятие идёт, ответы учитываются
    await pg.evaluate("import('./js/settings.js').then(m=>{ m.settings.beta=true; m.saveSettings(); })"); await go(pg, url, "#/lesson/M/go", "#qp"); log = await play(pg); await pg.wait_for_selector(".score"); check(len(log) >= 1 and len((await saved(pg))[f"users/{U}/progress/e"]["fsrs"]) == len({q["t"] for q in log}), f"научный режим: {len(log)} слов")
    n = await pg.evaluate("window.__fsLog.filter(x=>x.op==='write').length"); check(not pg.errs, f"без ошибок {pg.errs[:2]} (записей {n})"); await ctx.close()


async def part_day(b, url, t):
    ids = [f"z{k}" for k in range(10)]; items = {"D": item(t, 0, note="r1", name="Рынок"), "P": item(t, -1, ["z2"], name="Вчера"), "Q": item(t, -5, res={"ok": 3, "n": 4}), "X": {"res": {"ok": 1, "n": 2}}, **{f"o{k}": item(t, -20 - k, res={"ok": 1, "n": 4}) for k in range(9)}}
    d = base(items); d[f"users/{U}/progress/z"] = prog(t, ids); d[f"users/{U}/progress/z2"] = prog(t, ["y0", "y1", "y2"])
    ctx, pg = await device(b, url, d, user=A); await go(pg, url, "#/", ".setcard"); await pg.wait_for_selector(".lestile .btn"); txt = await pg.inner_text(".lestile"); check("Урок сегодня" in txt and "готово 10 из 14" in txt and "Быстро повторить" in txt and "Не готовы:" in txt and "Правила: Порядок слов" in txt, f"день урока: {txt!r}"); await shot(pg, "главная-день-урока")
    await pg.wait_for_timeout(400); it = await items_of(pg); check(it["P"].get("res") == {"ok": 3, "n": 4}, f"итог прошедшего урока {it.get('P')}"); check("o8" not in it and "o7" in it and "D" in it, f"прошедших - не больше 10 {sorted(it)}")
    await pg.click(".lestile a[href^='#/rules']"); await pg.wait_for_selector(".rule"); check(await pg.evaluate("document.querySelector('#rsec').value") == "r1", "ссылка открывает нужный раздел правил"); await pg.go_back(); await pg.wait_for_selector(".lestile .btn")
    await pg.click(".lestile .btn"); await pg.wait_for_selector("#qp"); log = await play(pg); check({q["t"] for q in log} == {c[0] for c in ZH} and log is not None, f"«Быстро повторить» - слабые слова, до 15 ({len(log)})"); weak = [q["t"] for q in log]
    await pg.evaluate("window.__fsLog.length=0"); await go(pg, url, "#/lesson", ".lpast"); await shot(pg, "день-урока-список", True); check(await pg.is_visible(".les a[href$='/D/go/quick']") and len(await pg.query_selector_all(".lp")) == 10 and "готово 3 из 4" in await pg.inner_text(".lp >> nth=0"), "прошедшие с итогом")
    await pg.evaluate("p=>import('./js/store.js')", None); it2 = await items_of(pg); check(it2 == it, "итог посчитан один раз - записей больше нет"); await pg.click(".lp >> nth=0 >> text=Повторить с новой датой"); await pg.wait_for_selector(".lform"); check(await pg.input_value("#ln") == "Вчера" and await pg.evaluate("[...document.querySelectorAll('.lsets input:checked')].map(x=>x.value).join()") == "z2", "новая дата: наборы и название прежние"); await pg.click("#lok"); await pg.wait_for_selector(".les >> nth=1"); it3 = await items_of(pg); check(len(it3) == len(it) + 1 and it3["P"] == it["P"], "новый урок, прошедший остался")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()
    # на устройстве старая копия: урок перенесли, а у другого прошедшего прогресс новее - итог считается по данным с сервера
    ctx, pg = await device(b, url, base({"A": item(t, -1, ["z2"]), "B": item(t, -2, ["z2"])}), user=A);
    await go(pg, url, "#/stats", ".tiles")
    await pg.evaluate("([a,x,b,y])=>{ window.__fakeServer(a,x); window.__fakeServer(b,y); }", [LES, {"items": {"A": item(t, 4, ["z2"]), "B": item(t, -2, ["z2"])}}, f"users/{U}/progress/z2", prog(t, ["y0", "y1", "y2", "y3"], last=-3)])
    await go(pg, url, "#/lesson", ".lpast"); await pg.wait_for_timeout(1500); it = await items_of(pg); check(it.get("B", {}).get("res") == {"ok": 4, "n": 4} and "res" not in it.get("A", {}), f"старая копия на устройстве: итог - по свежим данным {it}"); await ctx.close()
    # полночь во время занятия: ответы идут дальше, на следующий день порция новая
    ctx, pg = await device(b, url, base({"L": item(t, 4, ["m"])}), user=A); await pg.clock.install(); await go(pg, url, "#/lesson/L/go", "#qp"); q1 = await pg.evaluate(Q); await answer_q(pg, lambda c: True)
    await pg.evaluate("()=>{ const D=Date, add=864e5; window.Date=class extends D{ constructor(...a){ a.length?super(...a):super(D.now()+add); } static now(){ return D.now()+add; } }; }"); log = await play(pg); await pg.wait_for_selector(".score"); s = await saved(pg); days = s[f"users/{U}/meta/stats"]["days"]; check(days.get(ds(t), {}).get("n") == 1 and days.get(ds(t + 1), {}).get("n") == len(log), f"смена дня: ответы - в свои дни {days}"); check(not pg.errs, f"смена дня: без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_sync(b, url, t):
    items = {"L": item(t, 3, ["z", "e"], note="r1")}; ctx, pg = await device(b, url, base(items), user=A); await go(pg, url, "#/lesson", ".les"); doc = {"items": {**items, "N": item(t, 1, ["n"], name="С телефона")}}
    await pg.evaluate("([p,d])=>window.__fakeRemote(p,d)", [LES, doc]); await pg.wait_for_function("document.querySelectorAll('.les').length===2"); check("Урок завтра" in await pg.inner_text(".les >> nth=0"), "урок с другого устройства появился сам")
    await pg.evaluate("window.__fakeRemote('sets/e',null)"); await pg.evaluate("window.__fakeRemote('notes/r1',null)"); await pg.wait_for_function("!document.body.innerText.includes('Правила: ')||true"); await go(pg, url, "#/", ".setcard"); await go(pg, url, "#/lesson", ".les"); txt = await pg.inner_text(".les >> nth=1"); check("из 14" in txt and "English" not in txt and "Правила" not in txt, f"набор и раздел удалены - урок продолжает работать {txt[:160]!r}")
    await pg.evaluate("window.__fakeRemote('sets/n',null)"); await go(pg, url, "#/", ".setcard"); await go(pg, url, "#/lesson", ".les"); txt = await pg.inner_text(".les >> nth=0"); check("больше нет" in txt, f"все наборы урока удалены: {txt!r}"); await go(pg, url, "#/", ".setcard"); await pg.wait_for_timeout(300); txt = await pg.inner_text(".lestile"); check("больше нет" in txt and "всё" not in txt, f"плитка без наборов: {txt!r}")
    await go(pg, url, "#/lesson/N/edit", ".lform"); await pg.click("#lok"); await pg.wait_for_selector("#le .err"); check(True, "удалённые наборы не считаются выбранными"); check(not pg.errs, f"без ошибок {pg.errs[:2]}")
    await go(pg, url, "#/lesson/L/go", "#qp"); await go(pg, url, "#/lesson", ".les"); await ctx.set_offline(True); await go(pg, url, "#/lesson/L/go", "#qp"); await answer_q(pg, lambda c: True); await go(pg, url, "#/lesson/new", ".lform"); await pg.check(".lsets input[value=z]"); await pg.click("#lok"); await pg.wait_for_selector(".les >> nth=2"); check(True, "без сети: занятие и новый урок"); await ctx.set_offline(False); await pg.wait_for_timeout(500); check(len(await items_of(pg)) == 3, "после сети урок в базе")
    check(not [e for e in pg.errs if "ERR_INTERNET" not in e], f"сеть: без ошибок {pg.errs[:2]}"); await ctx.close()
    # запуск: урок и библиотека - после главной; на плитке сразу прошлые числа
    ctx, pg = await device(b, url, base(items), user=A); await go(pg, url, "#/", ".lestile"); await settle(pg); txt = await pg.inner_text(".lestile"); await pg.route("**/ts-fsrs.umd.js", lambda r: r.abort()); await pg.reload(); await pg.wait_for_selector(".setcard"); check(await pg.evaluate("document.querySelector('.lestile')?.innerText") == txt, "после перезагрузки плитка - сразу, с прошлыми числами"); await pg.wait_for_timeout(700); check(await pg.inner_text(".lestile") == txt, "без библиотеки FSRS «всё готово» не показывается"); await go(pg, url, "#/lesson", ".les"); check("не загрузился" in await pg.inner_text(".les"), "страница уроков без библиотеки - объяснение"); await go(pg, url, "#/lesson/L/go"); check(await pg.evaluate("location.hash") == "#/lesson", "занятие без библиотеки не начинается"); await ctx.close()
    ctx, pg = await device(b, url, base(items)); await go(pg, url, "#/lesson"); check(await pg.evaluate("location.hash") == "#/login", "гость: сначала вход"); check(not pg.errs, f"гость: без ошибок {pg.errs[:2]}"); await ctx.close()
    with server() as demo:
        ctx, pg = await demo_page(b, IPHONE[1], True); await pg.goto(demo); await pg.evaluate(put_set("z", cards(ZH, "z"), lang="zh")); await pg.reload(); await settle(pg); check(await pg.query_selector("#lesl,#lesbox") is None, "демо: ссылки нет"); await go(pg, demo, "#/set/z", "#ctab"); check(await pg.query_selector("#tols") is None, "демо: на странице набора кнопки нет")
        for h in ("#/lesson", "#/lesson/new", "#/lesson/x/go"): await go(pg, demo, h); check(await pg.evaluate("location.hash") == "#/", f"демо: {h} ведёт на главную")
        check(not pg.errs, f"демо: без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_backup(b, url, t):
    from test_pairs import M
    items = {"L": item(t, 3, ["z"], note="r1", name="Рынок"), "P": item(t, -4, ["z"], res={"ok": 2, "n": 9})}; pairs = {k: v for p in all_pairs(t) for k, v in p.items()}
    ctx, pg = await device(b, url, base(items, **{M: {"pairs": pairs}}), user=A); await go(pg, url, "#/", ".setcard"); copy = await pg.evaluate("import('./js/backup.js').then(m=>m.makeBackup())"); check(copy["lessons"] == items and copy["mix"] == pairs, "копия: уроки и пары"); await ctx.close()
    other = "copy@example.com"; O = uid_of(other); ctx, pg = await device(b, url, {f"users/{O}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}, user=other); await go(pg, url, "#/")
    got = []
    for _ in range(2):
        await pg.evaluate("async c=>{ const m=await import('./js/backup.js'); await m.restoreBackup(new File([JSON.stringify(c)],'x.json')); }", copy); await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(300); got.append(await server_get(pg))
    one, two = [{k: x[f"users/{O}/meta/{k}"] for k in ("lesson", "mix")} for x in got]; l = one["lesson"]["items"]; sets = {k.split("/")[1]: v for k, v in got[0].items() if k.startswith("sets/")}
    check(sets.get(l["L"]["sets"][0], {}).get("title") == "Урок 5: в магазине", f"набор урока - восстановленный {l}"); check(any(k == "notes/" + l["L"]["note"] for k in got[0]) and l["P"]["res"] == {"ok": 2, "n": 9}, "раздел правил и итог на месте"); check(one["mix"]["pairs"] == pairs, "пары - с датами и счётом дней"); check(one == two, "повторное восстановление ничего не удвоило"); check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_looks(b, url, t):
    long_ = "Подготовка к контрольной по теме «Путешествия и транспорт»"
    for name, vp, scheme in (("390", IPHONE, "light"), ("390-тёмная", IPHONE, "dark"), ("компьютер", DESKTOP, "light"), ("компьютер-тёмная", DESKTOP, "dark")):
        ok = True
        for d0, tag in ((5, "урок"), (0, "день")):
            d = base({"L": item(t, d0, ["z", "e", "n"], name=long_, note="r1"), "M": item(t, 12, ["m"]), "P": item(t, -6, ["z"], res={"ok": 12, "n": 14}, name=long_)}); d[f"users/{U}/progress/z"] = prog(t, [f"z{k}" for k in range(6)])
            ctx, pg = await device(b, url, d, user=A, viewport=vp); await pg.emulate_media(color_scheme=scheme)
            for h, sel, n in (("#/", ".lestile .btn", "главная"), ("#/lesson", ".les", "список"), ("#/lesson/L/edit", "#ll .note", "форма")): await go(pg, url, h, sel); ok = ok and not await pg.evaluate(OVERFLOW); await shot(pg, f"{tag}-{n}-{name}", n != "главная")
            ok = ok and not pg.errs; await ctx.close()
        check(ok, f"{name}: ничего не вылезает за край, без ошибок {pg.errs[:1]}")


PARTS = {"form": part_form, "go": part_go, "day": part_day, "sync": part_sync, "backup": part_backup, "looks": part_looks}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            t = await today(b, url)
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url, t)
        await b.close()
    sys.exit(check.finish("Подготовка к уроку"))

if __name__ == "__main__": asyncio.run(main())
