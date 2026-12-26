"""Сохранность данных с поддельным Firebase (tests/fakefb.py): настоящий id набора важнее поля id внутри данных,
правка набора в двух вкладках, предел размера документа, полная резервная копия, смена дня и часов, ответы офлайн
на двух устройствах, удаление и отзыв набора во время занятия, выход с несохранёнными ответами.

    python tests/test_data.py [часть …]
"""
import asyncio, datetime, json, sys, time
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import DESKTOP, Checks, answer_q, demo_page, launch, server
from fakefb import ADMIN, device, fake_site, server_get, uid_of

check = Checks()
A = "anna@example.com"
UA = uid_of(A)


def fs_set(owner, title="Набор", cards=None, **extra):
    cards = cards or [{"id": f"c{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(
        [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("人", "rén", "человек"), ("大", "dà", "большой"), ("小", "xiǎo", "маленький")])]
    return {"title": title, "description": "", "folder": "", "lang": "zh", "cards": cards, "public": False, "shared": False,
            "ownerId": owner, "createdAt": 1, "updatedAt": 1, **extra}


async def open_page(pg, url, h, sel):
    await pg.goto(url + h); await pg.wait_for_selector(sel, timeout=8000)


async def wait_server(pg, ok, timeout=5):
    """Ждёт, пока данные «сервера» не удовлетворят условию ok(данные); возвращает последние данные (и если не дождались)."""
    end = time.time() + timeout
    while True:
        sv = await server_get(pg)
        if ok(sv) or time.time() > end: return sv
        await pg.wait_for_timeout(50)


async def part_id(b, url):
    """Поле id внутри данных (набора или прогресса) не должно подменять настоящий id документа."""
    data = {"sets/real1": fs_set(UA, "Мой набор", id="other9"), "users/%s/progress/link1" % UA: {"known": [], "title": "По ссылке", "opened": 5, "id": "zzz"}}
    ctx, pg = await device(b, url, data, user=A)
    await open_page(pg, url, "#/", ".setcard")
    ids = await pg.eval_on_selector_all(".setcard", "e=>e.map(x=>x.dataset.id)")
    check("real1" in ids and "other9" not in ids, f"набор с посторонним полем id: на главной настоящий id ({ids})")
    check("link1" in ids and "zzz" not in ids, f"прогресс с посторонним полем id: на главной настоящий id набора ({ids})")
    await open_page(pg, url, "#/study/real1/test", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    await answer_q(pg, lambda c: True)
    await pg.evaluate("location.hash='#/'")
    sv = await wait_server(pg, lambda s: f"users/{UA}/progress/real1" in s)
    check(f"users/{UA}/progress/real1" in sv and f"users/{UA}/progress/other9" not in sv, "ответ записан в прогресс настоящего набора, а не набора из поля id")
    await ctx.close()


async def edit_title(pg, url, sid, title, line=None):
    """Открыть редактор набора и поменять название (и добавить строку карточки), не сохраняя."""
    await open_page(pg, url, f"#/edit/{sid}", "#sv")
    await pg.fill("#ti", title)
    if line: await pg.evaluate("l=>{const t=document.querySelector('#tx'); t.value+='\\n'+l; t.oninput();}", line)


async def part_conflict(b, url):
    """Правка набора на двух устройствах и в двух вкладках: молча чужая правка не теряется."""
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, "Урок")}, user=A)
    await open_page(pg, url, "#/", ".setcard")
    # 1. другое устройство изменило набор, пока он открыт в редакторе
    await edit_title(pg, url, "s1", "Моё название", "王 - wáng - король")
    remote = fs_set(UA, "Название с телефона", updatedAt=2000); remote["cards"].append({"id": "r1", "t": "木", "p": "mù", "d": "дерево"})
    await pg.evaluate("d=>window.__fakeRemote('sets/s1',d)", remote); await pg.wait_for_timeout(200)
    await pg.click("#sv"); dlg = await pg.wait_for_selector("#sheet #cfm", timeout=4000) if await seen(pg, "#sheet #cfm") else None
    sv = await server_get(pg)
    check(dlg and sv["sets/s1"]["title"] == "Название с телефона", "набор изменён на другом устройстве: вопрос, чужая правка не перезаписана")
    if dlg:
        check("7 карточек" in await pg.inner_text("#sheet"), "в вопросе видно, сколько карточек в новой версии и в правке")
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(100)
        check("Моё название" == await pg.input_value("#ti") and "王" in await pg.input_value("#tx"), "вопрос закрыт - введённое осталось в редакторе")
        # 2. открыть новую версию: правка показана рядом и возвращается в поля
        await pg.click("#sv"); await pg.click("#cft"); await pg.wait_for_selector("#draft")
        check(await pg.input_value("#ti") == "Название с телефона" and "木" in await pg.input_value("#tx"), "«Открыть новую версию» - в полях новая версия")
        check("王" in await pg.input_value("#drt"), "введённый список сохранён рядом")
        await pg.click("#drb"); check(await pg.input_value("#ti") == "Моё название" and "王" in await pg.input_value("#tx"), "«Вернуть мою правку» возвращает введённое")
        # 3. сохранить мою версию
        await pg.click("#sv"); sv = await wait_server(pg, lambda s: s["sets/s1"]["title"] == "Моё название")
        check(sv["sets/s1"]["title"] == "Моё название" and any(c["t"] == "王" for c in sv["sets/s1"]["cards"]), "после выбора новой версии сохранение проходит без вопроса")
    await ctx.close()

    # 4. две вкладки одного браузера, «Сохранить мою версию»
    ctx, p1 = await device(b, url, {"sets/s1": fs_set(UA, "Урок")}, user=A)
    await open_page(p1, url, "#/", ".setcard"); await edit_title(p1, url, "s1", "Из первой вкладки")
    d = fs_set(UA, "Из второй вкладки", updatedAt=3000); await p1.evaluate("d=>window.__fakeRemote('sets/s1',d)", d); await p1.wait_for_timeout(200)
    await p1.click("#sv")
    if await seen(p1, "#cfm"):
        await p1.click("#cfm"); sv = await wait_server(p1, lambda s: s["sets/s1"]["title"] == "Из первой вкладки")
        check(sv["sets/s1"]["title"] == "Из первой вкладки", "«Сохранить мою версию» сохраняет правку")
    # 5. набор удалён, пока его правят
    await edit_title(p1, url, "s1", "Правка удалённого"); await p1.evaluate("window.__fakeRemote('sets/s1',null)"); await p1.wait_for_timeout(200)
    await p1.click("#sv"); ok = await seen(p1, "#cfm")
    check(ok and "удалили" in await p1.inner_text("#sheet"), "набор удалён на другом устройстве: вопрос перед сохранением")
    if ok: await p1.click("#cfm"); sv = await wait_server(p1, lambda s: "sets/s1" in s); check("sets/s1" in sv, "«Всё равно сохранить» создаёт набор снова")
    check(not p1.errs, f"нет ошибок в консоли {p1.errs[:2]}")
    await ctx.close()

    # 6. правка одной карточки на странице набора: чужие карточки остаются, та же карточка - вопрос
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, "Урок")}, user=A)
    await open_page(pg, url, "#/set/s1", "[data-edit]")
    async def edit_card(cid, val):
        await pg.click(f"#ctab tr[data-cid='{cid}'] [data-edit]"); await pg.fill(".e-d", val)
    await edit_card("c0", "вода (моя)")
    r = fs_set(UA, "Урок", updatedAt=4000); r["cards"][1]["d"] = "огонь (с телефона)"
    await pg.evaluate("d=>window.__fakeRemote('sets/s1',d)", r); await pg.wait_for_timeout(200)
    await pg.click(".e-save"); sv = await wait_server(pg, lambda s: s["sets/s1"]["cards"][0]["d"] == "вода (моя)")
    ds = [c["d"] for c in sv["sets/s1"]["cards"]]
    check(ds[0] == "вода (моя)" and ds[1] == "огонь (с телефона)", f"правка карточки не затирает другую, изменённую на телефоне {ds[:2]}")
    await pg.wait_for_selector("#ctab tr[data-cid='c0'] [data-edit]"); await pg.wait_for_timeout(600); await edit_card("c2", "гора (моя)")
    r = sv["sets/s1"]; r["cards"][2]["d"] = "гора (с телефона)"; r["updatedAt"] = r["updatedAt"] + 5
    await pg.evaluate("d=>window.__fakeRemote('sets/s1',d)", r); await pg.wait_for_timeout(200)
    await pg.click(".e-save"); ok = await seen(pg, "#cfm")
    check(ok and "гора (с телефона)" in await pg.inner_text("#sheet"), "та же карточка изменена на телефоне - вопрос с её новым видом")
    if ok: await pg.click("#cfm"); sv = await wait_server(pg, lambda s: s["sets/s1"]["cards"][2]["d"] == "гора (моя)"); check(sv["sets/s1"]["cards"][2]["d"] == "гора (моя)", "«Сохранить мою правку» записывает карточку")
    await ctx.close()

    # 7. без интернета сохранение работает как раньше
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, "Урок")}, user=A)
    await open_page(pg, url, "#/", ".setcard"); await edit_title(pg, url, "s1", "Без сети"); await ctx.set_offline(True)
    t0 = time.time(); await pg.click("#sv"); await pg.wait_for_function("location.hash==='#/set/s1'", timeout=4000)
    check(time.time() - t0 < 2 and not await pg.query_selector("#cfm"), "без интернета сохраняется сразу, без вопросов")
    await ctx.set_offline(False); sv = await wait_server(pg, lambda s: s["sets/s1"]["title"] == "Без сети"); check(sv["sets/s1"]["title"] == "Без сети", "когда сеть появилась, правка ушла на сервер")
    await ctx.close()


