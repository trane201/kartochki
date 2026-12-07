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
STUB = """// приветствие и «Что нового» считаются просмотренными (иначе окно закроет главную); тест приветствия ставит localStorage.__onbTest
try{ if(!localStorage.getItem('__onbTest')&&!localStorage.getItem('kartochki_demo_prefs')) localStorage.setItem('kartochki_demo_prefs',JSON.stringify({welcomeSeen:true,seenVersion:'999'})); }catch(e){}
window.__said=[]; window.__voiceLangs=JSON.parse(sessionStorage.getItem('__voiceLangs')||'null')||['zh-CN','en-US','ru-RU'];
let __vs=[]; setTimeout(()=>{ __vs=(window.__voiceLangs).map(l=>({lang:l,name:'Test '+l,localService:true,default:false,voiceURI:l}));
  speechSynthesis.dispatchEvent(new Event('voiceschanged')); },300);
speechSynthesis.getVoices=()=>__vs;
window.SpeechSynthesisUtterance=class{ constructor(t){ this.text=t; this.lang=''; this.voice=null; this.rate=1; this.volume=1; } };
// счётчик созданных AudioContext - для проверки восстановления звука после сворачивания
window.__ctx=0; { const AC0=window.AudioContext; if(AC0) window.AudioContext=window.webkitAudioContext=class extends AC0{ constructor(...a){ super(...a); window.__ctx++; window.__lastCtx=this; } }; }
speechSynthesis.speak=u=>{window.__said.push({text:u.text,lang:u.lang,voice:u.voice&&u.voice.lang}); setTimeout(()=>{ u.onstart&&u.onstart(); u.onend&&u.onend(); },30)}; speechSynthesis.cancel=()=>{};"""

# ожидаемые записи китайских чисел 0-100 - считаем независимо от кода сайта
_D = "零一二三四五六七八九"
_PY = {"零":"líng","一":"yī","二":"èr","三":"sān","四":"sì","五":"wǔ","六":"liù","七":"qī","八":"bā","九":"jiǔ","十":"shí","百":"bǎi"}
def zh_num(n):
    if n == 100: return "一百"
    if n < 10: return _D[n]
    if n == 10: return "十"
    if n < 20: return "十" + _D[n - 10]
    t, u = divmod(n, 10)
    return _D[t] + "十" + (_D[u] if u else "")
def zh_py(n):
    out = ""
    for ch in zh_num(n):
        s = _PY[ch]
        out += ("'" if out and s[0] in "aoeāáǎàōóǒòēéěè" else "") + s
    return out
ZH2N = {zh_num(n): n for n in range(101)}
PY2N = {zh_py(n): n for n in range(101)}

