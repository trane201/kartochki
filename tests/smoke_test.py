"""Автотест сайта «Карточки» в демо-режиме (без Firebase).

Запуск из корня репозитория:
    pip install playwright && python -m playwright install chromium
    python tests/smoke_test.py

Тест поднимает локальный сервер, подменяет config.js на пустой (демо-режим),
создаёт набор и проходит основные режимы на ширине компьютера и iPhone.
Завершается с кодом 1, если что-то сломалось.
"""
import asyncio, os, subprocess, sys, time, json
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8799
URL = f"http://127.0.0.1:{PORT}/index.html"
CARDS = """丁=dīng — гвоздь
土=tǔ — земля
工=gōng — работа
上=shàng — подниматься; наверху // 上海 - Шанхай
王=wáng — государь
人=rén — человек
大=dà — большой
中国=zhōngguó — Китай
老师=lǎoshī — учитель"""
# озвучка и звуки - заглушки, чтобы тест не зависел от голосов в системе
# голоса - как в Chromium: при первом вызове список пуст, приходит через 300 мс событием voiceschanged;
# window.__voiceLangs задаёт, какие голоса «установлены в системе»
STUB = """window.__said=[]; window.__voiceLangs=JSON.parse(sessionStorage.getItem('__voiceLangs')||'null')||['zh-CN','en-US','ru-RU'];
let __vs=[]; setTimeout(()=>{ __vs=(window.__voiceLangs).map(l=>({lang:l,name:'Test '+l,localService:true,default:false,voiceURI:l}));
  speechSynthesis.dispatchEvent(new Event('voiceschanged')); },300);
speechSynthesis.getVoices=()=>__vs;
window.SpeechSynthesisUtterance=class{ constructor(t){ this.text=t; this.lang=''; this.voice=null; this.rate=1; this.volume=1; } };
// счётчик созданных AudioContext - для проверки восстановления звука после сворачивания
window.__ctx=0; { const AC0=window.AudioContext; if(AC0) window.AudioContext=window.webkitAudioContext=class extends AC0{ constructor(...a){ super(...a); window.__ctx++; window.__lastCtx=this; } }; }
speechSynthesis.speak=u=>{window.__said.push({text:u.text,lang:u.lang,voice:u.voice&&u.voice.lang}); setTimeout(()=>{ u.onstart&&u.onstart(); u.onend&&u.onend(); },30)}; speechSynthesis.cancel=()=>{};"""

problems = []
def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond: problems.append(msg)

async def finish_quiz(pg, limit=60):
    for _ in range(limit):
        if await pg.query_selector("#nx"):
            await pg.click("#nx"); await pg.wait_for_timeout(60); continue
        if await pg.query_selector(".opt:not([disabled])"):
            await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(60); continue
        if await pg.query_selector("#ans"):
            await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(60); continue
        break