async def seen(pg, sel, timeout=2500):
    try: await pg.wait_for_selector(sel, timeout=timeout); return True
    except Exception: return False


async def part_size(b, url):
    """Предел документа Firestore 1 МБ: понятное сообщение до отправки, импорт делит набор."""
    note = "очень подробная заметка с примерами употребления " * 6   # ~300 букв, 2 байта на букву
    big = [{"id": f"c{k}", "t": f"слово{k}", "d": f"перевод{k}", "n": note} for k in range(1900)]
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, "Малый")}, user=A)
    await open_page(pg, url, "#/new", "#sv"); await pg.fill("#ti", "Большой")
    await pg.evaluate("l=>{const t=document.querySelector('#tx'); t.value=l; t.oninput();}", "\n".join(f"{c['t']} - {c['d']} // {c['n']}" for c in big))
    await pg.click("#sv"); await pg.wait_for_timeout(700); err = await pg.inner_text("#e") if await pg.query_selector("#e") else ""
    sv = await server_get(pg)
    check("слишком большой" in err and "заметки" in err and "разделите" in err.lower(), f"редактор: понятное сообщение о размере ({err[:120]})")
    check(len([k for k in sv if k.startswith("sets/")]) == 1, "слишком большой набор не отправлен")
    check(await pg.query_selector("#tx") is not None and len(await pg.input_value("#tx") if await pg.query_selector("#tx") else "") > 100000, "введённый список остался в редакторе")
    n = await pg.evaluate("""async()=>{ const m=await import('./js/size.js'); return [m.docBytes('дом'),m.docBytes({a:1,b:[true,null,'x']}),m.docBytes({u:undefined})]; }""")
    check(n == [7, 2 + 8 + 2 + 1 + 1 + 2, 0], f"размер считается по правилам Firestore {n}")
    # импорт: большой набор делится на части, которые помещаются
    await pg.evaluate("window.onbeforeunload=null"); await open_page(pg, url, "#/import", "#itx")
    await pg.evaluate("l=>{const t=document.querySelector('#itx'); t.value=l; t.oninput();}", "# Большой\n" + "\n".join(f"{c['t']} - {c['d']} // {c['n']}" for c in big))
    await pg.wait_for_selector("#igo:not([disabled])", timeout=8000); await pg.click("#igo"); await pg.wait_for_selector(".impdone", timeout=20000)
    sv = await wait_server(pg, lambda s: sum(len(v["cards"]) for k, v in s.items() if k.startswith("sets/")) == 1906, 10)
    sets = [v for k, v in sv.items() if k.startswith("sets/") and v["title"].startswith("Большой")]
    sizes = [len(json.dumps(v["cards"], ensure_ascii=False).encode()) for v in sets]
    check(len(sets) >= 2 and sum(len(v["cards"]) for v in sets) == 1900 and max(sizes) < 1.1e6, f"импорт: набор разделён на части, карточки все на месте {[(v['title'], len(v['cards'])) for v in sets]}")
    # восстановление копии со слишком большим набором: остальные восстанавливаются, про этот - сообщение
    await open_page(pg, url, "#/", "#rsb")
    msgs = []; pg.on("dialog", lambda d: msgs.append(d.message))
    data = {"app": "kartochki", "version": 1, "sets": [{"title": "Огромный", "cards": big, "progress": {}}, {"title": "Обычный", "cards": big[:3], "progress": {}}]}
    await pg.set_input_files("#rsf", {"name": "k.json", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
    sv = await wait_server(pg, lambda s: any(v.get("title") == "Обычный" for v in s.values() if isinstance(v, dict)), 6); await pg.wait_for_timeout(300)
    t = [v.get("title") for k, v in sv.items() if k.startswith("sets/")]
    check("Обычный" in t and "Огромный" not in t and any("Огромный" in m and "слишком большой" in m for m in msgs), f"восстановление копии: слишком большой набор назван в сообщении, остальные восстановлены")
    await ctx.close()


DAY = 86400000
fs = lambda last, due, **x: {"due": due, "stab": 5, "diff": 5, "reps": 3, "lapses": 0, "state": 2, "last": last, "step": 0, **x}
sm = lambda due, i=3: {"reps": 3, "int": i, "ease": 2.5, "lapses": 0, "due": due}


async def restore(pg, data):
    await pg.set_input_files("#rsf", {"name": "k.json", "mimeType": "application/json", "buffer": json.dumps(data).encode()})


async def part_backup(b, url):
    """Полная копия: статистика, настройки, «Предложения», прогресс выданных наборов; восстановление ничего не удваивает и не затирает."""
    now = int(time.time() * 1000); td = now // DAY; ds = lambda k: time.strftime("%Y-%m-%d", time.gmtime((td - k) * 86400))
    ADM = uid_of(ADMIN); P = f"users/{UA}/progress/"
    run = {"mode": "normal", "n": 30, "acc": 80, "retN": 1, "retOk": 1, "t": 111}
    server = {"sets/s1": fs_set(UA, "Свой"), "sets/ph1": fs_set(UA, "Мои фразы", [{"id": "f1", "t": "我叫萨沙。", "d": "Меня зовут Саша."}], phrases=True),
              "sets/adm1": fs_set(ADM, "Выданный", public=True, shared=True), "sets/adm2": fs_set(ADM, "Второй выданный", public=True, shared=True),
              f"access/{UA}": {"sets": ["adm1", "adm2"]},
              P + "s1": {"known": ["c0"], "srs": {"c0": sm(td + 2)}, "fsrs": {"c0": fs(now - DAY, now + 5 * DAY)}, "miss": {"c1": 2}, "missAt": {"c1": td}, "starred": ["c2"]},
              P + "adm1": {"known": ["c0", "c1"], "srs": {"c0": sm(td + 2), "c1": sm(td + 1)}, "fsrs": {"c0": fs(now - 2 * DAY, now), "c1": fs(now - 2 * DAY, now)}, "title": "Выданный", "opened": 5},
              P + "adm2": {"known": ["c3"], "title": "Второй выданный", "opened": 5},
              P + "_phrases": {"known": ["s001", "ph1~f1"], "srs": {"s001": sm(td + 1), "ph1~f1": sm(td + 1)}},
              f"users/{UA}/meta/stats": {"days": {ds(1): {"n": 20, "ok": 15}, ds(3): {"n": 7, "ok": 7}}, "daily": {ds(1): {"runs": [run]}}},
              f"users/{UA}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
    ctx, pg = await device(b, url, server, user=A, settings={"nOpts": "8", "sound": False})
    await open_page(pg, url, "#/", "#bk")
    await pg.evaluate("localStorage.setItem('kartochki_phrases_opts',JSON.stringify({known:'learned',off:['ph1']}))")
    async with pg.expect_download() as dl: await pg.click("#bk")
    data = json.load(open(await (await dl.value).path(), encoding="utf-8"))
    check(data.get("version") == 2 and len(data["sets"]) == 2, "копия версии 2, свои наборы на месте")
    check(data.get("stats", {}).get("days", {}).get(ds(1)) == {"n": 20, "ok": 15} and data.get("stats", {}).get("daily"), "в копии есть статистика")
    check(data.get("settings", {}).get("nOpts") == "8" and "kartochki_phrases_opts" in data.get("opts", {}), "в копии есть настройки")
    check("ph1~f1" in str(data.get("phrases")), "в копии есть прогресс «Предложений»")
    check({x["id"] for x in data.get("others", [])} == {"adm1", "adm2"}, "в копии есть прогресс выданных наборов")
    check("AIza" not in json.dumps(data) and A not in json.dumps(data), "в копии нет почты и ключа")
    if data.get("version") != 2: return await ctx.close()

    # восстановление в тот же аккаунт: ничего не удвоилось; более свежее не затёрто; доступ ко второму набору отозван
    sv = await server_get(pg); sv[P + "adm1"]["fsrs"]["c0"] = fs(now - 1000, now + 9 * DAY, reps=9); sv[P + "adm1"]["srs"]["c0"] = sm(td + 9); sv[P + "adm1"]["known"] = ["c1"]
    del sv[P + "adm1"]["fsrs"]["c1"]; sv[f"users/{UA}/meta/stats"]["days"][ds(1)] = {"n": 25, "ok": 18}; sv[f"users/{UA}/meta/stats"]["days"].pop(ds(3))
    sv[f"access/{UA}"] = {"sets": ["adm1"], "revoked": ["adm2"]}; del sv[P + "adm2"]
    await ctx.close(); ctx, pg = await device(b, url, sv, user=A); msgs = []; pg.on("dialog", lambda d: msgs.append(d.message))
    await open_page(pg, url, "#/", "#rsb"); await restore(pg, data)
    ok = lambda s: ds(3) in s[f"users/{UA}/meta/stats"]["days"] and len([k for k in s if k.startswith("sets/")]) == 6
    s1 = await wait_server(pg, ok, 8); await pg.wait_for_timeout(400); s1 = await server_get(pg); st = s1[f"users/{UA}/meta/stats"]
    check(st["days"][ds(1)] == {"n": 25, "ok": 18} and st["days"][ds(3)] == {"n": 7, "ok": 7} and len(st["daily"][ds(1)]["runs"]) == 1, f"статистика не удвоилась, недостающий день добавлен {st}")
    p1 = s1[P + "adm1"]
    check(p1["fsrs"]["c0"]["reps"] == 9 and p1["srs"]["c0"]["due"] == td + 9 and "c0" not in p1["known"], "более свежий прогресс выданного набора не затёрт")
    check("c1" in p1["fsrs"], "недостающий прогресс выданного набора восстановлен")
    check(P + "adm2" not in s1 and any("Второй выданный" in m and "недоступен" in m for m in msgs), "прогресс забранного набора не восстановлен, об этом сказано")
    nid = {v["title"]: k[5:] for k, v in s1.items() if k.startswith("sets/") and k[5:] not in ("s1", "ph1", "adm1", "adm2")}
    pr = s1.get(P + nid.get("Свой", "-"), {})
    check(pr.get("known") == ["c0"] and pr.get("starred") == ["c2"] and pr.get("fsrs", {}).get("c0"), "свой набор восстановлен с прогрессом")
    check(f"{nid['Мои фразы']}~f1" in s1[P + "_phrases"]["srs"], "прогресс своих фраз привязан к восстановленному набору")
    opt = await pg.evaluate("[JSON.parse(localStorage.kartochki_settings).nOpts, JSON.parse(localStorage.kartochki_phrases_opts).off]")
    check(opt[0] == "8" and nid["Мои фразы"] in opt[1], f"настройки восстановлены {opt}")
    await restore(pg, data); await wait_server(pg, lambda s: len([k for k in s if k.startswith("sets/")]) == 8, 8); await pg.wait_for_timeout(500)
    s2 = await server_get(pg); check(s2[f"users/{UA}/meta/stats"] == st and s2[P + "adm1"]["fsrs"] == p1["fsrs"], "повторное восстановление статистику и прогресс не меняет")
    check(not pg.errs, f"нет ошибок в консоли {pg.errs[:2]}")
    # старый файл (версия 1)
    old = {"app": "kartochki", "version": 1, "sets": [{"title": "Старая копия", "lang": "zh", "cards": server["sets/s1"]["cards"], "progress": {"known": ["c1"]}}]}
    await restore(pg, old); s3 = await wait_server(pg, lambda s: any(v.get("title") == "Старая копия" for v in s.values() if isinstance(v, dict)), 6)
    k = next((k[5:] for k, v in s3.items() if isinstance(v, dict) and v.get("title") == "Старая копия" and k.startswith("sets/")), None)
    await pg.wait_for_timeout(300); s3 = await server_get(pg); check(k and s3.get(P + k, {}).get("known") == ["c1"], "файл версии 1 читается")
    # испорченный файл не ломает страницу
    for bad in ([], {"version": 2, "sets": "x", "stats": 5, "phrases": [], "opts": {"kartochki_phrases_opts": 3}, "settings": {"nOpts": {}}}): await restore(pg, bad); await pg.wait_for_timeout(200)
    check(not pg.errs and await pg.query_selector("#bk") is not None, f"испорченная копия: без ошибок {pg.errs[:2]}")
    await ctx.close()


async def start(pg, url, h, sel="#go"):
    await open_page(pg, url, h, sel); await pg.click(sel); await pg.wait_for_selector("#qp")


async def device_tz(b, url, data, tz, at):
    """Устройство в часовом поясе tz с часами at (местное время)."""
    new = b.new_context
    async def nc(**k): return await new(**{**k, "timezone_id": tz})
    b.new_context = nc
    try: ctx, pg = await device(b, url, data, user=A)
    finally: b.new_context = new
    await set_clock(pg, at); return ctx, pg


async def set_clock(pg, at): await pg.clock.set_system_time(datetime.datetime.fromisoformat(at))


async def part_dates(b, url):
    """Смена дня во время занятия, перевод часов, летнее время, крайние часовые пояса."""
    P = f"users/{UA}/progress/s1"
    # полночь во время занятия (Москва)
    ctx, pg = await device_tz(b, url, {"sets/s1": fs_set(UA)}, "Europe/Moscow", "2026-05-10T23:59:00+03:00")
    await start(pg, url, "#/study/s1/test")
    for _ in range(2): await answer_q(pg, lambda c: True)
    await set_clock(pg, "2026-05-11T00:01:00+03:00")
    while await answer_q(pg, lambda c: True): pass
    await pg.evaluate("location.hash='#/'"); sv = await wait_server(pg, lambda s: sum(d["n"] for d in s.get(f"users/{UA}/meta/stats", {}).get("days", {}).values()) == 6 and len(s.get(P, {}).get("fsrs", {})) == 6)
    d = sv.get(f"users/{UA}/meta/stats", {}).get("days", {})
    check(d.get("2026-05-10") == {"n": 2, "ok": 2, "nw": 2} and d.get("2026-05-11") == {"n": 4, "ok": 4, "nw": 4}, f"полночь во время занятия: ответы разнесены по дням {d}")
    check(len(sv[P]["fsrs"]) == 6 and not pg.errs, f"полночь во время занятия: прогресс по всем карточкам, ошибок нет {pg.errs[:1]}")
    # часы переведены назад на два дня: занятие идёт, дата последнего повторения не в будущем
    await set_clock(pg, "2026-05-09T12:00:00+03:00"); await pg.reload(); await start(pg, url, "#/study/s1/test")
    while await answer_q(pg, lambda c: True): pass
    lim = datetime.datetime.fromisoformat("2026-05-09T12:10:00+03:00").timestamp() * 1000; await pg.evaluate("location.hash='#/'")
    # статистика и прогресс - две записи, ждём обе
    sv = await wait_server(pg, lambda s: s[f"users/{UA}/meta/stats"]["days"].get("2026-05-09", {}).get("n") == 6 and all(x["last"] <= lim for x in s[P]["fsrs"].values()))
    check(sv[f"users/{UA}/meta/stats"]["days"].get("2026-05-09", {}).get("n") == 6 and all(x["last"] <= lim for x in sv[P]["fsrs"].values()) and not pg.errs, f"часы переведены назад: ответы приняты, даты не в будущем {sv[f'users/{UA}/meta/stats']['days']} {[x['last'] - lim for x in sv[P]['fsrs'].values() if x['last'] > lim]} {pg.errs[:1]}")
    await ctx.close()
    # крайние пояса и переход на летнее и зимнее время: «Повторение» сегодня - завтра карточки ждут
    for tz, at, nxt in [("Pacific/Honolulu", "2026-03-10T23:30:00-10:00", "2026-03-11T08:00:00-10:00"), ("Pacific/Tongatapu", "2026-03-10T00:20:00+13:00", "2026-03-11T00:10:00+13:00"),
                        ("Europe/Berlin", "2026-03-28T23:30:00+01:00", "2026-03-29T08:00:00+02:00"), ("Europe/Berlin", "2026-10-24T23:30:00+02:00", "2026-10-25T08:00:00+01:00")]:
        ctx, pg = await device_tz(b, url, {"sets/s1": fs_set(UA)}, tz, at)
        await start(pg, url, "#/study/s1/test")
        while await answer_q(pg, lambda c: True): pass
        days = await pg.evaluate("""async nxt=>{ const s=await import('./js/srs.js'), u=await import('./js/util.js'); const t=u.today(), g=s.nextSrs(null,2); return {t:u.dayStr(t), due:u.dayStr(g.due), ms:s.fsDay(s.dayMs(t))-t}; }""", nxt)
        await set_clock(pg, nxt); t2 = await pg.evaluate("import('./js/util.js').then(u=>u.dayStr(u.today()))")
        check(days["t"] == at[:10] and days["due"] == nxt[:10] == t2 and days["ms"] == 0 and not pg.errs, f"{tz} {at[:10]}: день местный, «завтра» - завтра {days} {t2} {pg.errs[:1]}")
        await ctx.close()


async def part_sync(b, url):
    """Ответы офлайн на двух устройствах; набор удалён или доступ отозван во время занятия; выход и вход под другим пользователем."""
    P = f"users/{UA}/progress/s1"; ST = f"users/{UA}/meta/stats"; base = {"sets/s1": fs_set(UA)}
    # два устройства без сети отвечают на один набор: первое - верно на всё, второе - ошибается на c0 и c1
    async def offline_session(decide):
        ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", ".setcard"); await start(pg, url, "#/study/s1/test")
        await ctx.set_offline(True)
        while await answer_q(pg, decide): pass
        return ctx, pg
    c1, p1 = await offline_session(lambda c: True)
    c2, p2 = await offline_session(lambda c: c not in ("c0", "c1"))
    await c1.set_offline(False); s1 = await wait_server(p1, lambda s: s.get(ST, {}).get("days") and P in s)
    for k in (P, ST): await p2.evaluate("([k,d])=>window.__fakeRemote(k,d)", [k, s1.get(k)])
    await c2.set_offline(False); s2 = await wait_server(p2, lambda s: sum(d["n"] for d in s.get(ST, {}).get("days", {}).values()) == 12 and s.get(P, {}).get("miss"))
    d = list(s2[ST]["days"].values())
    check(sum(x["n"] for x in d) == 12 and sum(x["ok"] for x in d) == 10, f"офлайн на двух устройствах: счётчики сложились {d}")
    check(set(s2[P]["fsrs"]) == {f"c{k}" for k in range(6)} and s2[P].get("miss") == {"c0": 1, "c1": 1}, "офлайн на двух устройствах: прогресс объединён по карточкам")
    await c1.close(); await c2.close()

    # набор удалён на другом устройстве посреди занятия
    ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", ".setcard"); await start(pg, url, "#/study/s1/test"); await answer_q(pg, lambda c: True)
    await pg.evaluate(f"window.__fakeRemote('sets/s1',null); window.__fakeRemote('{P}',null)"); await pg.wait_for_timeout(200)
    n = 1
    while await answer_q(pg, lambda c: True): n += 1
    check(n == 6 and not pg.errs, f"набор удалён во время занятия: занятие доходит до итога ({n}) {pg.errs[:1]}")
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(900)
    check(await pg.query_selector(".setcard[data-id='s1']") is None and "Набор" not in await pg.inner_text("#sets") and not pg.errs, "после удаления набора на главной его нет")
    await ctx.close()

    # доступ к общему набору отозван посреди занятия: занятие продолжается, прогресс остаётся
    ADM = uid_of(ADMIN); PA = f"users/{UA}/progress/adm1"
    ctx, pg = await device(b, url, {"sets/adm1": fs_set(ADM, "Общий", public=True, shared=True), f"access/{UA}": {"sets": ["adm1"]}}, user=A)
    await open_page(pg, url, "#/", ".setcard"); await start(pg, url, "#/study/adm1/test"); await answer_q(pg, lambda c: True)
    await pg.evaluate("window.__fakeRemote('access/%s',{sets:[],revoked:['adm1']})" % UA); await pg.wait_for_timeout(200); n = 1
    while await answer_q(pg, lambda c: True): n += 1
    await pg.evaluate("location.hash='#/'"); sv = await wait_server(pg, lambda s: len(s.get(PA, {}).get("fsrs", {})) == 6); await pg.wait_for_timeout(400)
    check(n == 6 and len(sv.get(PA, {}).get("fsrs", {})) == 6 and "Общий" not in await pg.inner_text("#sets") and not pg.errs, f"доступ отозван во время занятия: ответы сохранены, набора на главной нет {pg.errs[:1]}")
    await ctx.close()

    # вход под другим пользователем (в соседней вкладке) с несохранёнными ответами
    B = "boris@example.com"; UB = uid_of(B)
    for via_out in (False, True):
        ctx, pg = await device(b, url, {**base, "sets/b1": fs_set(UB, "Набор Бориса")}, user=A); await open_page(pg, url, "#/", ".setcard"); await start(pg, url, "#/study/s1/test"); await answer_q(pg, lambda c: True)
        await pg.evaluate("""async ([mail,out])=>{ const m=await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'); if(out) await m.signOut(); await m.signInWithEmailAndPassword({},mail); }""", [B, via_out])
        await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector(".setcard[data-id='b1']", timeout=5000); await pg.wait_for_timeout(2600); sv = await server_get(pg)
        mine = [k for k in sv if k.startswith(f"users/{UB}/progress/")]
        check(not mine and not sv.get(f"users/{UB}/meta/stats", {}).get("days"), f"другой пользователь{' после выхода' if via_out else ''}: чужие ответы к нему не попали {mine}")
        await ctx.close()


async def part_local(b, url):
    """Демо-режим: в браузере закончилось место - сообщение, а не тихая потеря. Медленная отправка отзыва не закрывает чужую панель."""
    with server() as demo:
        ctx, pg = await demo_page(b, DESKTOP[1], False); await pg.goto(demo + "#/new"); await pg.wait_for_selector("#sv")
        await pg.evaluate("()=>{ const o=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ if(/sets_v1|progress_v1/.test(k)) throw new DOMException('x','QuotaExceededError'); return o.call(this,k,v); }; }")
        await pg.fill("#ti", "Не поместится"); await pg.fill("#tx", "a - а\nb - б"); await pg.click("#sv"); await pg.wait_for_timeout(500)
        ok = await pg.query_selector("#tx") is not None
        check(ok and "место" in await pg.inner_text("#e") and "a - а" in await pg.input_value("#tx"), "браузер переполнен: набор не «сохранён» молча, текст остался")
        await ctx.close()
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA)}, user=A, latency=600)
    await open_page(pg, url, "#/", ".setcard"); await pg.wait_for_selector("#fbopen"); await pg.click("#fbopen"); await pg.wait_for_selector("#fbt"); await pg.fill("#fbt", "проверка"); await pg.click("#fbgo")
    await pg.click("#shok"); await pg.evaluate("import('./js/ui.js').then(m=>m.openSheet(r=>{r.innerHTML='<p id=other>другая панель</p>'}))"); await pg.wait_for_timeout(2500)
    check(await pg.query_selector("#other") is not None, "отзыв отправился позже - открытая другая панель не закрылась")
    await ctx.close()