# текст элемента без рукописного варианта иероглифа (.hw стоит рядом с печатным)
PRINTED = "el => { const c=el.cloneNode(true); c.querySelectorAll('.hw').forEach(x=>x.remove()); return c.innerText.trim(); }"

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
    # service worker выключен: его запросы Playwright не перехватывает, и config.js пришёл бы настоящий
    ctx = await browser.new_context(viewport=viewport, has_touch=mobile, is_mobile=mobile, service_workers="block")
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
                tiles = await pg.evaluate("[...document.querySelectorAll('.mt')].map(b=>{ const c=b.cloneNode(true); c.querySelectorAll('.hw').forEach(x=>x.remove()); return c.innerText.trim(); })")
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
    for t in ["td", "dt", "tp", "pt"]:   # снимаем вопросы теста, оставляем только «ввод перевода»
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
    # китайского голоса нет: кнопки озвучки скрываются, на странице - подсказка, как поставить голос
    await pg.evaluate("sessionStorage.setItem('__voiceLangs', JSON.stringify(['ru-RU','en-US']))")
    await pg.reload(); await pg.wait_for_timeout(700); await pg.evaluate("window.__said=[]")
    nspk = await pg.evaluate("document.querySelectorAll('#ctab .spk').length"); hint = await pg.inner_text("#novoice")
    check(nspk == 0 and "нет голоса" in hint, f"[{name}] озвучка: нет китайского голоса - кнопки скрыты, есть подсказка ({nspk}, {hint[:50]}…)")
    # если озвучка всё же запрошена (кнопка нарисована до прихода голосов) - не читаем чужим голосом, объясняем (подробно - один раз)
    await pg.evaluate("import('./js/tts.js').then(m=>m.speak('人','zh-CN',true))"); await pg.wait_for_timeout(300)
    t1 = await pg.inner_text("#toast"); said = await pg.evaluate("window.__said")
    check(not said and ("Добавить голоса" in t1 or "Нет голоса" in t1), f"[{name}] озвучка: нет китайского голоса - понятное сообщение, без чужого голоса ({t1[:60]}…)")
    await pg.click("#toast"); await pg.evaluate("import('./js/tts.js').then(m=>m.speak('大','zh-CN',true))"); await pg.wait_for_timeout(300)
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

    # ---------- раздел «Числа» ----------
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(500)
    check(await pg.query_selector("a.numtile[href='#/numbers']") is not None, f"[{name}] числа: блок на главной")
    gen = await pg.evaluate("[...Array(101)].map((_,n)=>[kartochkiNumbers.hanzi(n),kartochkiNumbers.pinyin(n)])")
    bad = [(n, gen[n], (zh_num(n), zh_py(n))) for n in range(101) if tuple(gen[n]) != (zh_num(n), zh_py(n))]
    check(not bad, f"[{name}] числа: правильные иероглифы и пиньинь для всех 0-100 {bad[:3]}")
    check(gen[11][0] == "十一" and gen[20][0] == "二十" and gen[21][0] == "二十一" and gen[100][0] == "一百" and gen[12][1] == "shí'èr", f"[{name}] числа: 十一, 二十, 二十一, 一百, shí'èr")
    opts = "localStorage.setItem('kartochki_numbers_opts', JSON.stringify(%s))"
    await pg.evaluate(opts % json.dumps({"lv": ["1","2","3","4","5"], "py": True, "show": ["h"], "dir": "cz", "n": "10", "modes": ["build","read","choice"]}))
    await pg.goto(URL + "#/numbers"); await pg.wait_for_timeout(400)
    check(not await pg.evaluate(overflow), f"[{name}] числа: страница раздела помещается по ширине")
    check("101 число" in await pg.inner_text("main"), f"[{name}] числа: все уровни - 101 число")

    # сборка: правильная и неправильная
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/numbers/build"); await pg.wait_for_timeout(400); await pg.click("#go"); await pg.wait_for_timeout(150)
    if mobile:
        kp = await pg.evaluate("(()=>{ const k=document.querySelector('.keypad'), b=k.querySelector('.btn').getBoundingClientRect(); return [getComputedStyle(k).gridTemplateColumns.split(' ').length, b.height, b.width]; })()")
        check(kp[0] in (4, 5) and kp[1] >= 56 and kp[2] >= 56, f"[{name}] числа: кнопки сборки крупные, {kp[0]} столбцов ({kp})")
    check(not await pg.evaluate(overflow), f"[{name}] числа: сборка помещается по ширине")
    n = int(await pg.inner_text(".numbig"))
    for ch in zh_num(n): await pg.click(f"[data-nk='{ch}']")
    check(await pg.inner_text("#nbh") == zh_num(n), f"[{name}] числа: собранное видно ({n} = {zh_num(n)})")
    await pg.click("#chk"); await pg.wait_for_timeout(200)
    check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] числа: правильная сборка засчитана ({n})")
    await pg.click("#nx"); await pg.wait_for_timeout(200)
    n = int(await pg.inner_text(".numbig"))
    await pg.click("[data-nk='百']"); await pg.click("[data-nk='百']"); await pg.click("#nbs")   # 百百 → стереть последний → 百
    check(await pg.inner_text("#nbh") == "百", f"[{name}] числа: «стереть последний»")
    await pg.click("[data-nk='零']"); await pg.click("#nbc")
    check(await pg.inner_text("#nbh") == "…", f"[{name}] числа: «очистить»")
    await pg.click("[data-nk='百']"); await pg.click("[data-nk='零']"); await pg.click("#chk"); await pg.wait_for_timeout(200)
    fb = await pg.inner_text("#fb")
    check("wrong" in await pg.evaluate("document.querySelector('#qp').className") and "百零" in fb and zh_num(n) in fb and zh_py(n) in fb, f"[{name}] числа: ошибочная сборка показана с правильным вариантом")

    # обратный: иероглифы → цифры, цифровая клавиатура и фокус сразу
    await pg.goto(URL + "#/numbers"); await pg.wait_for_timeout(300)
    f = await pg.evaluate("(()=>{ document.querySelector('a[href=\"#/numbers/read\"]').click(); return 1; })()")
    await pg.wait_for_selector("#go"); await pg.wait_for_timeout(200)
    inp = await pg.evaluate("(()=>{ document.querySelector('#go').click(); const a=document.activeElement; return [a&&a.id, a&&a.inputMode]; })()")
    check(inp == ["ans", "numeric"], f"[{name}] числа: обратный - поле в фокусе, цифровая клавиатура ({inp})")
    for k in range(3):
        zh = await pg.eval_on_selector("#qp .big", PRINTED)
        await pg.fill("#ans", str(ZH2N[zh])); await pg.click("#chk"); await pg.wait_for_timeout(150)
        check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] числа: обратный ввод {zh} = {ZH2N[zh]}")
        f2 = await pg.evaluate("(()=>{ document.querySelector('#nx').click(); return document.activeElement&&document.activeElement.id; })()")
        check(f2 == "ans", f"[{name}] числа: после «Далее» поле снова в фокусе")
    await pg.fill("#ans", "abc"); await pg.click("#chk"); await pg.wait_for_timeout(150)
    check("wrong" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] числа: буквы вместо цифр не засчитываются")

    # пиньинь → цифры
    await pg.evaluate(opts % json.dumps({"lv": ["4"], "py": True, "show": ["p"], "dir": "zc", "n": "10", "modes": ["read"]}))
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/numbers/read"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(150)
    pyq = await pg.inner_text("#qp .numpy")
    await pg.fill("#ans", str(PY2N[pyq])); await pg.click("#chk"); await pg.wait_for_timeout(150)
    check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] числа: пиньинь → цифры ({pyq})")

    # выбор: китайский → число, 4 варианта, правильный засчитывается; «Повторить» - тот же тренажёр
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/numbers/choice"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(150)
    check(await pg.evaluate("document.querySelectorAll('.opt').length") == 4, f"[{name}] числа: выбор из 4 вариантов")
    for k in range(10):
        zh = await pg.eval_on_selector("#qp .big", PRINTED); want = str(ZH2N[zh])
        idx = await pg.evaluate("w => [...document.querySelectorAll('.opt b')].findIndex(b=>b.innerText===w)", want)
        await pg.click(f".opt >> nth={idx}"); await pg.wait_for_timeout(100); await pg.click("#nx"); await pg.wait_for_timeout(100)
    check("100%" in await pg.inner_text("main"), f"[{name}] числа: итог выбора - все верно")
    await pg.click("#ag"); await pg.wait_for_timeout(300)
    check(await pg.query_selector(".opt") is not None and "по-китайски → число" in (await pg.inner_text("main")).lower() or await pg.query_selector("#qp .big") is not None, f"[{name}] числа: «Повторить» запускает тот же тренажёр")

    # карточки 0-10 и бесконечный
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/numbers/cards"); await pg.wait_for_timeout(400)
    check((await pg.inner_text(".study-top")).strip().endswith("1 / 11"), f"[{name}] числа: карточки 0-10")
    await pg.evaluate(opts % json.dumps({"lv": ["1","2"], "py": False, "show": ["h"], "dir": "mix", "n": "10", "modes": ["build","choice"]}))
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/numbers/endless"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(150)
    for k in range(4):
        if await pg.query_selector("[data-nk]"):
            check(await pg.query_selector("[data-nk] small") is None, f"[{name}] числа: пиньинь на кнопках отключается")
            await pg.click("[data-nk='一']"); await pg.click("#chk")
        else: await pg.click(".opt >> nth=0")
        await pg.wait_for_timeout(100); await pg.click("#nx"); await pg.wait_for_timeout(100)
    await pg.click("#stop"); await pg.wait_for_timeout(300)
    check("итог" in (await pg.inner_text("main")).lower(), f"[{name}] числа: бесконечный останавливается «Стоп»")
    check(not await pg.evaluate(overflow), f"[{name}] числа: итог помещается по ширине")

    # ---------- новые названия: иероглиф / пиньинь / перевод ----------
    OLD_WORDS = ["Термин", "термин", "Определение", "определение", "Произношение", "произношение"]
    for h in [f"#/set/{sid}", f"#/edit/{sid}", f"#/study/{sid}/test", f"#/study/{sid}/write", f"#/study/{sid}/endless", f"#/study/{sid}/review"]:
        await pg.goto(URL + "#/"); await pg.goto(URL + h); await pg.wait_for_timeout(400)
        txt = await pg.evaluate("document.body.innerText+' '+[...document.querySelectorAll('[placeholder]')].map(x=>x.placeholder).join(' ')")
        left = [w for w in OLD_WORDS if w in txt]
        check(not left, f"[{name}] новые названия на {h} (остались: {left})")
        if "edit" in h: await pg.goto(URL + "#/"); await pg.wait_for_timeout(200)
    # экспорт CSV - новые заголовки; импорт понимает и старые
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    async with pg.expect_download() as dl:
        await pg.click("#xc")
    head = open(await (await dl.value).path(), encoding="utf-8-sig").readline().strip()
    check(head == "Иероглиф,Пиньинь,Перевод,Заметка", f"[{name}] экспорт CSV: новые заголовки ({head})")
    await pg.goto(URL + "#/new"); await pg.wait_for_timeout(400)
    for hdr in ["Термин,Произношение,Определение", "Иероглиф,Пиньинь,Перевод"]:
        await pg.set_input_files("#impf", files=[{"name": "t.csv", "mimeType": "text/csv", "buffer": (hdr + "\n水,shuǐ,вода\n火,huǒ,огонь\n").encode("utf-8")}])
        await pg.wait_for_timeout(700)
        ph = await pg.inner_text("#ph")
        check("2 карточки" in ph and "Термин" not in await pg.input_value("#tx") and "Иероглиф" not in await pg.input_value("#tx"), f"[{name}] импорт: заголовок «{hdr.split(',')[0]}» распознан ({ph})")
    await pg.fill("#tx", ""); await pg.fill("#ti", "")   # без несохранённых изменений
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(300)

    # ---------- тип вопроса «пиньинь → иероглиф» ----------
    py2t = {}
    for line in CARDS.splitlines():
        t, rest = line.split("=", 1); py2t[rest.split(" — ")[0]] = t
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({dir:'pt',n:'all'}))")
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), sayAsk:true, autoSpeak:true, showPron:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(400)
    check(await pg.query_selector("[data-o='dir'][data-v='pt']") is not None, f"[{name}] тест: направление «Пиньинь → иероглиф» в настройках")
    await pg.evaluate("window.__said=[]")
    await pg.click("#go"); await pg.wait_for_timeout(400)
    q = await pg.inner_text("#qp .pybig")
    said_before = await pg.evaluate("window.__said.length")
    pron_in_opts = await pg.evaluate("document.querySelectorAll('.opt .pron, .opt .t1, .opt .t2, .opt .t3, .opt .t4').length")
    check("Пиньинь" in await pg.inner_text("#qp") and said_before == 0 and pron_in_opts == 0 and not await pg.query_selector("#qp .spk"),
          f"[{name}] пиньинь → иероглиф: показан пиньинь, без пиньиня в вариантах и без озвучки до ответа ({q}, озвучено {said_before})")
    idx = await pg.evaluate("w => [...document.querySelectorAll('.opt')].findIndex(b=>{ const c=b.cloneNode(true); c.querySelectorAll('.hw,.k').forEach(x=>x.remove()); return c.innerText.trim()===w; })", py2t[q])
    await pg.click(f".opt >> nth={idx}"); await pg.wait_for_timeout(200)
    check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] пиньинь → иероглиф: правильный ответ ({q} = {py2t[q]})")
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({dir:'mix',n:'all'}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(200)
    seen = set()
    for rnd in range(3):   # вид вопроса выбирается случайно - до трёх кругов по 9 вопросов
        for k in range(9):
            seen.add((await pg.inner_text("#qp")).split("\n")[0].strip())
            await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(50); await pg.click("#nx"); await pg.wait_for_timeout(50)
        if "Пиньинь" in seen: break
        await pg.click("#ag"); await pg.wait_for_timeout(200)
    check("Пиньинь" in seen, f"[{name}] тест «Вперемешку» включает пиньинь → иероглиф ({seen})")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/exam"); await pg.wait_for_timeout(300)
    check("пиньинь → иероглиф" in await pg.inner_text("main"), f"[{name}] экзамен включает пиньинь → иероглиф")

    # ---------- бесконечный: настройки тренажёров, сохраняются ----------
    await pg.evaluate("localStorage.setItem('kartochki_endless_opts', JSON.stringify({ts:['wtp'],tonesReq:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/endless"); await pg.wait_for_timeout(400)
    body = await pg.inner_text("main")
    check(await pg.query_selector("[data-o='tonesReq']") is not None and "Озвучка в вопросе" in body and "Пиньинь под иероглифом" in body and "Звуки ответа" in body,
          f"[{name}] бесконечный: настройки «Ввода» (тоны) и общие")
    await pg.click("[data-o='tonesReq'][data-v='false']"); await pg.wait_for_timeout(100)
    await pg.click("[data-m='tone']"); await pg.wait_for_timeout(100)
    check(await pg.query_selector("[data-o='toneSound']") is not None, f"[{name}] бесконечный: при «Тонах» - подсказка звуком")
    await pg.click("[data-m='tone']"); await pg.wait_for_timeout(100)
    saved = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_endless_opts'))")
    check(saved.get("tonesReq") is False and saved.get("ts") == ["wtp"], f"[{name}] бесконечный: настройки сохраняются ({saved})")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/endless"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("[data-o='tonesReq'][data-v='false'].on") is not None, f"[{name}] бесконечный: настройки на месте после перезапуска")
    t2py = {v: k for k, v in py2t.items()}
    await pg.click("#go"); await pg.wait_for_timeout(300)
    term = (await pg.eval_on_selector("#qp .big", PRINTED)) if await pg.query_selector("#qp .big") else (await pg.inner_text("#qp")).split("\n")[1]
    import unicodedata
    plain = "".join(ch for ch in unicodedata.normalize("NFD", t2py.get(term.strip(), "")) if unicodedata.category(ch) != "Mn")
    await pg.fill("#ans", plain); await pg.click("#chk"); await pg.wait_for_timeout(150)
    check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] бесконечный: «тоны не проверять» действует ({term} = {plain})")

    # ---------- шестерёнка во время занятия ----------
    await pg.click("#nx"); await pg.wait_for_timeout(150)
    await pg.click("#gear"); await pg.wait_for_timeout(200)
    check(await pg.query_selector("#sheet [data-m='wtd']") is not None, f"[{name}] бесконечный: шестерёнка открывает настройки")
    check(not await pg.evaluate(overflow), f"[{name}] панель настроек помещается по ширине")
    await pg.click("#sheet [data-m='wtd']"); await pg.click("#sheet [data-m='wtp']"); await pg.wait_for_timeout(100)
    await pg.click("#shok"); await pg.wait_for_timeout(150)
    await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(100); await pg.click("#nx"); await pg.wait_for_timeout(150)
    check("Напишите перевод" in await pg.inner_text("main") and "№ 3" in await pg.inner_text(".study-top"), f"[{name}] бесконечный: смена видов вопросов со следующего вопроса, счёт сохраняется")
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({dir:'td',n:'all'}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(200)
    await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(100)
    await pg.click("#gear"); await pg.wait_for_timeout(150)
    await pg.click("#sheet [data-o='dir'][data-v='dt']"); await pg.wait_for_timeout(100); await pg.click("#shok"); await pg.wait_for_timeout(100)
    await pg.click("#nx"); await pg.wait_for_timeout(150)
    check("Перевод" in (await pg.inner_text("#qp")).split("\n")[0] and (await pg.inner_text(".study-top")).strip().endswith("2 / 9"), f"[{name}] тест: шестерёнка меняет направление со следующего вопроса, счёт идёт дальше")
    for mode in ["write", "listen", "tones", "cards", "review"]:
        await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/{mode}"); await pg.wait_for_timeout(300)
        if await pg.query_selector("#go"): await pg.click("#go"); await pg.wait_for_timeout(250)
        ok = await pg.query_selector(".study-top #gear") is not None
        if ok:
            await pg.click("#gear"); await pg.wait_for_timeout(150)
            ok = await pg.query_selector("#sheet [data-o]") is not None
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(100)
            ok = ok and await pg.query_selector("#sheet") is None
        check(ok, f"[{name}] {mode}: шестерёнка с настройками во время занятия")

    # ---------- «назад» возвращает главную с тем же выбором ----------
    for how in ["link", "browser"]:
        await pg.goto(URL + "#/stats"); await pg.goto(URL + "#/"); await pg.wait_for_timeout(500)   # новая запись истории - главная в обычном виде
        await pg.click("#selmode"); await pg.wait_for_timeout(300)
        ids = await pg.evaluate("[...document.querySelectorAll('.setcard')].map(a=>a.dataset.id).slice(0,2)")
        for i in ids:
            await pg.click(f".setcard[data-id='{i}']"); await pg.wait_for_timeout(250)
        await pg.select_option("#gm", "test"); await pg.check("#gs"); await pg.wait_for_timeout(100)
        await pg.click("#gogo"); await pg.wait_for_timeout(500)
        if how == "link": await pg.click("main a:has-text('←')")
        else: await pg.go_back()
        await pg.wait_for_timeout(600)
        st = await pg.evaluate("({hash:location.hash, sel:[...document.querySelectorAll('.setcard.sel')].map(a=>a.dataset.id), bar:!!document.querySelector('.selbar'), gm:document.querySelector('#gm')&&document.querySelector('#gm').value, gs:document.querySelector('#gs')&&document.querySelector('#gs').checked})")
        check(st["hash"] in ("#/", "") and st["bar"] and sorted(st["sel"]) == sorted(ids) and st["gm"] == "test" and st["gs"] is True,
              f"[{name}] «назад» ({'ссылка ←' if how=='link' else 'кнопка браузера'}): выбор наборов, режим и «только ★» на месте ({st})")
        check(not await pg.evaluate(overflow), f"[{name}] главная после «назад» помещается по ширине")
    await pg.click("#selmode"); await pg.wait_for_timeout(200)
    await pg.click("a.logo"); await pg.wait_for_timeout(400)
    check(await pg.query_selector(".selbar") is None, f"[{name}] переход по логотипу - главная в обычном виде")

    # прокрутка набора восстанавливается после «назад»
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    await pg.evaluate("window.scrollTo(0, 400)"); await pg.wait_for_timeout(300)
    y0 = await pg.evaluate("scrollY")
    await pg.evaluate("document.querySelector(\"a.mode[href$='/cards']\").click()"); await pg.wait_for_timeout(400)   # без автопрокрутки Playwright к ссылке
    await pg.go_back(); await pg.wait_for_timeout(700)
    y1 = await pg.evaluate("scrollY")
    check(y0 > 100 and abs(y1 - y0) < 30, f"[{name}] «назад» возвращает прокрутку страницы набора ({y0} → {y1})")

    # ---------- рукописный вариант иероглифов ----------
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), hand:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    hw = await pg.evaluate("""(()=>{ const h=document.querySelector('#ctab .hw'); return {n:document.querySelectorAll('#ctab .hw').length,
      same:h&&h.textContent===h.previousElementSibling.textContent, ff:h&&getComputedStyle(h).fontFamily,
      color:h&&getComputedStyle(h).color!==getComputedStyle(h.previousElementSibling).color,
      css:(document.getElementById('handcss')||{}).href||''}; })()""")
    check(hw["n"] == 9 and hw["same"] and hw["ff"].startswith('"AR PL KaitiM GB Web"') and "KaiTi" in hw["ff"] and hw["color"] and hw["css"].endswith("fonts/kaiti/kaiti.css"),
          f"[{name}] рукописный: в списке карточек рядом с печатным, шрифт кайшу AR PL KaitiM GB, другим цветом ({hw})")
    # шрифт кайшу действительно загружается из fonts/kaiti/ - только нужные части - и рисует иначе, чем печатный
    kf = await pg.evaluate("""(async()=>{ await document.fonts.ready; await document.fonts.load('40px "AR PL KaitiM GB Web"','你好老师');
      const parts=performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/fonts\\/kaiti\\/kaiti-\\d+\\.woff2/.test(n));
      const c=document.createElement('canvas'); c.width=240; c.height=60; const x=c.getContext('2d');
      const draw=f=>{ x.clearRect(0,0,240,60); x.font='40px '+f; x.fillText('你好老师',0,45); return x.getImageData(0,0,240,60).data.join(','); };
      return {ok:document.fonts.check('40px "AR PL KaitiM GB Web"','你好老师'), parts:parts.length, differs:draw('"AR PL KaitiM GB Web"')!==draw('sans-serif')}; })()""")
    check(kf["ok"] and kf["differs"] and 1 <= kf["parts"] <= 20, f"[{name}] рукописный: шрифт кайшу загружен, отличается от печатного, скачано частей: {kf['parts']} из 46 ({kf})")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(400)
    check(await pg.evaluate("document.querySelectorAll('.face .hw').length") >= 1, f"[{name}] рукописный: на карточке")
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({dir:'dt',n:'all'}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(200)
    check(await pg.evaluate("[...document.querySelectorAll('.opt')].every(o=>o.querySelector('.hw'))"), f"[{name}] рукописный: в вариантах ответа с иероглифами")
    check(not await pg.evaluate(overflow), f"[{name}] рукописный: варианты помещаются по ширине")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/match"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.querySelectorAll('.mt .hw').length") >= 1 and not await pg.evaluate(overflow), f"[{name}] рукописный: в «Подборе», ничего не вылезает")
    # выключение: в шестерёнке «Карточек» и флажком на странице набора
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(300)
    await pg.click("#gear"); await pg.wait_for_timeout(150); await pg.click("#sheet [data-o='hwMode'][data-v='print']"); await pg.wait_for_timeout(150); await pg.click("#shok")
    check(await pg.evaluate("document.querySelectorAll('.hw').length") == 0, f"[{name}] рукописный: выключается в настройках (карточки)")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("[data-o='hwMode'][data-v='print'].on") is not None, f"[{name}] рукописный: настройка общая для всех тренажёров")
    await pg.click("#go"); await pg.wait_for_timeout(200)
    check(await pg.evaluate("document.querySelectorAll('.hw').length") == 0, f"[{name}] рукописный: выключен и в тесте")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/set/{sid}"); await pg.wait_for_timeout(400)
    check(not await pg.is_checked("#hwc") and await pg.evaluate("document.querySelectorAll('.hw').length") == 0, f"[{name}] рукописный: на странице набора тоже выключен")
    await pg.check("#hwc"); await pg.wait_for_timeout(200)
    check(await pg.evaluate("document.querySelectorAll('#ctab .hw').length") == 9, f"[{name}] рукописный: флажок на странице набора включает обратно")

    # ---------- статистика поверх занятия ----------
    await pg.evaluate("localStorage.setItem('kartochki_write_opts2', JSON.stringify({n:'all',dir:'wtd',tonesReq:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/write"); await pg.wait_for_timeout(300)
    await pg.click("#go"); await pg.wait_for_timeout(200)
    await pg.fill("#ans", "x"); await pg.click("#chk"); await pg.wait_for_timeout(100); await pg.click("#nx"); await pg.wait_for_timeout(150)
    await pg.fill("#ans", "недописанный ответ")
    before = await pg.evaluate("({h:location.hash, top:document.querySelector('.study-top').innerText, q:document.querySelector('#qp').innerText})")
    await pg.click("#hstats"); await pg.wait_for_timeout(500)
    st_open = await pg.evaluate("({sheet:!!document.querySelector('#sheet'), stats:!!document.querySelector('#sheet .tiles'), h:location.hash})")
    check(st_open["sheet"] and st_open["stats"] and st_open["h"] == before["h"], f"[{name}] статистика открывается поверх занятия, адрес не меняется ({st_open})")
    check(not await pg.evaluate(overflow), f"[{name}] панель статистики помещается по ширине")
    await pg.keyboard.press("Enter"); await pg.wait_for_timeout(100)   # горячая клавиша под панелью не срабатывает
    await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
    after = await pg.evaluate("({h:location.hash, top:document.querySelector('.study-top').innerText, q:document.querySelector('#qp').innerText, v:document.querySelector('#ans').value, sheet:!!document.querySelector('#sheet'), cls:document.querySelector('#qp').className})")
    check(not after["sheet"] and after["h"] == before["h"] and after["top"] == before["top"] and after["q"] == before["q"] and after["v"] == "недописанный ответ" and "right" not in after["cls"] and "wrong" not in after["cls"],
          f"[{name}] после закрытия (Esc) занятие продолжается: тот же вопрос, счёт и введённый текст")
    await pg.click("#hstats"); await pg.wait_for_timeout(400)
    await pg.click("#sheet .sheet-bg", position={"x": 10, "y": 10}); await pg.wait_for_timeout(200)
    check(not await pg.query_selector("#sheet") and await pg.input_value("#ans") == "недописанный ответ", f"[{name}] статистика закрывается нажатием на фон")
    await pg.click("#hstats"); await pg.wait_for_timeout(400); await pg.click("#shok"); await pg.wait_for_timeout(200)
    check(not await pg.query_selector("#sheet"), f"[{name}] статистика закрывается крестиком")
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(300); await pg.click("#hstats"); await pg.wait_for_timeout(400)
    check((await pg.evaluate("location.hash")) == "#/stats" and not await pg.query_selector("#sheet"), f"[{name}] вне занятия статистика - отдельная страница")

    # ---------- ежедневный тест (обычный режим) ----------
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(400)
    check(await pg.query_selector("a.dailytile[href='#/daily']") is not None, f"[{name}] ежедневный тест: кнопка на главной")
    await pg.click("a.dailytile"); await pg.wait_for_timeout(600)
    intro = await pg.inner_text("main")
    import re as _re
    mN = _re.search(r"Сегодня (\d+) вопрос", intro); N = int(mN.group(1)) if mN else 0
    check(30 <= N <= 50 and "базовых" in intro, f"[{name}] ежедневный тест: число вопросов 30-50 и объяснение ({N})")
    await pg.click("#go"); await pg.wait_for_timeout(300)
    cnt = await pg.inner_text("#qcnt")
    check(cnt.startswith("1/") and cnt.endswith(f"/{N}"), f"[{name}] ежедневный тест: счётчик ({cnt})")
    check(not await pg.query_selector("#ans"), f"[{name}] ежедневный тест: без ввода с клавиатуры")
    seq, wrong_at, wrong_card, returned, ret_cnt, prev_card = [], None, None, None, "", None
    same_in_row = False
    for k in range(250):   # с возвратами ошибок вопросов больше N
        if not await pg.query_selector("#qp"): break
        await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(20)
        card = await pg.eval_on_selector(".reveal-card .rv-t", PRINTED)
        ok = "right" in await pg.evaluate("document.querySelector('#qp').className")
        if card == prev_card: same_in_row = True
        prev_card = card; seq.append((card, ok))
        if wrong_at is None and not ok: wrong_at, wrong_card = len(seq) - 1, card
        elif wrong_at is not None and returned is None and card == wrong_card:
            returned = len(seq) - 1 - wrong_at; ret_cnt = await pg.inner_text("#qcnt")
        await pg.click("#nx"); await pg.wait_for_timeout(20)
    check(wrong_at is not None and returned is not None and 3 <= returned <= 6, f"[{name}] ежедневный тест: ошибка возвращается через 3-5 вопросов ({wrong_card}: через {returned})")
    check("повтор" in ret_cnt, f"[{name}] ежедневный тест: повторы видны в счётчике отдельно ({ret_cnt})")
    check(not same_in_row, f"[{name}] ежедневный тест: одна карточка не встречается дважды подряд")
    res = await pg.inner_text("main")
    check("%" in res and "Правильно с первого раза" in res and f"из {N}" in res, f"[{name}] ежедневный тест: итог с точностью по первому ответу")
    daily = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('kartochki_stats_v1')).daily||{}).flatMap(x=>x.runs)")
    check(len(daily) >= 1 and daily[-1]["n"] == N and daily[-1]["mode"] == "normal", f"[{name}] ежедневный тест: результат дня сохранён ({daily[-1] if daily else None})")
    prog = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('kartochki_progress_v1')||'{}')).some(p=>p.missAt&&Object.keys(p.missAt).length)")
    check(prog, f"[{name}] ежедневный тест: дата ошибки сохраняется в прогрессе (missAt)")
    if await pg.query_selector("#rw"):
        await pg.click("#rw"); await pg.wait_for_timeout(200)
        check(await pg.query_selector(".opt") is not None, f"[{name}] ежедневный тест: «Повторить ошибки»")
    await pg.goto(URL + "#/stats"); await pg.goto(URL + "#/"); await pg.wait_for_timeout(400)
    tile = await pg.inner_text("a.dailytile")
    check("пройден сегодня" in tile and "1 день" in tile, f"[{name}] ежедневный тест: на главной - пройден сегодня и серия ({tile})")
    check(not await pg.evaluate(overflow), f"[{name}] главная с ежедневным тестом помещается по ширине")

    # ---------- научное повторение (FSRS): данные и переключатель ----------
    TODAY = "Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/864e5)"
    progof = lambda sid_: pg.evaluate(f"(JSON.parse(localStorage.getItem('kartochki_progress_v1')||'{{}}')['{sid_}'])||{{}}")
    async def setbeta(on):   # настройки и профиль (в демо - localStorage) читаются при загрузке страницы - после записи перезагружаем
        await pg.evaluate(f"localStorage.setItem('kartochki_settings', JSON.stringify({{...JSON.parse(localStorage.getItem('kartochki_settings')||'{{}}'), beta:{'true' if on else 'false'}}})); localStorage.setItem('kartochki_demo_prefs', JSON.stringify({{...JSON.parse(localStorage.getItem('kartochki_demo_prefs')||'{{}}'), beta:{'true' if on else 'false'}}}))")
        await pg.reload(); await pg.wait_for_timeout(500)
    async def mkset(title, lines):
        await pg.goto(URL + "#/new"); await pg.wait_for_timeout(400)
        await pg.fill("#ti", title); await pg.click("#cols button[data-c='3']"); await pg.fill("#tx", lines); await pg.click("#sv"); await pg.wait_for_timeout(500)
        return (await pg.evaluate("location.hash")).split("/")[2]
    await setbeta(False)
    fs_lines = "水=shuǐ — вода\n火=huǒ — огонь\n山=shān — гора\n口=kǒu — рот\n日=rì — солнце\n月=yuè — луна"
    sid_f = await mkset("FSRS", fs_lines)
    # бета выключена: ответы в тесте пишут fsrs{}, а srs{} - нет (как раньше)
    await pg.evaluate("localStorage.setItem('kartochki_test_opts', JSON.stringify({dir:'td',n:'all'}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid_f}/test"); await pg.wait_for_timeout(300); await pg.click("#go"); await pg.wait_for_timeout(200)
    for k in range(3):
        await pg.click(".opt >> nth=0"); await pg.wait_for_timeout(50); await pg.click("#nx"); await pg.wait_for_timeout(50)
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(900)
    pf = await progof(sid_f)
    check(len(pf.get("fsrs", {})) == 3 and not pf.get("srs"), f"[{name}] FSRS: ответы в тесте пишут fsrs{{}}, srs{{}} не трогают при выключенной бете ({len(pf.get('fsrs', {}))}, srs={pf.get('srs')})")
    one = next(iter(pf["fsrs"].values()))
    check(all(k in one for k in ["due", "stab", "diff", "reps", "lapses", "state", "last"]), f"[{name}] FSRS: компактное состояние карточки ({sorted(one)})")
    # «Повторение» обновляет оба расписания
    await pg.goto(URL + f"#/study/{sid_f}/review"); await pg.wait_for_timeout(300)
    await pg.click("#go"); await pg.wait_for_timeout(200); await pg.click("#sh"); await pg.wait_for_timeout(150); await pg.click("[data-g='2']"); await pg.wait_for_timeout(150)
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(900)
    pf2 = await progof(sid_f)
    both = [k for k in pf2.get("srs", {}) if k in pf2.get("fsrs", {})]
    check(len(pf2.get("srs", {})) == 1 and len(both) == 1, f"[{name}] FSRS: «Повторение» обновляет и srs{{}}, и fsrs{{}}")
    # включение и выключение беты прогресс не теряет
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(500)
    await pg.click(".betatog .sw"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')).beta===true"), f"[{name}] бета: переключатель «Научный режим» на главной")
    await pg.click(".betatog .sw"); await pg.wait_for_timeout(300)
    pf3 = await progof(sid_f)
    check(pf3.get("srs") == pf2.get("srs") and pf3.get("fsrs") == pf2.get("fsrs") and pf3.get("known") == pf2.get("known"), f"[{name}] бета: включение и выключение не меняют прогресс")
    # бета: Again - срок на сегодня, Good - на будущее (карточки с историей SM-2)
    cards_f = await pg.evaluate(f"JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))['{sid_f}'].cards.map(c=>c.id)")
    sid_g = await mkset("FSRS-2", "木=mù — дерево\n田=tián — поле")
    ids_g = await pg.evaluate(f"JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))['{sid_g}'].cards.map(c=>c.id)")
    await pg.evaluate(f"""(()=>{{ const t={TODAY}, a=JSON.parse(localStorage.getItem('kartochki_progress_v1')||'{{}}');
      a['{sid_g}']={{known:{json.dumps(ids_g)},srs:Object.fromEntries({json.dumps(ids_g)}.map(id=>[id,{{reps:3,int:6,ease:2.5,lapses:0,due:t}}]))}};
      localStorage.setItem('kartochki_progress_v1',JSON.stringify(a)); }})()""")
    await setbeta(True)
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid_g}/review"); await pg.wait_for_timeout(400)
    check("бета" in await pg.inner_text("h1") and "К повторению сегодня: 2" in await pg.inner_text("main"), f"[{name}] бета: «Повторение» отбирает по FSRS (история SM-2 перенесена)")
    await pg.click("#go"); await pg.wait_for_timeout(200)
    await pg.click("#sh"); await pg.wait_for_timeout(150); await pg.click("[data-g='0']"); await pg.wait_for_timeout(150)   # Again
    await pg.click("#sh"); await pg.wait_for_timeout(150); await pg.click("[data-g='2']"); await pg.wait_for_timeout(150)   # Good
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(900)
    fg = (await progof(sid_g)).get("fsrs", {})
    days = await pg.evaluate(f"(()=>{{ const t={TODAY}, tz=new Date().getTimezoneOffset()*6e4; return Object.values({json.dumps(fg)}).map(x=>Math.floor((x.due-tz)/864e5)-t); }})()")
    check(len(fg) == 2 and 0 in days and any(d > 0 for d in days), f"[{name}] бета: Again - срок на сегодня, Good - на будущее (дни: {days})")
    # бета: ежедневный тест - разбивка, новых не больше 10, «вспомни сам» с 4 кнопками
    many = "\n".join(f"字{i}=zì{i % 4 + 1} — слово {i}" for i in range(25))
    await mkset("Новые 25", many)
    sid_r = await mkset("Знакомые", "人=rén — человек\n大=dà — большой\n小=xiǎo — маленький\n中=zhōng — середина\n天=tiān — небо\n手=shǒu — рука")
    ids_r = await pg.evaluate(f"JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))['{sid_r}'].cards.map(c=>c.id)")
    await pg.evaluate(f"""(()=>{{ const t={TODAY}, a=JSON.parse(localStorage.getItem('kartochki_progress_v1')||'{{}}');
      a['{sid_r}']={{known:{json.dumps(ids_r)},srs:Object.fromEntries({json.dumps(ids_r)}.map(id=>[id,{{reps:4,int:10,ease:2.5,lapses:0,due:t-1}}]))}};
      localStorage.setItem('kartochki_progress_v1',JSON.stringify(a)); }})()""")
    await pg.goto(URL + "#/"); await pg.wait_for_timeout(400)
    check("бета" in await pg.inner_text("a.dailytile"), f"[{name}] бета: метка на главной")
    await pg.click("a.dailytile"); await pg.wait_for_timeout(800)
    intro = await pg.inner_text("main")
    mnew = _re.search(r"новые: (\d+)", intro); mdue = _re.search(r"к повторению: (\d+)", intro)
    check("бета" in intro and mnew and int(mnew.group(1)) <= 10 and mdue and int(mdue.group(1)) >= 6, f"[{name}] бета: разбивка теста, новых не больше 10 ({mnew and mnew.group(1)}, к повторению {mdue and mdue.group(1)})")
    await pg.click("#go"); await pg.wait_for_timeout(300)
    found = False
    for k in range(60):
        if await pg.query_selector("#rshow"):
            await pg.click("#rshow"); await pg.wait_for_timeout(150)
            btns = await pg.evaluate("[...document.querySelectorAll('[data-rg]')].map(b=>b.innerText)")
            check(btns == ["Не вспомнил", "Трудно", "Вспомнил", "Легко"], f"[{name}] бета: «вспомни сам» - 4 кнопки оценки ({btns})")
            check(not await pg.query_selector("#ans"), f"[{name}] бета: «вспомни сам» без клавиатуры")
            await pg.click("[data-rg='2']"); await pg.wait_for_timeout(150)
            check("right" in await pg.evaluate("document.querySelector('#qp').className"), f"[{name}] бета: оценка «Вспомнил» засчитана")
            found = True; break
        if await pg.query_selector(".opt"): await pg.click(".opt >> nth=0")
        await pg.wait_for_timeout(30)
        if await pg.query_selector("#nx"): await pg.click("#nx"); await pg.wait_for_timeout(30)
    check(found, f"[{name}] бета: знакомые карточки спрашиваются в режиме «вспомни сам»")
    check(not await pg.evaluate(overflow), f"[{name}] бета: экран теста помещается по ширине")
    await setbeta(False)
    await pg.goto(URL + "#/"); await pg.goto(URL + "#/stats"); await pg.wait_for_timeout(500)
    check("Сравнение режимов" in await pg.inner_text("main"), f"[{name}] статистика: сравнение режимов")
    check(not await pg.evaluate(overflow), f"[{name}] статистика со сравнением помещается по ширине")

    # ---------- кнопка «пропись / печатный» ----------
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), hwMode:'both', front:'t'}))")
    await pg.reload(); await pg.wait_for_timeout(400)
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(400)
    mode = lambda: pg.evaluate("(()=>{ const h=document.querySelector('.face.front .hz'); return {cls:h.className.replace('hz ',''), kids:[...h.children].map(x=>x.className), btn:document.querySelector('.face.front .hwb').textContent}; })()")
    seen = [await mode()]
    for k in range(4):
        await pg.click(".face.front .hwb"); await pg.wait_for_timeout(120)
        seen.append(await mode())
    exp = [("hz-both", ["hzp", "hw"], "印楷"), ("hz-swap", ["hw", "hzp"], "楷印"), ("hz-print", ["hzp"], "印"), ("hz-hand", ["hw"], "楷"), ("hz-both", ["hzp", "hw"], "印楷")]
    check([(x["cls"], x["kids"], x["btn"]) for x in seen] == [(a, b, c) for a, b, c in exp], f"[{name}] пропись: кнопка переключает 4 режима по кругу ({[x['btn'] for x in seen]})")
    check(not await pg.evaluate("document.querySelector('#card').classList.contains('flipped')"), f"[{name}] пропись: кнопка не переворачивает карточку")
    box = await pg.evaluate("(()=>{ const r=document.querySelector('.face.front .hwb').getBoundingClientRect(), f=document.querySelector('.face.front').getBoundingClientRect(); return [r.width, r.height, r.right<=f.right, r.bottom<=f.bottom]; })()")
    check(box[0] >= 32 and box[1] >= 32 and box[2] and box[3], f"[{name}] пропись: кнопка не меньше 32×32 и внутри карточки ({box})")
    await pg.click(".face.front .hwb"); await pg.click(".face.front .hwb"); await pg.wait_for_timeout(100)   # → только печатный
    await pg.reload(); await pg.wait_for_timeout(500)
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300)
    await pg.click("#go"); await pg.wait_for_timeout(200)
    check(await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')).hwMode") == "print" and await pg.query_selector("#qp .hwb") is not None and await pg.evaluate("document.querySelectorAll('.hw').length") == 0 and (await pg.inner_text("#qp .hwb")) == "印",
          f"[{name}] пропись: выбор сохраняется после перезагрузки и действует в тесте")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/cards"); await pg.wait_for_timeout(400)
    await pg.click("#card", position={"x": 60, "y": 120}); await pg.wait_for_timeout(600)
    vis = await pg.evaluate("[getComputedStyle(document.querySelector('.face.front .hwb')).visibility, getComputedStyle(document.querySelector('.face.back .hwb')).visibility]")
    check(vis == ["hidden", "visible"], f"[{name}] пропись: на перевёрнутой карточке кнопка передней стороны скрыта ({vis})")
    await pg.click(".face.back .hwb"); await pg.wait_for_timeout(100)
    check(await pg.evaluate("document.querySelector('#card').classList.contains('flipped')") and await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_settings')).hwMode") == "hand", f"[{name}] пропись: кнопка на обороте работает и не переворачивает обратно")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/match"); await pg.wait_for_timeout(300)
    check(await pg.query_selector(".study-top .hwb") is not None and not await pg.evaluate(overflow), f"[{name}] пропись: кнопка в «Подборе», ничего не вылезает")
    await pg.evaluate("localStorage.setItem('kartochki_settings', JSON.stringify({...JSON.parse(localStorage.getItem('kartochki_settings')||'{}'), hwMode:'both'}))")
    await pg.reload(); await pg.wait_for_timeout(300)

    # ---------- разделители групп настроек ----------
    await pg.evaluate("localStorage.setItem('kartochki_endless_opts', JSON.stringify({ts:['td','wtp','lt'],tonesReq:true}))")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/endless"); await pg.wait_for_timeout(400)
    sep = await pg.evaluate("""(()=>{ const g=[...document.querySelectorAll('#eform > .sgroup')], line=getComputedStyle(document.documentElement).getPropertyValue('--line').trim();
      const tmp=document.createElement('i'); tmp.style.color=line; document.body.appendChild(tmp); const lc=getComputedStyle(tmp).color; tmp.remove();
      const panel=document.querySelector('.panel').getBoundingClientRect();
      return {n:g.length, first:getComputedStyle(g[0]).borderTopWidth, rest:g.slice(1).every(x=>getComputedStyle(x).borderTopWidth==='1px'&&getComputedStyle(x).borderTopColor===lc),
        full:g.slice(1).every(x=>{ const r=x.getBoundingClientRect(); return Math.abs(r.left-panel.left)<=1.5&&Math.abs(r.right-panel.right)<=1.5; }),
        links:document.querySelectorAll('#eform [data-mg]').length, h3:!!g[g.length-1].querySelector('h3')}; })()""")
    check(sep["n"] == 5 and sep["first"] == "0px" and sep["rest"] and sep["full"] and sep["h3"] and sep["links"] >= 2,
          f"[{name}] настройки: линии между группами видов вопросов и перед «Общими», на всю ширину, цвет рамок ({sep})")
    await pg.click("#go"); await pg.wait_for_timeout(200); await pg.click("#gear"); await pg.wait_for_timeout(200)
    check(await pg.evaluate("document.querySelectorAll('#shbody > .sgroup').length") >= 4 and not await pg.evaluate(overflow), f"[{name}] настройки: те же разделители в шестерёнке")
    await pg.keyboard.press("Escape")
    await pg.goto(URL + "#/"); await pg.goto(URL + f"#/study/{sid}/test"); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.querySelectorAll('.panel > .sgroup').length") >= 4, f"[{name}] настройки: разделители и в других тренажёрах")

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
