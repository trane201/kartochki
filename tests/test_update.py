"""Обновление сайта, пока GitHub Pages выкладывает новую версию: часть файлов новая, часть - ещё старая (sw.js, files.json).

1. check: сайт открыт, все файлы новые, кроме одного, - работает прежняя версия (и без сети), плашки нет; выложили последний - плашка появляется
   сама (повтор проверки) и «Обновить» включает новую версию целиком. То же, если файл не скачивается или нет files.json.
2. first: первый заход во время выкладки - ничего не сохраняется, сайт работает из сети; потом service worker ставится сам, и сайт открывается без сети.
3. from33: обновление с версии 3.3 (её sw.js - tests/fixtures/sw-3.3.js, без сумм): во время выкладки и после того, как смесь уже сохранилась.
4. evicted: система стёрла кэш - он восстанавливается без плашки.
5. repeat: закрытая «×» плашка не возвращается, даже если на сервере уже следующая версия; повторов проверки не больше SW_RETRIES.

    python tests/test_update.py [часть…]
"""
import asyncio, contextlib, os, re, shutil, sys
from playwright.async_api import async_playwright
from helpers import IPHONE, ROOT, STUB, Checks, launch, server, sign
from test_offline import site_copy

check = Checks()
OLD_SW = os.path.join(ROOT, "tests", "fixtures", "sw-3.3.js")
RETRY = 1500                      # вместо двух минут
LATE = "js/kinds.js"              # этот файл приходит последним (так было: новый quiz.js со старым kinds.js)
MARK = "const o={}; for(const u of ['js/main.js','js/quiz.js','js/kinds.js','js/util.js','css/app.css','js/trainers/basic.js']) o[u]=((await (await fetch(u)).text()).match(/версия-[\\d.]+(?!.*версия-)/s)||['нет'])[0]; return [...new Set(Object.values(o))];"
SERVED = "(async()=>{" + MARK + "})()"   # каких версий файлы получает страница: должна быть одна
LOADED = "import('/js/util.js').then(m=>m.APP_VERSION)"   # какой модуль работает на странице: после «Обновить» браузер брал прежний из своей памяти
SW_V = "navigator.serviceWorker.controller&&new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get('v')"


def files(d):
    for top in ("js", "css"):
        for dp, _, fs in os.walk(os.path.join(d, top)):
            for f in fs: yield os.path.relpath(os.path.join(dp, f), d)


def release(d, v, late=()):
    """Выложить версию v: все файлы сайта меняются; late остаются прежними. Возвращает функцию «довыложить остальное»."""
    keep = {f: open(os.path.join(d, f), "rb").read() for f in late}
    for f in files(d):
        p = os.path.join(d, f); s = open(p, encoding="utf-8").read().split("\n/* версия-")[0]
        if f == "js/util.js": s = re.sub(r'APP_VERSION = "[^"]+"', f'APP_VERSION = "{v}"', s); s = re.sub(r"SW_RETRY_MS = [^;]+;", f"SW_RETRY_MS = {RETRY};", s)
        open(p, "w", encoding="utf-8").write(s + f"\n/* версия-{v} */\n")
    sign(d); new = {f: open(os.path.join(d, f), "rb").read() for f in late}
    put = lambda m: [open(os.path.join(d, f), "wb").write(b) for f, b in m.items()]
    put(keep); return lambda: put(new)


async def site(p, d, url):
    b = await launch(p); name, vp, mobile = IPHONE
    ctx = await b.new_context(viewport=vp, has_touch=mobile, is_mobile=mobile, service_workers="allow"); pg = await ctx.new_page(); await pg.add_init_script(STUB); pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append(str(e))); await pg.goto(url + "#/"); return b, ctx, pg


async def until(pg, js, want, sec=15):
    """Дождаться значения; возвращает последнее."""
    for _ in range(int(sec * 5)):
        v = None
        with contextlib.suppress(Exception): v = await pg.evaluate(js)   # страница перезагружается
        if v == want: return v
        await pg.wait_for_timeout(200)
    return v

KEYS = "caches.keys().then(k=>k.filter(x=>x.startsWith('kartochki-')).sort())"
FULL = "caches.keys().then(ks=>Promise.all(ks.map(async k=>[k,!!await (await caches.open(k)).match('./files.json')])))"
ask = "navigator.serviceWorker.controller.postMessage('check')"


async def reload(pg):
    await pg.reload(); await pg.wait_for_selector(".panel"); await pg.wait_for_timeout(300)


async def update(pg):
    await pg.click("#updgo"); await pg.wait_for_load_state("load"); await pg.wait_for_timeout(500)


