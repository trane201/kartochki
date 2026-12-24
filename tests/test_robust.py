"""Устойчивость к битому прогрессу и доработки 2.7 - в WebKit с эмуляцией iPhone (нажатия - tap), кроме панели администратора.

1. Тест и бесконечный режим на 这儿/那儿/哪儿 (набор «Китайский - урок 5»): по 30 ответов на чистом и на испорченном прогрессе
   (null вместо записи, NaN и строки в датах, старый формат SM-2, запись FSRS без полей, дата «из будущего», записи по удалённым
   карточкам, объект вместо списка…) - ответ всегда принимается, появляется «Далее», ошибок нет.
2. Ошибка во время занятия: плашка «Произошла ошибка», не мешает «Далее», «Отправить разработчику» - форма отзыва со сведениями.
3. «Проверить прогресс» в панели администратора (поддельный Firebase, Chromium) находит битые записи и «Исправить» их исправляет.
4. «Ввод»: в бесконечном режиме с тремя видами ввода - метка, цвет и подсказка; на 390 px метка не вылезает; светлая и тёмная тема.
5. Кнопка 🔊 после верного и неверного ответа в тесте и бесконечном режиме; в экзамене нет; без неё при выключенной озвучке набора.
6. «Предложения»: выключение набора слов уменьшает число доступных, набора фраз - убирает его фразы; выбор сохраняется
   после перезагрузки и действует в ежедневном тесте.

    python tests/test_robust.py
"""
import asyncio, datetime, json, re, sys, time
from settle import next_q
from playwright.async_api import async_playwright
from test_help import APP_VERSION
from helpers import DEMO_CONFIG, OVERFLOW, PROG_KEY, Checks, launch, put_set, server
from smoke_test import STUB

check = Checks()
CARDS = [{"id": "zr", "t": "这儿", "p": "zhèr", "d": "здесь"}, {"id": "nr", "t": "那儿", "p": "nàr", "d": "там"}, {"id": "ar", "t": "哪儿", "p": "nǎr", "d": "где"},
         {"id": "a1", "t": "你好", "p": "nǐ hǎo", "d": "привет"}, {"id": "a2", "t": "谢谢", "p": "xièxie", "d": "спасибо"},
         {"id": "a3", "t": "再见", "p": "zàijiàn", "d": "до свидания"}, {"id": "a4", "t": "我", "p": "wǒ", "d": "я"}, {"id": "a5", "t": "你", "p": "nǐ", "d": "ты"}]
NOW = int(time.time() * 1000)
# испорченный прогресс (п. 1.2): у каждого - что именно не так
BAD = {
    "null вместо записи SM-2": {"srs": {"zr": None, "nr": None, "ar": None}},
    "null вместо записи FSRS": {"fsrs": {"zr": None, "nr": None, "ar": None}},
    "null вместо таблиц": {"srs": None, "fsrs": None, "miss": None, "missAt": None},
    "NaN и строки в датах SM-2": {"srs": {"zr": {"reps": "x", "int": "NaN", "ease": "abc", "lapses": None, "due": "2024-01-01"}, "nr": {"due": None}, "ar": {"int": -5, "due": "NaN"}}},
    "запись FSRS без полей": {"fsrs": {"zr": {"due": "abc", "stab": "x", "diff": None}, "nr": {}, "ar": {"due": NOW, "stab": -1, "diff": 99, "state": 7, "reps": "2", "last": "zzz"}}},
    "FSRS без state/step, дата из будущего": {"fsrs": {"zr": {"due": NOW - 1000, "stab": 2, "diff": 5, "reps": 3, "lapses": 0},
                                                       "nr": {"due": NOW - 1000, "stab": 0, "diff": 0, "state": 2, "reps": 1, "lapses": 0, "last": NOW + 9e10},
                                                       "ar": {"due": NOW, "stab": 3, "diff": 5, "state": 2, "reps": 1, "lapses": 0, "last": None, "step": "x"}}},
    "старый формат SM-2": {"srs": {"zr": {"n": 3, "ef": 2.5, "interval": 6, "next": "2025-01-01"}, "nr": 5, "ar": "due"}},
    "записи по удалённым карточкам": {"srs": {"gone": {"reps": 1, "int": 1, "ease": 2.5, "due": 1}}, "fsrs": {"gone": {"due": "x"}}, "miss": {"gone": 3}, "known": ["gone"]},
    "объект вместо списка, строки вместо чисел": {"known": {"zr": True}, "starred": "zr", "miss": {"zr": "abc", "nr": None}, "missAt": {"zr": "x"}},
    "список вместо таблицы": {"fsrs": [1, 2, 3], "srs": [None]},
    "до FSRS и до «первого ответа дня»": {"known": ["zr", "nr"], "srs": {"zr": {"reps": 2, "int": 3, "ease": 2.5, "due": 1}, "nr": {"reps": 1, "int": 1, "ease": 2.36, "due": 99999}}, "miss": {"ar": 4}},
}
# в WebKit методы настоящего speechSynthesis не подменяются присваиванием (заглушка STUB не срабатывает) - ставим простой объект
FAKE_SPEECH = """(()=>{ const s=new EventTarget(); Object.assign(s,{speaking:false,pending:false,paused:false,speak(){},cancel(){},pause(){},resume(){},getVoices:()=>[]});
  Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true}); })();"""
