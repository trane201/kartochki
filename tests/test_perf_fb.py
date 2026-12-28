"""Замер скорости с Firebase (поддельным) на «iPhone» в медленной сети.

Настоящий Firebase в автотесте недоступен, поэтому модули firebase-*.js с gstatic подменяются
поддельными (tests/fake_firebase/): у них есть «сервер» с задержкой, кэш на устройстве и журнал запросов.
Сеть - как пресет Chrome «Slow 4G» (задержка 562,5 мс, 1,44 Мбит/с), процессор замедлен в 4 раза
(как «средний телефон» в Lighthouse). Каждый запрос к Firestore ждёт FS_LATENCY мс, первое соединение - ещё две задержки.
Размер настоящих модулей Firebase учтён задержкой их «скачивания» (FB_SIZES - сжатые размеры, оценка).

Сайт копируется во временную папку с config.js «как у настоящего» (ключ AIza…), чтобы работал и service worker.

    python tests/test_perf_fb.py            # таблица замеров
    python tests/test_perf_fb.py --check    # то же + проверка пределов (.claude/rules/speed.md)
"""
import asyncio, json, os, shutil, statistics, sys, tempfile, time
os.environ.setdefault("PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS", "1")   # чтобы route() видел запросы service worker'а
from playwright.async_api import async_playwright
from helpers import ROOT, STUB, Checks, IPHONE, launch, server, sign
from settle import next_q

HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(HERE, "fake_firebase")
FS_LATENCY = 600                       # мс на запрос к Firestore в медленной сети
SLOW4G = dict(offline=False, latency=562.5, downloadThroughput=1.44e6 / 8, uploadThroughput=0.675e6 / 8)
CPU = 4
FB_SIZES = {"app": 9_000, "auth": 45_000, "firestore": 115_000}   # байт, сжатые модули Firebase 10.x (оценка)
CONFIG = 'window.FIREBASE_CONFIG={apiKey:"AIzaFAKE-perf",authDomain:"x",projectId:"kartochki-perf",appId:"1"};'
UID = "u_perf"
FIRST_BASE, FIRST_SLOWER = 5435, 500    # первый запуск прошлой версии (3.0), мс, и на сколько новая может быть медленнее
RESTART_MAX, PAGE_MAX = 1500, 700       # повторный запуск; переход между страницами (цель 300 мс, процессор ×4, погрешность 15 %)
check = Checks()


def seed():
    """Данные «на сервере»: 8 своих наборов по 60 карточек, один на 500, 4 общих по 50, прогресс, статистика."""
    srv = {}
    def mkset(sid, title, n, owner=UID, shared=False):
        cards = [{"id": f"{sid}c{i}", "t": chr(0x4E00 + (hash(sid) % 3000) + i * 3), "p": ["mā", "má", "mǎ", "mà"][i % 4], "d": f"{title}: слово {i}"} for i in range(n)]
        srv[f"sets/{sid}"] = {"title": title, "description": "", "folder": "", "lang": "zh-CN", "cards": cards, "public": shared, "shared": shared,
                              "ownerId": owner, "createdAt": 1, "updatedAt": 1000 + len(srv)}
        return cards
    for k in range(8):
        cards = mkset(f"s{k}", f"Набор {k + 1}", 60)
        srv[f"users/{UID}/progress/s{k}"] = {"known": [c["id"] for c in cards[:20]], "srs": {c["id"]: {"reps": 2, "int": 3, "ease": 2.5, "lapses": 0, "due": 1} for c in cards[:15]},
                                             "miss": {cards[3]["id"]: 2}, "starred": [cards[1]["id"]]}
    mkset("big", "Большой набор", 500)
    for k in range(4):
        mkset(f"sh{k}", f"Общий {k + 1}", 50, owner="admin", shared=True)
    srv[f"users/{UID}/meta/stats"] = {"days": {"2026-12-01": {"n": 40, "ok": 30}}, "daily": {}}
    srv[f"users/{UID}/meta/prefs"] = {"beta": False, "welcomeSeen": True, "seenVersion": "999"}   # без окна приветствия
    return srv


def site_copy():
    d = tempfile.mkdtemp(prefix="kartochki-perf-")
    for f in ["index.html", "sw.js", "icon-180.png", "ts-fsrs.umd.js", "hanzi.json", "xlsx.mini.min.js", "changelog.json", "css", "js", "fonts", "data"]:
        src = os.path.join(ROOT, f)
        (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, os.path.join(d, f))
    open(os.path.join(d, "config.js"), "w").write(CONFIG)
    sign(d)
    return d