def writes(log): return sum(len(x["target"].split(",")) for x in log if x["op"] == "write")


async def paced(pg, tempo, n, decide=lambda c: True):
    """n ответов подряд в заданном темпе (мс на ответ, по часам страницы); возвращает, сколько получилось."""
    done = 0; t = await pg.evaluate("Date.now()")
    for _ in range(n):
        if not await answer_q(pg, decide): break
        done += 1; t += tempo; rest = t - await pg.evaluate("Date.now()")
        if rest > 0: await pg.clock.fast_forward(int(rest))
    return done


async def part_writes(b, url):
    """Записи в базу: не больше 1 на 5 ответов при темпе 2-3 с, запись наступает и без пауз, на итоге и при уходе всё сохранено, счётчики на главной верны."""
    cards = [{"id": f"w{k}", "t": chr(0x4E00 + 37 * k), "p": ["mā", "má", "mǎ", "mà"][k % 4], "d": f"слово {k}"} for k in range(200)]
    P = f"users/{UA}/progress/s1"; ST = f"users/{UA}/meta/stats"; data = {"sets/s1": fs_set(UA, cards=cards), f"users/{UA}/meta/prefs": {"beta": True, "welcomeSeen": True, "seenVersion": "999"}}
    total = lambda s: sum(d["n"] for d in s.get(ST, {}).get("days", {}).values())
    for tempo in (2000, 3000):
        ctx, pg = await device(b, url, data, user=A); await pg.clock.install()
        await open_page(pg, url, "#/", ".setcard"); await start(pg, url, "#/study/s1/endless"); await pg.evaluate("window.__fsLog.length=0")
        n = await paced(pg, tempo, 60); await pg.wait_for_timeout(100)
        w = writes(await pg.evaluate("window.__fsLog")); sv = await server_get(pg)
        check(n == 60 and w <= 12, f"темп {tempo / 1000:g} с: {w} записей на {n} ответов (не больше 1 на 5)")
        got = sum(f["reps"] for f in sv.get(P, {}).get("fsrs", {}).values())
        check(got >= n - 9, f"темп {tempo / 1000:g} с: запись не откладывается бесконечно - на сервере {got} из {n} ответов ещё во время занятия")
        await pg.evaluate("window.dispatchEvent(new Event('pagehide'))"); reps = lambda s: sum(f["reps"] for f in s.get(P, {}).get("fsrs", {}).values()); sv = await wait_server(pg, lambda s: total(s) == n == reps(s))
        check(total(sv) == n and reps(sv) == n, f"страница закрыта: сохранены все ответы ({total(sv)} из {n})")
        await ctx.close()

    # «Предложения»: та же запись с предельным сроком и сразу при уходе
    ph = [{"id": f"p{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate([("我 喝 水", "wǒ hē shuǐ", "я пью воду"), ("他 喝 茶", "tā hē chá", "он пьёт чай"), ("我 看 书", "wǒ kàn shū", "я читаю книгу"),
        ("她 看 山", "tā kàn shān", "она смотрит на гору"), ("我 有 猫", "wǒ yǒu māo", "у меня есть кошка"), ("他 有 狗", "tā yǒu gǒu", "у него есть собака"), ("我 去 学校", "wǒ qù xuéxiào", "я иду в школу"), ("她 去 商店", "tā qù shāngdiàn", "она идёт в магазин")])]
    PP = f"users/{UA}/progress/_phrases"
    ctx, pg = await device(b, url, {"sets/f1": fs_set(UA, "Фразы", cards=ph, phrases=True)}, user=A); await pg.clock.install(); await open_page(pg, url, "#/", ".setcard")
    await pg.evaluate("localStorage.setItem('kartochki_phrases_opts',JSON.stringify({src:'sets',types:['tr'],n:10}))"); await pg.reload(); await pg.wait_for_selector(".setcard")
    await pg.evaluate("location.hash='#/phrases/go'"); await pg.wait_for_selector("#qp", timeout=8000); await pg.evaluate("window.__fsLog.length=0")
    n = await paced(pg, 3000, 7); w = writes(await pg.evaluate("window.__fsLog")); sv = await server_get(pg); k = len(sv.get(PP, {}).get("fsrs", {}))
    await pg.evaluate("location.hash='#/phrases'"); sv = await wait_server(pg, lambda s: total(s) == 7 and len(s.get(PP, {}).get("fsrs", {})) == 7, 2)
    check(n == 7 and w == 1 and k >= 5 and len(sv[PP]["fsrs"]) == 7 and total(sv) == 7, f"«Предложения»: {n} ответов - {w} запись за время занятия, при уходе сохранено всё ({len(sv[PP]['fsrs'])})")
    await ctx.close()


