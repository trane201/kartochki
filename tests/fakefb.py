"""Поддельный Firebase для функциональных тестов (без замедления сети, в отличие от test_perf_fb.py).

    with fake_site() as url:
        ctx, pg = await device(browser, url, server={...}, user="a@example.com")

Сервер - словарь «путь документа -> данные» (localStorage __fake_server), пользователь входит сразу (__fake_user).
Устройство - новый контекст браузера: свой кэш, свой localStorage (как другой телефон).
"""
import contextlib, json, os, re, shutil, tempfile
from helpers import IPHONE, ROOT, STUB, server, sign

FAKE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_firebase")
CONFIG = 'window.FIREBASE_CONFIG={apiKey:"AIzaFAKE-test",authDomain:"x",projectId:"kartochki-test",appId:"1"};'
FILES = ["index.html", "sw.js", "icon-180.png", "ts-fsrs.umd.js", "hanzi.json", "xlsx.mini.min.js", "changelog.json", "css", "js", "fonts", "data"]
ADMIN = "trane201@mail.ru"
uid_of = lambda email: "u_" + re.sub(r"\W", "", email)


@contextlib.contextmanager
def fake_site():
    d = tempfile.mkdtemp(prefix="kartochki-fb-")
    try:
        for f in FILES:
            src = os.path.join(ROOT, f)
            (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, os.path.join(d, f))
        open(os.path.join(d, "config.js"), "w").write(CONFIG)
        sign(d)
        with server(d) as url:
            yield url
    finally:
        shutil.rmtree(d, ignore_errors=True)


async def _fb(route):
    name = route.request.url.rsplit("/", 1)[1]
    await route.fulfill(body=open(os.path.join(FAKE, name), encoding="utf-8").read(), content_type="application/javascript",
                        headers={"access-control-allow-origin": "*"})


async def device(browser, url=None, server_data=None, user=None, settings=None, viewport=IPHONE, latency=30):
    """Новое «устройство»: server_data кладётся на «сервер», если его ещё нет; user - почта (вход сразу); settings - kartochki_settings."""
    name, vp, mobile = viewport
    ctx = await browser.new_context(viewport=vp, has_touch=mobile, is_mobile=mobile, service_workers="block")
    await ctx.route("https://www.gstatic.com/firebasejs/**", _fb)
    init = STUB + f";window.__fsLatency={latency};"
    if server_data is not None:
        init += f"if(!localStorage.__fake_server) localStorage.setItem('__fake_server',{json.dumps(json.dumps(server_data, ensure_ascii=False))});"
    if user:
        init += f"if(!localStorage.__fake_user) localStorage.setItem('__fake_user',JSON.stringify({{uid:{json.dumps(uid_of(user))},email:{json.dumps(user)}}}));"
    if settings:
        init += f"if(!sessionStorage.__set){{sessionStorage.__set=1; localStorage.setItem('kartochki_settings',{json.dumps(json.dumps(settings))});}}"
    await ctx.add_init_script(init)
    pg = await ctx.new_page(); pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append("JS: " + str(e)))
    pg.on("console", lambda m: m.type == "error" and pg.errs.append("console: " + m.text))
    pg.on("dialog", lambda d: __import__("asyncio").ensure_future(d.accept()))
    return ctx, pg


async def server_get(pg):
    return json.loads(await pg.evaluate("localStorage.getItem('__fake_server')") or "{}")
