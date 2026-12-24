"""Списки звёздочек (версия 3.0): js/stars.js, js/starsheet.js, панель и кнопка в js/ui.js.

1. ui: одно касание, удержание, правая кнопка, плашка «Другой список», точка у ☆, создание, порядок, переименование, удаление, панель главной и набора,
   адреса …/star и …/star/ID, шестерёнка, «Выбрать несколько»; ничего не вылезает за край.
2. sync: два устройства отмечают одновременно; список удалён, а на другом без сети в него добавили карточку; старые отметки (версия 2.9) на месте.
3. keep: сброс прогресса, проверка прогресса, копия и восстановление (и повторное) ничего не теряют.
4. guest: у гостя и в разделах без звёздочек - без новых списков.
5. webkit: удержание не выделяет текст и не срабатывает как нажатие.

    [SHOTS=папка] python tests/test_stars.py [часть…]
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from fakefb import device, fake_site, server_get, uid_of
from settle import next_q, settle
from helpers import DEMO_CONFIG, OVERFLOW, STUB, Checks, demo_page, launch, put_set, server
from test_data import fs_set, open_page, restore, wait_server

check = Checks()
P390 = {"width": 390, "height": 700}
A = "a@example.com"; UA = uid_of(A); PR = f"users/{UA}/progress/s1"; PF = f"users/{UA}/meta/prefs"
SEEN = {"welcomeSeen": True, "seenVersion": "999"}
CARDS = [{"id": f"c{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate([("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("人", "rén", "человек"), ("大", "dà", "большой"), ("小", "xiǎo", "маленький"), ("月", "yuè", "луна"), ("日", "rì", "солнце")])]
STARS = "()=>[...document.querySelectorAll('#ctab .starb')].map(b=>b.classList.contains('on')?'★':b.classList.contains('other')?'•':'☆').join('')"
OPTS = "s=>[...document.querySelector(s).options].map(o=>o.textContent)"
PROG = "()=>JSON.parse(localStorage.kartochki_progress_v1||'{}')"


async def shot(pg, name):
    d = os.environ.get("SHOTS")
    if d: os.makedirs(d, exist_ok=True); await settle(pg); await pg.screenshot(path=os.path.join(d, name + ".png"))


async def hold(pg, sel, ms=550):
    """Настоящее долгое касание (CDP)."""
    r = await pg.locator(sel).bounding_box(); cdp = await pg.context.new_cdp_session(pg)
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": r["x"] + r["width"] / 2, "y": r["y"] + r["height"] / 2}]})
    await pg.wait_for_timeout(ms); await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); await pg.wait_for_timeout(50)


async def new_list(pg, name):
    if await pg.query_selector("#slnew"): await pg.click("#slnew")
    await pg.fill(".slform input", name); await pg.click(".slform button")


async def part_ui(p, b):
    for vp, mobile, dark in ((P390, True, False), ({"width": 1200, "height": 850}, False, True)):
        w = "телефон" if mobile else "компьютер"
        with server() as url:
            ctx, pg = await demo_page(b, vp, mobile); await pg.emulate_media(color_scheme="dark" if dark else "light")
            await pg.goto(url + "#/"); await pg.evaluate(put_set("s", CARDS, "Природа", lang="zh") + ";" + put_set("s2", [{**c, "id": "x" + c["id"]} for c in CARDS], "Второй", lang="zh"))
            await pg.reload(); await settle(pg); check(await pg.query_selector(".stpanel") is None, f"{w}: отметок и списков нет - панели нет")
            await open_page(pg, url, "#/set/s", "#ctab"); await pg.click("#ctab .starb >> nth=0"); t = await pg.inner_text("#toast")
            check(t == "Отмечено ★" and (await pg.evaluate(STARS)).startswith("★☆"), f"{w}: без дополнительных списков - как раньше ({t})")
            check(await pg.evaluate(OPTS, "#stlist") == ["★ Все отмеченные (1)", "★ Отмеченные (1)"], f"{w}: панель появилась сразу, даже если список один")
            # удержание или правая кнопка - панель, предлагает создать список; самой отметки не ставит
            if mobile: await hold(pg, "#ctab .starb >> nth=1")
            else: await pg.click("#ctab .starb >> nth=1", button="right")
            await pg.wait_for_selector("#sheet .slform"); check((await pg.evaluate(STARS)).startswith("★☆☆") and await pg.evaluate("getSelection().isCollapsed"), f"{w}: удержание открыло панель, но не отметило карточку и не выделило текст")
            await pg.click("#sheet .slform button"); check("Введите название" in await pg.inner_text(".slerr"), "пустое название не принимается")
            await pg.fill(".slform input", "отмеченные"); await pg.click(".slform button"); check("уже есть" in await pg.inner_text(".slerr"), "одинаковых названий не бывает")
            await new_list(pg, "Глаголы"); await pg.wait_for_selector("#slnew"); r = await pg.evaluate("[...document.querySelectorAll('.slrow')].map(x=>x.innerText.trim()+x.getAttribute('aria-checked'))")
            check(r == ["Отмеченныеfalse", "Глаголыtrue"], f"новый список создан, карточка в нём {r}"); await shot(pg, f"удержание-{w}")
            check(not await pg.evaluate(OVERFLOW), "панель помещается"); await pg.click("#shok"); check(await pg.evaluate(STARS) == "★•☆☆☆☆☆☆", f"☆ с точкой - карточка только в другом списке {await pg.evaluate(STARS)}")
            # нажатие: плашка с названием и «Другой список»
            await pg.click("#ctab .starb >> nth=2"); check("Добавлено в «Отмеченные»" in await pg.inner_text("#toast"), "плашка называет список"); await shot(pg, f"плашка-{w}")
            await pg.click("#toast button"); await pg.wait_for_selector("#sheet .slrow"); await pg.click(".slrow >> nth=1"); await pg.click("#shok")
            check(await pg.evaluate(OPTS, "#stlist") == ["★ Все отмеченные (3)", "★ Отмеченные (2)", "★ Глаголы (2)"], f"«Другой список»: карточка в двух списках {await pg.evaluate(OPTS, '#stlist')}")
            # список в панели становится текущим; «Все отмеченные» его не меняет
            v = await pg.evaluate("document.querySelector('#stlist').options[2].value"); await pg.select_option("#stlist", v); check(await pg.evaluate(STARS) == "•★★☆☆☆☆☆", "выбран другой список - звёздочки сразу относятся к нему")
            await pg.select_option("#stlist", "all"); await pg.click("#ctab .starb >> nth=3"); check("Глаголы" in await pg.inner_text("#toast") and await pg.evaluate(STARS) == "•★★★☆☆☆☆", "«Все отмеченные» текущий список не меняет")
            await shot(pg, f"набор-{w}"); check(not await pg.evaluate(OVERFLOW), f"{w}: страница набора помещается")
            await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); g = (await pg.evaluate(PROG))["s"]; check(sorted(g["starred"]) == ["c0", "c2"] and sorted(g["marks"][v]) == ["c1", "c2", "c3"], f"данные: starred и marks {g.get('marks')}")
            # занятие по списку: только его карточки; звёздочка относится к этому списку, а не к текущему; назад, «Пройти тест», «Начать сначала»
            await pg.select_option("#stlist", "main"); await pg.select_option("#stmode", "cards"); await pg.select_option("#stlist", v); await pg.click("#stgo"); await pg.wait_for_selector("#card")
            check(pg.url.endswith(f"#/study/s/cards/star/{v}") and "/ 3" in await pg.inner_text(".study-top"), "занятие по одному списку")
            await pg.evaluate("import('./js/stars.js').then(m=>m.setCur('main'))"); check(await pg.evaluate("document.querySelector('.starb').classList.contains('on')"), "во время занятия звёздочка относится к списку занятия")
            for _ in range(3): await pg.click("#yes"); await settle(pg)
            check(await pg.get_attribute("a:has-text('Пройти тест')", "href") == f"#/study/s/test/star/{v}" and await pg.get_attribute(".stl", "href") == "#/set/s", "«Пройти тест» - по тому же списку, назад - к набору")
            await pg.click("a:has-text('Пройти тест')"); await pg.wait_for_selector("#go"); await pg.click("#go"); await settle(pg); check("Глаголы" in await pg.inner_text(".stl"), "название списка в занятии")
            await pg.click("#gear"); await pg.wait_for_selector("#gearstar"); await pg.evaluate("document.querySelector('#gearstar').scrollIntoView()"); await shot(pg, f"шестерёнка-{w}"); await pg.select_option("#gearstar", "main"); await pg.click("#shok")
            c = await pg.get_attribute("#qp", "data-c"); check(await pg.evaluate("document.querySelector('.starb').classList.contains('on')") == (c == "c2"), "шестерёнка: звёздочка теперь - к выбранному списку")
            await pg.evaluate("location.hash='#/study/s/test/star'"); await pg.wait_for_selector("#go"); check("(4)" in await pg.inner_text("main"), "…/star - все отмеченные")
            await pg.evaluate("location.hash='#/study/s/test/star/main'"); await pg.wait_for_function("document.querySelector('main').innerText.includes('(2)')")
            await pg.evaluate("location.hash='#/study/s/test/star/nolist1'"); await pg.wait_for_function("document.querySelector('main').innerText.includes('Этого списка больше нет')"); check(True, "…/star/main - основной, неизвестный список - сообщение")
            # главная: окно «Списки»
            await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector(".stpanel"); await settle(pg); await shot(pg, f"главная-{w}")
            check(await pg.evaluate("document.querySelector('#stlist').value") == v, "последний выбор запомнился")
            await pg.click("#stedit"); await pg.wait_for_selector("#slnew"); await new_list(pg, "К экзамену, длинное название списка номер"); await pg.wait_for_selector("#slnew"); await shot(pg, f"списки-{w}")
            check(not await pg.evaluate(OVERFLOW) and await pg.evaluate("[...document.querySelectorAll('.slrow')].every(r=>r.scrollWidth<=r.clientWidth+1)"), "окно «Списки» помещается")
            await pg.click("[data-up]:not([disabled])"); n = await pg.evaluate("[...document.querySelectorAll('.slrow .sln')].map(x=>x.firstChild.data)"); check(n[1].startswith("К экз") and n[2] == "Глаголы", f"порядок меняется {n}")
            await pg.click(".slrow[data-l] >> nth=1 >> [data-pen]"); await pg.fill(".slform input", "Глаголы 2"); await pg.keyboard.press("Enter"); await pg.click(".slrow[data-l] >> nth=0 >> [data-drop]"); await pg.click("#shok")
            await pg.wait_for_function("document.querySelector('#stlist').textContent.includes('Глаголы 2')", timeout=5000); check(await pg.evaluate(OPTS, "#stlist") == ["★ Все отмеченные (4)", "★ Отмеченные (2)", "★ Глаголы 2 (3)"], f"переименован и удалён {await pg.evaluate(OPTS, '#stlist')}")
            # «Выбрать несколько»: все, все отмеченные, один список
            await pg.click("#selmode"); await pg.wait_for_selector("#gs"); await pg.click(".setcard >> nth=0"); await pg.click(".setcard >> nth=1"); check(await pg.evaluate(OPTS, "#gs") == ["Все карточки", "★ Все отмеченные", "★ Отмеченные", "★ Глаголы 2"], "«Выбрать несколько»: выбор карточек")
            await pg.select_option("#gs", v); await pg.select_option("#gm", "match"); await settle(pg); await shot(pg, f"выбор-{w}"); check(not await pg.evaluate(OVERFLOW), "панель выбора помещается")
            await pg.click("#gogo"); await pg.wait_for_function("location.hash.includes('/match/')"); check(pg.url.endswith(f"/match/star/{v}"), "занятие по списку из нескольких наборов")
            await pg.go_back(); await pg.wait_for_selector("#gs"); check(await pg.evaluate("document.querySelector('#gs').value") == v, "«Назад» помнит список")
            # удаление списка: отметки пропали, карточки и основной список - нет
            await pg.click("#selmode"); await pg.click("#stedit"); await pg.click("[data-drop]"); await pg.click("#shok"); await pg.wait_for_function("document.querySelector('#stlist').options.length===2"); g = (await pg.evaluate(PROG))["s"]
            check(sorted(g["starred"]) == ["c0", "c2"] and not g["marks"], f"список удалён вместе с отметками, основной на месте {g.get('marks')}")
            check(not pg.errs, f"{w}: без ошибок {pg.errs[:2]}"); await ctx.close()


LST = {"starLists": {"L1": {"name": "Глаголы", "pos": 1}, "L2": {"name": "Экзамен", "pos": 2}}}


async def part_sync(p, b):
    with fake_site() as url:
        base = {"sets/s1": fs_set(UA), PF: {**SEEN, **LST}, PR: {"known": ["c0"], "starred": ["c5"], "marks": {"L1": ["c1"]}}}
        ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/set/s1", "#ctab .starb"); check((await pg.evaluate(STARS)) == "☆•☆☆☆★", "старые отметки (starred) на месте, список с сервера виден")
        await ctx.set_offline(True); await pg.select_option("#stlist", "L1"); await pg.click("#ctab .starb >> nth=2"); await pg.click("#ctab .starb >> nth=1"); await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())")
        await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", [PR, {"known": ["c0"], "starred": ["c5", "c4"], "marks": {"L1": ["c1", "c3"], "L2": ["c0"]}}]); await ctx.set_offline(False); await pg.evaluate("window.dispatchEvent(new Event('online'))")
        sv = await wait_server(pg, lambda s: sorted(s[PR].get("marks", {}).get("L1", [])) == ["c2", "c3"], 6); m = sv[PR]
        check(sorted(m["marks"]["L1"]) == ["c2", "c3"] and m["marks"].get("L2") == ["c0"] and sorted(m["starred"]) == ["c4", "c5"], f"два устройства отмечают одновременно - ничего не потеряно {m}")
        # список удалён на другом устройстве, а здесь без сети в него добавили карточку
        await ctx.set_offline(True); await pg.click("#ctab .starb >> nth=0"); await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())")
        await pg.evaluate("([a,b,c,d])=>{ window.__fakeRemote(a,b); window.__fakeRemote(c,d); }", [PF, {**SEEN, "starLists": {"L2": {"name": "Экзамен", "pos": 2}}}, PR, {**m, "marks": {"L2": ["c0"]}}])
        await ctx.set_offline(False); await pg.evaluate("window.dispatchEvent(new Event('online'))"); await wait_server(pg, lambda s: "L1" in s[PR].get("marks", {}), 6); await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#stlist"); await settle(pg)
        o = await pg.evaluate(OPTS, "#stlist"); check(o == ["★ Все отмеченные (3)", "★ Отмеченные (2)", "★ Экзамен (1)"], f"удалённый список не воскресает, его отметки не считаются {o}")
        # удаление: запись только изменений, названия и отметки во всех наборах
        await pg.click("#stedit"); await pg.click("[data-drop]"); await pg.click("#shok"); sv = await wait_server(pg, lambda s: "L2" not in s[PR].get("marks", {}) and not s[PF].get("starLists"), 6)
        check("L2" not in sv[PR]["marks"] and not sv[PF].get("starLists") and sv[PF].get("welcomeSeen") and sorted(sv[PR]["starred"]) == ["c4", "c5"], f"удаление списка: остальное на месте {sv[PF]} {sv[PR]}")
        # название изменили на другом устройстве - открытая страница обновилась
        await pg.evaluate("([a,b])=>window.__fakeRemote(a,b)", [PF, {**SEEN, "starLists": {"L9": {"name": "Новый", "pos": 1}}}]); await pg.wait_for_function("document.querySelector('#stlist').options.length===3", timeout=4000); check(True, "список с другого устройства появился сам")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_keep(p, b):
    with fake_site() as url:
        marks = {"L1": ["c1", "c2"], "L2": ["c3"]}; base = {"sets/s1": fs_set(UA), PF: {**SEEN, **LST}, PR: {"known": ["c0"], "starred": ["c5"], "marks": marks}}
        ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", "#bk")
        async with pg.expect_download() as dl: await pg.click("#bk")
        data = json.load(open(await (await dl.value).path(), encoding="utf-8")); check(data["starLists"] == LST["starLists"] and data["sets"][0]["progress"]["marks"] == marks, "в копии - списки и отметки")
        await open_page(pg, url, "#/set/s1", "#rp"); await pg.click("#rp"); sv = await wait_server(pg, lambda s: not s[PR].get("known"), 6); check(sv[PR]["marks"] == marks and sv[PR]["starred"] == ["c5"], f"сброс прогресса звёздочки не трогает {sv[PR]}")
        # восстановление сюда же: списки не удваиваются
        await open_page(pg, url, "#/", "#rsb"); await restore(pg, data); sv = await wait_server(pg, lambda s: sum(k.startswith("sets/") for k in s) == 2 and sum(k.startswith(f"users/{UA}/progress/") for k in s) == 2, 8); await pg.wait_for_timeout(300); sv = await server_get(pg)
        new = [v for k, v in sv.items() if k.startswith(f"users/{UA}/progress/") and k != PR]; check(new and new[0].get("marks") == marks and sv[PF]["starLists"] == LST["starLists"], f"копия: отметки у восстановленного набора, списки не удвоились {new[:1]}")
        await ctx.close()
        # другой аккаунт: есть свой список с тем же названием - отметки идут в него, недостающий список создаётся; выданный набор - дополняется
        B = "b@example.com"; UB = uid_of(B); q = f"users/{UB}/"; ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, public=True), q + "meta/prefs": {**SEEN, "starLists": {"Z": {"name": "глаголы", "pos": 1}}}, q + "progress/s1": {"title": "Набор", "opened": 1, "marks": {"Z": ["c0"]}}}, user=B)
        d2 = {**data, "sets": [], "others": [{"id": "s1", "title": "Набор", "progress": data["sets"][0]["progress"]}]}; await open_page(pg, url, "#/", "main h1"); await pg.evaluate("d=>import('./js/backup.js').then(m=>m.restoreBackup({text:async()=>JSON.stringify(d)}))", d2)
        sv = await wait_server(pg, lambda s: "L2" in s[q + "progress/s1"].get("marks", {}) and s[q + "progress/s1"].get("starred"), 6); m = sv[q + "progress/s1"]; check(sorted(m["marks"].get("Z", [])) == ["c0", "c1", "c2"] and m["marks"].get("L2") == ["c3"] and m["starred"] == ["c5"] and set(sv[q + "meta/prefs"]["starLists"]) == {"Z", "L2"}, f"копия в другой аккаунт: списки совпали по названию {m} {sv[q + 'meta/prefs']}")
        # испорченный файл копии: имена вида constructor и __x__ списками не становятся
        r = await pg.evaluate("""async()=>{ const m=await import('./js/stars.js'); return [m.parseLists(JSON.parse('{"constructor":{"name":"a"},"__proto__":{"name":"b"},"toString":{"name":"c"},"__x__":{"name":"d"},"ok1":{"name":"e"}}')).map(x=>x.id),m.inList({starred:[]},'constructor','c1')]; }""")
        check(r == [["ok1"], False], f"опасные id списков отброшены {r}")
        # проверка прогресса: битые отметки чинятся, исправные остаются
        r = await pg.evaluate("""async()=>{ const m=await import('./js/progfix.js'); return [m.checkProg({known:[],marks:{L1:['c1','нет'],L2:'c2'}},['c1','c2']),m.checkProg({known:[],marks:5}).p,m.checkProg({known:[]}).p]; }""")
        check(r[0]["p"]["marks"] == {"L1": ["c1"], "L2": ["c2"]} and len(r[0]["issues"]) == 2 and "marks" not in r[1] and "marks" not in r[2], f"проверка прогресса понимает списки {r}")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_guest(p, b):
    with fake_site() as url:
        ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, public=True)}); await open_page(pg, url, "#/set/s1", "#ctab .starb"); await pg.tap("#ctab .starb >> nth=0"); await hold(pg, "#ctab .starb >> nth=1"); await pg.wait_for_timeout(200)
        check(await pg.query_selector("#sheet") is None and await pg.inner_text("#toast") == "Отмечено ★", "гость: только основной список, удержание ничего не открывает")
        await pg.evaluate("location.hash='#/study/s1/cards/star'"); await pg.wait_for_selector("#card"); check(not pg.errs, f"занятие по отмеченным {pg.errs[:1]}"); await ctx.close()
    with server() as url:
        ctx, pg = await demo_page(b, P390, True); await pg.goto(url + "#/"); await pg.evaluate(put_set("s", CARDS, "Природа", lang="zh") + ";localStorage.kartochki_demo_prefs=JSON.stringify(" + json.dumps(LST) + ")"); await pg.reload(); await settle(pg)
        for h in ("#/daily", "#/numbers/choice"):
            await pg.evaluate("h=>location.hash=h", h); await settle(pg)
            await pg.click("#go"); await settle(pg)
            gear = await pg.query_selector("#gear")   # у ежедневного теста шестерёнки нет
            if gear: await gear.click(); await settle(pg)
            check(await pg.query_selector(".study-top") is not None and await pg.query_selector(".study-top .starb, #gearstar") is None, f"{h}: звёздочек и списков нет")
            if gear: await pg.click("#shok")
        await ctx.close()


async def part_webkit(p, b):
    wk = await p.webkit.launch()
    with server() as url:
        ctx = await wk.new_context(viewport=P390, has_touch=True, is_mobile=True, service_workers="block"); await ctx.route("**/config.js", lambda r: r.fulfill(content_type="application/javascript", body=DEMO_CONFIG))
        pg = await ctx.new_page(); await pg.add_init_script("(()=>{ const s=new EventTarget(); Object.assign(s,{speak(){},cancel(){},getVoices:()=>[]}); Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true}); })();" + STUB); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)))
        await pg.goto(url + "#/"); await pg.evaluate(put_set("s", CARDS, "Природа", lang="zh")); await pg.evaluate("location.hash='#/study/s/cards'"); await pg.wait_for_selector(".starb"); await settle(pg)
        st = await pg.evaluate("(()=>{const s=getComputedStyle(document.querySelector('.starb'));return [s.webkitUserSelect||s.userSelect,s.webkitTouchCallout??'none']})()"); check(st[0] == "none", f"текст звёздочки не выделяется {st}")
        r = await pg.locator(".starb").bounding_box(); await pg.mouse.move(r["x"] + 15, r["y"] + 15); await pg.mouse.down(); await pg.wait_for_selector("#sheet .slform"); await pg.mouse.up(); await pg.wait_for_timeout(300)
        check(await pg.query_selector("#sheet") is not None and not await pg.evaluate("document.querySelector('.starb').classList.contains('on')"), "WebKit: удержание открывает панель, отпускание её не закрывает и отметку не ставит")
        await pg.fill(".slform input", "Глаголы"); await pg.tap(".slform button"); await pg.wait_for_selector("#slnew"); await pg.tap("#shok"); await pg.tap(".starb"); check(await pg.evaluate("document.querySelector('.starb').classList.contains('on')"), "следующее нажатие работает сразу"); await shot(pg, "webkit")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}")
    await wk.close()


PARTS = {"ui": part_ui, "sync": part_sync, "keep": part_keep, "guest": part_guest, "webkit": part_webkit}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](p, b)
        await b.close()
    sys.exit(check.finish("Списки звёздочек"))

if __name__ == "__main__": asyncio.run(main())