QINFO = "(()=>{const e=document.querySelector('#qp');if(!e||!e.__q)return null;const q=e.__q;return {c:q.card.id,kind:q.kind,ans:String(q.ans),opts:(q.options||[]).map(String)}})()"


async def iphone(p, browser, url, dark=False, tz=None, at=None):
    """«iPhone» в WebKit: демо-режим, заглушка озвучки, service worker выключен; tz - часовой пояс, at - время на часах (ISO с поясом)."""
    ctx = await browser.new_context(**p.devices["iPhone 13"], service_workers="block", color_scheme="dark" if dark else "light", **({"timezone_id": tz} if tz else {}))
    await ctx.route("**/config.js", lambda r: r.fulfill(content_type="application/javascript", body=DEMO_CONFIG))
    pg = await ctx.new_page(); await pg.add_init_script(FAKE_SPEECH + STUB)
    if at: await pg.clock.set_system_time(datetime.datetime.fromisoformat(at))
    pg.errs = []; pg.warns = []
    pg.on("console", lambda m: m.type == "warning" and "FSRS" in m.text and pg.warns.append(m.text))
    pg.on("pageerror", lambda e: pg.errs.append("JS: " + str(e)))
    pg.on("console", lambda m: m.type == "error" and pg.errs.append("console: " + m.text))
    pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
    return ctx, pg


async def setup(pg, url, prog=None, beta=False, extra_settings=None, **set_extra):
    s = {"beta": beta, **(extra_settings or {})}
    await pg.evaluate(put_set("s1", CARDS, "Китайский - урок 5", lang="zh", **set_extra))
    await pg.evaluate(f"localStorage.setItem({json.dumps(PROG_KEY)},JSON.stringify({json.dumps({'s1': prog} if prog is not None else {})}));"
                      f"const s=JSON.parse(localStorage.getItem('kartochki_settings')||'{{}}');Object.assign(s,{json.dumps(s)});localStorage.setItem('kartochki_settings',JSON.stringify(s))")


async def nav(pg, h, wait=None):
    """Переход с перезагрузкой страницы без промежуточного маршрута (иначе перезагрузка прерывает загрузку его модулей)."""
    await pg.evaluate(f"history.replaceState(null,'',{json.dumps(h)})"); await pg.reload()
    if wait: await pg.wait_for_selector(wait, timeout=8000)


async def open_mode(pg, url, mode):
    await pg.evaluate(f"history.replaceState(null,'','#/study/s1/{mode}')"); await pg.reload(); await pg.wait_for_timeout(700)
    await pg.wait_for_function("speechSynthesis.getVoices().length>0")   # голоса приходят не сразу - без них нет кнопок 🔊
    if await pg.query_selector("#go"): await pg.tap("#go"); await pg.wait_for_timeout(300)


async def answer(pg, ok):
    """Ответ нажатием (tap): верно/неверно. Возвращает данные вопроса или None, если вопроса нет."""
    info = await pg.evaluate(QINFO)
    if not info: return None
    if info["kind"] == "choice":
        k = info["opts"].index(info["ans"]) if ok else next(j for j, o in enumerate(info["opts"]) if o != info["ans"])
        await pg.tap(f".opt[data-k='{k}']")
    elif info["kind"] == "recall":
        await pg.tap("#rshow"); await pg.tap(f"[data-rg='{2 if ok else 0}']")
    else:
        await pg.fill("#ans", info["ans"] if ok else "zzz"); await pg.tap("#chk")
    return info


