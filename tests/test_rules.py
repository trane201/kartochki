"""Раздел «Правила» (версия 3.0): js/notes.js, js/views/rules.js, панель администратора, резервная копия.

1. ui: плитка на главной, форма (примеры, «- », «Ж», название из первой строки, черновик), список, поиск, «Только названия», перенос,
   переименование, удаление; телефон и компьютер, светлая и тёмная тема - ничего не вылезает за край.
2. sync: выданный раздел только для чтения, удалённый и забранный не показываются; добавление без сети и на двух устройствах; конфликт.
3. closed: правила базы ещё не опубликованы - сайт работает, раздел объясняет, что делать.
4. admin: выдать, забрать, «выдать всем»; разделы пользователя - для чтения; у администратора в «Правилах» - только свои.
5. backup: копия и восстановление, повторное - без дублей.
6. webkit: «Ж» не снимает выделение, большой текст, черновик.

    [SHOTS=папка] python tests/test_rules.py [часть…]
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from fakefb import ADMIN, device, fake_site, server_get, uid_of
from settle import settle
from helpers import DEMO_CONFIG, OVERFLOW, STUB, Checks, demo_page, launch, server
from test_data import fs_set, open_page, restore, wait_server

check = Checks()
A, B = "a@example.com", "b@example.com"; UA, UB, UADM = uid_of(A), uid_of(B), uid_of(ADMIN)
SEEN = {"welcomeSeen": True, "seenVersion": "999"}
TEXT = "Время и место - перед глаголом:\n- сначала **время**\n- потом <b>место</b>\n\nВ русском порядок свободный, в китайском 我明天去 - нет."
EX = "我明天去北京。 - wǒ míngtiān qù Běijīng - Я завтра поеду в Пекин.\n他在家 - Он дома\nпросто строка без перевода"
RULE = lambda k, title="Правило", text="Текст", ex=None: {"id": k, "title": title, "text": text, "ex": ex or [], "at": int(k[1:] or 1) if k[1:].isdigit() else 1}
NOTE = lambda owner, title, *items: {"title": title, "items": list(items), "ownerId": owner, "createdAt": 1, "updatedAt": 1}
GIVEN = lambda title, *items: {**NOTE(UADM, title, *items), "shared": True}
TITLES = "()=>[...document.querySelectorAll('.rule h3')].map(x=>x.innerText.trim())"
OPTS = "s=>[...document.querySelector(s).options].map(o=>o.textContent)"
notes_of = lambda sv: {k[6:]: v for k, v in sv.items() if k.startswith("notes/")}


async def shot(pg, name, full=False):
    d = os.environ.get("SHOTS")
    if d: os.makedirs(d, exist_ok=True); await settle(pg); await pg.screenshot(path=os.path.join(d, name + ".png"), full_page=full)


async def fill(pg, title="", text="", ex="", sec=None):
    if sec is not None:
        if await pg.is_visible("#fs"): await pg.select_option("#fs", "+new")
        await pg.fill("#fn", sec)
    await pg.fill("#ft", title); await pg.fill("#fx", text); await pg.fill("#fe", ex)


async def save(pg):
    await pg.click("#fok"); await pg.wait_for_selector("#radd", timeout=6000); await settle(pg)


async def part_ui(p, b):
    for vp, mobile, dark in (({"width": 390, "height": 700}, True, False), ({"width": 402, "height": 700}, True, True), ({"width": 1200, "height": 850}, False, False)):
        w = f"{vp['width']}{' тёмная' if dark else ''}"
        with server() as url:
            ctx, pg = await demo_page(b, vp, mobile); await pg.emulate_media(color_scheme="dark" if dark else "light")
            await open_page(pg, url, "#/", "#rltile"); check(not await pg.evaluate(OVERFLOW), f"{w}: плитка «Правила» на главной помещается"); await shot(pg, f"главная-{w}", True)
            await pg.click("#rltile .btn"); await pg.wait_for_selector(".rempty"); await shot(pg, f"пусто-{w}"); await pg.click(".rempty .btn"); await pg.wait_for_selector("#fok")
            # пустая форма: понятные сообщения
            await pg.click("#fok"); check("Напишите текст" in await pg.inner_text("#fe2"), f"{w}: пустое правило не сохраняется"); await pg.fill("#fx", "x"); await pg.click("#fok"); check("название раздела" in await pg.inner_text("#fe2"), "без раздела не сохраняется")
            await fill(pg, "", TEXT, EX, "Порядок слов"); await pg.wait_for_selector("#fp .rex li:nth-child(3)")
            h = await pg.inner_html("#fp .rule-x"); check("<li>сначала <b>время</b></li>" in h and "&lt;b&gt;место&lt;/b&gt;" in h, f"списки и жирный работают, чужая разметка - текстом {h[:160]}")
            check(await pg.inner_text("#fp h3") == "Время и место - перед глаголом:" and "Время и место" not in h, "название - первая строка текста, в тексте не повторяется")
            check(await pg.locator("#fp .rex .hz").count() == 2 and await pg.locator("#fp .rex .spk").count() == 2 and await pg.locator("#fp .rule-x .hw").count() == 0, "примеры - с прописью и озвучкой, в тексте прописи нет")
            check(not await pg.evaluate(OVERFLOW), f"{w}: форма помещается"); await shot(pg, f"форма-{w}", True); await save(pg)
            r = await pg.evaluate("()=>[...document.querySelectorAll('.rex li')].map(x=>[x.querySelector('.hzp')?.innerText||x.querySelector('.rex-t').innerText,x.querySelector('.pron')?.innerText||'',x.querySelector('.rex-d')?.innerText||''])")
            check(r == [["我明天去北京。", "wǒ míngtiān qù Běijīng", "Я завтра поеду в Пекин."], ["他在家", "", "Он дома"], ["просто строка без перевода", "", ""]], f"примеры разобраны, непонятная строка - целиком {r}")
            # второе правило: «Ж», черновик при случайном уходе
            await pg.click("#radd"); await pg.wait_for_selector("#fok"); check(await pg.input_value("#fs") != "+new", "раздел прошлого правила уже выбран")
            await fill(pg, "Частица 了", "Изменение ситуации"); await pg.evaluate("document.querySelector('#fx').setSelectionRange(0,9)"); await pg.click("#fb")
            check(await pg.input_value("#fx") == "**Изменение** ситуации", "«Ж» выделяет слово"); await pg.click("#fb"); check(await pg.input_value("#fx") == "Изменение ситуации", "повторно - снимает")
            await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#rltile"); await pg.click("#rltile .btn"); await pg.wait_for_selector(".rdraft"); check("Частица 了" in await pg.inner_text(".rdraft"), "после случайного ухода черновик ждёт в разделе")
            await pg.click(".rdraft .btn"); await pg.wait_for_selector("#fok"); check(await pg.input_value("#fx") == "Изменение ситуации", "текст на месте")
            await pg.reload(); await pg.wait_for_selector("#fok"); check(await pg.input_value("#ft") == "Частица 了", "и после перезагрузки"); await fill(pg, "Частица 了", "Изменение ситуации", "", "Частицы"); await save(pg)
            check(await pg.query_selector(".rdraft") is None and len(await pg.evaluate(TITLES)) == 2, "сохранено - черновика нет")
            check(await pg.evaluate(OPTS, "#rsec") == ["Все разделы (2)", "Порядок слов (1)", "Частицы (1)"], f"список разделов {await pg.evaluate(OPTS, '#rsec')}")
            await shot(pg, f"список-{w}", True); check(not await pg.evaluate(OVERFLOW), f"{w}: список помещается")
            # поиск, только названия
            await pg.fill("#rq", "пекин"); await pg.wait_for_function("document.querySelectorAll('.rule').length===1"); check(await pg.locator(".rsec h2").count() == 1, "поиск - и по примерам"); await pg.fill("#rq", "ничего такого"); await pg.wait_for_selector("text=Ничего не найдено"); await pg.fill("#rq", ""); await pg.wait_for_function("document.querySelectorAll('.rule').length===2")
            await pg.click(".rshort"); check(await pg.locator(".rule-b:visible").count() == 0, "«Только названия» сворачивает"); await shot(pg, f"названия-{w}"); await pg.click(".rule-t >> nth=0"); check(await pg.locator(".rule-b:visible").count() == 1 and await pg.get_attribute(".rule-t >> nth=0", "aria-expanded") == "true", "нажатие на название раскрывает")
            await pg.reload(); await pg.wait_for_selector("#rshort"); check(await pg.is_checked("#rshort"), "выбор запоминается"); await pg.click(".rshort")
            # перенос: id не меняется
            ids = await pg.evaluate("()=>[...document.querySelectorAll('.rule')].map(x=>x.dataset.r)"); await pg.click(".rule-e >> nth=1"); await pg.wait_for_selector("#fok"); await pg.select_option("#fs", index=0); await save(pg)
            check(await pg.evaluate(OPTS, "#rsec") == ["Все разделы (2)", "Порядок слов (2)", "Частицы (0)"] and await pg.evaluate("()=>[...document.querySelectorAll('.rule')].map(x=>x.dataset.r)") == ids, "правило перенесено, id прежний")
            # раздел: переименовать, удалить; правило удалить
            await pg.select_option("#rsec", index=2); await pg.wait_for_selector("#rren"); check("нет правил" in await pg.inner_text("#rlist"), "пустой раздел"); await pg.click("#rren"); await pg.fill("#sheet .slform input", "Служебные слова"); await pg.click("#sheet .slform button"); await pg.wait_for_function("document.querySelector('#rsec').selectedOptions[0].textContent==='Служебные слова (0)'"); check(True, "раздел переименован")
            await shot(pg, f"раздел-{w}"); await pg.click("#rdel"); await pg.wait_for_function("document.querySelector('#rsec').options.length===2"); check(await pg.input_value("#rsec") == "", "раздел удалён, показаны все")
            await pg.click(".rule-e >> nth=1"); await pg.wait_for_selector("#fdel"); await pg.click("#fdel"); await pg.wait_for_selector("#radd"); await settle(pg); check(len(await pg.evaluate(TITLES)) == 1, "правило удалено")
            check(not pg.errs, f"{w}: без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_sync(p, b):
    with fake_site() as url:
        base = {f"users/{UA}/meta/prefs": SEEN, "notes/n1": NOTE(UA, "Порядок слов", RULE("r1", "Время")), "notes/g1": GIVEN("Счётные слова", RULE("g", "个 и 本", "Общее слово - 个", [{"t": "一个人", "p": "yí ge rén", "d": "один человек"}])), f"access/{UA}": {"notes": ["g1", "нет-такого"]}}
        ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", "#rltile")
        check(await pg.evaluate("window.__fsLog.filter(x=>x.op==='onSnapshot').slice(0,6).every(x=>!x.target.includes('notes'))"), "запуск сайта правил не ждёт")
        await open_page(pg, url, "#/rules", ".rule"); check(await pg.evaluate(TITLES) == ["Время", "个 и 本"] and await pg.locator(".rule-e").count() == 1 and "от преподавателя" in await pg.inner_text("#rlist"), f"выданный раздел - с пометкой, без правки; удалённый не мешает {await pg.evaluate(TITLES)}")
        await shot(pg, "выданный", True); await open_page(pg, url, "#/rules/edit/g1/g", ".err"); check(await pg.query_selector("#fok") is None, "чужое правило не открыть на правку по адресу")
        # без сети добавили правило, а на другом устройстве - другое: оба на месте
        await open_page(pg, url, "#/rules/new", "#fok"); await ctx.set_offline(True); await fill(pg, "Место", "Место - после времени"); await save(pg); check("Место" in await pg.evaluate(TITLES) and "на устройстве" in await pg.inner_text("#toast"), "без сети правило сохранено и видно")
        srv = await server_get(pg); r = srv["notes/n1"]; r["items"].append(RULE("r9", "С компьютера")); r["updatedAt"] = 5
        await pg.evaluate("r=>window.__fakeRemote('notes/n1',r)", r); await ctx.set_offline(False); await pg.evaluate("window.dispatchEvent(new Event('online'))")
        sv = await wait_server(pg, lambda s: len(s["notes/n1"]["items"]) == 3, 6); check(sorted(x["title"] for x in sv["notes/n1"]["items"]) == ["Время", "Место", "С компьютера"], f"правила с двух устройств - оба на месте {[x['title'] for x in sv['notes/n1']['items']]}")
        # правку того же правила на другом устройстве не затираем молча
        async def conflict(text, remote):
            await open_page(pg, url, "#/", "#rltile"); await open_page(pg, url, "#/rules/edit/n1/r1", "#fok"); await pg.fill("#fx", text); n = (await server_get(pg))["notes/n1"]; n["items"] = remote(n["items"]); n["updatedAt"] = 9
            await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", n]); await pg.wait_for_timeout(100); await pg.click("#fok"); await pg.wait_for_selector("#cfm")
        body = lambda s, k="r1": next((x["text"] for x in s["notes/n1"]["items"] if x["id"] == k), None)
        await conflict("Моя правка", lambda l: [{**x, "text": "Чужая правка"} if x["id"] == "r1" else x for x in l]); check("изменили на другом устройстве" in await pg.inner_text("#sheet"), "конфликт: вопрос"); await shot(pg, "конфликт")
        await pg.click("#cft"); await pg.wait_for_selector("#radd"); check(body(await server_get(pg)) == "Чужая правка", "«Оставить как там»")
        await conflict("Моя вторая", lambda l: [{**x, "text": "Чужая вторая"} if x["id"] == "r1" else x for x in l]); await pg.click("#cfm"); await pg.wait_for_selector("#radd"); sv = await wait_server(pg, lambda s: body(s) == "Моя вторая"); check(body(sv) == "Моя вторая" and len(sv["notes/n1"]["items"]) == 3, "«Сохранить мою» - остальные правила на месте")
        await conflict("Моя третья", lambda l: [x for x in l if x["id"] != "r1"]); check("удалили" in await pg.inner_text("#sheet"), "правило удалили - вопрос"); await pg.click("#cfm"); await pg.wait_for_selector("#radd"); sv = await wait_server(pg, lambda s: body(s) == "Моя третья"); check(body(sv) == "Моя третья" and len(sv["notes/n1"]["items"]) == 3, "правило возвращено")
        # правка другого правила того же раздела на другом устройстве - не конфликт, ничего не теряется
        await open_page(pg, url, "#/", "#rltile"); await open_page(pg, url, "#/rules/edit/n1/r1", "#fok"); await pg.fill("#fx", "Четвёртая"); n = (await server_get(pg))["notes/n1"]; n["items"].append(RULE("r10", "Ещё одно")); await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", n]); await save(pg)
        sv = await wait_server(pg, lambda s: body(s) == "Четвёртая"); check(body(sv) == "Четвёртая" and body(sv, "r10") == "Текст", "соседнее правило с другого устройства не потеряно")
        # без сети изменили, удалили и переименовали - а на другом устройстве тем временем добавили и изменили другие правила: всё на месте
        await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", NOTE(UA, "Порядок слов", RULE("r1", "Один"), RULE("r2", "Два"), RULE("r4", "Четыре"))]); await pg.wait_for_timeout(100); await open_page(pg, url, "#/", "#rltile"); await open_page(pg, url, "#/rules/edit/n1/r1", "#fok"); await ctx.set_offline(True)
        await pg.fill("#fx", "Без сети"); await save(pg); check([x[:1] for x in await pg.evaluate(TITLES)][:3] == ["О", "Д", "Ч"], "порядок правил после правки прежний")
        await pg.click(".rule-e >> nth=2"); await pg.wait_for_selector("#fdel"); await pg.click("#fdel"); await pg.wait_for_selector("#radd"); await settle(pg)
        srv = await server_get(pg); await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", NOTE(UA, "Порядок слов", RULE("r1", "Один"), RULE("r2", "Два", "С компьютера"), RULE("r4", "Четыре"), RULE("r5", "Пять"))]); await ctx.set_offline(False); await pg.evaluate("window.dispatchEvent(new Event('online'))")
        sv = await wait_server(pg, lambda s: body(s) == "Без сети" and body(s, "r4") is None, 6); check([body(sv, k) for k in ("r1", "r2", "r4", "r5")] == ["Без сети", "С компьютера", None, "Текст"], f"правки без сети не стирают чужих {[body(sv, k) for k in ('r1', 'r2', 'r4', 'r5')]}")
        # черновик правки старше чужой правки - вопрос; правило удалили - текст черновика не пропадает
        await open_page(pg, url, "#/", "#rltile"); await open_page(pg, url, "#/rules/edit/n1/r2", "#fok"); await pg.fill("#fx", "Мой черновик"); await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#rltile")
        n = (await server_get(pg))["notes/n1"]; n["items"] = [{**x, "text": "Новее черновика"} if x["id"] == "r2" else x for x in n["items"]]; await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", n]); await pg.wait_for_timeout(100)
        await open_page(pg, url, "#/rules/edit/n1/r2", "#fok"); check(await pg.input_value("#fx") == "Мой черновик", "черновик правки на месте"); await pg.click("#fok"); await pg.wait_for_selector("#cfm"); check(True, "черновик старше чужой правки - вопрос, а не замена"); await pg.click("#sheet #cft"); await pg.wait_for_selector("#radd"); check(body(await server_get(pg), "r2") == "Новее черновика", "чужая правка цела")
        await open_page(pg, url, "#/rules/edit/n1/r2", "#fok"); await pg.fill("#fx", "Черновик удалённого"); await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#rltile"); n["items"] = [x for x in n["items"] if x["id"] != "r2"]; await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", n]); await pg.wait_for_timeout(100)
        await open_page(pg, url, "#/rules/edit/n1/r2", "#fok"); check(await pg.input_value("#fx") == "Черновик удалённого", "правило удалили - черновик открывается"); await pg.click("#fok"); await pg.click("#cfm"); await pg.wait_for_selector("#radd"); sv = await wait_server(pg, lambda s: body(s, "r2") == "Черновик удалённого"); check(body(sv, "r2") == "Черновик удалённого", "и сохраняется")
        # ушли, не дождавшись сохранения: правило одно, черновика нет
        await open_page(pg, url, "#/rules/new", "#fok"); await fill(pg, "Быстрый уход", "т"); await pg.evaluate("window.__fsLatency=700; document.querySelector('#fok').click(); location.hash='#/'"); await wait_server(pg, lambda s: any(x["title"] == "Быстрый уход" for x in s["notes/n1"]["items"]), 8)
        await pg.wait_for_function("!JSON.parse(localStorage.kartochki_rule_drafts||'{}').list?.new", timeout=6000); await pg.evaluate("window.__fsLatency=30"); check(sum(x["title"] == "Быстрый уход" for x in (await server_get(pg))["notes/n1"]["items"]) == 1, "ушли во время сохранения - правило одно, черновика нет")
        # сеанс закончился - черновик не пропал и другому не достался
        r = await pg.evaluate("""async u=>{ const s=await import('./js/state.js'), n=await import('./js/notes.js'); const me=s.user; n.putDraft('new',{text:'мой'},me.uid); s.setUser(null); n.putDraft('new',{text:'мой 2'},me.uid); s.setUser({uid:'другой'}); n.putDraft('new',{text:'мой 3'},me.uid); const a=n.getDraft('new'); s.setUser(me); const b=n.getDraft('new'); n.putDraft('new',null,me.uid); return [a,b&&b.text]; }""", "")
        check(r == [None, "мой 2"], f"черновик - только своему {r}")
        # доступ забрали - раздел исчез без перезагрузки; размер
        await open_page(pg, url, "#/rules", "#rlist")
        await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", [f"access/{UA}", {"notes": []}]); await pg.wait_for_function("!document.querySelector('#rlist').innerText.includes('преподавателя')", timeout=4000); check(True, "забранный раздел исчез сразу")
        big = {**(await server_get(pg))["notes/n1"], "items": [RULE(f"b{k}", f"П{k}", "я" * 49000) for k in range(10)]}; await pg.evaluate("([k,v])=>window.__fakeRemote(k,v)", ["notes/n1", big]); await open_page(pg, url, "#/", "#rltile"); await open_page(pg, url, "#/rules/new", "#fok"); await fill(pg, "Лишнее", "я" * 49000); await pg.click("#fok"); await pg.wait_for_selector("#fe2 .err")
        check("слишком большой" in await pg.inner_text("#fe2") and len(await pg.input_value("#fx")) == 49000, "раздел больше 1 МБ - понятное сообщение, текст на месте")
        # после первой загрузки - без интернета
        await open_page(pg, url, "#/rules", ".rule"); await ctx.set_offline(True); await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#rltile"); await pg.evaluate("location.hash='#/rules'"); await pg.wait_for_selector(".rule"); check(True, "без интернета раздел читается"); await ctx.set_offline(False)
        check(not [e for e in pg.errs if "ERR_INTERNET" not in e], f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_closed(p, b):
    with fake_site() as url:
        for who, uid, word in ((A, UA, "когда администратор"), (ADMIN, UADM, "firestore.rules")):
            ctx, pg = await device(b, url, {"sets/s1": fs_set(uid), f"users/{uid}/meta/prefs": SEEN, f"access/{UB}": {"sets": []}}, user=who); await ctx.add_init_script("window.__fsDeny='notes'")
            await open_page(pg, url, "#/", ".setcard"); await open_page(pg, url, "#/set/s1", "#ctab"); await open_page(pg, url, "#/rules", "main h1"); await pg.wait_for_selector("text=ещё не включён"); t = await pg.inner_text("main"); check(word in t, f"{who}: понятное сообщение"); await shot(pg, f"закрыто-{'админ' if who == ADMIN else 'пользователь'}")
            await open_page(pg, url, "#/rules/new", "text=ещё не включён"); check(await pg.query_selector("#fok") is None, "форма не открывается - текст некуда сохранить")
            await open_page(pg, url, "#/", "#bk")
            async with pg.expect_download() as dl: await pg.click("#bk")
            check(json.load(open(await (await dl.value).path(), encoding="utf-8"))["sets"][0]["title"] == "Набор", "резервная копия работает")
            if who == ADMIN: await open_page(pg, url, f"#/admin/users/{UB}", "#gall"); check("опубликуйте новые правила" in await pg.inner_text("main"), "карточка пользователя открывается"); await open_page(pg, url, "#/admin/sets", "#mig")
            await ctx.close()


async def part_admin(p, b):
    with fake_site() as url:
        base = {f"users/{u}/meta/prefs": SEEN for u in (UA, UADM)}; base.update({f"users/{UA}": {"email": A, "created": 1, "lastLogin": 2}, f"users/{UB}": {"email": B, "created": 1, "lastLogin": 1}, f"access/{UA}": {"sets": ["s9"], "revoked": ["s8"]},
            "notes/n1": GIVEN("Мой раздел", RULE("r1", "Время"), RULE("r2", "Место")), "notes/n2": GIVEN("Второй"), "notes/u1": NOTE(UA, "Записи ученика", RULE("x", "Личное", "**Важно**"))})
        ctx, pg = await device(b, url, base, user=ADMIN); await open_page(pg, url, "#/rules", ".rule"); check(await pg.evaluate(OPTS, "#rsec") == ["Все разделы (2)", "Второй (0)", "Мой раздел (2)"], "у администратора - только свои записи")
        await open_page(pg, url, f"#/admin/users/{UA}", "[data-accn]"); await shot(pg, "панель", True); check(not await pg.evaluate(OVERFLOW), "карточка пользователя помещается"); check("Записи ученика" in await pg.inner_text("main") and "1 правило" in await pg.inner_text("main"), "разделы пользователя - названия и число правил")
        await pg.click("[data-sec]"); await pg.wait_for_selector("#sheet .rule"); check(await pg.locator("#sheet .rule b").count() == 1 and await pg.locator("#sheet .rule-e").count() == 0, "раздел пользователя открыт для чтения"); await shot(pg, "панель-раздел"); await pg.click("#shok")
        await pg.check("[data-accn=n1]"); sv = await wait_server(pg, lambda s: s[f"access/{UA}"].get("notes") == ["n1"]); check(sv[f"access/{UA}"] == {"sets": ["s9"], "revoked": ["s8"], "notes": ["n1"]}, f"раздел выдан, наборы не тронуты {sv[f'access/{UA}']}")
        await pg.wait_for_selector("[data-accn=n1]:checked"); await pg.uncheck("[data-accn=n1]"); sv = await wait_server(pg, lambda s: s[f"access/{UA}"].get("notes") == []); check(sv[f"access/{UA}"]["notes"] == [], "забран")
        await open_page(pg, url, "#/admin/sets", "[data-gnote=n1]"); await pg.click("[data-gnote=n1]"); sv = await wait_server(pg, lambda s: s.get(f"access/{UB}", {}).get("notes") == ["n1"]); check(sv[f"access/{UB}"] == {"notes": ["n1"]} and sv[f"access/{UA}"]["notes"] == ["n1"], "выдано всем"); await shot(pg, "панель-наборы", True)
        # новый раздел администратора можно выдавать (shared); удалённый убирается из выданных
        await open_page(pg, url, "#/rules/new", "#fok"); await fill(pg, "Новое", "т", "", "Третий"); await save(pg); sv = await wait_server(pg, lambda s: any(v["title"] == "Третий" for v in notes_of(s).values())); check(next(v for v in notes_of(sv).values() if v["title"] == "Третий").get("shared") is True, "раздел администратора - с отметкой shared")
        await pg.select_option("#rsec", "n1"); await pg.wait_for_selector("#rdel"); await pg.click("#rdel"); sv = await wait_server(pg, lambda s: "notes/n1" not in s and s[f"access/{UB}"]["notes"] == [], 6); check("notes/n1" not in sv and sv[f"access/{UB}"]["notes"] == [] and sv[f"access/{UA}"]["notes"] == [], "удалённый раздел убран из выданных")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_backup(p, b):
    with fake_site() as url:
        n = NOTE(UA, "Порядок слов", RULE("r1", "Время", "Т", [{"t": "一", "p": "yī", "d": "один"}]), RULE("r2", "Место")); ctx, pg = await device(b, url, {"sets/s1": fs_set(UA), f"users/{UA}/meta/prefs": SEEN, "notes/n1": n, "notes/g1": GIVEN("Чужой", RULE("g")), f"access/{UA}": {"notes": ["g1"]}}, user=A)
        await open_page(pg, url, "#/", "#bk")
        async with pg.expect_download() as dl: await pg.click("#bk")
        d = json.load(open(await (await dl.value).path(), encoding="utf-8")); check(d["notes"] == [{"id": "n1", "title": n["title"], "items": n["items"]}], f"в копии - только свои разделы {d['notes']}")
        d["sets"] = []; await restore(pg, d); await pg.wait_for_timeout(600); check(notes_of(await server_get(pg)) == {"n1": n, "g1": GIVEN("Чужой", RULE("g"))}, "восстановление сюда же ничего не меняет")
        d["notes"][0]["items"].append(RULE("r3", "Новое")); await restore(pg, d); sv = await wait_server(pg, lambda s: len(s["notes/n1"]["items"]) == 3); check([x["id"] for x in sv["notes/n1"]["items"]] == ["r1", "r2", "r3"], "недостающее правило дописано"); await ctx.close()
        ctx, pg = await device(b, url, {"sets/s2": fs_set(UB), f"users/{UB}/meta/prefs": SEEN}, user=B); await open_page(pg, url, "#/", "#bk")
        for k in (1, 2): await restore(pg, d); await wait_server(pg, lambda s: notes_of(s)); await pg.wait_for_timeout(500); v = list(notes_of(await server_get(pg)).values()); check(len(v) == 1 and [x["id"] for x in v[0]["items"]] == ["r1", "r2", "r3"] and v[0]["ownerId"] == UB, f"новый аккаунт, раз {k}: один раздел, правила целы")
        bad = {**d, "notes": [None, 5, {"title": 5, "items": []}, {"title": "Б", "items": [None, {"title": "<img src=x onerror=window.__xss=1>", "text": 5, "ex": [None, {"t": "я", "junk": 1}]}], "junk": 1, "ownerId": UA}]}; await restore(pg, bad); sv = await wait_server(pg, lambda s: len(notes_of(s)) == 2); v = [x for x in notes_of(sv).values() if x["title"] == "Б"]
        check(v and set(v[0]) == {"title", "items", "ownerId", "createdAt", "updatedAt"} and v[0]["items"][0]["ex"] == [{"t": "я"}], f"повреждённая копия очищается {v}"); await open_page(pg, url, "#/rules", ".rule"); check(not await pg.evaluate("window.__xss"), "разметка из копии не исполняется")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_webkit(p, b):
    wk = await p.webkit.launch()
    with server() as url:
        ctx = await wk.new_context(**p.devices["iPhone 13"], service_workers="block"); await ctx.route("**/config.js", lambda r: r.fulfill(body=DEMO_CONFIG, content_type="application/javascript")); await ctx.add_init_script(STUB); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await open_page(pg, url, "#/rules/new", "#fok"); await fill(pg, "", "Слово важное", "", "Раздел"); await pg.evaluate("()=>{ const x=document.querySelector('#fx'); x.focus(); x.setSelectionRange(6,12); }"); await pg.tap("#fb")
        check(await pg.input_value("#fx") == "Слово **важное**" and await pg.evaluate("document.activeElement.id") == "fx", "WebKit: «Ж» - выделение и клавиатура на месте")
        await pg.fill("#fx", "\n".join(f"Строка {k} с длинным текстом правила, который переносится" for k in range(200))); await pg.tap("#fok"); await pg.wait_for_selector(".rule"); r = [await pg.evaluate("[document.documentElement.scrollWidth,innerWidth,visualViewport.width]"), (await pg.text_content(".rule"))[-60:]]; check(r[0][0] <= r[0][1] + 1 and "Строка 199" in r[1], f"WebKit: большой текст сохранён целиком {r}")
        check(not errs, f"WebKit: без ошибок {errs[:2]}")
    await wk.close()


PARTS = {"ui": part_ui, "sync": part_sync, "closed": part_closed, "admin": part_admin, "backup": part_backup, "webkit": part_webkit}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](p, b)
        await b.close()
    sys.exit(check.finish("Правила"))

if __name__ == "__main__": asyncio.run(main())
