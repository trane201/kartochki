"""Помощь пользователям: приветствие, «Что нового», страница «Как пользоваться», подсказки «?», обратная связь.

Демо-режим (localStorage) - на ширине iPhone 390 px; вход/выход и «другое устройство» - с поддельным Firebase
(tests/fake_firebase/, как в test_perf_fb.py, но без замедления сети).

    python tests/test_help.py
"""
import asyncio, json, os, re, shutil, sys
from playwright.async_api import async_playwright
from helpers import OVERFLOW, STUB, Checks, IPHONE, demo_page, launch, put_set, server
import test_perf_fb as pf

check = Checks()
APP_VERSION = re.search(r'APP_VERSION = "([^"]+)"', open(os.path.join(pf.ROOT, "js", "util.js"), encoding="utf-8").read()).group(1)
NO_SEED = "localStorage.setItem('__onbTest','1');"     # не помечать приветствие просмотренным (см. STUB)
PREFS = "JSON.parse(localStorage.getItem('kartochki_demo_prefs')||'{}')"
CARDS = [{"id": f"c{i}", "t": w, "p": p, "d": d} for i, (w, p, d) in enumerate(
    [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("口", "kǒu", "рот"), ("人", "rén", "человек"), ("大", "dà", "большой")])]


async def page(browser, seed=False, extra=""):
    name, vp, mobile = IPHONE
    ctx, pg = await demo_page(browser, vp, mobile, onb_seen=seed)
    if extra: await ctx.add_init_script(f"if(!sessionStorage.__x){{sessionStorage.__x=1;{extra}}}")
    return ctx, pg


async def open_home(pg, url):
    await pg.goto(url + "#/"); await pg.wait_for_timeout(900)


async def no_overflow(pg, what):
    check(not await pg.evaluate(OVERFLOW), f"390 px: ничего не вылезает за край - {what}")


async def welcome_tests(browser, url):
    # новый пользователь (наборов нет)
    ctx, pg = await page(browser)
    await open_home(pg, url)
    check(await pg.query_selector("#onb:not(.onb-small)") is not None, "приветствие: новый пользователь видит его на главной")
    await no_overflow(pg, "приветствие")
    n = len(await pg.query_selector_all(".onb-dots [data-dot]"))
    check(4 <= n <= 5, f"приветствие: {n} экранов и точки")
    for _ in range(n - 1): await pg.click("#onbnext"); await pg.wait_for_timeout(120)
    check(await pg.query_selector("#onbnew") is not None and await pg.query_selector("#onbmine") is None, "приветствие: на последнем экране «Создать первый набор»")
    check(await pg.query_selector("#onbskip") is None and await pg.query_selector("#onbprev") is not None, "приветствие: на последнем экране нет «Пропустить», есть «Назад»")
    await no_overflow(pg, "последний экран приветствия")
    await pg.click("#onbnew"); await pg.wait_for_timeout(600)
    check((await pg.evaluate("location.hash")).startswith("#/new") and await pg.query_selector("#onb") is None, "приветствие: «Создать первый набор» открывает редактор")
    pr = await pg.evaluate(PREFS)
    check(pr.get("welcomeSeen") is True and pr.get("seenVersion") == APP_VERSION, f"приветствие: отметка в профиле {pr}")
    await open_home(pg, url); await pg.reload(); await pg.wait_for_timeout(900)
    check(await pg.query_selector("#onb") is None, "приветствие: второй раз не показывается, «Что нового» после него тоже нет")
    check(not pg.errs, f"приветствие: нет ошибок {pg.errs[:2]}")
    await ctx.close()

    # пользователь с наборами: стрелки на клавиатуре, «К моим наборам»
    ctx, pg = await page(browser, extra=put_set("s1", CARDS, "Мой набор", lang="zh"))
    await open_home(pg, url)
    check(await pg.query_selector("#onb") is not None, "приветствие: пользователь с наборами тоже видит его один раз")
    for _ in range(6): await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(80)
    check(await pg.query_selector("#onbmine") is not None and await pg.query_selector("#onbnew") is None, "приветствие: стрелки → листают, в конце «К моим наборам»")
    await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(80)
    check(await pg.query_selector("#onbmine") is None, "приветствие: стрелка ← возвращает назад")
    await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(80)
    await pg.click("#onbmine"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("#onb") is None and "Мой набор" in await pg.inner_text("main"), "приветствие: «К моим наборам» закрывает его")
    await pg.reload(); await pg.wait_for_timeout(900)
    check(await pg.query_selector("#onb") is None, "приветствие: после перезагрузки не появляется, «Что нового» тоже")
    await ctx.close()

    # «Пропустить» и смахивание
    ctx, pg = await page(browser)
    await open_home(pg, url)
    box = await pg.eval_on_selector(".onb-card", "e=>{const r=e.getBoundingClientRect();return [r.left+r.width*0.8,r.top+r.height/2,r.left+r.width*0.2]}")
    await pg.evaluate("""([x0,y,x1])=>{ const c=document.querySelector('.onb-card'); const t=x=>new Touch({identifier:1,target:c,clientX:x,clientY:y});
      c.dispatchEvent(new TouchEvent('touchstart',{touches:[t(x0)],changedTouches:[t(x0)],bubbles:true}));
      c.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t(x1)],bubbles:true})); }""", box)
    await pg.wait_for_timeout(100)
    check(await pg.query_selector(".onb-dots button.on[data-dot='1']") is not None, "приветствие: смахивание влево - следующий экран")
    await pg.click("#onbskip"); await pg.wait_for_timeout(200)
    pr = await pg.evaluate(PREFS)
    check(await pg.query_selector("#onb") is None and pr.get("welcomeSeen") is True and pr.get("seenVersion") == APP_VERSION, "приветствие: «Пропустить» ставит отметку")
    await ctx.close()