async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, has_touch=mobile, is_mobile=mobile)
    pg = await ctx.new_page(); errs = []
    await ctx.route("**/config.js", lambda r: r.fulfill(content_type="application/javascript", body="window.FIREBASE_CONFIG={};"))
    await pg.add_init_script(STUB)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    dlg = {"dismiss": False}   # True - следующий диалог отклонить («Отмена»)
    pg.on("dialog", lambda d: asyncio.ensure_future(d.dismiss() if dlg["dismiss"] else d.accept()))
    overflow = "document.documentElement.scrollWidth>window.innerWidth+1"

    await pg.goto(URL + "#/new"); await pg.wait_for_timeout(400)
    await pg.fill("#ti", "Тест"); await pg.fill("#fo", "Китайский")
    await pg.click("#cols button[data-c='3']"); await pg.fill("#tx", CARDS); await pg.wait_for_timeout(100)
    check("9 карточек" in await pg.inner_text("#ph"), f"[{name}] разбор списка карточек")
    await pg.click("#sv"); await pg.wait_for_timeout(500)
    sid = (await pg.evaluate("location.hash")).split("/")[2]
    modes = await pg.evaluate("[...document.querySelectorAll('.mode b')].map(x=>x.innerText)")
    check(all(m in modes for m in ["Повторение","Карточки","Тест","Ввод","Аудирование","Тоны","Подбор","Экзамен","Бесконечный"]), f"[{name}] все режимы на странице набора")

    for mode in ["cards", "test", "write", "listen", "tones", "match", "exam", "endless", "review"]:
        await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/{mode}"); await pg.wait_for_timeout(400)
        check(not await pg.evaluate(overflow), f"[{name}] {mode}: ничего не вылезает за край")
        if await pg.query_selector("#go"):
            await pg.click("#go"); await pg.wait_for_timeout(300)
            check(not await pg.evaluate(overflow), f"[{name}] {mode}: вопрос помещается по ширине")
        if mode in ("test", "write", "listen", "tones"):
            if await pg.query_selector(".opt"):
                await pg.click(".opt >> nth=0")
            else:
                await pg.fill("#ans", "x"); await pg.click("#chk")
            await pg.wait_for_timeout(200)
            cls = await pg.evaluate("document.querySelector('#qp').className")
            check(("right" in cls or "wrong" in cls) and await pg.query_selector("#nx") is not None, f"[{name}] {mode}: подсветка ответа и кнопка «Далее»")
            await finish_quiz(pg)
            check(await pg.query_selector("#ag") is not None, f"[{name}] {mode}: экран результата с «Повторить»")
            await pg.click("#ag"); await pg.wait_for_timeout(300)
            check(await pg.query_selector("#qp") is not None, f"[{name}] {mode}: «Повторить» запускает тот же тренажёр")
        if mode == "exam":
            await finish_quiz(pg)
            if await pg.query_selector("#mg"):
                await pg.click("#mg"); await pg.wait_for_timeout(300)
                m = {c["t"]: c["d"] for c in await pg.evaluate(f"JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))['{sid}'].cards")}
                tiles = await pg.evaluate("[...document.querySelectorAll('.mt')].map(b=>b.innerText)")
                defs = {x: i for i, x in enumerate(tiles) if x not in m}
                for i, x in enumerate(tiles):
                    if x in m:
                        await pg.click(f".mt[data-k='{i}']"); await pg.click(f".mt[data-k='{defs[m[x]]}']"); await pg.wait_for_timeout(40)
                await pg.wait_for_timeout(800)
            check("Итог экзамена" in await pg.inner_text("main"), f"[{name}] экзамен доходит до итога")
        if mode == "endless":
            for _ in range(8):
                if await pg.query_selector(".opt"): await pg.click(".opt >> nth=0")
                else: await pg.fill("#ans", "x"); await pg.click("#chk")
                await pg.wait_for_timeout(60); await pg.click("#nx"); await pg.wait_for_timeout(60)
            await pg.click("#stop"); await pg.wait_for_timeout(300)
            check("итог" in (await pg.inner_text("main")).lower(), f"[{name}] бесконечный режим останавливается «Стоп»")

    await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    await pg.goto(URL + f"#/edit/{sid}"); await pg.wait_for_timeout(400)
    check("上海 - Шанхай" in await pg.input_value("#tx"), f"[{name}] заметка сохраняется и возвращается в редактор")

    # редактор предупреждает о несохранённых изменениях
    await pg.fill("#ti", "Тест изменён")
    dlg["dismiss"] = True
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(300)
    dlg["dismiss"] = False
    check(await pg.query_selector("#tx") is not None and "edit" in await pg.evaluate("location.hash"), f"[{name}] редактор не закрывается без подтверждения, если есть изменения")
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(300)   # теперь подтверждаем уход

    prog = f"JSON.parse(localStorage.getItem('kartochki_progress_v1')||'{{}}')['{sid}']||{{}}"
    # звёздочка и «знаю» сохраняются изменениями, сброс прогресса звёздочки не трогает
    await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    if not await pg.query_selector("#ctab .starb.on"):
        await pg.click("#ctab .starb >> nth=0"); await pg.wait_for_timeout(900)
    stars = len((await pg.evaluate(prog)).get("starred", []))
    check(stars >= 1, f"[{name}] звёздочка сохраняется")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    if await pg.query_selector("#rp"):
        await pg.click("#rp"); await pg.wait_for_timeout(500)
        p = await pg.evaluate(prog)
        check(len(p.get("starred", [])) == stars and not p.get("known"), f"[{name}] «Сбросить прогресс» сбрасывает «знаю», но оставляет звёздочки")

    # повторение: можно начинать с определения
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/review"); await pg.wait_for_timeout(400)
    await pg.click("[data-o='revFront'][data-v='d']"); await pg.wait_for_timeout(200)
    await pg.click("#go"); await pg.wait_for_timeout(300)
    front = await pg.inner_text(".face.front")
    check(any(d in front for d in ["гвоздь","земля","работа","подниматься","государь","человек","большой","Китай","учитель"]), f"[{name}] повторение: сначала определение")
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), revFront:'t'}))")

    # ввод произношения не пиньинем (транскрипция): ерунда не засчитывается, правильный ответ - да
    await pg.goto(URL + "#/new"); await pg.wait_for_timeout(400)
    await pg.fill("#ti", "EN"); await pg.click("#cols button[data-c='3']")
    await pg.fill("#tx", "apple\t[ˈæpəl]\tяблоко\ndog\t[dɒɡ]\tсобака"); await pg.click("#sv"); await pg.wait_for_timeout(500)
    sid_en = (await pg.evaluate("location.hash")).split("/")[2]
    await pg.evaluate("localStorage.setItem('kartochki_write_opts2', JSON.stringify({n:'all',dir:'wtp',tonesReq:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid_en}/write"); await pg.wait_for_timeout(400)
    await pg.click("#go"); await pg.wait_for_timeout(300)
    await pg.fill("#ans", "абракадабра"); await pg.click("#chk"); await pg.wait_for_timeout(200)
    check("wrong" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] транскрипция: неверный ответ не засчитывается")
    await pg.click("#nx"); await pg.wait_for_timeout(200)
    ans = "ˈæpəl" if "apple" in await pg.inner_text("#qp") else "dɒɡ"
    await pg.fill("#ans", ans); await pg.click("#chk"); await pg.wait_for_timeout(200)
    check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] транскрипция: верный ответ засчитывается")

    # статистика прибавляется, а не перезаписывается
    await pg.wait_for_timeout(2300)
    st = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('kartochki_stats_v1')||'{\"days\":{}}').days).reduce((a,d)=>a+d.n,0)")
    check(st >= 10, f"[{name}] статистика копит ответы ({st})")
    # карточки: листание по кругу с улётом карточки, смахивание влево - следующая, вправо - предыдущая
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(400)
    pos = lambda: pg.evaluate("document.querySelector('.study-top .muted.small').innerText")
    if mobile:
        swipe = """dx => { const el=document.querySelector('#card'), r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
          const t=(cx)=>new Touch({identifier:1,target:el,clientX:cx,clientY:y});
          el.dispatchEvent(new TouchEvent('touchstart',{touches:[t(x)],changedTouches:[t(x)],bubbles:true}));
          for(let k=1;k<=5;k++) el.dispatchEvent(new TouchEvent('touchmove',{touches:[t(x+dx*k/5)],changedTouches:[t(x+dx*k/5)],bubbles:true}));
          el.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t(x+dx)],bubbles:true})); }"""
        await pg.evaluate(swipe, -150); await pg.wait_for_timeout(600)
        check((await pos()).startswith("2 /"), f"[{name}] карточки: смахивание влево - следующая")
        await pg.evaluate(swipe, 150); await pg.wait_for_timeout(600)
        await pg.evaluate(swipe, 150); await pg.wait_for_timeout(600)
        check((await pos()).startswith("9 /"), f"[{name}] карточки: вправо с первой - последняя (по кругу)")
        await pg.evaluate(swipe, 30); await pg.wait_for_timeout(500)
        check((await pos()).startswith("9 /"), f"[{name}] карточки: короткое смахивание не листает")
    else:
        await pg.click("#pv"); await pg.wait_for_timeout(600)
        check((await pos()).startswith("9 /"), f"[{name}] карточки: ← с первой - последняя (по кругу)")
        await pg.click("#nx"); await pg.wait_for_timeout(600)
        check((await pos()).startswith("1 /"), f"[{name}] карточки: → с последней - первая (по кругу)")
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(600)
        check((await pos()).startswith("2 /"), f"[{name}] карточки: стрелка на клавиатуре листает")
    for _ in range(12):
        if not await pg.query_selector("#yes"): break
        await pg.click("#yes"); await pg.wait_for_timeout(60)
    check("Круг пройден" in await pg.inner_text("main"), f"[{name}] карточки: «Знаю» на всех - итог круга")

    # тест: по умолчанию 6 вариантов ответа, настройка меняет число
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(400)
    await pg.click("[data-o='dir'][data-v='td']"); await pg.wait_for_timeout(150)
    await pg.click("#go"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.querySelectorAll('.opt').length") == 6, f"[{name}] тест: 6 вариантов ответа по умолчанию")
    check(not await pg.evaluate(overflow), f"[{name}] тест: 6 вариантов помещаются по ширине")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(400)
    await pg.click("[data-o='nOpts'][data-v='8']"); await pg.wait_for_timeout(150)
    await pg.click("#go"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.querySelectorAll('.opt').length") == 8, f"[{name}] тест: настройка «8 вариантов»")
    await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(200)
    if mobile:
        b = await pg.evaluate("(()=>{ const r=document.querySelector('#nx').getBoundingClientRect(); return [r.left, r.right, innerWidth]; })()")
        check(b[0] > b[2] * 0.3 and b[1] > b[2] - 40, f"[{name}] «Далее» справа на iPhone ({b})")
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), nOpts:'6'}))")

    # бесконечный: можно выбрать отдельный вид вопросов
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/endless"); await pg.wait_for_timeout(400)
    for t in ["td", "dt", "tp"]:   # снимаем вопросы теста, оставляем только «ввод перевода»
        if await pg.query_selector(f"[data-m='{t}'].on"):
            if t == "td": await pg.click("[data-m='wtd']"); await pg.wait_for_timeout(100)
            await pg.click(f"[data-m='{t}']"); await pg.wait_for_timeout(100)
    sel_ts = await pg.evaluate("[...document.querySelectorAll('[data-m].on')].map(b=>b.dataset.m)")
    check(sel_ts == ["wtd"], f"[{name}] бесконечный: выбран один вид вопросов ({sel_ts})")
    check(not await pg.evaluate(overflow), f"[{name}] бесконечный: настройки помещаются по ширине")
    await pg.click("#go"); await pg.wait_for_timeout(300)
    kinds = []
    for _ in range(3):
        kinds.append(await pg.query_selector("#ans") is not None and "Напишите перевод" in await pg.inner_text("main"))
        await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(100); await pg.click("#nx"); await pg.wait_for_timeout(150)
    check(all(kinds), f"[{name}] бесконечный: идут только выбранные вопросы")

    # главная: «Выбрать все» в режиме выбора нескольких наборов
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(500)
    await pg.click("#selmode"); await pg.wait_for_timeout(300)
    await pg.click("#selall"); await pg.wait_for_timeout(300)
    n_all = await pg.evaluate("document.querySelectorAll('.setcard').length")
    check(n_all >= 2 and await pg.evaluate("document.querySelectorAll('.setcard.sel').length") == n_all, f"[{name}] «Выбрать все» выбирает все наборы")
    check(not await pg.evaluate(overflow), f"[{name}] панель выбора помещается по ширине")
    await pg.click("#selall"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.querySelectorAll('.setcard.sel').length") == 0, f"[{name}] «Снять все» снимает выбор")
    await pg.click("#selmode"); await pg.wait_for_timeout(200)
    # озвучка: голос выбирается строго под язык, даже если список голосов пришёл позже
    await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(500)
    await pg.evaluate("window.__said=[]")
    await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    said = await pg.evaluate("window.__said")
    check(len(said) == 1 and said[0]["voice"] == "zh-CN", f"[{name}] озвучка: китайское слово - китайским голосом ({said})")
    # китайского голоса нет: не читаем чужим голосом, а объясняем, как поставить голос (подробно - один раз за сеанс)
    await pg.evaluate("sessionStorage.setItem('__voiceLangs', JSON.stringify(['ru-RU','en-US']))")
    await pg.reload(); await pg.wait_for_timeout(600); await pg.evaluate("window.__said=[]")
    await pg.click("#ctab .spk >> nth=0"); await pg.wait_for_timeout(300)
    t1 = await pg.inner_text("#toast"); said = await pg.evaluate("window.__said")
    check(not said and "Добавить голоса" in t1 or (not said and "Нет голоса" in t1), f"[{name}] озвучка: нет китайского голоса - понятное сообщение, без чужого голоса ({t1[:60]}…)")
    await pg.click("#toast"); await pg.click("#ctab .spk >> nth=1"); await pg.wait_for_timeout(300)
    t2 = await pg.inner_text("#toast")
    check("Нет голоса" in t2 and "Параметры" not in t2 and "Добавьте" not in t2, f"[{name}] озвучка: подробная подсказка - один раз, дальше коротко ({t2})")
    await pg.evaluate("sessionStorage.removeItem('__voiceLangs'); sessionStorage.removeItem('kartochki_novoice')")

    # клавиатура: фокус на поле ввода ставится в том же нажатии «Начать»/«Далее» (иначе iPhone не откроет клавиатуру)
    await pg.evaluate("localStorage.setItem('kartochki_write_opts2', JSON.stringify({n:'all',dir:'wtd',tonesReq:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/write"); await pg.wait_for_timeout(400)
    f1 = await pg.evaluate("(()=>{ document.querySelector('#go').click(); return document.activeElement&&document.activeElement.id; })()")
    check(f1 == "ans", f"[{name}] ввод: поле в фокусе сразу после «Начать» ({f1})")
    await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(150)
    f2 = await pg.evaluate("(()=>{ document.querySelector('#nx').click(); return document.activeElement&&document.activeElement.id; })()")
    check(f2 == "ans", f"[{name}] ввод: поле в фокусе сразу после «Далее» ({f2})")

    # звуки ответа: после сворачивания приложения создаётся новый AudioContext, закрытый/прерванный заменяется
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(400)
    await pg.reload(); await pg.wait_for_timeout(500)   # новая страница - ещё ни одного AudioContext
    await pg.click("#go"); await pg.wait_for_timeout(300); await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(200)
    c1 = await pg.evaluate("window.__ctx")
    await pg.evaluate("""(()=>{ Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}); document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>false}); document.dispatchEvent(new Event('visibilitychange')); })()""")
    await pg.click("#nx"); await pg.wait_for_timeout(200); await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(200)
    c2 = await pg.evaluate("window.__ctx")
    await pg.evaluate("window.__lastCtx.close()"); await pg.wait_for_timeout(100)
    await pg.click("#nx"); await pg.wait_for_timeout(200); await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(200)
    c3 = await pg.evaluate("window.__ctx"); st = await pg.evaluate("window.__lastCtx.state")
    check(c1 == 1 and c2 == 2 and c3 == 3 and st != "closed", f"[{name}] звуки ответа: новый AudioContext после сворачивания и после закрытия ({c1},{c2},{c3},{st})")
    await pg.evaluate("delete document.hidden")

    if mobile:
        # смахивание: горизонтальный жест отменяется (страница не едет), вертикальный - нет; страница не шире экрана
        await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(500)
        r = await pg.evaluate("""(()=>{ const el=document.querySelector('#card'), b=el.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
          const t=(cx,cy)=>new Touch({identifier:1,target:el,clientX:cx,clientY:cy});
          const ev=(type,cx,cy)=>el.dispatchEvent(new TouchEvent(type,{touches:type==='touchend'?[]:[t(cx,cy)],changedTouches:[t(cx,cy)],bubbles:true,cancelable:true}));
          ev('touchstart',x,y); ev('touchmove',x-12,y); const horiz=!ev('touchmove',x-160,y);
          const wide=document.documentElement.scrollWidth-innerWidth, sx=scrollX; el.style.transform=''; ev('touchend',x-20,y);
          ev('touchstart',x,y); ev('touchmove',x,y+14); const vert=!ev('touchmove',x,y+60); ev('touchend',x,y+60);
          return {horiz,vert,wide,sx}; })()""")
        check(r["horiz"] and not r["vert"] and r["wide"] <= 0 and r["sx"] == 0, f"[{name}] смахивание: страница не едет вбок, вертикальная прокрутка работает ({r})")

    check(not errs, f"[{name}] нет ошибок JavaScript: {errs[:3]}")
    await ctx.close()

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            chrome = os.environ.get("CHROME_PATH")
            browser = await p.chromium.launch(executable_path=chrome) if chrome else await p.chromium.launch()
            await run(browser, "компьютер", {"width": 1200, "height": 850}, False)
            await run(browser, "iPhone", {"width": 390, "height": 844}, True)
            await browser.close()
    finally:
        srv.terminate()
    print("\nИТОГ:", "всё в порядке" if not problems else f"проблем: {len(problems)}")
    sys.exit(1 if problems else 0)

if __name__ == "__main__":
    asyncio.run(main())
