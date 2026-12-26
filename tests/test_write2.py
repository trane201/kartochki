"""Два ответа на один вопрос в тренажёре «Ввод» (версия 3.3, js/quiz.js: w2td, w2dt).

1. form: «Что спрашивать» у китайского, английского с транскрипцией, «не языка», набора без пиньиня и частично с пиньинем; сохранённый режим,
   который не подходит, - ближайший обычный; тоны и ввод иероглифов.
2. screen: два поля с метками, высота до низа второго поля на 390 px, без подсказок (пиньинь, звук), светлая и тёмная тема, компьютер.
3. verdict: верно всё, ошибка в одном, в другом, в обоих, одно пустое, «Не знаю», тоны включены и выключены, замечания с названием поля.
4. keys: Enter в полях, выбор иероглифа в китайской раскладке, оба пустые, двойное нажатие, фокус после шестерёнки, блокировка после ответа.
5. count: одна запись в статистике и одна в расписании, «Засчитать», «Повторить ошибки», таблица ошибок, смена режима, возврат в научном режиме.
6. mix: «Вы написали» по каждому полю, пара в meta/mix.
7. other: «Бесконечный», экзамен без новых видов, резервная копия.
8. webkit: экран и клавиши в движке Safari.

    python tests/test_write2.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import DESKTOP, OVERFLOW, PROG_KEY, Checks, demo_page, launch, put_set, server

check = Checks()
SHOTS = os.environ.get("SHOTS")
P390 = {"width": 390, "height": 844}
ZH = [("狗", "gǒu", "собака"), ("猫", "māo", "кошка"), ("茶", "chá", "чай"), ("书", "shū", "книга"), ("山", "shān", "гора"), ("喵", "miāo", "кошка")]
EN = [("cat", "kæt", "кот"), ("apple", "ˈæpl", "яблоко"), ("dog", "dɒɡ", "собака"), ("house", "haʊs", "дом"), ("banana", "bəˈnɑːnə", "банан")]
NOP = [(t, "", d) for t, _, d in ZH[:4]]
PART = ZH[:2] + [(t, "", d) for t, _, d in ZH[2:4]]
WR = "kartochki_write_opts2"
MX = "(()=>{const m=document.querySelector('#fb .mx');return m?m.innerText.replace(/\\s+/g,' ').trim():''})()"
SEG = "[...document.querySelectorAll('[data-o=dir]')].map(b=>[b.dataset.v,b.innerText.trim(),b.getAttribute('aria-pressed')==='true'||b.classList.contains('on'),b.disabled])"
STAT = "(()=>{const d=Object.values(JSON.parse(localStorage.getItem('kartochki_stats_v1')||'{}').days||{});return d.map(x=>[x.n,x.ok])})()"
cards = lambda rows: [{"id": f"c{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(rows)]


async def shot(pg, name, full=False):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await pg.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=full)


async def page(b, url, rows, lang="zh", view=P390, mobile=True, settings=None, **ls):
    ctx, pg = await demo_page(b, view, mobile); await pg.goto(url + "#/")
    st = {"sayAsk": True, "showPron": True, "hzInput": True, **(settings or {})}
    await pg.evaluate(put_set("s", cards(rows), "Набор", lang=lang) + f";localStorage.setItem('kartochki_settings',{json.dumps(json.dumps(st))})")
    for k, v in ls.items(): await pg.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))", [k, v])
    return ctx, pg


async def open_(pg, h):
    await pg.evaluate("h=>history.replaceState(null,'',h)", h); await pg.reload(); await settle(pg)


async def begin(pg, h="#/study/s/write"):
    await open_(pg, h); await pg.click("#go"); await settle(pg)


async def ask(pg, type_, card="狗", cfg="{}"):
    """Один вопрос вида type_ о карточке card."""
    await open_(pg, "#/set/s")
    await pg.evaluate("""([type,t,cfg])=>Promise.all([import('./js/quiz.js'),import('./js/deck.js'),import('./js/srs.js').then(m=>m.loadFSRS())]).then(async([q,d])=>{ const deck=await d.loadDeck('s'), c=deck.cards.find(x=>x.t===t); window.__said=[];
      q.runQuiz(deck,{next:i=>i?null:q.makeQ(type,c,deck),total:1,onFinish(r){ window.__res=r; },...eval('('+cfg+')')}); })""", [type_, card, cfg]); await settle(pg)


async def fill(pg, a, b_):
    await pg.fill("#ans", a); await pg.fill("#ans2", b_)


async def answer(pg, a, b_):
    await fill(pg, a, b_); await pg.click("#chk"); await settle(pg); return await verdict(pg)


async def verdict(pg):
    return await pg.evaluate("(()=>{const f=document.querySelector('#fb>.fb');if(!f)return null;const n=f.querySelector('.small');return {t:f.querySelector('b').innerText,note:n&&n.parentNode===f?n.innerText:'',f:[...document.querySelectorAll('#af .answer-in')].map(x=>x.classList.contains('right')?1:x.classList.contains('wrong')?0:-1),ok:f.classList.contains('right'),ovr:!!document.querySelector('#ovr')}})()")


async def part_form(b, url):
    async def look(rows, lang="zh", dir_=None, **st):
        ctx, pg = await page(b, url, rows, lang, settings=st, **({WR: {"dir": dir_, "tonesReq": True, "n": "all"}} if dir_ else {})); await open_(pg, "#/study/s/write")
        r = {"seg": await pg.evaluate(SEG), "tones": await pg.evaluate("!!document.querySelector('[data-o=tonesReq]')"), "hint": await pg.evaluate("!!document.querySelector('.hzoff')"), "n": await pg.evaluate("[...document.querySelectorAll('[data-o=n]')].map(x=>x.innerText)"),
             "over": await pg.evaluate(OVERFLOW)}
        r["on"] = [x[0] for x in r["seg"] if x[2]]; r["off"] = [x[0] for x in r["seg"] if x[3]]
        if lang == "zh": await shot(pg, f"форма-{dir_}-{len(rows)}{'' if st.get('hzInput', True) else '-без-иероглифов'}", True)
        await pg.click("#go"); await settle(pg); r["type"] = await pg.evaluate("document.querySelector('#qp').__q.type"); r["errs"] = pg.errs[:2]; await ctx.close(); return r
    r = await look(ZH, dir_="w2td")
    check([x[:2] for x in r["seg"]][3:] == [["w2td", "Иероглиф → пиньинь и перевод"], ["w2dt", "Перевод → иероглиф и пиньинь"]] and len(r["seg"]) == 5 and r["on"] == ["w2td"] and r["tones"] and not r["over"] and r["type"] == "w2td" and not r["errs"], f"китайский: два новых пункта после прежних, тоны показаны {r}")
    r = await look(ZH, dir_="w2dt"); check(r["on"] == ["w2dt"] and r["tones"] and not r["off"] and r["type"] == "w2dt", f"«Перевод → иероглиф и пиньинь» {r['on']} {r['type']}")
    r = await look(ZH, dir_="w2dt", hzInput=False); check(set(r["off"]) == {"wdt", "w2dt"} and r["hint"] and r["on"] == ["wtp"] and r["type"] == "wtp", f"ввод иероглифов выключен: оба вида с иероглифом неактивны, подсказка, действует ближайший {r['off']} {r['on']}")
    r = await look(ZH, dir_="w2td", hzInput=False); check(r["on"] == ["w2td"] and r["type"] == "w2td", f"пиньинь и перевод от ввода иероглифов не зависят {r['on']}")
    r = await look(EN, "en", "w2td"); check([x[1] for x in r["seg"]][3:] == ["Слово → транскрипция и перевод", "Перевод → слово и транскрипция"] and r["on"] == ["w2td"] and not r["tones"] and r["type"] == "w2td", f"английский с транскрипцией {r['seg'][3:]}")
    r = await look(EN, "en", "w2dt", hzInput=False); check(r["on"] == ["w2dt"] and not r["off"], f"английский: ввод иероглифов ни при чём {r['on']} {r['off']}")
    for d, want in (("w2td", "wtd"), ("w2dt", "wdt")):
        r = await look(NOP, dir_=d); check([x[0] for x in r["seg"]] == ["wdt", "wtd"] and r["on"] == [want] and r["type"] == want and not r["errs"], f"набор без пиньиня: пунктов нет, {d} → {r['on']}")
    r = await look([("Рим", "", "столица Италии"), ("Осло", "", "столица Норвегии")], "none", "w2td"); check([x[0] for x in r["seg"]] == ["wdt", "wtd"] and r["on"] == ["wtd"], f"«не язык» {r['seg']}")
    # частично с пиньинем: карточки без него не спрашиваются
    for d in ("w2td", "w2dt"):
        ctx, pg = await page(b, url, PART, **{WR: {"dir": d, "tonesReq": True, "n": "all"}}); await begin(pg); seen = []
        while await pg.query_selector("#qp") and len(seen) < 9:
            seen.append(await pg.evaluate("[document.querySelector('#qp').__q.card.t,document.querySelector('#qp').__q.type].join()")); await pg.click("#idk"); await next_q(pg); await settle(pg)
        check(sorted(seen) == sorted([f"狗,{d}", f"猫,{d}"]), f"частично с пиньинем, {d}: только карточки с пиньинем {seen}"); await ctx.close()


async def part_screen(b, url):
    for scheme in ("light", "dark"):
        for name, view, mobile in (("390", P390, True), ("320", {"width": 320, "height": 640}, True), ("компьютер", DESKTOP[1], False)):
            for type_, labs in (("w2td", ["ПИНЬИНЬ", "ПЕРЕВОД"]), ("w2dt", ["ИЕРОГЛИФ", "ПИНЬИНЬ"])):
                ctx, pg = await page(b, url, ZH, view=view, mobile=mobile, **{WR: {"dir": type_, "tonesReq": True, "n": "all"}}); await pg.emulate_media(color_scheme=scheme); await begin(pg)
                r = await pg.evaluate("""()=>{ const q=document.querySelector('#qp'), a=document.querySelector('#ans'), z=document.querySelector('#ans2'), c=q.__q.card, B=x=>getComputedStyle(x).borderTopColor, L=[...document.querySelectorAll('#af .inlab')];
                  return {h:z.getBoundingClientRect().bottom-q.getBoundingClientRect().top, labs:L.map(x=>x.innerText), named:[a.labels[0]===L[0],z.labels[0]===L[1]], color:L.map(x=>getComputedStyle(x).color), border:[B(a),B(z)], enter:[a,z].map(x=>x.getAttribute('enterkeyhint')),
                    focus:document.activeElement===a, write:document.querySelector('main').innerText.includes('Напишите'), pin:q.innerText.includes(c.p), spk:!!q.querySelector('.spk'), said:window.__said.length, ph:[a.placeholder,z.placeholder] }; }""")
                tag = f"{type_} {name} {scheme}"
                check(r["labs"] == labs and all(r["named"]) and r["color"] == r["border"] and r["color"][0] != r["color"][1] and r["enter"] == ["next", "done"] and r["focus"], f"{tag}: метки, свои цвета рамок, подпись у каждого поля, фокус в первом {r}")
                check(not r["write"] and not r["pin"] and not r["spk"] and r["said"] == 0, f"{tag}: без «Напишите…», пиньиня и звука до ответа")
                if name == "390": check(r["h"] <= 350, f"{tag}: от верха вопроса до низа второго поля {r['h']:.0f} px")
                check(not await pg.evaluate(OVERFLOW), f"{tag}: ничего не вылезает за край"); await shot(pg, f"вопрос-{type_}-{name}-{scheme}")
                c = await pg.evaluate("(()=>{const c=document.querySelector('#qp').__q.card;return [c.t,c.p,c.d]})()"); good = [c[1], c[2]] if type_ == "w2td" else [c[0], c[1]]
                await answer(pg, good[0], "телефон" if type_ == "w2td" else "ba4"); await shot(pg, f"разбор-{type_}-{name}-{scheme}"); check(not await pg.evaluate(OVERFLOW) and not pg.errs, f"{tag}: разбор без ошибок {pg.errs[:1]}")
                await ctx.close()
    # длинные слова: кнопка прописи не закрывает текст, короткое слово - в пределах 350 px
    ctx, pg = await page(b, url, [("图书馆", "túshūguǎn", "библиотека"), ("对不起我不会说中文", "duìbuqǐ wǒ bú huì shuō zhōngwén", "я хочу чашку горячего кофе и кусок торта, спасибо большое"), ZH[0]])
    for t in ("图书馆", "对不起我不会说中文"):
        for type_ in ("w2td", "w2dt"):
            for hw in ("both", "print", "hand", "swap"):
                await pg.evaluate("h=>{const s=JSON.parse(localStorage.kartochki_settings);s.hwMode=h;localStorage.kartochki_settings=JSON.stringify(s)}", hw); await ask(pg, type_, t)
                r = await pg.evaluate("""()=>{ const q=document.querySelector('#qp'), h=q.querySelector('.hwb'), z=document.querySelector('#ans2'), k=h&&h.getBoundingClientRect(); let hit='';
                  const w=document.createTreeWalker(q,4); for(let n;n=w.nextNode();){ if(h&&h.contains(n)||!n.data.trim()) continue; const g=document.createRange(); g.selectNodeContents(n); for(const c of g.getClientRects()) if(k&&c.width&&c.left<k.right&&c.right>k.left&&c.top+3<k.bottom&&c.bottom-3>k.top) hit=n.data; }
                  return {hwb:!!h,hit,h:z.getBoundingClientRect().bottom-q.getBoundingClientRect().top}; }""")
                check(r["hwb"] and not r["hit"] and (len(t) > 3 or r["h"] <= 350) and not await pg.evaluate(OVERFLOW), f"{type_} {t} ({hw}): кнопка прописи не закрывает текст {r}")
                if hw == "both": await shot(pg, f"длинное-{type_}-{len(t)}")
    await ctx.close()


async def part_verdict(b, url):
    ctx, pg = await page(b, url, ZH)
    T, F = "{tonesReq:true}", "{tonesReq:false}"
    for type_, cfg, a, z, title, fields, note in (
            ("w2td", T, "gǒu", "собака", "Верно!", [1, 1], ""), ("w2td", T, "gou3", " Собака ", "Верно!", [1, 1], ""), ("w2td", T, "gǒu", "кошка", "Ошибка в переводе", [1, 0], ""),
            ("w2td", T, "māo", "собака", "Ошибка в пиньине", [0, 1], ""), ("w2td", T, "māo", "кошка", "Неверно", [0, 0], ""), ("w2td", T, "gǒu", "", "Ошибка в переводе", [1, 0], ""),
            ("w2td", T, "", "собака", "Ошибка в пиньине", [0, 1], ""), ("w2td", T, "", "кошка", "Неверно", [0, 0], ""), ("w2td", T, "gou1", "собака", "Ошибка в пиньине", [0, 1], "Пиньинь: слоги верные, но тоны другие."),
            ("w2td", F, "gou1", "собака", "Верно!", [1, 1], ""), ("w2td", T, "gou1", "сабака", "Ошибка в пиньине", [0, 1], "Пиньинь: слоги верные, но тоны другие.\nПеревод: засчитано с опечаткой."),
            ("w2dt", T, "狗", "gǒu", "Верно!", [1, 1], ""), ("w2dt", T, "猫", "gǒu", "Ошибка в иероглифе", [0, 1], ""), ("w2dt", T, "狗", "gou", "Ошибка в пиньине", [1, 0], "Пиньинь: слоги верные, но тоны другие."),
            ("w2dt", F, "狗", "gou", "Верно!", [1, 1], ""), ("w2dt", T, "猫", "", "Неверно", [0, 0], ""), ("w2dt", T, "狗", " ", "Ошибка в пиньине", [1, 0], "")):
        await ask(pg, type_, cfg=cfg); r = await answer(pg, a, z)
        check(r["t"] == title and r["f"] == fields and r["note"] == note and r["ok"] == (title == "Верно!") and r["ovr"] == (title != "Верно!" and bool(a.strip() and z.strip())), f"{type_} {'тоны' if cfg == T else 'без тонов'} «{a}» «{z}»: {r}")
    await ask(pg, "w2td"); await pg.click("#idk"); await settle(pg); r = await verdict(pg); check(r["t"] == "Правильный ответ" and r["f"] == [0, 0] and not r["ovr"] and await pg.evaluate(MX) == "", f"«Не знаю» {r}")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()
    ctx, pg = await page(b, url, EN, "en")
    for type_, a, z, title, note in (("w2td", "kæt", "кот", "Верно!", ""), ("w2td", "[kæt]", "дом", "Ошибка в переводе", ""), ("w2td", "dɒɡ", "кот", "Ошибка в транскрипции", ""), ("w2dt", "dog", "kæt", "Ошибка в слове", ""), ("w2dt", "a cat", "kæt", "Верно!", "")):
        await ask(pg, type_, "cat"); r = await answer(pg, a, z); check(r["t"] == title and r["note"] == note, f"английский {type_} «{a}» «{z}»: {r}")
    await ask(pg, "w2dt", "banana"); r = await answer(pg, "bananna", "bəˈnɑːnnə"); check(r["ok"] and r["note"] == "Слово: почти верно - правильно пишется: banana\nТранскрипция: засчитано с опечаткой.", f"два замечания - каждое с новой строки {r}")
    await ask(pg, "w2dt", "apple"); r = await answer(pg, "aple", "ˈæpl"); check(r["t"] == "Верно!" and r["note"].startswith("Слово: почти верно"), f"опечатка в слове - с названием поля {r}")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_keys(b, url):
    ctx, pg = await page(b, url, ZH); act = "document.activeElement.id"; done = "!!document.querySelector('#fb .fb')"
    await ask(pg, "w2dt")
    await pg.keyboard.press("Enter"); check(await pg.evaluate(act) == "ans2" and not await pg.evaluate(done), "Enter в пустом первом поле - только переход")
    await pg.keyboard.press("Enter"); check(not await pg.evaluate(done) and "хотя бы один" in await pg.inner_text("#toast"), "оба поля пустые - подсказка, а не ответ")
    await pg.click("#chk"); check(not await pg.evaluate(done), "«Ответить» с пустыми полями - тоже не ответ")
    # переход - прямо в обработчике клавиши
    r = await pg.evaluate("()=>{ const a=document.querySelector('#ans'); a.focus(); const e=new KeyboardEvent('keydown',{key:'Enter',keyCode:13,bubbles:true,cancelable:true}); a.dispatchEvent(e); return [document.activeElement.id,e.defaultPrevented]; }"); check(r == ["ans2", True], f"переход сразу, без ожидания {r}")
    # китайская раскладка: Chrome - isComposing, Safari - keydown 229 после compositionend и отправка формы той же клавишей
    for id_ in ("ans", "ans2"):
        for ev in ("{key:'Enter',keyCode:13,isComposing:true}", "{key:'Enter',keyCode:229}", "{key:'Process',keyCode:229}"):
            r = await pg.evaluate("([id,ev])=>{ const a=document.querySelector('#'+id); document.querySelector('#ans').value='狗'; a.focus(); const o={bubbles:true,cancelable:true,...eval('('+ev+')')}; const e=new KeyboardEvent('keydown',o); if(!a.dispatchEvent(e)) return 'keydown отменён'; document.querySelector('#af').requestSubmit(); return [document.activeElement.id,!!document.querySelector('#fb .fb')]; }", [id_, ev])
            check(r == [id_, False], f"выбор иероглифа {ev} в {id_}: ни перехода, ни отправки {r}"); await pg.wait_for_timeout(20)
    await pg.focus("#ans"); await pg.keyboard.press("Enter"); await pg.keyboard.type("gou3"); await pg.keyboard.press("Enter"); await settle(pg); r = await verdict(pg)
    check(r and r["t"] == "Верно!", f"потом обычный Enter: переход и ответ {r}")
    check(await pg.evaluate("[...document.querySelectorAll('#af input')].every(x=>x.readOnly)&&!['ans','ans2'].includes(document.activeElement.id)&&document.querySelector('#chk').style.display==='none'&&document.querySelector('#idk').style.display==='none'"), "после ответа оба поля закрыты, кнопок нет")
    await pg.evaluate("document.querySelector('#af').requestSubmit()"); await settle(pg); check(await pg.evaluate("!!window.__res&&window.__res.total===1&&window.__res.right===1"), "дальше - итог, ответ один")
    await ask(pg, "w2td"); await pg.keyboard.type("gou3")
    for _ in range(4): await pg.keyboard.down("Enter")
    held = [await pg.evaluate(act), await pg.evaluate(done)]; await pg.keyboard.up("Enter"); check(held == ["ans2", False], f"Enter держат: переход во второе поле, ответа нет {held}")
    # Enter после ответа - «Далее»; двойное нажатие «Далее» не нажимает «Не знаю» следующего вопроса
    await ctx.close(); ctx, pg = await page(b, url, ZH, **{WR: {"dir": "w2td", "tonesReq": True, "n": "all"}}); await begin(pg); qt = "document.querySelector('#qp').__q.card.t"
    first = await pg.evaluate(qt); await answer(pg, "x", "y"); await pg.keyboard.press("Enter"); await settle(pg); check(await pg.evaluate(qt) != first and await pg.evaluate(act) == "ans", "Enter после ответа - следующий вопрос, фокус в первом поле")
    r = await pg.evaluate("""()=>{ const T=(el,d)=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:d})); document.querySelector('#idk').click(); return new Promise(ok=>setTimeout(()=>{ T(document.querySelector('#nx'),1); T(document.querySelector('#idk'),2); const none=!document.querySelector('#fb .fb');
      document.querySelector('#ans2').value='соб'; T(document.querySelector('#idk'),2); const typed=!!document.querySelector('#fb .fb'); ok([none,typed]); },420)); }""")
    check(r == [True, True], f"второе нажатие подряд по «Не знаю» не засчитано; заполнено только второе поле - засчитано {r}"); await settle(pg); await next_q(pg); await settle(pg)
    # шестерёнка: фокус - туда, где писали; новый режим - со следующего вопроса
    await pg.focus("#ans2"); await pg.keyboard.type("соб"); await pg.click("#gear"); await settle(pg); await pg.click("#sheet [data-o=dir][data-v=wtd]"); await settle(pg); await pg.keyboard.press("Escape"); await settle(pg)
    check(await pg.evaluate(act) == "ans2" and await pg.evaluate("document.querySelector('#ans2').value") == "соб" and await pg.evaluate("document.querySelector('#qp').__q.type") == "w2td", "после шестерёнки: фокус во втором поле, введённое на месте, вопрос прежний")
    await pg.click("#idk"); await next_q(pg); await settle(pg); check(await pg.evaluate("[document.querySelector('#qp').__q.type,document.querySelectorAll('#af input').length,document.activeElement.id].join()") == "wtd,1,ans" and "Напишите" in await pg.inner_text("main"), "со следующего вопроса - новый режим, обычный ввод прежний")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_count(b, url):
    prog = f"(JSON.parse(localStorage.getItem('{PROG_KEY}')||'{{}}').s)||{{}}"
    flush = "import('./js/saver.js').then(m=>m.flushSaves())"
    for beta in (False, True):
        tag = "научный" if beta else "обычный"
        ctx, pg = await page(b, url, ZH[:1], settings={"beta": beta})
        for typed, ok in ((("gǒu", "собака"), True), (("gǒu", "дом"), False)):
            await pg.evaluate(f"localStorage.removeItem('{PROG_KEY}');localStorage.removeItem('kartochki_stats_v1')"); await ask(pg, "w2td")
            await answer(pg, *typed); await pg.evaluate(flush); p, st = await pg.evaluate(prog), await pg.evaluate(STAT)
            s = p.get("srs", {}).get("c0", {}); f = p.get("fsrs", {}).get("c0", {})
            check(st == [[1, 1 if ok else 0]] and len(p.get("srs", {})) == 1 and f.get("reps") == 1 and bool(p.get("miss", {}).get("c0")) == (not ok), f"{tag}, {'верно' if ok else 'ошибка в одном поле'}: один ответ в статистике и один в расписании {st} {s} reps {f.get('reps')} miss {p.get('miss')}")
        await next_q(pg, "#ovr"); await pg.evaluate(flush); p, st = await pg.evaluate(prog), await pg.evaluate(STAT)
        check(st == [[1, 1]] and not p.get("miss", {}).get("c0") and p["fsrs"]["c0"]["lapses"] == 0 and p["fsrs"]["c0"]["reps"] == 1 and await pg.evaluate("window.__res.right===1&&!window.__res.wrong.length"), f"{tag}: «Засчитать» отменяет ошибку целиком {st} {p.get('miss')}")
        check(not pg.errs, f"{tag}: без ошибок {pg.errs[:2]}"); await ctx.close()
    # таблица ошибок и повтор в том же виде
    ctx, pg = await page(b, url, ZH[:3], **{WR: {"dir": "w2dt", "tonesReq": True, "n": "all"}}); await begin(pg); n = 0
    while await pg.query_selector("#qp"):
        n += 1; t = await pg.evaluate("document.querySelector('#qp').__q.card.t"); await answer(pg, *{"狗": ("猫", "gou1"), "猫": ("猫", "māo"), "茶": ("", "<b>x")}[t]); await next_q(pg); await settle(pg)
    rows = await pg.evaluate("[...document.querySelectorAll('td .muted.small')].map(x=>x.innerText).filter(x=>x.startsWith('ваш ответ'))"); await shot(pg, "итог", True)
    check(n == 3 and sorted(rows) == sorted(["ваш ответ: 猫 · gou1", "ваш ответ: - · <b>x"]), f"таблица ошибок: оба значения {rows}")
    left = await pg.evaluate("[...document.querySelectorAll('tr td:first-child')].map(x=>x.innerText).join()"); check("gǒu" not in left and "chá" not in left and not await pg.evaluate(OVERFLOW), "в таблице слева - слово без пиньиня: его спрашивали")
    await pg.click("text=/Повторить ошибки|Только ошибки/"); await settle(pg); check(await pg.evaluate("document.querySelector('#qp').__q.type") == "w2dt", "«Повторить ошибки» - в том же виде"); await ctx.close()
    # научный режим: ошибка возвращается в том же виде, даже если вид сменили шестерёнкой; повтор ошибок - тоже
    ctx, pg = await page(b, url, ZH, settings={"beta": True}, **{WR: {"dir": "w2td", "tonesReq": True, "n": "all"}}); await begin(pg)
    bad = await pg.evaluate("document.querySelector('#qp').__q.card.t"); await answer(pg, "gǒu", "")
    await next_q(pg); await settle(pg); await pg.click("#gear"); await settle(pg); await pg.click("#sheet [data-o=dir][data-v=wtd]"); await settle(pg); await pg.keyboard.press("Escape"); await settle(pg); seen = []
    while await pg.query_selector("#qp") and len(seen) < 20:
        q = await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return [q.card.t,q.type,q.card.p,q.card.d]})()"); seen.append(q[:2])
        if q[1] == "w2td": await fill(pg, q[2], q[3])
        else: await pg.fill("#ans", q[3])
        await pg.click("#chk"); await next_q(pg); await settle(pg)
    check(seen[0][1] == "w2td" and [bad, "w2td"] in seen[1:] and all(x[1] == "wtd" for x in seen[1:] if x[0] != bad), f"научный: возврат в том же виде, остальные - в новом {seen}")
    await pg.click("text=/Повторить ошибки|Только ошибки/"); await settle(pg); check(await pg.evaluate("[document.querySelector('#qp').__q.type,document.querySelector('#qp').__q.card.t].join()") == f"w2td,{bad}", "научный: «Повторить ошибки» - в том же виде")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()
    # шестерёнка посреди занятия: два ответа, а у карточки нет пиньиня; ввод иероглифов выключили - ближайший обычный, и в «Только ошибки»
    async def gear(*sel):
        await pg.click("#gear"); await settle(pg)
        for s in sel: await pg.click("#sheet " + s); await settle(pg)
        await pg.keyboard.press("Escape"); await settle(pg)
    now = "(()=>{const e=document.querySelector('#qp');return e?[e.__q.card.t,e.__q.type]:null})()"
    for d, want in (("w2td", "wtd"), ("w2dt", "wdt")):
        ctx, pg = await page(b, url, PART, **{WR: {"dir": "wtd", "tonesReq": True, "n": "all"}}); await begin(pg); await gear(f"[data-o=dir][data-v={d}]"); await pg.click("#idk"); await next_q(pg); await settle(pg); seen = []
        while q := await pg.evaluate(now): seen.append(q); await pg.click("#idk"); await next_q(pg); await settle(pg)
        check(len(seen) == 3 and all(t == (d if w in "狗猫" else want) for w, t in seen) and not pg.errs, f"вид {d} выбран посреди занятия: без пиньиня - {want} {seen}"); await ctx.close()
    ctx, pg = await page(b, url, ZH[:3], **{WR: {"dir": "w2dt", "tonesReq": True, "n": "all"}}); await begin(pg); await gear("#hzin [data-v=false]"); seen = []
    while q := await pg.evaluate(now): seen.append(q[1]); await pg.click("#idk"); await next_q(pg); await settle(pg)
    await pg.click("text=/Только ошибки/"); await settle(pg); check(seen == ["w2dt", "wtp", "wtp"] and (await pg.evaluate(now))[1] == "wtp" and not pg.errs, f"ввод иероглифов выключен посреди занятия: дальше пиньинь, и в «Только ошибки» {seen}"); await ctx.close()


async def part_mix(b, url):
    ctx, pg = await page(b, url, ZH); pairs = "import('./js/saver.js').then(m=>{ m.flushSaves(); return Object.entries(JSON.parse(localStorage.getItem('kartochki_mix_v1')||'{}')).map(([k,v])=>[k,v.n,v.s]); })"
    cat, tea = "猫 māo - кошка", "茶 chá - чай"
    for type_, a, z, want, saved in (
            ("w2td", "gǒu", "чай", [tea], 1), ("w2td", "cha2", "чай", [tea], 1), ("w2td", "cha2", "", [tea], 1), ("w2td", "māo", "чай", [cat, tea], 0), ("w2td", "gǒu", "кошка", [cat, "喵 miāo - кошка"], 0),
            ("w2td", "māo", "кошка", [cat, "喵 miāo - кошка"], 0), ("w2td", "zzz", "дом", ["zzz · дом"], 0), ("w2td", "gǒu", "дом", ["Вы написали дом"], 0), ("w2dt", "茶", "gǒu", [tea], 1), ("w2dt", "茶", "chá", [tea], 1), ("w2dt", "书", "shān", ["书 shū - книга", "山 shān - гора"], 0)):
        await pg.evaluate("localStorage.removeItem('kartochki_mix_v1')"); await ask(pg, type_); await answer(pg, a, z); got = await pg.evaluate(MX); p = await pg.evaluate(pairs)
        check(all(w in got for w in want) and len(await pg.query_selector_all("#fb .mx-c")) == len(want) and len(p) == saved and all(x[1:] == [1, 1] for x in p), f"{type_} «{a}» «{z}»: {got!r}, пары {p}")
        if type_ == "w2td" and z == "чай": await shot(pg, f"разбор-пара-{a}")
    await pg.evaluate(put_set("s", cards([ZH[0], ("是", "shì", "быть"), ("事", "shì", "дело"), ("市", "shì", "город"), ("城", "chéng", "город")]), "Набор", lang="zh")); await ask(pg, "w2td"); await answer(pg, "shi4", "город"); got = await pg.evaluate(MX)
    check(got.startswith("Вы написали 市 shì - город") and got.count(" - ") == 2, f"первой - карточка, подходящая по обоим полям {got!r}")
    await pg.evaluate(put_set("s", cards(ZH), "Набор", lang="zh")); await pg.evaluate("localStorage.removeItem('kartochki_mix_v1')"); await ask(pg, "w2td"); await answer(pg, "cha2", "чай"); await next_q(pg, "#ovr"); p = await pg.evaluate(pairs); check(not [x for x in p if x[1] > 0], f"«Засчитать»: пара отменена {p}")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_other(b, url):
    E = "kartochki_endless_opts"; on = "[...document.querySelectorAll('[data-m]')].filter(x=>x.classList.contains('on')||x.getAttribute('aria-pressed')==='true').map(x=>x.dataset.m)"
    for name, opts in (("новый пользователь", {}), ("старая настройка «Ввод» целиком", {E: {"sel": ["write"]}})):
        ctx, pg = await page(b, url, ZH, **opts); await open_(pg, "#/study/s/endless"); a = await pg.evaluate(on); m = await pg.evaluate("[...document.querySelectorAll('[data-m]')].map(x=>x.dataset.m+':'+x.innerText)")
        check("w2td" not in a and "w2dt" not in a and "w2td:пиньинь и перевод" in m and "w2dt:иероглиф и пиньинь" in m, f"«Бесконечный», {name}: новые виды есть, но выключены {a} {m[4:9]}"); await ctx.close()
    ctx, pg = await page(b, url, PART, **{E: {"ts": ["w2dt"], "tonesReq": True}}); await open_(pg, "#/study/s/endless")
    check(await pg.evaluate(on) == ["w2dt"] and await pg.evaluate("!!document.querySelector('[data-o=tonesReq]')&&!!document.querySelector('#hzin')"), "только «иероглиф и пиньинь»: под группой тоны и ввод иероглифов"); await shot(pg, "бесконечный", True)
    await pg.click("#hzin [data-v=false]"); await settle(pg); r = await pg.evaluate("[document.querySelector('[data-m=w2dt]').disabled,!!document.querySelector('.hzoff')]"); check(r == [True, True] and "w2dt" not in await pg.evaluate(on), f"ввод иероглифов выключен - вид неактивен, подсказка {r}")
    await pg.click("#hzin [data-v=true]"); await settle(pg); await pg.click("#go"); await settle(pg); seen = set()
    for _ in range(6): seen.add(await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return q.card.t+q.type})()")); await pg.click("#idk"); await next_q(pg); await settle(pg)
    check(seen == {"狗w2dt", "猫w2dt"}, f"карточки без пиньиня не спрашиваются {seen}"); check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()
    # «Бесконечный»: ошибка возвращается в том же виде
    ctx, pg = await page(b, url, ZH, **{E: {"ts": ["wtp", "wtd", "w2td"], "tonesReq": True}}); await begin(pg, "#/study/s/endless"); last, back = {}, []
    for _ in range(45):
        c, t, p, d = await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return [q.card.id,q.type,q.card.p,q.card.d]})()")
        if last.pop(c, None): back.append(t)
        if t == "w2td" and len(back) < 6: last[c] = 1; await pg.click("#idk")
        else: await pg.fill("#ans", d if t == "wtd" else p); await pg.fill("#ans2", d) if t == "w2td" else None; await pg.click("#chk")
        await next_q(pg); await settle(pg)
    check(len(back) >= 4 and set(back) == {"w2td"} and not pg.errs, f"«Бесконечный»: ошибка вернулась в том же виде {back}"); await ctx.close()
    # смешанная колода и набор фраз: подписи - по карточке, без пиньиня не спрашиваются
    ctx, pg = await page(b, url, ZH[:2], **{WR: {"dir": "w2dt", "tonesReq": True, "n": "all"}})
    await pg.evaluate(put_set("e", cards(EN[:2]), "Англ", lang="en") + ";" + put_set("n", cards([("Рим", "лишнее", "столица")]), "Не язык", lang="none") + ";" + put_set("f", cards([("我喜欢喝茶。", "wǒ xǐhuan hē chá", "Я люблю пить чай")]), "Фразы", lang="zh", phrases=True))
    await begin(pg, "#/study/s,e,n,f/write"); seen = {}
    for _ in range(9):
        q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');return e?[e.__q.card.t,[...document.querySelectorAll('#af .inlab')].map(x=>x.innerText).join()]:null})()")
        if not q: break
        seen[q[0]] = q[1]; await answer(pg, "x", "y"); await next_q(pg); await settle(pg)
    check(seen == {"狗": "ИЕРОГЛИФ,ПИНЬИНЬ", "猫": "ИЕРОГЛИФ,ПИНЬИНЬ", "我喜欢喝茶。": "ИЕРОГЛИФ,ПИНЬИНЬ", "cat": "СЛОВО,ТРАНСКРИПЦИЯ", "apple": "СЛОВО,ТРАНСКРИПЦИЯ"} and not pg.errs, f"смешанная колода {seen} {pg.errs[:1]}"); await ctx.close()
    # экзамен, ежедневный тест: новых видов нет
    ctx, pg = await page(b, url, ZH, kartochki_exam_opts={"n": "all", "match": False}); await open_(pg, "#/study/s/exam"); t = await pg.inner_text("main"); check("Ввод: пиньинь" in t and " и пиньинь" not in t and "и перевод" not in t, "экзамен: в списке видов новых нет")
    await pg.click("#go"); await settle(pg); types = []
    for _ in range(80):
        q = await pg.evaluate("(()=>{const e=document.querySelector('#qp');return e?[e.__q.type,e.__q.kind]:null})()")
        if not q: break
        types.append(q[0]); await pg.click("#chk") if q[1] == "write" else await pg.click(".opt >> nth=0")
        if await pg.query_selector("#nx"): await next_q(pg)
        await pg.wait_for_timeout(20)
    check({"wtp", "wdt", "wtd"} <= set(types) and not {"w2td", "w2dt"} & set(types), f"экзамен из {len(types)} вопросов: {sorted(set(types))}"); await ctx.close()
    # резервная копия
    ctx, pg = await page(b, url, ZH, **{WR: {"dir": "w2dt", "tonesReq": False, "n": "all"}, E: {"ts": ["wtp", "w2td", "w2dt"], "tonesReq": True}}); await open_(pg, "#/")
    r = await pg.evaluate("""async k=>{ const m=await import('./js/backup.js'); const d=JSON.parse(JSON.stringify(await m.makeBackup())); k.forEach(x=>localStorage.removeItem(x)); await m.restoreBackup(new File([JSON.stringify(d)],'k.json')); return k.map(x=>JSON.parse(localStorage.getItem(x))); }""", [WR, E])
    check(isinstance(r[0], dict) and r[0]["dir"] == "w2dt" and r[0]["tonesReq"] is False and r[1]["ts"] == ["wtp", "w2td", "w2dt"], f"резервная копия: режим и виды вопросов восстановлены {r}"); check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


PARTS = {"form": part_form, "screen": part_screen, "verdict": part_verdict, "keys": part_keys, "count": part_count, "mix": part_mix, "other": part_other, "webkit": None}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with server() as url:
            for k in sys.argv[1:] or list(PARTS):
                print(f"--- {k}")
                if PARTS[k]: await PARTS[k](b, url); continue
                wk = await p.webkit.launch(); await part_keys(wk, url); await part_screen(wk, url); await wk.close()
        await b.close()
    sys.exit(check.finish("Два ответа на один вопрос"))

if __name__ == "__main__": asyncio.run(main())