async def whatsnew_tests(browser, url):
    seed = f"localStorage.setItem('kartochki_demo_prefs',JSON.stringify({{welcomeSeen:true,seenVersion:'1.6'}}));" + put_set("s1", CARDS, "Мой набор", lang="zh")
    ctx, pg = await page(browser, extra=seed)
    # сначала - сразу в занятие: окно не появляется
    await pg.goto(url + "#/study/s1/test"); await pg.wait_for_timeout(1000)
    check(await pg.query_selector("#go") is not None and await pg.query_selector("#onb") is None, "«Что нового»: во время занятия не появляется")
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(1200)
    txt = await pg.inner_text("#onb") if await pg.query_selector("#onb.onb-small") else ""
    check("Что нового" in txt and f"Версия {APP_VERSION}" in txt and "Версия 1.7" in txt and "Версия 1.6" not in txt,
          "«Что нового»: на главной - пункты всех непросмотренных версий")
    check(await pg.query_selector("#onbnext") is None, "«Что нового»: не вместе с приветствием")
    await no_overflow(pg, "«Что нового»")
    await pg.click("#wnok"); await pg.wait_for_timeout(200)
    check(await pg.query_selector("#onb") is None and (await pg.evaluate(PREFS)).get("seenVersion") == APP_VERSION, "«Что нового»: «Понятно» закрывает и запоминает версию")
    await pg.reload(); await pg.wait_for_timeout(1000)
    check(await pg.query_selector("#onb") is None, "«Что нового»: показывается один раз")
    check(not pg.errs, f"«Что нового»: нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def help_tests(browser, url):
    ctx, pg = await page(browser, seed=True, extra=put_set("s1", CARDS, "Мой набор", lang="zh"))
    await open_home(pg, url)
    check(await pg.query_selector("#onb") is None, "без окон при отмеченном приветствии")
    check(await pg.query_selector(".tipb[data-tip='daily']") is not None, "«?» у ежедневного теста")
    check(await pg.query_selector("#fbadmin") is None, "ссылки на #/feedback нет у обычного пользователя (главная)")
    await pg.click("#hhelp"); await pg.wait_for_timeout(700)
    check(await pg.evaluate("location.hash") == "#/help" and await pg.query_selector("nav.toc") is not None, "помощь: открывается из шапки, есть оглавление")
    secs = await pg.evaluate("[...document.querySelectorAll('#helpbody section.hsec')].map(s=>s.id)")
    need = ["h-start", "h-sets", "h-trainers", "h-daily", "h-beta", "h-settings", "h-stats", "h-zh", "h-offline", "h-faq", "h-changes"]
    check(all(x in secs for x in need), f"помощь: все разделы {[x for x in need if x not in secs]}")
    links = await pg.evaluate("[...document.querySelectorAll('nav.toc a')].map(a=>a.getAttribute('href').split('/')[2])")
    check(all(("h-" + l) in secs for l in links), "помощь: ссылки оглавления ведут на разделы")
    await pg.click("nav.toc a[href='#/help/faq']"); await pg.wait_for_timeout(500)
    top = await pg.eval_on_selector("#h-faq", "e=>e.getBoundingClientRect().top")
    check(0 <= top < 200, f"помощь: ссылка оглавления прокручивает к разделу ({top:.0f})")
    await pg.wait_for_function("document.querySelector('#chlog .wn-v')", timeout=5000)
    check(f"Версия {APP_VERSION}" in await pg.inner_text("#chlog"), "помощь: история изменений из changelog.json")
    check(await pg.query_selector("#rewelcome") is not None, "помощь: кнопка «Показать приветствие снова»")
    await pg.fill("#hq", "пиньинь"); await pg.wait_for_timeout(400)
    n = await pg.evaluate("document.querySelectorAll('#helpbody mark.hl').length")
    check(n > 0 and "Найдено" in await pg.inner_text("#hqn"), f"помощь: поиск подсвечивает совпадения ({n})")
    await pg.fill("#hq", "щщщщ"); await pg.wait_for_timeout(400)
    check("Ничего не найдено" in await pg.inner_text("#hqn") and not await pg.query_selector("#helpbody mark.hl"), "помощь: поиск без совпадений")
    await pg.fill("#hq", ""); await pg.wait_for_timeout(300)
    await no_overflow(pg, "страница помощи")
    check(await pg.query_selector("#fbadmin, #helpbody ~ .row a[href='#/feedback']") is None, "ссылки на #/feedback нет у обычного пользователя (помощь)")
    await pg.click("#rewelcome"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("#onb") is not None, "помощь: приветствие можно открыть снова")
    await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

    # «?» у режима на странице набора: открывается по нажатию, закрывается нажатием мимо, «Подробнее» ведёт в раздел
    await pg.evaluate("location.hash='#/set/s1'"); await pg.wait_for_selector(".mode")
    tb = await pg.query_selector(".tipb[data-tip='test']")
    check(tb is not None and len(await pg.query_selector_all(".mode .tipb")) >= 8, "«?»: у каждого режима на странице набора")
    sz = await tb.bounding_box()
    check(sz["width"] >= 32 and sz["height"] >= 32, f"«?»: зона нажатия не меньше 32×32 ({sz['width']:.0f}×{sz['height']:.0f})")
    await tb.tap(); await pg.wait_for_timeout(150)
    pop = await pg.query_selector("#tippop")
    b = pop and await pop.bounding_box()
    check(b is not None and b["x"] >= 0 and b["x"] + b["width"] <= 390, f"«?»: подсказка открылась и не выходит за край ({b and round(b['x'])})")
    check(pop and "Подробнее" in await pop.inner_text(), "«?»: в подсказке ссылка «Подробнее»")
    check(await pg.evaluate("location.hash") == "#/set/s1", "«?»: нажатие не открывает тренажёр")
    await no_overflow(pg, "подсказка «?»")
    await pg.tap("h1"); await pg.wait_for_timeout(150)
    check(await pg.query_selector("#tippop") is None, "«?»: закрывается нажатием мимо")
    await tb.tap(); await pg.wait_for_timeout(150)
    await pg.tap("#tippop a"); await pg.wait_for_timeout(700)
    h = await pg.evaluate("location.hash")
    top = await pg.eval_on_selector("#h-tr-test", "e=>e.getBoundingClientRect().top") if await pg.query_selector("#h-tr-test") else -1
    check(h == "#/help/tr-test" and 0 <= top < 200, f"«?»: «Подробнее» открывает нужный раздел помощи ({h}, {top:.0f})")

    # «?» у настройки на экране «Начать»: не закрывает кнопку «Начать»
    await pg.evaluate("location.hash='#/study/s1/test'"); await pg.wait_for_selector("#go")
    tips = await pg.query_selector_all(".tipb[data-tipl]")
    check(len(tips) >= 2, f"«?»: у настроек на экране «Начать» ({len(tips)})")
    covered = []
    for t in tips:
        await t.scroll_into_view_if_needed(); await t.tap(); await pg.wait_for_timeout(120)
        p, g = await pg.query_selector("#tippop"), await pg.query_selector("#go")
        if p:
            a, c = await p.bounding_box(), await g.bounding_box()
            if not (a["x"] + a["width"] <= c["x"] or c["x"] + c["width"] <= a["x"] or a["y"] + a["height"] <= c["y"] or c["y"] + c["height"] <= a["y"]):
                covered.append(await t.get_attribute("data-tipl"))
            if a["x"] < 0 or a["x"] + a["width"] > 390: covered.append("за краем")
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(60)
    check(not covered, f"«?»: подсказки настроек не закрывают «Начать» и не выходят за край {covered}")
    check(await pg.query_selector("#tippop") is None, "«?»: Esc закрывает")
    await pg.click("#go"); await pg.wait_for_timeout(400)
    check(await pg.query_selector("#qp") is not None, "«?»: «Начать» работает")
    await pg.click("#gear"); await pg.wait_for_timeout(300)
    gt = await pg.query_selector("#sheet .tipb[data-tipl]")
    check(gt is not None, "«?»: у настроек в шестерёнке во время занятия")
    if gt:
        await gt.tap(); await pg.wait_for_timeout(150)
        zp = await pg.evaluate("(()=>{const p=document.querySelector('#tippop'),s=document.querySelector('#sheet .sheet');return p&&s?[+getComputedStyle(p).zIndex,+getComputedStyle(s).zIndex]:null})()")
        check(zp and zp[0] > zp[1], f"«?»: подсказка поверх панели {zp}")
        check(await pg.query_selector("#sheet") is not None, "«?»: нажатие на «?» не закрывает панель")
    await pg.keyboard.press("Escape"); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)

    # «?» в «Числах» и в редакторе
    await pg.evaluate("location.hash='#/numbers'"); await pg.wait_for_timeout(700)
    check(len(await pg.query_selector_all(".tipb[data-tip^='num-']")) >= 4, "«?»: у режимов «Чисел»")
    await pg.evaluate("location.hash='#/new'"); await pg.wait_for_timeout(700)
    check(await pg.query_selector(".tipb[data-tipl]") is not None, "«?»: у типа набора в редакторе")
    check(not pg.errs, f"помощь и подсказки: нет ошибок {pg.errs[:2]}")
    await ctx.close()