async def fb_route(route):
    name = route.request.url.rsplit("/", 1)[1]
    part = name.replace("firebase-", "").replace(".js", "")
    await asyncio.sleep((SLOW4G["latency"] + FB_SIZES.get(part, 0) / SLOW4G["downloadThroughput"] * 1000) / 1000)
    await route.fulfill(body=open(os.path.join(FAKE, name), encoding="utf-8").read(), content_type="application/javascript",
                        headers={"access-control-allow-origin": "*"})


async def new_iphone(browser, sw):
    name, vp, mobile = IPHONE
    ctx = await browser.new_context(viewport=vp, has_touch=True, is_mobile=True, service_workers="allow" if sw else "block")
    await ctx.route("https://www.gstatic.com/firebasejs/**", fb_route)
    await ctx.add_init_script(STUB + f";window.__fsLatency={FS_LATENCY};")
    pg = await ctx.new_page()
    pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append(str(e)))
    pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    cdp = await ctx.new_cdp_session(pg)
    await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", SLOW4G)
    await cdp.send("Emulation.setCPUThrottlingRate", {"rate": CPU})
    pg.cdp = cdp
    return ctx, pg


async def set_offline(ctx, pg, off):
    """Без сети: и для Playwright (navigator.onLine), и для эмуляции сети в CDP (она иначе перекрывает офлайн)."""
    await ctx.set_offline(off)
    await pg.cdp.send("Network.emulateNetworkConditions", {**SLOW4G, "offline": off})


# Время до кадра, в котором нужный элемент нарисован: проверка в каждом кадре (requestAnimationFrame), отметка - сразу после
# отрисовки. Так замер не зависит от того, когда Playwright успеет проверить страницу (пока дорисовывается длинный список,
# его проверки запаздывают). Для перезагрузки страницы - время от команды до появления элемента (по часам теста).
PAINT_JS = """sel=>{ window.__paint=null; const t0=performance.now();
  const f=()=>{ const el=document.querySelector(sel); if(el&&el.getClientRects().length){ requestAnimationFrame(()=>setTimeout(()=>{ window.__paint=performance.now()-t0; },0)); return; }
    requestAnimationFrame(f); }; requestAnimationFrame(f); }"""


async def step(pg, rows, label, action, selector, timeout=30000, wall=False):
    await pg.evaluate("window.__fsLog.length=0") if await pg.evaluate("!!window.__fsLog") else None
    if not wall: await pg.evaluate(PAINT_JS, selector)
    t = time.perf_counter()
    await action()
    await pg.wait_for_selector(selector, timeout=timeout, state="visible")
    ms = (time.perf_counter() - t) * 1000
    if not wall:
        await pg.wait_for_function("window.__paint!=null", timeout=timeout)
        ms = await pg.evaluate("window.__paint")
    log = await pg.evaluate("window.__fsLog||[]")
    srv = [x for x in log if x["src"] == "server"]
    # время ожидания Firestore: длина объединения интервалов серверных запросов
    iv = sorted((x["t0"], x["t1"]) for x in srv); wait = 0; end = -1
    for a, b in iv:
        if b > end: wait += b - max(a, end); end = b
    rows.setdefault(label, []).append({"ms": ms, "req": len(srv), "docs": sum(x.get("docs") or 0 for x in srv), "wait": wait,
                                       "ops": sorted({x["op"] + " " + x["target"][:40] for x in srv})})
    await pg.wait_for_timeout(300)