async def run30(pg, url, mode):
    """30 ответов (через раз верно); в тесте после итога - «Повторить». Возвращает (ответов, без «Далее»)."""
    await open_mode(pg, url, mode)
    n = stuck = 0
    for k in range(60):
        if n >= 30: break
        if await pg.query_selector("#ag"):
            await pg.tap("#ag"); await pg.wait_for_timeout(250)
            if await pg.query_selector("#go"): await pg.tap("#go"); await pg.wait_for_timeout(250)
            continue
        info = await answer(pg, k % 2 == 1)
        if not info: break
        n += 1
        try: await pg.wait_for_selector("#nx", timeout=1500)
        except Exception: stuck += 1; break
        await next_q(pg); await pg.wait_for_timeout(30)
    return n, stuck


async def part_progress(p, wk, url):
    ctx, pg = await iphone(p, wk, url)
    cases = [("чистый прогресс, обычный режим", None, False), ("чистый прогресс, научный режим", None, True)]
    cases += [(name, {"known": [], **bad}, True) for name, bad in BAD.items()]
    cases += [(name + " (обычный режим)", {"known": [], **bad}, False) for name, bad in list(BAD.items())[:6]]
    for name, prog, beta in cases:
        for mode, title in (("test", "Тест"), ("endless", "Бесконечный")):
            await setup(pg, url, prog, beta)
            pg.errs.clear()
            try: n, stuck = await run30(pg, url, mode)
            except Exception as e: n, stuck = -1, str(e)[:120]
            bar = await pg.query_selector("#errbar")
            check(n >= 30 and not stuck and not pg.errs and not bar, f"{title}, {name}: 30 ответов приняты, «Далее» каждый раз (ответов {n}, застряло {stuck}, ошибки {pg.errs[:2]})")
    await ctx.close()


async def part_errbar(p, wk, url):
    ctx, pg = await iphone(p, wk, url)
    await setup(pg, url)
    await open_mode(pg, url, "test")
    # ошибка внутри ответа (разметка выбранного варианта) - ответ всё равно засчитан
    await pg.evaluate("(()=>{ document.querySelector('#qp').__q.optHtml=()=>{throw new Error('проверка плашки')}; })()")
    info = await answer(pg, False)
    await pg.wait_for_timeout(300)
    check(await pg.query_selector("#nx") is not None, "ошибка при разборе ответа: «Далее» есть")
    bar = await pg.query_selector("#errbar")
    check(bar is not None and "Произошла ошибка: проверка плашки" in await bar.inner_text(), "плашка «Произошла ошибка: …»")
    # плашка не закрывает «Далее»
    hit = await pg.evaluate("(()=>{const b=document.querySelector('#nx').getBoundingClientRect();const e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!e&&!!e.closest('#nx')})()")
    check(hit, "плашка не закрывает «Далее»")
    # ошибка вне ответа (глобальная) и отклонённое обещание - та же плашка, со счётчиком
    await pg.evaluate("(()=>{ setTimeout(()=>{throw new Error('глобальная ошибка')}); Promise.reject(new Error('обещание')); })()"); await pg.wait_for_timeout(400)
    t = await pg.inner_text("#errbar")
    check("(3)" in t, f"глобальная ошибка и unhandledrejection - на плашке, счётчик ({t[:80]})")
    await pg.tap("#errsend"); await pg.wait_for_selector("#fbt", timeout=5000)
    txt = await pg.input_value("#fbt")
    check(all(x in txt for x in ["Ошибка", "Карточка", info["c"], "Прогресс", "Вопрос", APP_VERSION]) and len(txt) <= 2000,
          f"«Отправить разработчику»: в тексте ошибка, карточка, вид вопроса, прогресс, версия ({len(txt)} знаков)")
    await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400)
    await next_q(pg); await pg.wait_for_timeout(200)
    check(await pg.evaluate(QINFO) is not None, "после ошибки занятие продолжается")
    # вне занятия плашки нет
    await pg.evaluate("document.getElementById('errbar')&&document.getElementById('errbar').remove()")
    await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
    await pg.evaluate("(()=>{ setTimeout(()=>{throw new Error('на главной')}); })()"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("#errbar") is None, "на главной плашка не показывается")
    await ctx.close()