async def feedback_tests(browser, url):
    ctx, pg = await page(browser, seed=True)
    await open_home(pg, url)
    for k in range(6):
        await pg.click("#fbopen"); await pg.wait_for_selector("#sheet #fbt")
        if k == 0:
            check("демо" in (await pg.inner_text("#sheet")).lower(), "обратная связь: в демо-режиме предупреждение")
            check(len(await pg.query_selector_all("#sheet [data-o='type']")) == 3, "обратная связь: тип - ошибка / идея / другое")
            check(await pg.get_attribute("#fbt", "maxlength") == "2000", "обратная связь: текст до 2000 символов")
            await no_overflow(pg, "форма обратной связи")
            # скриншот: картинка сжимается в JPEG data-URL
            await pg.set_input_files("#fbsf", files=[{"name": "s.png", "mimeType": "image/png", "buffer": PNG}]); await pg.wait_for_timeout(800)
            src = await pg.get_attribute("#sheet img.fbshot", "src") if await pg.query_selector("#sheet img.fbshot") else ""
            check(src.startswith("data:image/jpeg") and len(src) <= 450000, f"обратная связь: скриншот сжат в JPEG ({len(src)} символов)")
        if k == 5:
            dis = await pg.get_attribute("#fbgo", "disabled")
            check(dis is not None and await pg.query_selector("#sheet .err") is not None, "обратная связь: не больше 5 сообщений в час - кнопка выключена")
            await pg.keyboard.press("Escape"); break
        await pg.fill("#fbt", f"Сообщение {k}")
        await pg.click("#fbgo"); await pg.wait_for_timeout(400)
        if k == 0:
            check("демо-режиме не отправляется" in await pg.inner_text("#toast"), "обратная связь: в демо - «не отправляется»")
            check(await pg.query_selector("#sheet") is None, "обратная связь: форма закрылась")
    lst = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_demo_feedback')||'[]')")
    f0 = lst[-1] if lst else {}
    check(len(lst) == 5, f"обратная связь: сохранено 5 сообщений ({len(lst)})")
    check(f0.get("type") == "bug" and f0.get("version") == APP_VERSION and f0.get("page") == "#/" and f0.get("ua") and f0.get("device") and f0.get("status") == "new"
          and f0.get("screenshot", "").startswith("data:image/jpeg"), f"обратная связь: к сообщению приложены версия, браузер, устройство, страница {sorted(f0)}")
    check(not any(k in f0 for k in ("cards", "sets")), "обратная связь: наборы не прикладываются")
    # страница администратора (в демо открыта - показывает сохранённое в браузере)
    await pg.evaluate("location.hash='#/feedback'"); await pg.wait_for_timeout(700)
    check(len(await pg.query_selector_all(".fbitem")) == 5, "#/feedback: список сообщений, фильтр «Новое»")
    await pg.click(".fbitem >> nth=0 >> [data-o='st'][data-v='work']"); await pg.wait_for_timeout(200)
    check(len(await pg.query_selector_all(".fbitem")) == 4, "#/feedback: смена статуса убирает из «Новое»")
    await pg.click("[data-o='s'][data-v='work']"); await pg.wait_for_timeout(200)
    check(len(await pg.query_selector_all(".fbitem")) == 1, "#/feedback: фильтр «В работе»")
    await pg.click("[data-o='s'][data-v='all']"); await pg.wait_for_timeout(200)
    if await pg.query_selector(".fbitem [data-shot]"):
        await pg.click(".fbitem [data-shot] >> nth=0"); await pg.wait_for_timeout(300)
        check(await pg.query_selector("#sheet img") is not None, "#/feedback: скриншот открывается")
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
    await pg.click(".fbitem >> nth=0 >> [data-del]"); await pg.wait_for_timeout(300)
    check(len(await pg.query_selector_all(".fbitem")) == 4, "#/feedback: удаление")
    await no_overflow(pg, "#/feedback")
    check(not pg.errs, f"обратная связь: нет ошибок {pg.errs[:2]}")
    await ctx.close()