async def part_check(p):
    for how in ("старый", "нет файла", "нет files.json"):
        d = site_copy(); release(d, "7.1")
        try:
            with server(d) as url:
                b, ctx, pg = await site(p, d, url); check(await until(pg, KEYS, ["kartochki-7.1"]) == ["kartochki-7.1"] and await until(pg, SW_V, "7.1") == "7.1", f"{how}: версия 7.1 установлена")
                rest = release(d, "7.2", [LATE])
                late, away = os.path.join(d, LATE if how != "нет files.json" else "files.json"), os.path.join(d, "away")
                if how != "старый": os.rename(late, away)
                await pg.evaluate(ask); await pg.wait_for_timeout(RETRY + 1200)
                check(await pg.evaluate(SERVED) == ["версия-7.1"] and not await pg.query_selector("#upd") and await pg.evaluate(KEYS) == ["kartochki-7.1"], f"{how}: прежняя версия, плашки нет, новый комплект не сохранён {await pg.evaluate(SERVED)} {await pg.evaluate(KEYS)}")
                await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.1"], f"{how}: после перезагрузки - прежняя версия целиком")
                await ctx.set_offline(True); await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.1"], f"{how}: и без сети"); await ctx.set_offline(False)
                await pg.evaluate(ask); await pg.wait_for_timeout(600)
                if how != "старый": os.rename(away, late)
                rest(); await pg.wait_for_selector("#upd", timeout=15000)
                check(await pg.evaluate(SERVED) == ["версия-7.1"], f"{how}: файл выложен - плашка появилась сама, до нажатия работает прежняя версия")
                await update(pg); check(await until(pg, SW_V, "7.2") == "7.2" and await until(pg, KEYS, ["kartochki-7.2"]) == ["kartochki-7.2"] and await pg.evaluate(SERVED) == ["версия-7.2"] and await pg.evaluate(LOADED) == "7.2", f"{how}: «Обновить» включает 7.2 целиком {await pg.evaluate(SERVED)}")
                await pg.evaluate(ask); await pg.wait_for_timeout(1000); check(not await pg.query_selector("#upd"), f"{how}: плашка больше не появляется")
                await ctx.set_offline(True); await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.2"] and not pg.errs, f"{how}: новая версия работает без сети {pg.errs[:1]}"); await b.close()
        finally: shutil.rmtree(d, ignore_errors=True)


async def part_first(p):
    d = site_copy(); release(d, "7.1"); rest = release(d, "7.2", [LATE])
    try:
        with server(d) as url:
            b, ctx, pg = await site(p, d, url); await pg.wait_for_selector(".panel"); await pg.wait_for_timeout(2500)
            check(not any(full for _, full in await pg.evaluate(FULL)) and not await pg.evaluate(SW_V), f"первый заход: смесь не сохранена {await pg.evaluate(FULL)}")
            rest(); check(await until(pg, SW_V, "7.2") == "7.2", "первый заход: файл выложен - service worker установился сам")
            await ctx.set_offline(True); await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.2"] and not pg.errs, f"первый заход: дальше работает без сети {pg.errs[:1]}"); await b.close()
    finally: shutil.rmtree(d, ignore_errors=True)


async def part_from33(p):
    sw_new = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()
    for how in ("во время выкладки", "смесь уже скачана", "смесь уже работает", "без помех"):
        d = site_copy(); release(d, "3.3"); shutil.copy(OLD_SW, os.path.join(d, "sw.js"))
        try:
            with server(d) as url:
                b, ctx, pg = await site(p, d, url); await until(pg, SW_V, "3.3"); await pg.wait_for_timeout(1500); check(await pg.evaluate(KEYS) == ["kartochki-3.3"], f"{how}: установлена 3.3")
                rest = release(d, "7.2", [] if how == "без помех" else [LATE])
                if how.startswith("смесь"):   # проверку успел сделать прежний service worker
                    await pg.evaluate(ask); await pg.wait_for_selector("#upd", timeout=15000); check(any("next" in k for k in await pg.evaluate(KEYS)), f"{how}: прежний service worker сохранил смесь")
                if how == "смесь уже работает":
                    await reload(pg); check(len(await pg.evaluate(SERVED)) == 2, f"{how}: страница получает файлы двух версий {await pg.evaluate(SERVED)}")
                open(os.path.join(d, "sw.js"), "w", encoding="utf-8").write(sw_new)
                if how == "смесь уже скачана":   # новый sw.js берётся за дело раньше, чем смесь включилась
                    await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); await pg.wait_for_timeout(1500)
                await reload(pg); await pg.wait_for_timeout(1500)
                if how in ("во время выкладки", "смесь уже скачана"): await pg.evaluate(ask); await pg.wait_for_timeout(1200); check(await pg.evaluate(SERVED) == ["версия-3.3"] and not await pg.query_selector("#upd"), f"{how}: пока выложено не всё, работает 3.3 целиком {await pg.evaluate(SERVED)}")
                rest(); await pg.evaluate(ask)
                if how != "смесь уже работает": await pg.wait_for_selector("#upd", timeout=15000); await update(pg)
                else: await pg.wait_for_timeout(RETRY + 2500); await reload(pg); await pg.wait_for_timeout(1500); await reload(pg)
                check(await until(pg, SW_V, "7.2") == "7.2" and await until(pg, KEYS, ["kartochki-7.2"]) == ["kartochki-7.2"] and await pg.evaluate(SERVED) == ["версия-7.2"], f"{how}: обновилось целиком {await pg.evaluate(SERVED)} {await pg.evaluate(KEYS)}")
                await ctx.set_offline(True); await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.2"], f"{how}: работает без сети"); await b.close()
        finally: shutil.rmtree(d, ignore_errors=True)