async def part_admin(p, url_fb):
    from fakefb import ADMIN, device, server_get, uid_of
    U = "user@example.com"; UID = uid_of(U); ADM = uid_of(ADMIN)
    prefs = {"welcomeSeen": True, "seenVersion": "999"}
    srv = {"sets/s5": {"title": "Китайский - урок 5", "lang": "zh", "cards": CARDS, "public": True, "shared": True, "ownerId": ADM, "createdAt": 1, "updatedAt": 2},
           f"access/{UID}": {"sets": ["s5"]}, f"users/{UID}": {"email": U, "created": 1, "lastLogin": 1},
           f"users/{UID}/progress/s5": {"known": ["zr", "gone"], "fsrs": {"zr": {"due": NOW, "stab": 1}, "nr": {"due": NOW, "stab": 2, "diff": 5, "state": 2, "last": NOW + 9e10, "reps": 1, "lapses": 0},
                                        "a1": {"due": NOW, "stab": 3, "diff": 5, "state": 2, "last": NOW - 864e5, "reps": 2, "lapses": 0, "step": 0}}, "srs": {"ar": None}, "title": "Китайский - урок 5"},
           f"users/{ADM}/meta/prefs": prefs, f"users/{UID}/meta/prefs": prefs}
    b = await launch(p)
    ctx, pg = await device(b, url_fb, srv, ADMIN)
    await pg.goto(url_fb + f"#/admin/users/{UID}"); await pg.wait_for_selector("#pchk", timeout=10000)
    await pg.click("#pchk"); await pg.wait_for_selector("#pchksum", timeout=5000)
    t = await pg.inner_text("#pchkres")
    check("Китайский - урок 5" in t and "这儿" in t and "那儿" in t and "哪儿" in t and "карточки нет в наборе" in t and "в будущем" in t,
          "«Проверить прогресс»: набор, карточки и что не так")
    check("你好" not in t, "исправная запись не попала в список")
    await pg.click("[data-pfix]"); await pg.wait_for_timeout(800)
    check("битых нет" in await pg.inner_text("#pchkres"), "после «Исправить» повторная проверка чистая")
    doc = (await server_get(pg))[f"users/{UID}/progress/s5"]
    check(doc["known"] == ["zr"] and "zr" not in doc["fsrs"] and doc["fsrs"]["nr"]["last"] <= time.time() * 1000 + 6e4 and doc["fsrs"]["a1"]["stab"] == 3
          and doc["srs"] == {} and doc.get("title") == "Китайский - урок 5", f"в базе - исправленный прогресс, остальное сохранено {doc}")
    check(not pg.errs, f"панель: без ошибок {pg.errs[:2]}")
    await ctx.close(); await b.close()