async def part_ends(b, url):
    """Прогресс и статистика на сервере сразу: на итоге каждого тренажёра, при сворачивании и уходе."""
    P = f"users/{UA}/progress/s1"; ST = f"users/{UA}/meta/stats"; data = {f"users/{UA}/meta/prefs": {"beta": True, "welcomeSeen": True, "seenVersion": "999"}}
    total = lambda s: sum(d["n"] for d in s.get(ST, {}).get("days", {}).values())
    # короткие занятия: итог, уход, сворачивание - всё на сервере сразу, без ожидания срока; главная показывает верное число
    small = {**data, "sets/s1": fs_set(UA)}; six = {f"c{k}" for k in range(6)}
    async def fresh(h, sel="#go"):
        ctx, pg = await device(b, url, small, user=A); await open_page(pg, url, "#/", ".setcard"); await open_page(pg, url, h, sel)
        if sel == "#go": await pg.click(sel); await pg.wait_for_timeout(100)
        return ctx, pg
    done = lambda s: set(s.get(P, {}).get("fsrs", {})) == six and total(s) >= 6
    for mode in ("test", "write", "tones", "exam", "review", "cards", "match"):
        ctx, pg = await fresh(f"#/study/s1/{mode}", {"cards": "#card", "match": ".mt"}.get(mode, "#go"))
        if mode == "review":
            for _ in range(6): await pg.click("#sh"); await pg.click("[data-g='2']"); await pg.wait_for_timeout(40)
        elif mode == "cards":
            for _ in range(6): await pg.click("#card"); await pg.click("[data-cg='3']"); await pg.wait_for_timeout(450)
        elif mode == "match":
            await pg.evaluate("""()=>{ const T=window.__pairs=%s; const all=[...document.querySelectorAll('.mt')]; for(const c of T){ const f=x=>all.find(b=>b.innerText.split('\\n').some(l=>l.trim()===x)); f(c[0]).click(); f(c[1]).click(); } }""" % json.dumps([[c["t"], c["d"]] for c in small["sets/s1"]["cards"]]))
        else:
            while await answer_q(pg, lambda c: True): pass
        ok = done if mode != "match" else lambda s: total(s) >= 6 and not s.get(P, {}).get("fsrs") and not s.get(P, {}).get("srs")   # «Подбор» расписание не меняет
        sv = await wait_server(pg, ok, 2); check(ok(sv), f"{mode}: на итоге всё уже сохранено ({len(sv.get(P, {}).get('fsrs', {}))} карточек, {total(sv)} ответов) {pg.errs[:1]}")
        await ctx.close()
    for what, js in (("свернули приложение", "Object.defineProperty(document,'hidden',{get:()=>true}); document.dispatchEvent(new Event('visibilitychange'))"), ("ушли на главную", "location.hash='#/'")):
        if "главную" in what:   # все 6 карточек к повторению: после трёх верных ответов должно остаться 3
            old = int(time.time() * 1000) - 10 * 86400000
            small[P] = {"known": [], "fsrs": {c: {"due": old + 86400000, "stab": 5, "diff": 5, "reps": 2, "lapses": 0, "state": 2, "last": old, "step": 0} for c in six}}
        ctx, pg = await fresh("#/study/s1/test")
        new = lambda s: sum(f["last"] > time.time() * 1000 - 3600000 for f in s.get(P, {}).get("fsrs", {}).values())   # карточек с новым ответом
        for _ in range(3): await answer_q(pg, lambda c: True)
        before = total(await server_get(pg)); await pg.evaluate(f"()=>{{ {js} }}"); sv = await wait_server(pg, lambda s: total(s) == 3 and new(s) == 3, 2)
        check(before == 0 and total(sv) == 3 and new(sv) == 3, f"{what}: три ответа сохранены сразу")
        if "главную" in what:
            await pg.wait_for_selector(".setcard"); t = " ".join((await pg.inner_text(".setcard[data-id='s1']")).split())
            check("3 к повторению" in t or "повторить 3" in t.lower() or "повторению: 3" in t, f"счётчик набора на главной сразу верен: {t}")
        await ctx.close()


