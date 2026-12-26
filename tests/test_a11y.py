"""Доступность: axe-core (WCAG 2.1 A и AA) на всех страницах и состояниях занятия в светлой и тёмной теме; имена кнопок
и состояния для VoiceOver; управление с клавиатуры.

axe-core в проект не входит (только для проверки): npm i axe-core@4 во временной папке и AXE=путь/axe.min.js.
Без него проверяются только клавиатура и подписи.

    AXE=/tmp/axe/node_modules/axe-core/axe.min.js python tests/test_a11y.py [light] [dark] [keys]
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import DESKTOP, IPHONE, Checks, launch
from fakefb import ADMIN, device, fake_site, uid_of

check = Checks()
AXE = os.environ.get("AXE", "")
U = uid_of(ADMIN); T = int(time.time() // 86400); MS = int(time.time() * 1000); DAY = 86400000
ZH = [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("你好", "nǐ hǎo", "привет"), ("明白", "míngbai", "понимать"), ("好", "hǎo", "хороший"), ("我", "wǒ", "я"), ("他", "tā", "он"), ("喝", "hē", "пить"), ("茶", "chá", "чай"), ("是", "shì", "быть"), ("学生", "xuésheng", "студент"), ("不", "bù", "не"), ("吗", "ma", "вопросительная частица"), ("你", "nǐ", "ты"), ("爱", "ài", "любить"), ("老师", "lǎoshī", "учитель"), ("很", "hěn", "очень"), ("也", "yě", "тоже"), ("们", "men", "суффикс мн. числа"), ("我们", "wǒmen", "мы"), ("妈妈", "māma", "мама"), ("爸爸", "bàba", "папа"), ("书", "shū", "книга"), ("看", "kàn", "смотреть"), ("人", "rén", "человек")]
EN = [("house", "haʊs", "дом"), ("river", "ˈrɪvə", "река"), ("apple", "ˈæpəl", "яблоко"), ("tree", "triː", "дерево"), ("cat", "kæt", "кошка")]


def data():
    s = lambda title, words, lang, **x: {"title": title, "description": "Описание", "folder": x.pop("folder", ""), "lang": lang, "public": True, "shared": True, "ownerId": U, "createdAt": 1, "updatedAt": MS, **x,
        "cards": [{"id": f"c{k}", "t": t, "p": p, "d": d, **({"n": "заметка"} if k == 1 else {})} for k, (t, p, d) in enumerate(words)]}
    fs = lambda due, lapses=0: {"due": MS + due * DAY, "stab": 5, "diff": 6, "reps": 9, "lapses": lapses, "state": 2, "last": MS - 3 * DAY, "step": 0}
    pr = {"known": ["c0", "c1"], "starred": ["c2", "c3"], "marks": {"L1": ["c1", "c4"]}, "miss": {"c1": 2}, "missAt": {"c1": T}, "srs": {"c0": {"reps": 2, "int": 3, "ease": 2.5, "lapses": 0, "due": T - 1}}, "fsrs": {f"c{k}": fs(k % 7 - 1, 7 if k == 2 else 0) for k in range(10)}}
    day = lambda n: time.strftime("%Y-%m-%d", time.gmtime(time.time() - n * 86400))
    return {"sets/zh": s("Китайский", ZH, "zh", folder="HSK"), "sets/en": s("Английский", EN, "en"), f"users/{U}/progress/zh": pr, f"users/{U}/progress/gone": {"known": [], "title": "Удалённый", "opened": 4},
            f"users/{U}/meta/stats": {"days": {day(k): {"n": 20 + k, "ok": 15} for k in range(9)}, "daily": {day(k): {"runs": [{"mode": "beta" if k % 2 else "normal", "n": 30, "acc": .8, "retN": 10, "retOk": 8, "t": MS - k * DAY}]} for k in range(1, 6)}},
            f"users/{U}/meta/prefs": {"beta": True, "welcomeSeen": True, "seenVersion": "999", "starLists": {"L1": {"name": "Глаголы", "pos": 1}}},
            f"users/{U}/meta/mix": {"pairs": {f"{a}|{b}": {"a": a, "b": b, "k": k, "n": 3, "s": 1, "at": T - 1} for a, b, k in (*[(*sorted([ZH[i][0], ZH[i + 1][0]]), "zh") for i in (0, 2, 4)], (*sorted([EN[0][0], EN[1][0]]), "en"))}},
            f"users/{U}/meta/lesson": {"items": {"L": {"name": "Рынок", "day": day(0), "sets": ["zh", "en"], "note": "n1", "from": day(3)}, "M": {"name": "", "day": day(-5), "sets": ["en"], "note": "", "from": day(3)}, "P": {"name": "Прошлый", "day": day(4), "sets": ["zh"], "note": "", "from": day(9), "res": {"ok": 3, "n": 9}}}},
            "notes/n1": {"title": "Порядок слов", "ownerId": U, "createdAt": 1, "updatedAt": MS, "items": [{"id": "r1", "title": "Время 时间", "text": "Сначала **время**\n- потом место", "ex": [{"t": "我去", "p": "wǒ qù", "d": "Я иду"}, {"t": "slowly", "d": "медленно"}], "at": 1}]}, f"users/{U}": {"email": ADMIN, "created": MS, "lastLogin": MS},
            "feedback/f1": {"uid": U, "email": ADMIN, "type": "bug", "text": "Не работает кнопка", "status": "new", "version": "2.7", "ua": "x", "device": "iPhone", "page": "#/", "createdAt": MS}}


RUN = """async()=>{ const r=await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa'],resultTypes:['violations']});
  return r.violations.flatMap(v=>v.nodes.map(n=>[v.id,n.target.join(' '),(n.any[0]||n.all[0]||n.none[0]||{}).message||'',n.html.slice(0,120)])); }"""


async def theme(b, url, scheme):
    """Все страницы и состояния в одной теме: axe-core не должен ничего найти."""
    found, seen = {}, 0
    viewport = IPHONE if scheme == "light" else DESKTOP
    ctx, pg = await device(b, url, data(), user=ADMIN, settings={"beta": True, "decomp": True, "hzInput": True}, viewport=viewport)
    await pg.emulate_media(color_scheme=scheme); axe = open(AXE, encoding="utf-8").read()

    async def look(where, quiet=70):
        nonlocal seen
        await settle(pg, quiet); seen += 1
        if not await pg.evaluate("!!window.axe"): await pg.evaluate(axe)
        for rule, target, msg, html in await pg.evaluate(RUN): found.setdefault((rule, msg, html), []).append(where)

    async def go(h, sel="main"): await pg.evaluate("h=>{location.hash=h}", h); await pg.wait_for_selector(sel, timeout=8000); await settle(pg)
    async def close(): await pg.keyboard.press("Escape"); await settle(pg)

    await pg.goto(url + "#/"); await pg.wait_for_selector(".setcard"); await look("главная")
    await pg.click(".tipb >> nth=0"); await look("подсказка «?»"); await close()
    await pg.click("#selmode"); await settle(pg); await pg.click(".setcard >> nth=0"); await look("выбор наборов"); await pg.click("#selmode"); await settle(pg)
    await pg.fill("#q", "вода"); await pg.wait_for_selector(".sres"); await look("поиск"); await pg.fill("#q", "")
    await pg.click("#fbopen"); await look("обратная связь"); await close()
    await go("#/set/zh", ".modes"); await look("набор"); await pg.click("[data-edit] >> nth=0"); await look("правка карточки")
    await go("#/set/en", ".modes"); await look("английский набор")
    await go("#/new", "#sv"); await look("новый набор")
    for k in range(await pg.locator("#kind button, #kseg button").count()): await pg.locator("#kind button, #kseg button").nth(k).click(); await look(f"новый набор: тип {k}")
    await go("#/edit/zh", "#sv"); await look("редактор"); await pg.fill("#tx", "水 - вода\nплохая строка\n# Урок\n火 - огонь"); await look("редактор: плохая строка", 300)
    await go("#/import", "textarea"); await look("импорт"); await pg.fill("textarea >> nth=0", "# HSK / Урок 1\n水 - вода\nплохая\n# Китайский\n火 - огонь"); await look("импорт: предпросмотр", 500)
    await go("#/stats"); await look("статистика"); await go("#/help"); await look("помощь"); await pg.fill("#hq", "тон"); await look("помощь: поиск", 300)
    for h in ("#/admin", f"#/admin/users/{U}", "#/admin/sets", "#/admin/feedback"): await go(h); await look(h, 200)
    await go("#/numbers"); await look("числа")
    await go("#/mix", ".pair"); await look("что я путаю"); await go("#/lesson", ".les"); await look("уроки"); await go("#/lesson/L/edit", "#ll .note"); await look("форма урока"); await pg.fill("#ld", ""); await pg.evaluate("document.querySelector('.lform').noValidate=true"); await pg.click("#lok"); await look("форма урока: ошибка")
    await go("#/phrases"); await look("предложения", 200)
    await go("#/rules", ".rule"); await look("правила"); await pg.click(".rshort"); await look("правила: только названия"); await pg.click(".rshort"); await pg.select_option("#rsec", "n1"); await look("правила: раздел"); await pg.click("#rren"); await look("правила: название раздела"); await close()
    await go("#/rules/edit/n1/r1", "#fok"); await look("форма правила", 400); await pg.fill("#fx", ""); await pg.fill("#ft", ""); await pg.fill("#fe", ""); await pg.click("#fok"); await look("форма правила: ошибка"); await pg.click("#fok"); await go("#/rules", ".rule"); await look("правила: черновик")
    await go("#/", "#stedit"); await pg.click("#stedit"); await look("списки звёздочек"); await close(); await go("#/set/zh", "#ctab"); await pg.click("#ctab .starb >> nth=0", button="right"); await look("в какие списки"); await close(); await pg.click("#ctab .starb >> nth=0"); await look("плашка с кнопкой")
    await go("#/study/zh/review"); await look("повторение")
    if await pg.locator("#show").count(): await pg.click("#show"); await look("повторение: ответ")
    await go("#/study/zh/cards", "#card"); await look("карточки"); await pg.click("#card"); await look("карточки: оборот"); await pg.click("#gear"); await look("карточки: настройки"); await close()
    await go("#/study/zh/match"); await look("подбор")

    async def quiz(name, n):
        await look(name + ": настройки")
        if await pg.locator("#go").count(): await pg.click("#go")
        kinds = set()
        for k in range(n):
            await settle(pg)
            q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');if(!e||!e.__q)return null;const q=e.__q;return {kind:q.kind,type:q.type,ans:String(q.ans),i:(q.options||[]).indexOf(q.ans),n:(q.options||[]).length}})()")
            if not q: break
            ok = k % 2 == 0; key = (q["type"], ok); new = key not in kinds; kinds.add(key)
            if new: await look(f"{name}: {q['type']}")
            if q["kind"] == "recall":
                await pg.click("#rshow")
                if new: await look(f"{name}: {q['type']}, показан ответ")
                await pg.click(f"[data-rg='{2 if ok else 0}']")
            elif q["kind"] == "choice": await pg.click(f".opt[data-k='{q['i'] if ok else (q['i'] + 1) % q['n']}']")
            elif q["kind"] == "tiles": await pg.click("#php [data-ti] >> nth=0"); await pg.click("#chk")
            elif q["kind"] == "build": await pg.click("[data-nk] >> nth=0"); await pg.click("#chk")
            else:
                if q["type"].startswith("w2"): await pg.fill("#ans2", "zzz"); await pg.fill("#ans", q["ans"].split(" · ")[0])
                else: await pg.fill("#ans", q["ans"] if ok else "zzz")
                await pg.click("#chk")
            if new: await look(f"{name}: {q['type']}, {'верно' if ok else 'неверно'}")
            if await pg.locator("#nx").count(): await next_q(pg)
        if await pg.locator("#gear").count(): await pg.click("#gear"); await look(name + ": панель настроек"); await close()
        if await pg.locator("#stop").count(): await pg.click("#stop"); await look(name + ": итог")
    for m, n in (("test", 4), ("write", 4), ("listen", 2), ("tones", 2), ("exam", 3), ("endless", 5)): await go(f"#/study/zh/{m}"); await quiz(m, n)
    for d in ("w2td", "w2dt"):
        await pg.evaluate("d=>localStorage.setItem('kartochki_write_opts2',JSON.stringify({dir:d,tonesReq:true}))", d); await go("#/"); await go("#/study/zh/write"); await quiz("два ответа", 2)
    await go("#/study/en/test", "#go"); await quiz("английский тест", 60); await look("английский тест: итог")
    for m in ("build", "digits", "endless"): await go(f"#/numbers/{m}"); await quiz("числа " + m, 3)
    await go("#/phrases/go"); await quiz("предложения", 8)
    await go("#/daily"); await quiz("ежедневный", 4); await go("#/mix/go"); await quiz("что я путаю", 6); await go("#/lesson/L/go/quick"); await quiz("урок", 4)
    await go("#/"); await pg.evaluate("import('./js/onboard.js').then(m=>m.showWelcome())"); await look("приветствие", 200); await pg.evaluate("document.querySelector('#onb')?.remove()")
    await pg.evaluate("import('./js/onboard.js').then(m=>m.showWhatsNew('2.0'))"); await look("что нового", 300); await pg.evaluate("document.querySelector('#onb')?.remove()")
    await pg.evaluate("import('./js/conflict.js').then(m=>{ m.askConflict({theirs:{title:'x',cards:[],updatedAt:Date.now()},mine:'правка'}); })"); await look("набор изменён"); await close()
    await pg.evaluate("import('./js/errors.js').then(m=>m.reportErr(new Error('проверка'),'проверка'))"); await look("плашка ошибки")
    await ctx.close()
    ctx, pg = await device(b, url, data(), viewport=viewport); await pg.emulate_media(color_scheme=scheme); await pg.goto(url + "#/"); await look("гость"); await pg.evaluate("location.hash='#/login'"); await look("вход", 200); await ctx.close()
    name = "светлая" if scheme == "light" else "тёмная"
    for (rule, msg, html), where in found.items(): print(f"     {rule} | {msg[:150]} | {html} | {len(where)}: {', '.join(where[:4])}")
    check(not found, f"{name} тема, axe-core: нарушений нет ({len(found)} разных, состояний проверено {seen})")


async def keys(b, url):
    """Клавиатура и VoiceOver: занятие без мыши, панель держит фокус и возвращает его, состояния объявляются."""
    ctx, pg = await device(b, url, data(), user=ADMIN, viewport=DESKTOP); act = "document.activeElement&&(document.activeElement.id||document.activeElement.className||document.activeElement.tagName)"
    await pg.goto(url + "#/"); await pg.wait_for_selector(".setcard"); await settle(pg)
    async def tab_to(sel, n=80):
        for _ in range(n):
            await pg.keyboard.press("Tab")
            if await pg.evaluate("s=>!!document.activeElement&&document.activeElement.matches(s)", sel): return True
        return False
    check(await tab_to(".setcard[data-id='zh']"), "главная: до набора можно дойти клавишей Tab"); await pg.keyboard.press("Enter"); await pg.wait_for_selector(".modes"); await settle(pg)
    check(await tab_to(".mode[href$='/test']"), "набор: до «Теста» - Tab"); await pg.keyboard.press("Enter"); await pg.wait_for_selector("#go")
    st = await pg.evaluate("[...document.querySelectorAll('.seg button')].map(b=>[b.classList.contains('on'),b.getAttribute('aria-pressed')])")
    check(st and all(p == str(on).lower() for on, p in st), f"переключатели сообщают, что выбрано (aria-pressed) {st[:3]}")
    check(await tab_to("#go"), "тест: до «Начать» - Tab"); await pg.keyboard.press("Enter"); await pg.wait_for_selector("#qp")
    right = await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return q.options.indexOf(q.ans)+1})()")
    await pg.keyboard.press(str(right)); await pg.wait_for_selector("#nx")
    live = await pg.evaluate("(()=>{const f=document.querySelector('#fb');return [f.getAttribute('aria-live'),f.innerText.trim().slice(0,20)]})()")
    check(live[0] == "polite" and live[1], f"результат ответа объявляется голосом {live}")
    check(await pg.evaluate("document.querySelector('#toast').getAttribute('role')") == "status", "всплывающие сообщения объявляются голосом")
    await pg.keyboard.press("Enter"); await settle(pg); check(await pg.evaluate("!document.querySelector('#nx')&&!!document.querySelector('#qp')"), "«Далее» - клавишей Enter")
    # панель настроек: фокус внутри, Tab не уходит под неё, Esc закрывает и возвращает на ⚙
    await pg.focus("#gear"); await pg.keyboard.press("Enter"); await pg.wait_for_selector("#sheet .sheet"); inside = [await pg.evaluate("document.querySelector('#sheet').contains(document.activeElement)")]
    for _ in range(40):
        await pg.keyboard.press("Tab"); inside.append(await pg.evaluate("document.activeElement===document.body||document.querySelector('#sheet').contains(document.activeElement)"))
    check(all(inside), "панель настроек: фокус внутри неё, Tab не уходит на страницу под ней")
    await pg.keyboard.press("Escape"); check(await pg.evaluate(act) == "gear", f"панель закрыта - фокус вернулся на ⚙ ({await pg.evaluate(act)})")
    # карточки: перевернуть и ответить с клавиатуры
    await pg.evaluate("location.hash='#/study/en/cards'"); await pg.wait_for_selector("#card"); await settle(pg); a = await pg.inner_text("#app"); await pg.keyboard.press("Space"); await settle(pg)
    check(await pg.evaluate("document.querySelector('#card').className.includes('flip')||document.querySelector('#card').innerHTML.includes('flip')") or a != await pg.inner_text("#app"), "«Карточки»: пробел переворачивает")
    # выбор нескольких наборов: отмеченный объявляется
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#selmode"); await settle(pg); await pg.click("#selmode"); await settle(pg); await pg.focus(".setcard[data-id='zh']"); await pg.keyboard.press("Enter"); await settle(pg)
    check(await pg.evaluate("(()=>{const a=document.activeElement;return a.dataset.id==='zh'&&a.getAttribute('role')==='checkbox'&&a.getAttribute('aria-checked')==='true'})()"), "выбор наборов: отмеченный набор объявляется, фокус остаётся на нём")
    await pg.keyboard.press("Space"); await settle(pg); check(await pg.get_attribute(".setcard[data-id='zh']", "aria-checked") == "false", "выбор наборов: пробел снимает отметку")
    # у каждой кнопки, ссылки и поля есть имя
    bad = []
    for h in ("#/", "#/set/zh", "#/new", "#/edit/zh", "#/import", "#/stats", "#/help", "#/numbers", "#/phrases", "#/rules", "#/rules/new", "#/mix", "#/lesson", "#/lesson/L/edit", "#/study/zh/cards", "#/study/zh/review", "#/study/zh/match", "#/admin", "#/daily"):
        await pg.evaluate("h=>{location.hash=h}", h); await settle(pg, 150)
        bad += [f"{h}: {x}" for x in await pg.evaluate("""[...document.querySelectorAll('header button,header a,main button,main a[href],main input:not([type=hidden]):not([type=file]),main select,main textarea,main [role=button]')].filter(e=>e.offsetParent&&!(
            e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.title||(e.labels&&e.labels.length)||(!/INPUT|SELECT|TEXTAREA/.test(e.tagName)&&/[\\p{L}\\p{N}]/u.test(e.innerText)))).map(e=>e.outerHTML.slice(0,90))""")]
    check(not bad, f"у всех кнопок, ссылок и полей есть имя для VoiceOver ({len(bad)}) {bad[:8]}")
    check(not pg.errs, f"нет ошибок в консоли {pg.errs[:2]}"); await ctx.close()


async def main():
    want = sys.argv[1:] or ["light", "dark", "keys"]
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            for k in want:
                if k == "keys": await keys(b, url)
                elif AXE: await theme(b, url, k)
                else: print(f"--   {k}: axe-core не указан (AXE=…) - проверка темы пропущена")
        await b.close()
    sys.exit(check.finish("ИТОГ (доступность)"))


if __name__ == "__main__":
    asyncio.run(main())