async def part_input(p, wk, url):
    colors = {}
    for dark in (False, True):
        ctx, pg = await iphone(p, wk, url, dark)
        await setup(pg, url, extra_settings={"hzInput": True})
        await pg.evaluate("localStorage.setItem('kartochki_endless_opts',JSON.stringify({ts:['wtp','wdt','wtd']}))")
        await open_mode(pg, url, "endless")
        seen = {}
        for _ in range(24):
            r = await pg.evaluate("""(()=>{const l=document.querySelector('#inlab'),a=document.querySelector('#ans');if(!l||!a)return null;
              return {t:document.querySelector('#qp').__q.type,lab:l.innerText.trim(),ph:a.placeholder,col:getComputedStyle(l).color,bc:getComputedStyle(a).borderTopColor,
                fits:l.scrollWidth<=l.clientWidth+1&&l.getBoundingClientRect().right<=innerWidth,ac:a.getAttribute('autocorrect'),cap:a.getAttribute('autocapitalize'),sp:a.getAttribute('spellcheck')}})()""")
            if not r: break
            r["over"] = await pg.evaluate(OVERFLOW)
            seen.setdefault(r["t"], r)
            await answer(pg, True); await pg.wait_for_selector("#nx"); await next_q(pg); await pg.wait_for_timeout(30)
        theme = "тёмная" if dark else "светлая"
        exp = {"wtp": ("ПИНЬИНЬ", "ni3 hao3 или nǐ hǎo"), "wdt": ("ИЕРОГЛИФ", "иероглифами"), "wtd": ("ПЕРЕВОД", "на русском")}
        check(set(seen) == set(exp), f"[{theme}] встретились все три вида ввода {sorted(seen)}")
        for t, (lab, ph) in exp.items():
            r = seen.get(t)
            if not r: continue
            check(r["lab"] == lab and r["ph"] == ph, f"[{theme}] {t}: метка «{r['lab']}», подсказка «{r['ph']}»")
            check(r["col"] == r["bc"], f"[{theme}] {t}: рамка поля - цвета метки ({r['col']})")
            check(r["fits"] and not r["over"], f"[{theme}] {t}: метка помещается на 390 px")
        if all(t in seen for t in exp):
            cs = [seen[t]["col"] for t in exp]
            check(len(set(cs)) == 3, f"[{theme}] у трёх видов разные цвета {cs}")
            colors[dark] = cs
            # не зелёный/красный и не цвета тонов
            forbid = await pg.evaluate("""(()=>{const d=document.createElement('i');document.body.appendChild(d);
              const r=['--ok','--bad','--t1','--t2','--t3','--t4'].map(v=>{d.style.color='var('+v+')';return getComputedStyle(d).color});d.remove();return r})()""")
            check(not set(cs) & set(forbid), f"[{theme}] цвета видов ввода не совпадают с зелёным, красным и цветами тонов")
        check(seen.get("wtp", {}).get("ac") == "off" and seen.get("wtp", {}).get("cap") == "off" and seen.get("wtp", {}).get("sp") == "false",
              f"[{theme}] пиньинь: без автоисправления, заглавных и проверки орфографии")
        check(seen.get("wtd", {}).get("ac") is None and seen.get("wtd", {}).get("cap") != "off", f"[{theme}] перевод: обычная клавиатура")
        check(not pg.errs, f"[{theme}] ввод: без ошибок {pg.errs[:2]}")
        await ctx.close()
    if len(colors) == 2: check(colors[False] != colors[True], "в тёмной теме свои (более светлые) цвета")


async def part_voice(p, wk, url):
    ctx, pg = await iphone(p, wk, url)
    for mode, title in (("test", "Тест"), ("endless", "Бесконечный")):
        await setup(pg, url)
        await open_mode(pg, url, mode)
        res = []
        for ok in (True, False, True, False):
            await answer(pg, ok); await pg.wait_for_selector("#nx")
            res.append(await pg.query_selector("#fb .spk") is not None)
            await next_q(pg); await pg.wait_for_timeout(50)
        check(all(res), f"{title}: кнопка 🔊 после верного и неверного ответа {res}")
    # нажатие кнопки озвучивает слово
    await open_mode(pg, url, "test")
    info = await answer(pg, True); await pg.wait_for_selector("#fb .spk")
    await pg.evaluate("window.__said=[]"); await pg.tap("#fb .spk"); await pg.wait_for_timeout(1500)   # озвучка - после звука ответа
    said = await pg.evaluate("window.__said.map(x=>x.text)")
    check(any(s == next(c["t"] for c in CARDS if c["id"] == info["c"]) for s in said), f"кнопка 🔊 произносит слово {said}")
    # экзамен - без кнопки
    await open_mode(pg, url, "exam")
    spk = False
    for _ in range(6):
        if not await answer(pg, False): break
        await pg.wait_for_timeout(100)
        spk = spk or await pg.query_selector("#fb .spk") is not None
    check(not spk, "экзамен: кнопки 🔊 после ответа нет")
    # озвучка набора выключена - кнопки нет
    await setup(pg, url, voice=False)
    await open_mode(pg, url, "test")
    await answer(pg, False); await pg.wait_for_selector("#nx")
    check(await pg.query_selector("#fb .spk") is None, "озвучка набора выключена - кнопки 🔊 нет")
    check(not pg.errs, f"озвучка: без ошибок {pg.errs[:2]}")
    await ctx.close()


