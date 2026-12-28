"""Офлайн-режим: после первого захода сайт открывается без сети (service worker и предкэш).

Сайт копируется во временную папку с пустым config.js (демо-режим): запросы service worker'а
не перехватываются Playwright, поэтому подменять config.js «на лету» здесь нельзя.

    python tests/test_offline.py
"""
import asyncio, base64, os, re, shutil, sys, tempfile
from playwright.async_api import async_playwright
from helpers import ROOT, STUB, Checks, DEMO_CONFIG, IPHONE, launch, server, sign

check = Checks()
FILES = ["index.html", "sw.js", "icon-180.png", "ts-fsrs.umd.js", "hanzi.json", "xlsx.mini.min.js", "changelog.json", "css", "js", "fonts", "data", "lib"]


def site_copy():
    d = tempfile.mkdtemp(prefix="kartochki-offline-")
    for f in FILES:
        src = os.path.join(ROOT, f)
        (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, os.path.join(d, f))
    open(os.path.join(d, "config.js"), "w").write(DEMO_CONFIG)
    sign(d)
    return d


async def main():
    # все модули есть в предкэше sw.js - иначе без сети не откроется тренажёр, в который ещё не заходили
    sw = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()
    mods = sorted(os.path.relpath(os.path.join(dp, f), ROOT).replace(os.sep, "/")
                  for dp, _, fs in os.walk(os.path.join(ROOT, "js")) for f in fs if f.endswith(".js"))
    missing = [m for m in mods if f'"./{m}"' not in sw]
    check(not missing, f"sw.js: все модули js/ в предкэше {missing}")
    pre = re.findall(r'href="(js/[^"]+)"', open(os.path.join(ROOT, "index.html"), encoding="utf-8").read())
    check(all(os.path.exists(os.path.join(ROOT, x)) for x in pre), f"index.html: modulepreload указывает на существующие файлы")

    # версия Firebase одна и та же в util.js, sw.js и index.html (предзагрузка модулей)
    ver = re.search(r'FB_VERSION = "([^"]+)"', open(os.path.join(ROOT, "js", "util.js"), encoding="utf-8").read()).group(1)
    html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
    check(f"firebasejs/{ver}/" in sw and f"firebasejs/{ver}/" in html, f"версия Firebase {ver} совпадает в util.js, sw.js и index.html")

    d = site_copy()
    try:
        with server(d) as url:
            async with async_playwright() as p:
                browser = await launch(p)
                name, vp, mobile = IPHONE
                ctx = await browser.new_context(viewport=vp, has_touch=mobile, is_mobile=mobile, service_workers="allow")
                pg = await ctx.new_page(); await pg.add_init_script(STUB)
                errs = []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                pg.on("dialog", lambda dlg: asyncio.ensure_future(dlg.accept()))
                # первый заход: регистрируется service worker и сохраняет файлы
                await pg.goto(url + "#/"); await pg.wait_for_timeout(500)
                ok = await pg.evaluate("""Promise.race([navigator.serviceWorker.ready.then(()=>true), new Promise(r=>setTimeout(()=>r(false),15000))])""")
                check(ok, "service worker установлен")
                await pg.wait_for_timeout(1500)
                cached = await pg.evaluate("caches.keys().then(ks=>Promise.all(ks.map(k=>caches.open(k).then(c=>c.keys())))).then(a=>a.flat().map(r=>new URL(r.url).pathname))")
                check(any(x.endswith("/js/trainers/match.js") for x in cached) and any(x.endswith("/css/app.css") for x in cached),
                      f"в кэше модули и стили ({len(cached)} файлов)")
                # набор создаём при сети (данные демо-режима - в localStorage)
                await pg.goto(url + "#/new"); await pg.wait_for_timeout(500)
                await pg.fill("#ti", "Офлайн"); await pg.click("#cols button[data-c='3']")
                await pg.fill("#tx", "水=shuǐ — вода\n火=huǒ — огонь\n山=shān — гора\n口=kǒu — рот")
                await pg.click("#sv"); await pg.wait_for_timeout(600)
                sid = (await pg.evaluate("location.hash")).split("/")[2]
                # Excel один раз при сети - дальше библиотека в кэше
                make = "k=>import('./js/files.js').then(m=>m['loadXLSX'+(k==='biff8'?'Full':'')]()).then(X=>{ const wb=X.utils.book_new(); X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['木','дерево'],['土','земля']]),'Л'); return X.write(wb,{type:'base64',bookType:k}); })"
                book = base64.b64decode(await pg.evaluate(make, "xlsx")); old = base64.b64decode(await pg.evaluate(make, "biff8")); await pg.wait_for_timeout(500)
                # без сети
                await ctx.set_offline(True)
                await pg.reload(); await pg.wait_for_timeout(1200)
                check("Офлайн" in await pg.inner_text("main"), "без сети: главная открывается, набор на месте")
                for h, sel, what in [(f"#/set/{sid}", ".mode", "страница набора"), (f"#/study/{sid}/match", ".mt", "«Подбор» (не открывался при сети)"),
                                     (f"#/study/{sid}/test", "#go", "тест"), ("#/numbers", ".numtile, .modes", "раздел «Числа»")]:
                    await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(900)
                    check(await pg.query_selector(sel) is not None, f"без сети: {what}")
                for fn, data in (("a.xlsx", book), ("a.xls", old)):
                    await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(400); await pg.evaluate("location.hash='#/new'"); await pg.wait_for_timeout(500)
                    await pg.set_input_files("#impf", files=[{"name": fn, "mimeType": "application/octet-stream", "buffer": data}]); await pg.wait_for_timeout(900)
                    check("дерево" in await pg.input_value("#tx"), f"без сети: файл {fn} читается в редакторе")
                check(not errs, f"без сети: нет ошибок JavaScript {errs[:2]}")
                await ctx.set_offline(False)

                # новая версия сайта: файлы отдаются из кэша, новая версия скачивается в фоне -> плашка; включается по кнопке
                # или при следующем открытии, а не посреди занятия
                util_js = os.path.join(d, "js", "util.js")
                served = "fetch('js/util.js').then(r=>r.text())"
                async def publish(mark):
                    open(util_js, "a", encoding="utf-8").write(f"\n// {mark}\n"); sign(d)
                    await pg.evaluate("navigator.serviceWorker.controller.postMessage('check')")
                    await pg.wait_for_selector("#upd", timeout=15000)
                await pg.evaluate(f"location.hash='#/study/{sid}/test'"); await pg.wait_for_selector("#go")
                await publish("версия-2")
                check("версия-2" not in await pg.evaluate(served), "новая версия: до нажатия «Обновить» работают прежние файлы")
                check(await pg.query_selector("#go") is not None, "новая версия: занятие не прерывается (без перезагрузки)")
                await pg.click("#updgo"); await pg.wait_for_load_state("load"); await pg.wait_for_timeout(1200)
                check("версия-2" in await pg.evaluate(served) and not await pg.query_selector("#upd"), "новая версия: «Обновить» включает её")
                await publish("версия-3")
                await pg.reload(); await pg.wait_for_timeout(1200)
                check("версия-3" in await pg.evaluate(served), "новая версия: без нажатия включается при следующем открытии")
                check(not errs, f"обновление: нет ошибок JavaScript {errs[:2]}")

                # сеть доставки (CDN) после публикации ещё отдаёт старую копию модуля: в кэш должен попасть новый, а не смешанный комплект
                num_js = os.path.join(d, "js", "numbers.js")
                num_served = "fetch('js/numbers.js').then(r=>r.text())"
                shutil.copy(num_js, num_js + ".stale")
                open(num_js, "a", encoding="utf-8").write("\n// числа-4\n")
                await publish("версия-4")
                await pg.click("#updgo"); await pg.wait_for_load_state("load"); await pg.wait_for_timeout(1200)
                check("версия-4" in await pg.evaluate(served) and "числа-4" in await pg.evaluate(num_served),
                      "старая копия в CDN: после «Обновить» в кэше новый модуль, версии файлов не смешаны")
                await pg.evaluate("navigator.serviceWorker.controller.postMessage('check')"); await pg.wait_for_timeout(2500)
                check(not await pg.query_selector("#upd"), "старая копия в CDN: плашка «новая версия» не появляется зря")

                # смена APP_VERSION: новый service worker (sw.js?v=…) и кэш kartochki-<версия>, старый кэш удалён
                src = open(util_js, encoding="utf-8").read()
                old_v = re.search(r'APP_VERSION = "([^"]+)"', src).group(1)
                sw_v = "new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get('v')"
                check(await pg.evaluate(sw_v) == old_v, f"service worker зарегистрирован с версией сайта {old_v}")
                open(util_js, "w", encoding="utf-8").write(src.replace(f'APP_VERSION = "{old_v}"', 'APP_VERSION = "99.1"'))
                open(num_js, "a", encoding="utf-8").write("\n// числа-5\n"); sign(d)   # CDN всё ещё отдаёт старую копию (numbers.js.stale)
                await pg.evaluate("navigator.serviceWorker.controller.postMessage('check')")
                await pg.wait_for_selector("#upd", timeout=15000)
                await pg.click("#updgo"); await pg.wait_for_load_state("load")
                for _ in range(40):
                    v = await pg.evaluate(f"navigator.serviceWorker.controller&&{sw_v}")
                    keys = await pg.evaluate("caches.keys()")
                    if v == "99.1" and "kartochki-99.1" in keys and f"kartochki-{old_v}" not in keys: break
                    await pg.wait_for_timeout(500)
                check(v == "99.1", f"APP_VERSION 99.1: работает новый service worker ({v})")
                check("kartochki-99.1" in keys and f"kartochki-{old_v}" not in keys, f"APP_VERSION 99.1: кэш kartochki-99.1, старый удалён {keys}")
                check(not await pg.query_selector("#upd"), "APP_VERSION 99.1: после обновления плашки нет")
                check("числа-5" in await pg.evaluate(num_served), "APP_VERSION 99.1: новый service worker сохранил файлы с сервера, а не старую копию из CDN")
                check(not errs, f"смена версии: нет ошибок JavaScript {errs[:2]}")
                await ctx.close(); await browser.close()
    finally:
        shutil.rmtree(d, ignore_errors=True)
    sys.exit(check.finish("ИТОГ (офлайн)"))

if __name__ == "__main__":
    asyncio.run(main())
