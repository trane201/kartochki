"""Общее для автотестов: локальный сервер, браузер, демо-режим, учёт ошибок.

Тесты запускаются из корня репозитория (см. tests/run_all.py). Браузер - Chromium из Playwright;
другой путь к Chrome можно задать переменной окружения CHROME_PATH.
"""
import asyncio, contextlib, json, os, socket, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from settle import next_q, settle
from smoke_test import STUB, PRINTED   # заглушки озвучки и звука, текст без прописи

DEMO_CONFIG = "window.FIREBASE_CONFIG={};"
DESKTOP = ("компьютер", {"width": 1200, "height": 850}, False)
IPHONE = ("iPhone", {"width": 390, "height": 844}, True)
OVERFLOW = "document.documentElement.scrollWidth>window.innerWidth+1"
SETS_KEY = "kartochki_demo_sets_v1"
PROG_KEY = "kartochki_progress_v1"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


GZIP_SERVER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gzip_server.py")

@contextlib.contextmanager
def server(root=ROOT):
    """Статический сервер на свободном порту (сжимает текст gzip, как GitHub Pages); отдаёт адрес index.html."""
    port = free_port()
    srv = subprocess.Popen([sys.executable, GZIP_SERVER, str(port), root],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        with contextlib.suppress(OSError), socket.create_connection(("127.0.0.1", port), timeout=0.2):
            break
        time.sleep(0.1)
    try:
        yield f"http://127.0.0.1:{port}/index.html"
    finally:
        srv.terminate()


def sign(root):
    """Копия сайта с изменёнными файлами: собрать её files.json, иначе service worker не примет комплект."""
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "build_files.py"), root], check=True, stdout=subprocess.DEVNULL)


async def launch(p):
    chrome = os.environ.get("CHROME_PATH")
    return await (p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch())


class Checks:
    """Проверки с выводом OK/FAIL; итог - в конце теста."""
    def __init__(self): self.problems = []
    def __call__(self, cond, msg):
        print(("OK   " if cond else "FAIL ") + msg, flush=True)
        if not cond: self.problems.append(msg)
        return cond
    def finish(self, title):
        print(f"\n{title}:", "всё в порядке" if not self.problems else f"проблем: {len(self.problems)}")
        for m in self.problems: print("  -", m)
        return 0 if not self.problems else 1


async def demo_page(browser, viewport, mobile, sw=False, onb_seen=True):
    """Страница в демо-режиме: config.js подменён пустым, озвучка - заглушка.
    onb_seen=False - приветствие не отмечается просмотренным заранее (для его проверки).
    Ошибки JavaScript и console.error копятся в page.errs."""
    ctx = await browser.new_context(viewport=viewport, has_touch=mobile, is_mobile=mobile,
                                    service_workers="allow" if sw else "block", accept_downloads=True)
    await ctx.route("**/config.js", lambda r: r.fulfill(content_type="application/javascript", body=DEMO_CONFIG))
    pg = await ctx.new_page()
    await pg.add_init_script(("" if onb_seen else "localStorage.setItem('__onbTest','1');") + STUB)
    pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append("JS: " + str(e)))
    pg.on("console", lambda m: m.type == "error" and pg.errs.append("console: " + m.text))
    pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    return ctx, pg


async def goto(pg, url, h, wait=None):
    """Переход по хэшу; на ту же страницу - через главную (иначе маршрут не перерисуется)."""
    if await pg.evaluate("location.hash") == h:
        await pg.evaluate("location.hash='#/'"); await settle(pg)
    if pg.url.split("#")[0] != url:
        await pg.goto(url + h)
    else:
        await pg.evaluate(f"location.hash={json.dumps(h)}")
    await (pg.wait_for_timeout(wait) if wait else settle(pg))


async def make_set(pg, url, title, lines, cols=3):
    await goto(pg, url, "#/new")
    await pg.fill("#ti", title); await pg.click(f"#cols button[data-c='{cols}']")
    await pg.fill("#tx", lines); await pg.click("#sv"); await settle(pg)
    return (await pg.evaluate("location.hash")).split("/")[2]


def put_set(set_id, cards, title="Набор", **extra):
    """JS: положить набор прямо в хранилище демо-режима (для «кривых» и больших наборов)."""
    s = {"id": set_id, "title": title, "description": "", "folder": "", "lang": "auto", "cards": cards,
         "public": False, "ownerId": "demo", "createdAt": 1, "updatedAt": int(time.time() * 1000), **extra}
    return f"(()=>{{ const a=JSON.parse(localStorage.getItem('{SETS_KEY}')||'{{}}'); a[{json.dumps(set_id)}]={json.dumps(s, ensure_ascii=False)}; localStorage.setItem('{SETS_KEY}',JSON.stringify(a)); }})()"


async def answer_all(pg, limit=80):
    """Отвечает на вопросы любого вида до экрана результата."""
    for _ in range(limit):
        if await pg.query_selector("#nx"):
            await next_q(pg); await pg.wait_for_timeout(40); continue
        if await pg.query_selector("#rshow"):
            await pg.click("#rshow"); await pg.wait_for_timeout(40); await pg.click("[data-rg='2']"); await pg.wait_for_timeout(40); continue
        if await pg.query_selector(".opt:not([disabled])"):
            await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(40); continue
        if await pg.query_selector("#ans"):
            await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(40); continue
        if await pg.query_selector(".nbuild"):
            await pg.click("#af .keypad button >> nth=0"); await pg.click("#chk"); await pg.wait_for_timeout(40); continue
        break


async def answer_q(pg, decide, nxt=True):
    """Отвечает на текущий вопрос: decide(card_id, n_seen) -> True (верно) / False (неверно). Возвращает (card_id, верно ли) или None, если вопроса нет.
    Правильный ответ берётся у вопроса (#qp.__q). Затем нажимает «Далее»."""
    info = await pg.evaluate("(()=>{const e=document.querySelector('#qp');if(!e||!e.__q)return null;const q=e.__q;return {c:q.card.id,kind:q.kind,ans:String(q.ans),opts:(q.options||[]).map(String)}})()")
    if not info: return None
    ok = decide(info["c"])
    if info["kind"] == "recall":
        await pg.click("#rshow"); await pg.click(f"[data-rg='{2 if ok else 0}']")
    elif info["kind"] == "choice":
        k = info["opts"].index(info["ans"]) if ok else next((j for j, o in enumerate(info["opts"]) if o != info["ans"]), None)
        assert k is not None, f"в вопросе один вариант: {info}"
        await pg.click(f".opt[data-k='{k}']")
    else:
        await pg.fill("#ans", info["ans"] if ok else "zzz"); await next_q(pg, "#chk")   # не пальцем: в экзамене следующий вариант нажимается сразу, и сайт счёл бы это двойным нажатием
    await pg.wait_for_timeout(40)
    for _ in range(2 if nxt else 0):   # в экзамене «Далее» подтверждает выбор, в остальных - переход к следующему вопросу
        if not await pg.evaluate("!!document.querySelector('#nx')"): break   # не query_selector: ссылка на элемент держала бы его в памяти
        await next_q(pg); await pg.wait_for_timeout(40)
    return info["c"], ok