async def part_phrases(p, wk, url):
    W1 = "我 你 他 她 我们 你们 是 不 也 都 很 吗 呢 什么 谁 叫 名字".split()
    W2 = "姓 老师 学生 留学生 同学 朋友 你好 谢谢 不客气 对不起 没关系 的 中国人 俄罗斯人 再见".split()
    cards = lambda ws, pre: [{"id": f"{pre}{i}", "t": w, "p": "", "d": f"слово {i}"} for i, w in enumerate(ws)]
    PH = [{"id": "f1", "t": "我爱你", "p": "", "d": "я люблю тебя"}, {"id": "f2", "t": "你去哪儿", "p": "", "d": "куда ты идёшь"},
          {"id": "f3", "t": "他是老师", "p": "", "d": "он учитель"}]
    for dark in (False, True):
        theme = "тёмная" if dark else "светлая"
        ctx, pg = await iphone(p, wk, url, dark)
        await pg.evaluate(put_set("w1", cards(W1, "a"), "Слова 1", lang="zh"))
        await pg.evaluate(put_set("w2", cards(W2, "b"), "Слова 2", lang="zh"))
        await pg.evaluate(put_set("ph", PH, "Мои фразы", lang="zh", phrases=True))
        count = lambda: pg.evaluate("+(document.querySelector('#phcount').innerText.match(/\\d+/)||[0])[0]")
        await nav(pg, "#/phrases", "#phcount")
        n0 = await count()
        check(await pg.query_selector("#phsets") is not None and await pg.query_selector("#phown") is not None, f"[{theme}] группа «Наборы» и свои фразы на странице раздела")
        check(not await pg.evaluate(OVERFLOW), f"[{theme}] раздел помещается на 390 px")
        await pg.tap("[data-phset='w2']"); await pg.wait_for_timeout(500)
        n1 = await count()
        check(n1 < n0, f"[{theme}] выключен набор слов - доступно меньше ({n0} → {n1})")
        await pg.tap("[data-phset='ph']"); await pg.wait_for_timeout(500)
        check(await pg.query_selector("#phown") is None, f"[{theme}] выключен набор фраз - его фразы не учитываются")
        await pg.reload(); await pg.wait_for_selector("#phcount", timeout=8000); await pg.wait_for_timeout(300)
        check(await count() <= n1 and not await pg.is_checked("[data-phset='w2']") and not await pg.is_checked("[data-phset='ph']") and await pg.is_checked("[data-phset='w1']"),
              f"[{theme}] выбор сохраняется после перезагрузки")
        prefs = json.loads(await pg.evaluate("localStorage.getItem('kartochki_demo_prefs')") or "{}")
        check(prefs.get("phOff") == ["ph", "w2"], f"[{theme}] выбор записан в профиль {prefs.get('phOff')}")
        # ежедневный тест: при выключенном наборе фраз его фраз нет, при включённом - есть (источник - только свои фразы)
        daily = lambda: pg.evaluate("import('./js/phrases.js').then(m=>m.phDaily()).then(r=>r?r.cards.map(c=>c.id):[])")
        await pg.evaluate("(()=>{const o=JSON.parse(localStorage.getItem('kartochki_phrases_opts')||'{}');o.src=['sets'];localStorage.setItem('kartochki_phrases_opts',JSON.stringify(o))})()")
        ids_off = await daily()
        check(ids_off and not any(i.startswith("ph~") for i in ids_off), f"[{theme}] ежедневный тест: фраз выключенного набора нет {ids_off}")
        await nav(pg, "#/phrases", "#phsets")
        await pg.tap("[data-phset='ph']"); await pg.wait_for_timeout(500)
        ids_on = await daily()
        check(ids_on and all(i.startswith("ph~") for i in ids_on), f"[{theme}] ежедневный тест: включённый набор фраз - его фразы {ids_on}")
        # «Снять все» - мало предложений: понятное сообщение и ссылка к настройке наборов
        await pg.tap("[data-phall='0']"); await pg.wait_for_timeout(500)
        few = await pg.query_selector("#phfew")
        check(few is not None and await pg.query_selector("#phoffmsg") is not None and await pg.query_selector("#phfew #phsets") is not None,
              f"[{theme}] все наборы выключены - сообщение «Выключено …» и настройка наборов рядом")
        await pg.tap("[data-phgo]"); await pg.wait_for_timeout(600)
        check(await pg.evaluate("document.querySelector('#phsets').getBoundingClientRect().top<innerHeight"), f"[{theme}] ссылка «Включить наборы» ведёт к настройке")
        check(not await pg.evaluate(OVERFLOW), f"[{theme}] сообщение помещается на 390 px")
        await pg.tap("[data-phall='1']"); await pg.wait_for_timeout(500)
        check(await count() == n0, f"[{theme}] «Выбрать все» - снова все ({await count()})")
        # шестерёнка во время занятия - та же группа
        await pg.evaluate("(()=>{const o=JSON.parse(localStorage.getItem('kartochki_phrases_opts')||'{}');o.src=['bank','sets'];localStorage.setItem('kartochki_phrases_opts',JSON.stringify(o))})()")
        await nav(pg, "#/phrases/go", "#gear")
        await pg.tap("#gear"); await pg.wait_for_timeout(500)
        check(await pg.query_selector(".sheet [data-phset='w1'], #sheet [data-phset='w1'], [data-phset='w1']") is not None, f"[{theme}] «Наборы» в шестерёнке")
        check(not pg.errs, f"[{theme}] «Предложения»: без ошибок {pg.errs[:2]}")
        await ctx.close()