# PNG 400×300 (сплошная заливка) - для проверки сжатия скриншота
def _png():
    import struct, zlib
    w, h = 400, 300
    raw = b"".join(b"\x00" + bytes([66, 85, 255]) * w for _ in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
PNG = _png()


async def firebase_tests(browser):
    """С (поддельным) Firebase: помощь без входа и со страницы входа; приветствие один раз - и после повторного входа, и на другом устройстве."""
    d = pf.site_copy()
    try:
        with server(d) as url:
            async def fb(route):
                name = route.request.url.rsplit("/", 1)[1]
                await route.fulfill(body=open(os.path.join(pf.FAKE, name), encoding="utf-8").read(), content_type="application/javascript",
                                    headers={"access-control-allow-origin": "*"})
            async def device(server_data=None):
                name, vp, mobile = IPHONE
                ctx = await browser.new_context(viewport=vp, has_touch=True, is_mobile=True, service_workers="block")
                await ctx.route("https://www.gstatic.com/firebasejs/**", fb)
                await ctx.add_init_script(NO_SEED + STUB + ";window.__fsLatency=40;")
                if server_data: await ctx.add_init_script(f"if(!localStorage.__fake_server) localStorage.setItem('__fake_server',{json.dumps(server_data)});")
                pg = await ctx.new_page(); pg.errs = []
                pg.on("pageerror", lambda e: pg.errs.append(str(e)))
                return ctx, pg
            async def login(pg, email):
                await pg.evaluate("location.hash='#/login'"); await pg.wait_for_selector("#em")
                await pg.fill("#em", email); await pg.fill("#pw", "secret1"); await pg.click("#f button[type=submit]")
                await pg.wait_for_function("!location.hash.startsWith('#/login')", timeout=8000); await pg.wait_for_timeout(1500)

            ctx, pg = await device()
            await pg.goto(url + "#/"); await pg.wait_for_timeout(1000)
            check(await pg.query_selector("#onb") is None, "без входа: приветствия нет (только после входа)")
            await pg.click("#hhelp"); await pg.wait_for_timeout(700)
            check(await pg.evaluate("location.hash") == "#/help" and await pg.query_selector("nav.toc") is not None, "без входа: помощь открывается")
            check(await pg.query_selector("#rewelcome") is None, "без входа: в помощи нет кнопки приветствия")
            await pg.evaluate("location.hash='#/login'"); await pg.wait_for_selector("#em")
            await pg.click("a[href='#/help']:below(#em)"); await pg.wait_for_timeout(600)
            check(await pg.evaluate("location.hash") == "#/help", "со страницы входа: ссылка «Как пользоваться»")
            await pg.click("#hfb"); await pg.wait_for_timeout(300)
            check("войдите" in await pg.inner_text("#sheet"), "без входа: обратная связь просит войти")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)

            await login(pg, "new@example.com")
            await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(1500)
            check(await pg.query_selector("#onb:not(.onb-small)") is not None, "Firebase: новый пользователь видит приветствие")
            check(await pg.query_selector("#onbskip") is not None, "Firebase: приветствие открыто с первого экрана")
            await pg.click("#onbskip"); await pg.wait_for_timeout(1200)   # отметка уходит на «сервер»
            srv = json.loads(await pg.evaluate("localStorage.getItem('__fake_server')"))
            pr = srv.get("users/u_newexamplecom/meta/prefs", {})
            check(pr.get("welcomeSeen") is True and pr.get("seenVersion") == APP_VERSION, f"Firebase: отметка в users/{{uid}}/meta/prefs {pr}")
            await pg.click("#out"); await pg.wait_for_timeout(800)
            await login(pg, "new@example.com")
            await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(1500)
            check(await pg.query_selector("#onb") is None, "Firebase: после повторного входа приветствия нет")
            server_data = await pg.evaluate("localStorage.getItem('__fake_server')")
            check(not pg.errs, f"Firebase: нет ошибок {pg.errs[:2]}")
            await ctx.close()

            ctx, pg = await device(server_data)   # другое устройство: кэша и локальной отметки нет
            await pg.goto(url + "#/"); await pg.wait_for_timeout(600)
            await login(pg, "new@example.com")
            await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(1500)
            check(await pg.query_selector("#onb") is None, "Firebase: на другом устройстве приветствия нет (отметка с сервера)")
            check(not pg.errs, f"Firebase, другое устройство: нет ошибок {pg.errs[:2]}")
            await ctx.close()
    finally:
        shutil.rmtree(d, ignore_errors=True)


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with server() as url:
            await welcome_tests(browser, url)
            await whatsnew_tests(browser, url)
            await help_tests(browser, url)
            await feedback_tests(browser, url)
        await firebase_tests(browser)
        await browser.close()
    sys.exit(check.finish("ИТОГ (помощь, приветствие, обратная связь)"))

if __name__ == "__main__":
    asyncio.run(main())