async def part_evicted(p):
    d = site_copy(); release(d, "7.1")
    try:
        with server(d) as url:
            b, ctx, pg = await site(p, d, url); await until(pg, SW_V, "7.1"); await pg.evaluate("caches.keys().then(k=>Promise.all(k.map(x=>caches.delete(x))))"); await reload(pg)
            await pg.evaluate(ask); await until(pg, "caches.open('kartochki-7.1').then(async c=>!!await c.match('./files.json'))", True); check(not await pg.query_selector("#upd"), "кэш стёрт: восстановлен без плашки")
            await ctx.set_offline(True); await reload(pg); check(await pg.evaluate(SERVED) == ["версия-7.1"] and not pg.errs, f"кэш стёрт: снова работает без сети {pg.errs[:1]}"); await b.close()
    finally: shutil.rmtree(d, ignore_errors=True)


async def part_repeat(p):
    d = site_copy(); release(d, "7.1")
    try:
        with server(d) as url:
            b, ctx, pg = await site(p, d, url); await until(pg, SW_V, "7.1"); release(d, "7.2"); await pg.evaluate(ask); await pg.wait_for_selector("#upd", timeout=15000)
            release(d, "7.3"); await update(pg); check(await pg.evaluate(SERVED) == ["версия-7.2"], "два выпуска подряд: включилась скачанная 7.2"); check(await pg.evaluate(LOADED) == "7.2", "работают модули 7.2"); await pg.wait_for_selector("#upd", timeout=15000)   # 7.3 нашла проверка через 4 с
            check(await pg.evaluate(SW_V) == "7.1", "service worker 7.2 не ставится: на сервере уже 7.3"); await pg.click("#updx"); await pg.wait_for_timeout(RETRY * 2 + 800); check(not await pg.query_selector("#upd"), "плашка после «×» не возвращается")
            await reload(pg); check(await until(pg, SW_V, "7.3") == "7.3" and await pg.evaluate(SERVED) == ["версия-7.3"], "при следующем открытии - 7.3 целиком")
            rest = release(d, "7.4", [LATE]); await pg.evaluate("window.__f=0;navigator.serviceWorker.addEventListener('message',e=>{if(e.data==='check-failed')window.__f++})"); await pg.evaluate(ask)
            await pg.wait_for_timeout(RETRY * 8 + 4000); n = await pg.evaluate("window.__f"); check(3 <= n <= 7, f"выкладка застряла: повторов не больше пяти подряд ({n})")
            rest(); await reload(pg); await pg.wait_for_selector("#upd", timeout=15000); await update(pg); check(await until(pg, SW_V, "7.4") == "7.4" and await pg.evaluate(SERVED) == ["версия-7.4"] and await pg.evaluate(LOADED) == "7.4" and not pg.errs, f"при следующем открытии проверка идёт снова, 7.4 включилась {await pg.evaluate(SW_V)} {await pg.evaluate(SERVED)} {await pg.evaluate(LOADED)} {pg.errs[:1]}"); await b.close()
    finally: shutil.rmtree(d, ignore_errors=True)


PARTS = {"check": part_check, "first": part_first, "from33": part_from33, "evicted": part_evicted, "repeat": part_repeat}


async def main(names):
    async with async_playwright() as p:
        for n in names: await PARTS[n](p)
    sys.exit(check.finish("ИТОГ (обновление)"))

if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:] or list(PARTS)))