async def part_refresh(b, url):
    """Набор изменили на другом устройстве, а здесь он открыт и прокручен далеко вниз: страница обновляется тихо, прокрутка на месте."""
    cards = [{"id": f"r{k}", "t": chr(0x4E00 + 31 * k), "p": "mā", "d": f"слово {k}"} for k in range(400)]
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, cards=cards)}, user=A); await open_page(pg, url, "#/set/s1", ".mode"); await pg.wait_for_timeout(600)
    for _ in range(60):   # прокрутка до 300-й карточки: на телефоне список дорисовывается по мере прокрутки
        if await pg.evaluate("document.querySelectorAll('#ctab tr[data-cid]').length") > 310: break
        await pg.evaluate("scrollTo(0,1e7)"); await pg.wait_for_timeout(60)
    await pg.evaluate("document.querySelector('[data-cid=r300]').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(500)
    y = await pg.evaluate("scrollY"); await pg.evaluate("window.__dim=0; new MutationObserver(()=>{ if(document.querySelector('#app.busy')) window.__dim++; }).observe(document.querySelector('#app'),{attributes:true})")
    await pg.evaluate("s=>window.__fakeRemote('sets/s1',s)", fs_set(UA, "Переименован", cards=cards, updatedAt=99)); await pg.wait_for_function("document.querySelector('h1').textContent==='Переименован'", timeout=5000); await pg.wait_for_timeout(500)
    y2, dim = await pg.evaluate("[scrollY,window.__dim]")
    check(y > 5000 and abs(y - y2) < 60 and dim == 0 and not pg.errs, f"тихое обновление длинного набора: прокрутка на месте ({y} → {y2}), страница не тускнеет ({dim}) {pg.errs[:1]}")
    # форма новой карточки не теряется, если список ещё дорисовывается; переход во время тихого обновления его отменяет
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector(".setcard"); await pg.evaluate("location.hash='#/set/s1'"); await pg.click("#addc"); await pg.fill(".e-t", "新")
    for _ in range(12): await pg.evaluate("scrollTo(0,1e7)"); await pg.wait_for_timeout(60)
    last = await pg.evaluate("(()=>{const r=[...document.querySelectorAll('#app tr')];return [r.length,r.at(-1).querySelector('.e-t')?.value]})()")
    check(last[0] > 150 and last[1] == "新", f"«Добавить карточку» остаётся в конце, пока список дорисовывается {last}")
    quiet = await pg.evaluate("(async()=>{const {loading}=await import('./js/ui.js'); loading.quiet=true; location.hash='#/stats'; await new Promise(r=>setTimeout(r,400)); return loading.quiet})()")
    check(quiet is False, "новый переход снимает «тихий» режим загрузки")
    await ctx.close()


async def part_marks(b, url):
    """«Знаю» и звёздочки с двух устройств складываются; «засчитать» - один ответ; прогресс гостя переходит в аккаунт целиком."""
    P = f"users/{UA}/progress/s1"; base = {"sets/s1": fs_set(UA)}
    # второе устройство ничего не знает об отметках первого (был без сети) и отмечает другие карточки
    ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", ".setcard"); await open_page(pg, url, "#/study/s1/cards", "#yes"); await ctx.set_offline(True)
    await pg.click("#yes"); await pg.wait_for_timeout(400); await pg.click(".starb"); mine = (await pg.evaluate("import('./js/deck.js').then(()=>document.querySelector('.starb').classList.contains('on'))"))
    await pg.evaluate("k=>window.__fakeRemote(k,{known:['c4','c5'],starred:['c5']})", P); await ctx.set_offline(False); await pg.evaluate("location.hash='#/'")
    sv = await wait_server(pg, lambda s: len(s.get(P, {}).get("known", [])) == 3 and len(s[P].get("starred", [])) == 2); p = sv.get(P, {})
    check(mine and {"c4", "c5"} < set(p.get("known", [])) and len(p["known"]) == 3 and "c5" in p.get("starred", []) and len(p["starred"]) == 2, f"«знаю» и ★ с двух устройств складываются {p.get('known')} {p.get('starred')}")
    await ctx.close()

    # «Я ответил верно - засчитать»: в статистике один ответ, и он верный; ошибка снята, у FSRS одна оценка
    ctx, pg = await device(b, url, base, user=A); await open_page(pg, url, "#/", ".setcard"); await open_page(pg, url, "#/study/s1/write", "#go"); await pg.click("#go"); await pg.wait_for_selector("#ans")
    c = await pg.get_attribute("#qp", "data-c"); await pg.fill("#ans", "zzz"); await pg.click("#chk"); await next_q(pg, "#ovr"); await pg.evaluate("location.hash='#/'")
    sv = await wait_server(pg, lambda s: s.get(f"users/{UA}/meta/stats", {}).get("days") and P in s); d = list(sv[f"users/{UA}/meta/stats"]["days"].values()); p = sv[P]
    check(d == [{"n": 1, "ok": 1, "nw": 1}] and not p.get("miss", {}).get(c) and p["fsrs"][c]["reps"] == 1 and p["fsrs"][c]["lapses"] == 0, f"«засчитать»: один верный ответ, а не два {d} {p.get('miss')}")
    await ctx.close()

    # гость занимался набором по ссылке, потом вошёл: в аккаунт переходит всё, более свежее в аккаунте не затирается
    T = int(time.time() // 86400); now = int(time.time() * 1000); fs = lambda last: {"due": now, "stab": 3, "diff": 5, "reps": 2, "lapses": 0, "state": 2, "last": last, "step": 0}; sm = lambda r: {"reps": r, "int": r, "ease": 2.5, "lapses": 0, "due": T + r}
    guest = {"known": ["c0", "c1"], "starred": ["c2"], "srs": {"c0": sm(3), "c1": sm(1)}, "miss": {"c3": 2}, "missAt": {"c3": T}, "fsrs": {"c0": fs(now - 1000), "c1": fs(now - 9 * 86400000)}, "title": "По ссылке", "opened": 5}
    acc = {"known": ["c5"], "srs": {"c1": sm(4)}, "fsrs": {"c1": fs(now - 5000)}}; PL = f"users/{UA}/progress/lnk"
    ctx, pg = await device(b, url, {"sets/lnk": fs_set("someone", "По ссылке", public=True), PL: acc}); await pg.goto(url + "#/help"); await pg.wait_for_selector("h1")
    key = await pg.evaluate("async g=>{ const m=await import('./js/store.js'); m.localProg.set('lnk',{knownAdd:g.known,starAdd:g.starred,srs:g.srs,miss:g.miss,missAt:g.missAt,fsrs:g.fsrs,title:g.title,opened:g.opened}); return m.localProg.list().length; }", guest)
    await pg.evaluate("m=>import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js').then(a=>a.signInWithEmailAndPassword({},m))", A)
    sv = await wait_server(pg, lambda s: "c0" in s.get(PL, {}).get("known", [])); p = sv[PL]; left = await pg.evaluate("import('./js/store.js').then(m=>m.localProg.list().length)")
    check(key == 1 and left == 0 and set(p["known"]) == {"c0", "c1", "c5"} and p["starred"] == ["c2"] and p["srs"]["c0"]["reps"] == 3 and p["miss"] == {"c3": 2} and p["missAt"] == {"c3": T} and p["fsrs"]["c0"]["last"] == now - 1000, "гость вошёл: «знаю», ★, оба расписания и ошибки перешли в аккаунт")
    check(p["srs"]["c1"]["reps"] == 4 and p["fsrs"]["c1"]["last"] == now - 5000, "гость вошёл: более свежее в аккаунте не затёрто")
    await ctx.close()


async def part_html(b, url):
    """Разметка в полях набора (чужой набор по ссылке) нигде не исполняется и не превращается в элементы."""
    X = lambda k: f"<img src=x onerror=window.__xss=1>\"'><b id=xss>{k}</b>"
    cards = [{"id": f"x{k}", "t": X(f"t{k}"), "p": X(["shuǐ", "huǒ", "rén", "dà", "xiǎo", "mén"][k]), "d": X(f"d{k}"), "n": X(f"n{k}")} for k in range(6)]; bad = []
    pr = {"known": [], "title": X("title"), "opened": 5, "starred": ["x1"]}
    for lang, beta in (("en", True), ("zh", False)):
        data = {"sets/s1": fs_set(UA, X("t"), cards=cards, lang=lang, folder=X("f"), description=X("o"), phrases=lang == "zh"), "sets/lnk": fs_set("someone", X("l"), cards=cards, lang=lang, public=True), f"users/{UA}/progress/lnk": pr, f"users/{UA}/progress/gone": pr, f"users/{UA}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
        ctx, pg = await device(b, url, data, user=A, settings={"beta": beta, "decomp": True, "hzInput": True}, viewport=DESKTOP); await open_page(pg, url, "#/", ".setcard")
        async def look(where):
            if await pg.evaluate("window.__xss||document.querySelectorAll('#xss,img[src=x]').length"): bad.append(where)
        await look("главная"); await pg.fill("#q", "img"); await pg.wait_for_selector(".sres"); await look("поиск"); await pg.fill("#q", ""); await pg.click("#selmode"); await pg.wait_for_selector("#gogo"); await look("выбор")
        for h in ("#/set/s1", "#/set/lnk", "#/edit/s1", "#/stats", "#/phrases", "#/admin"):
            await pg.evaluate("h=>{location.hash=h}", h); await settle(pg); await look(h)
            if h == "#/set/s1": await pg.click("[data-edit] >> nth=0"); await look("правка карточки")
        await pg.evaluate("location.hash='#/import'"); await pg.wait_for_selector("#itx, textarea"); await pg.fill("textarea >> nth=0", "# " + X("i") + "\n" + X("a") + " - " + X("b")); await settle(pg, 400); await look("импорт")
        for m in ("review", "cards", "test", "write", "exam", "endless", "match"):
            await pg.evaluate("h=>{location.hash=h}", f"#/study/s1/{m}"); await settle(pg); await look(m)
            if await pg.locator("#go").count(): await pg.click("#go"); await settle(pg)
            await look(m + ": вопрос")
            if m in ("test", "write", "exam", "endless"):
                n = 0
                while n < 8 and await answer_q(pg, lambda c: False): n += 1; await look(m + ": ответ")
                if m == "endless": await pg.click("#stop")
                await settle(pg); await look(m + ": итог")
            elif m == "cards": await pg.click("#card"); await settle(pg); await look("оборот карточки")
            elif m == "review" and await pg.locator("#show").count(): await pg.click("#show"); await settle(pg); await look("повторение: ответ")
        await ctx.close()
    check(not bad, f"разметка в названии, папке, описании и карточках нигде не исполняется {bad[:6]}")


async def part_restore(b, url):
    """Восстановление в новый аккаунт: статистика видна сразу, наборы по ссылке - в списке; чужой файл копии не выполняет код."""
    now = int(time.time() * 1000); td = now // DAY; d1 = time.strftime("%Y-%m-%d", time.gmtime((td - 1) * 86400)); d2 = time.strftime("%Y-%m-%d", time.gmtime((td - 2) * 86400))
    X = "\"><img src=x onerror=window.__xss=1>"; run = {"mode": "normal", "n": 30, "acc": .8, "retN": 1, "retOk": 1, "t": 111}
    server = {"sets/lnk": fs_set("someone", "По ссылке", public=True), "sets/s1": fs_set(UA, "Свой"), f"users/{UA}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
    opts = {"kartochki_phrases_opts": {"off": ["s1"], "known": X, "n": X}, "kartochki_exam_opts": {"n": X, "match": False}, "kartochki_endless_opts": {"ts": [X, "td"], "sel": 5}, "kartochki_test_opts": {"type": X, "dir": X, "__proto__": {"a": 1}},
            "kartochki_write_opts2": {"dir": X}, "kartochki_numbers_opts": {"lv": X, "levels": [X], "n": X}}
    data = {"app": "kartochki", "version": 2, "sets": [{"id": "s1", "title": "Свой", "lang": "zh", "cards": server["sets/s1"]["cards"], "progress": {}}], "others": [{"id": "lnk", "title": "По ссылке", "progress": {}}],
            "stats": {"days": {d1: {"n": 20, "ok": 15}}, "daily": {d2: {"runs": [run]}}}, "settings": {"hwMode": X, "front": X, "nOpts": X, "enVoice": X, "sound": False, "revFront": "d"}, "opts": opts}
    ctx, pg = await device(b, url, server, user=A); await open_page(pg, url, "#/", "#rsb"); await restore(pg, data)
    sv = await wait_server(pg, lambda s: f"users/{UA}/meta/stats" in s and len([k for k in s if k.startswith("sets/")]) == 3, 8); await pg.wait_for_timeout(300); sv = await server_get(pg)
    st = sv[f"users/{UA}/meta/stats"]; check(st["days"].get(d1) == {"n": 20, "ok": 15} and st["daily"].get(d2, {}).get("runs"), "новый аккаунт: дни и результаты ежедневных тестов записаны вместе")
    mem = await pg.evaluate("import('./js/stats.js').then(m=>[m.stats.days,m.stats.daily])"); check(d1 in mem[0] and d2 in (mem[1] or {}), "восстановленная статистика видна сразу, без перезагрузки")
    check(sv.get(f"users/{UA}/progress/lnk", {}).get("title") == "По ссылке", "набор по ссылке без прогресса снова в списке")
    set_ = await pg.evaluate("JSON.parse(localStorage.kartochki_settings)"); o = await pg.evaluate("Object.fromEntries(Object.entries(localStorage).filter(x=>x[0].includes('_opts')))")
    check(set_["hwMode"] == "both" and set_["front"] == "t" and set_["nOpts"] == "6" and set_["sound"] is False and set_["revFront"] == "d", "настройки из файла: недопустимые значения пропущены, допустимые применены")
    check("<img" not in json.dumps(o) and json.loads(o["kartochki_exam_opts"]) == {"match": False}, "настройки тренажёров из файла: разметка пропущена, допустимое применено")
    off = json.loads(o["kartochki_phrases_opts"])["off"]; check("s1" in off and len(off) == 2, f"«Предложения»: выключены и прежний набор, и его копия {off}")
    for h in ("#/set/s1", "#/study/s1/test", "#/study/s1/write", "#/study/s1/exam", "#/study/s1/endless", "#/study/s1/cards", "#/numbers/build", "#/phrases", "#/phrases/go", "#/stats"):
        await pg.evaluate("h=>{location.hash=h}", h); await settle(pg)
        if await pg.locator("#go").count(): await pg.click("#go"); await settle(pg)
    check(not await pg.evaluate("window.__xss||document.querySelectorAll('img[src=x]').length") and not pg.errs, f"чужой файл копии не выполняет код и не ломает тренажёры {pg.errs[:2]}")
    # статистика уже есть, а в копии недостаёт только одного вида записей - второй не стирается
    for stats, name in (({"days": {d2: {"n": 5, "ok": 5}}}, "дней"), ({"daily": {d1: {"runs": [{**run, "t": 222}]}}}, "ежедневных тестов")):
        await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#rsb", state="attached"); await settle(pg); await restore(pg, {"version": 2, "stats": stats})
        new = await wait_server(pg, lambda s: (d2 in s[f"users/{UA}/meta/stats"]["days"]) if "days" in stats else (d1 in s[f"users/{UA}/meta/stats"].get("daily", {}))); new = new[f"users/{UA}/meta/stats"]
        check(d1 in new["days"] and d2 in new.get("daily", {}), f"в копии недостаёт только {name} - остальная статистика не стёрта")
    await ctx.close()


async def part_away(b, url):
    """Медленная сеть и уход со страницы: сохранение карточки не возвращает на набор; прокрутка в длинном наборе; выход в соседнем окне; доступ по ссылке в правке."""
    cards = [{"id": f"r{k}", "t": chr(0x4E00 + 9 * k), "p": "mā", "d": f"слово {k}"} for k in range(2000)]
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, cards=cards), "sets/s2": fs_set(UA, "Второй")}, user=A, latency=900); await open_page(pg, url, "#/set/s2", "[data-edit]")
    await pg.click("[data-edit] >> nth=0"); await pg.fill(".e-d", "вода!"); await pg.click(".e-save"); await pg.evaluate("location.hash='#/study/s2/test'"); await pg.wait_for_selector("#go")
    sv = await wait_server(pg, lambda s: s["sets/s2"]["cards"][0]["d"] == "вода!", 9); await pg.wait_for_timeout(300)
    check(sv["sets/s2"]["cards"][0]["d"] == "вода!" and await pg.locator("#go").count() == 1, "карточка сохранена, а открытый тем временем тест не заменён страницей набора")
    # то же, но карточку успели изменить: вопрос не появляется поверх занятия
    await open_page(pg, url, "#/set/s2", "[data-edit]"); await settle(pg); await pg.click("[data-edit] >> nth=1"); await pg.fill(".e-d", "моё"); r = (await server_get(pg))["sets/s2"]; r["cards"][1]["d"] = "чужое"; r["updatedAt"] += 9
    await pg.evaluate("d=>window.__fakeRemote('sets/s2',d)", r); await pg.click(".e-save"); await pg.evaluate("location.hash='#/study/s2/test'"); await pg.wait_for_selector("#go"); await pg.wait_for_timeout(2500)
    check(not await pg.query_selector("#sheet") and "не сохранена" in await pg.inner_text("#toast") and (await server_get(pg))["sets/s2"]["cards"][1]["d"] == "чужое", "конфликт после ухода со страницы: сообщение, а не вопрос поверх занятия")
    # «Назад» в конец длинного набора
    await open_page(pg, url, "#/set/s1", ".mode")
    for _ in range(90):
        if await pg.evaluate("document.querySelectorAll('#ctab tr[data-cid]').length") >= 2000: break
        await pg.evaluate("scrollTo(0,1e7)"); await pg.wait_for_timeout(50)
    await pg.evaluate("document.querySelector('[data-cid=r1900]').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(400); y = await pg.evaluate("scrollY")
    await pg.evaluate("location.hash='#/stats'"); await settle(pg); await pg.go_back(); await pg.wait_for_selector("#ctab")
    try: await pg.wait_for_function("y=>Math.abs(scrollY-y)<5", arg=y, timeout=9000)
    except Exception: pass
    y2 = await pg.evaluate("scrollY"); check(y > 100000 and abs(y - y2) < 5, f"«Назад» в набор из 2000 карточек: прокрутка восстановлена ({y} → {y2})"); await ctx.close()

    # два окна: в одном занятие с несохранёнными ответами, в другом - «Выйти»
    ctx, p1 = await device(b, url, {"sets/s1": fs_set(UA)}, user=A); await open_page(p1, url, "#/study/s1/test", "#go"); await p1.click("#go"); await p1.wait_for_selector("#qp"); await answer_q(p1, lambda c: True)
    n0 = await p1.evaluate("window.__fsLog.filter(x=>x.op==='write'&&/progress.s1/.test(x.target)).length"); p2 = await ctx.new_page(); await open_page(p2, url, "#/help", "#out"); await p2.click("#out"); await p1.wait_for_timeout(700)
    w = await p1.evaluate("window.__fsLog.filter(x=>x.op==='write').map(x=>x.target).join()"); check(n0 == 0 and "progress/s1" in w and "meta/stats" in w, f"выход в соседнем окне: ответы первого окна дописаны до выхода {n0} {w[:80]}"); await ctx.close()

    # снятый «Доступ по ссылке» не теряется при «Вернуть мою правку»
    ctx, pg = await device(b, url, {"sets/s1": fs_set(UA, "Урок", public=True)}, user=A); await open_page(pg, url, "#/", ".setcard"); await edit_title(pg, url, "s1", "Моё"); await pg.uncheck("#pb")
    await pg.evaluate("d=>window.__fakeRemote('sets/s1',d)", fs_set(UA, "Чужое", updatedAt=3000, public=True)); await pg.wait_for_timeout(200); await pg.click("#sv"); await pg.click("#cft"); await pg.click("#drb"); await pg.click("#sv")
    sv = await wait_server(pg, lambda s: s["sets/s1"]["title"] == "Моё"); check(sv["sets/s1"]["title"] == "Моё" and sv["sets/s1"]["public"] is False, "снятый «Доступ по ссылке» возвращается вместе с правкой"); await ctx.close()


PARTS = {"id": part_id, "conflict": part_conflict, "size": part_size, "backup": part_backup, "dates": part_dates, "sync": part_sync, "local": part_local, "writes": part_writes, "ends": part_ends, "refresh": part_refresh, "marks": part_marks, "html": part_html, "restore": part_restore, "away": part_away}


async def main():
    want = sys.argv[1:] or list(PARTS)
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            for k in want:
                print(f"--- {k}"); await PARTS[k](b, url)
        await b.close()
    sys.exit(check.finish("ИТОГ (сохранность данных)"))


if __name__ == "__main__":
    asyncio.run(main())