async def scenario(browser, url, rows):
    ctx, pg = await new_iphone(browser, sw=True)
    await pg.goto(url.replace("index.html", "icon-180.png"))   # своё происхождение - чтобы положить данные в localStorage
    await pg.evaluate(f"localStorage.setItem('__fake_server', {json.dumps(json.dumps(seed()))}); localStorage.setItem('__fake_user', JSON.stringify({{uid:'{UID}',email:'perf@example.com'}}))")
    await step(pg, rows, "1. Первый запуск (пусто: ни кэша, ни service worker)", lambda: pg.goto(url + "#/"), ".setcard", wall=True)
    await pg.wait_for_timeout(2500)   # service worker сохраняет файлы
    await step(pg, rows, "2. Повторный запуск (с кэшем)", lambda: pg.reload(), ".setcard", wall=True)
    await step(pg, rows, "3. Главная → страница набора (60 карточек)", lambda: pg.click(".setcard[data-id='s0']"), ".mode")
    await step(pg, rows, "4. Набор → «Тест» (экран «Начать»)", lambda: pg.click("a.mode[href$='/test']"), "#go")
    await step(pg, rows, "5. «Начать» → первый вопрос", lambda: pg.click("#go"), ".opt")
    async def answer():
        await pg.click(".opt >> nth=0"); await pg.wait_for_selector("#nx"); await next_q(pg)
    await step(pg, rows, "6. Ответ и «Далее» → следующий вопрос", answer, ".opt:not([disabled])", wall=True)
    await step(pg, rows, "7. Тренажёр → «Назад» к набору", lambda: pg.go_back(), ".mode")
    await step(pg, rows, "8. Набор → «Назад» на главную", lambda: pg.go_back(), ".setcard")
    await step(pg, rows, "9. Главная → набор 500 карточек (страница видна)", lambda: pg.click(".setcard[data-id='big']"), ".mode")
    await step(pg, rows, "10. Набор 500 → «Карточки»", lambda: pg.click("a.mode[href$='/cards']"), "#card")
    await step(pg, rows, "11. → главная (логотип)", lambda: pg.click("a.logo"), ".setcard")
    await step(pg, rows, "12. Главная → ежедневный тест", lambda: pg.click("a.dailytile"), "#go")
    await step(pg, rows, "13. → статистика", lambda: pg.evaluate("location.hash='#/stats'"), ".tile")
    # изменение с другого устройства: открытая главная тихо обновляется, без перезагрузки и «Загрузки»
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector(".setcard[data-id='s1']")
    await pg.evaluate("(()=>{ const s=JSON.parse(localStorage.getItem('__fake_server'))['sets/s1']; window.__fakeRemote('sets/s1',{...s,title:'Переименован на телефоне',updatedAt:Date.now()}); })()")
    try:
        await pg.wait_for_selector("text=Переименован на телефоне", timeout=5000); upd = True
    except Exception:
        upd = False
    check(upd, "изменение с другого устройства: главная обновилась сама")
    # без сети: всё открывается из кэша на устройстве
    await set_offline(ctx, pg, True)
    check(await pg.evaluate("!navigator.onLine"), "без сети: браузер считает, что сети нет")
    await step(pg, rows, "14. Без сети: запуск (главная)", lambda: pg.reload(), ".setcard", wall=True)
    await step(pg, rows, "15. Без сети: главная → набор", lambda: pg.click(".setcard[data-id='s2']"), ".mode")
    await step(pg, rows, "16. Без сети: набор → «Тест»", lambda: pg.click("a.mode[href$='/test']"), "#go")
    await set_offline(ctx, pg, False)
    check(not pg.errs, f"нет ошибок JavaScript {pg.errs[:2]}")
    await ctx.close()


async def main():
    rows = {}
    d = site_copy()
    try:
        with server(d) as url:
            async with async_playwright() as p:
                browser = await launch(p)
                for _ in range(int(os.environ.get("RUNS", "3"))):
                    await scenario(browser, url, rows)
                await browser.close()
    finally:
        shutil.rmtree(d, ignore_errors=True)
    print(f"\nFirestore: {FS_LATENCY} мс на запрос; сеть Slow 4G; процессор ×{CPU}; медиана {len(next(iter(rows.values())))} прогонов\n")
    print("| Переход | Время | Запросов к серверу (документов) | Ожидание сервера |\n|---|---|---|---|")
    out = {}
    for k, v in rows.items():
        ms = statistics.median(x["ms"] for x in v); req = statistics.median(x["req"] for x in v)
        docs = statistics.median(x["docs"] for x in v); wait = statistics.median(x["wait"] for x in v)
        out[k] = ms
        print(f"| {k} | {ms:.0f} мс | {req:.0f} ({docs:.0f}) | {wait:.0f} мс |")
    print("\nЗапросы (последний прогон):")
    for k, v in rows.items():
        print(f"  {k}: " + "; ".join(v[-1]["ops"]))
    if "--check" in sys.argv:
        for k, ms in out.items():
            if k.startswith("1."): check(ms <= FIRST_BASE + FIRST_SLOWER, f"{k}: {ms:.0f} мс (прошлая версия {FIRST_BASE}, допустимо +{FIRST_SLOWER})")
            elif k.startswith("2."): check(ms <= RESTART_MAX, f"{k}: {ms:.0f} мс - до {RESTART_MAX}")
            elif not k.startswith("6."): check(ms <= PAGE_MAX, f"{k}: {ms:.0f} мс - до {PAGE_MAX}")
    sys.exit(check.finish("ИТОГ (скорость с Firebase)"))

if __name__ == "__main__":
    asyncio.run(main())