async def part_morning(p, wk, url):
    """Перенос истории SM-2 в FSRS ставил дату последнего повторения на полдень дня ответа. ts-fsrs считает дни по датам UTC,
    и к востоку от UTC утром (UTC+10 - до 10:00, Москва - до 03:00) полдень сегодняшнего дня - уже следующая дата UTC:
    «Invalid delta_t "-1"», в 2.6 ответ «замерзал». Здесь - то же утро: история не теряется, даты не позже «сейчас»."""
    NOW_JS = "Date.now()"
    async def fs_ok(pg, where, min_reps):
        await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())")   # изменения прогресса пишутся с задержкой - не ждём её
        prog = json.loads(await pg.evaluate(f"localStorage.getItem('{PROG_KEY}')") or "{}").get("s1", {})
        now = await pg.evaluate(NOW_JS); fs = prog.get("fsrs", {})
        bad = {k: v for k, v in fs.items() if not v.get("last") or v["last"] > now or v["reps"] < min_reps}
        check(fs and not bad and not pg.warns and not pg.errs,
              f"{where}: FSRS посчитан без сброса, последнее повторение не позже «сейчас» ({len(fs)} карточек, не так: {bad}, {pg.warns[:1]}{pg.errs[:1]})")
    zones = [("Asia/Vladivostok", "2026-12-21T07:00:00+10:00", "Владивосток, 07:00"), ("Europe/Moscow", "2026-12-21T00:30:00+03:00", "Москва, 00:30"),
             ("Asia/Shanghai", "2026-12-21T06:00:00+08:00", "Пекин, 06:00"), ("America/New_York", "2026-12-20T23:30:00-05:00", "Нью-Йорк, 23:30")]
    for tz, at, name in zones:
        ctx, pg = await iphone(p, wk, url, tz=tz, at=at)
        td = await pg.evaluate("import('./js/util.js').then(m=>m.today())")
        # перенос из SM-2: карточка, на которую ответили сегодня («Повторение» или ежедневный тест)
        last = await pg.evaluate(f"import('./js/srs.js').then(m=>[m.fsFromSm2({{reps:1,int:1,ease:2.5,lapses:0,due:{td}+1}}).last, m.fsFromSm2({{reps:0,int:0,ease:2.3,lapses:1,due:{td}}}).last, Date.now()])")
        check(last[0] <= last[2] and last[1] <= last[2], f"[{name}] перенос из SM-2: дата последнего повторения не позже «сейчас»")
        for beta in (False, True):
            srs = {c["id"]: {"reps": 1, "int": 1, "ease": 2.5, "lapses": 0, "due": td + 1} for c in CARDS}
            await setup(pg, url, {"known": [], "srs": srs}, beta)
            pg.warns.clear(); pg.errs.clear()
            n, stuck = await run30(pg, url, "test")
            check(n >= 30 and not stuck, f"[{name}] «Тест» ({'научный' if beta else 'обычный'} режим) после ответов SM-2 этим утром: 30 ответов, «Далее» каждый раз")
            await fs_ok(pg, f"[{name}] «Тест» ({'научный' if beta else 'обычный'})", 1)   # сегодня уже ответили верно - повторный верный ответ расписание не меняет
        if tz != "Asia/Vladivostok": await ctx.close(); continue
        # ежедневный тест: ответ пишет оба расписания
        await setup(pg, url, {"known": []}); pg.warns.clear(); pg.errs.clear()
        await nav(pg, "#/daily", "#go"); await pg.tap("#go"); await pg.wait_for_timeout(300)
        for _ in range(8):
            if not await answer(pg, True): break
            await pg.wait_for_selector("#nx"); await next_q(pg); await pg.wait_for_timeout(40)
        await pg.wait_for_timeout(1200)
        await fs_ok(pg, f"[{name}] ежедневный тест, новые карточки", 1)
        # «Повторение»: оценки «Не помню» и «Легко» (короткий шаг) в научном и обычном режиме
        for beta in (False, True):
            await setup(pg, url, {"known": []}, beta); pg.warns.clear(); pg.errs.clear()
            await nav(pg, "#/study/s1/review"); await pg.wait_for_timeout(700)
            await pg.tap("[data-o='n']:not([data-v='0'])"); await pg.tap("#go"); await pg.wait_for_timeout(300)   # новые на сегодня уже набраны - выбираем сами
            for k in range(6):
                if not await pg.query_selector("#sh"): break
                await pg.tap("#sh"); await pg.wait_for_selector("[data-g]"); await pg.tap(f"[data-g='{0 if k % 2 else 3}']"); await pg.wait_for_timeout(120)
            await pg.wait_for_timeout(1200)
            await fs_ok(pg, f"[{name}] «Повторение», «Не помню» и «Легко» ({'научный' if beta else 'обычный'})", 1)
        # запись: даты «из будущего» не сохраняются ни изменением, ни восстановлением целого прогресса
        res = await pg.evaluate(f"""(async()=>{{ const {{store}}=await import('./js/state.js'); const now=Date.now(), fut=now+5*864e5;
            store.saveProgress('s1',{{fsrs:{{zr:{{due:fut,stab:2,diff:5,reps:2,lapses:0,state:2,last:fut,step:0}}}},missAt:{{zr:{td}+3}}}});
            const a=JSON.parse(localStorage.getItem('{PROG_KEY}')).s1;
            await store.resetProgress('s2',{{known:[],srs:{{}},fsrs:{{nr:{{due:fut,stab:2,diff:5,reps:2,lapses:0,state:2,last:fut+864e5,step:0}}}},miss:{{}},missAt:{{nr:{td}+9}},starred:[]}});
            const b=JSON.parse(localStorage.getItem('{PROG_KEY}')).s2;
            return [a.fsrs.zr.last<=Date.now(), a.missAt.zr<={td}, b.fsrs.nr.last<=Date.now(), b.missAt.nr<={td}, a.fsrs.zr.due===fut]; }})()""")
        check(all(res[:4]), f"[{name}] запись прогресса: дата повторения и дата ошибки не позже «сейчас» (изменение и целый прогресс) {res}")
        check(res[4], f"[{name}] запись прогресса: срок повторения в будущем не трогается")
        await ctx.close()


# части можно запускать отдельно и одновременно: python tests/test_robust.py progress morning
PARTS = {"progress": ("30 ответов на чистом и испорченном прогрессе (WebKit, iPhone)", part_progress), "errbar": ("Плашка ошибки", part_errbar),
         "input": ("Метка вида ввода", part_input), "voice": ("Кнопка озвучки", part_voice), "phrases": ("«Предложения»: наборы", part_phrases),
         "morning": ("Утро к востоку от UTC: перенос из SM-2 и даты не позже «сейчас»", part_morning), "admin": ("«Проверить прогресс» (поддельный Firebase)", None)}

async def main():
    from fakefb import fake_site
    want = sys.argv[1:] or list(PARTS)
    async with async_playwright() as p:
        wk = await p.webkit.launch()
        with server() as url:
            for k in want:
                name, fn = PARTS[k]
                if fn: print(f"--- {name}"); await fn(p, wk, url)
        await wk.close()
        if "admin" in want:
            with fake_site() as url_fb: print(f"--- {PARTS['admin'][0]}"); await part_admin(p, url_fb)
    sys.exit(check.finish("Устойчивость и доработки 2.7"))

if __name__ == "__main__": asyncio.run(main())
