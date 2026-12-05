"""Офлайн-режим: после первого захода сайт открывается без сети (service worker и предкэш).

Сайт копируется во временную папку с пустым config.js (демо-режим): запросы service worker'а
не перехватываются Playwright, поэтому подменять config.js «на лету» здесь нельзя.

    python tests/test_offline.py
"""
import asyncio, os, re, shutil, sys, tempfile
from playwright.async_api import async_playwright
from helpers import ROOT, STUB, Checks, DEMO_CONFIG, IPHONE, launch, server

check = Checks()
FILES = ["index.html", "sw.js", "icon-180.png", "ts-fsrs.umd.js", "hanzi.json", "xlsx.mini.min.js", "css", "js", "fonts"]


def site_copy():
    d = tempfile.mkdtemp(prefix="kartochki-offline-")
    for f in FILES:
        src = os.path.join(ROOT, f)
        (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, os.path.join(d, f))
    open(os.path.join(d, "config.js"), "w").write(DEMO_CONFIG)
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
                # без сети
                await ctx.set_offline(True)
                await pg.reload(); await pg.wait_for_timeout(1200)
                check("Офлайн" in await pg.inner_text("main"), "без сети: главная открывается, набор на месте")
                for h, sel, what in [(f"#/set/{sid}", ".mode", "страница набора"), (f"#/study/{sid}/match", ".mt", "«Подбор» (не открывался при сети)"),
                                     (f"#/study/{sid}/test", "#go", "тест"), ("#/numbers", ".numtile, .modes", "раздел «Числа»")]:
                    await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(900)
                    check(await pg.query_selector(sel) is not None, f"без сети: {what}")
                check(not errs, f"без сети: нет ошибок JavaScript {errs[:2]}")
                await ctx.close(); await browser.close()
    finally:
        shutil.rmtree(d, ignore_errors=True)
    sys.exit(check.finish("ИТОГ (офлайн)"))

if __name__ == "__main__":
    asyncio.run(main())
