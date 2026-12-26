"""Перевод неверного ответа и запоминание перепутанных карточек (версия 3.0, js/mix.js).

1. choice: блок «Вы выбрали» для каждого вида вопроса с вариантами - китайский, английский, «не язык», несколько наборов (одинаковые
   карточки - одна, одно значение у разных - до двух); верный ответ, тоны, «вспомни сам», «Не знаю» - без блока.
2. write: «Вы написали» - другая карточка колоды (пиньинь, перевод, слово) или только введённое.
3. other: «Числа» (в другой записи) и «Предложения» (фраза, пиньинь, перевод).
4. tables: экзамен во время вопросов ничего не показывает, в таблицах ошибок ответ с переводом.
5. speed: 2000 карточек - показ ответа не задерживается; ошибка подбора не мешает ответу.
6. pairs: meta/mix - ключ, счётчики, ввод и «Подбор», «засчитать», длинные термины, предел 300, резервная копия, гость.

    python tests/test_mix.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import IPHONE, OVERFLOW, Checks, demo_page, launch, put_set, server
from fakefb import device, fake_site, server_get, uid_of

check = Checks()
SHOTS = os.environ.get("SHOTS")
P390 = {"width": 390, "height": 700}
ZH = [("你好", "nǐ hǎo", "привет"), ("狗", "gǒu", "собака"), ("猫", "māo", "кошка"), ("茶", "chá", "чай"), ("书", "shū", "книга"), ("山", "shān", "гора")]
EN = [("apple", "ˈæpl", "яблоко"), ("cat", "kæt", "кот"), ("dog", "dɒɡ", "собака"), ("house", "haʊs", "дом")]
NO = [("Мадрид", "", "столица Испании"), ("Рим", "", "столица Италии"), ("Париж", "", "столица Франции"), ("Осло", "", "столица Норвегии")]
cards = lambda rows, pre="c": [{"id": f"{pre}{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(rows)]
MX = "(()=>{const m=document.querySelector('#fb .mx');return m?m.innerText.replace(/\\s+/g,' ').trim():''})()"


async def shot(pg, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await pg.evaluate("scrollTo(0,99999)"); await settle(pg); await pg.screenshot(path=os.path.join(SHOTS, name + ".png"))


async def ask(pg, url, sets, type_, card, cfg="{}", ids=None):
    """Один вопрос вида type_ о карточке card (термин) - без экрана настроек."""
    await pg.goto(url + "#/")
    for sid, lang, rows in sets: await pg.evaluate(put_set(sid, cards(rows, sid), sid, lang=lang))
    await pg.evaluate("localStorage.setItem('kartochki_settings',JSON.stringify({sayAsk:false,nOpts:'8'}))")   # 8 вариантов: нужный ответ всегда среди них
    await pg.evaluate(f"history.replaceState(null,'','#/set/{sets[0][0]}')"); await pg.reload(); await settle(pg)
    await pg.evaluate("""([ids,type,t,cfg])=>Promise.all([import('./js/quiz.js'),import('./js/deck.js')]).then(async([q,d])=>{ const deck=await d.loadDeck(ids); const c=deck.cards.find(x=>x.t===t);
      window.__deck=deck; const w={wt:'wdt',wd:'wtd',wp:'wtp'}[type]; q.runQuiz(deck,{next:i=>i?null:q.makeQ(w||type,c,deck),total:1,onFinish(){},...eval('('+cfg+')')}); })""",
                      [ids or ",".join(s[0] for s in sets), type_, card, cfg]); await settle(pg)
    if not await pg.query_selector("#qp"): check(False, f"вопрос {type_} о {card} не открылся {pg.errs[:2]}")


async def pick(pg, value):
    await pg.evaluate("v=>{ const o=document.querySelector('#qp').__q.options; const k=v==null?o.findIndex(x=>x!==document.querySelector('#qp').__q.ans):o.indexOf(v); document.querySelector(`.opt[data-k='${k}']`).click(); }", value)
    await settle(pg); return await pg.evaluate(MX)


async def part_choice(b, url):
    ctx, pg = await demo_page(b, P390, True)
    zh, en, no = ("zh1", "zh", ZH), ("en1", "en", EN), ("no1", "none", NO)
    for sets, type_, card, wrong, want in (
            ([zh], "td", "狗", "кошка", "Вы выбрали 猫 māo - кошка"), ([zh], "dt", "狗", "猫", "Вы выбрали 猫 māo - кошка"), ([zh], "tp", "狗", "chá", "Вы выбрали 茶 chá - чай"),
            ([zh], "pt", "狗", "书", "Вы выбрали 书 shū - книга"), ([zh], "lt", "狗", "山", "Вы выбрали 山 shān - гора"), ([zh], "ld", "狗", "гора", "Вы выбрали 山 shān - гора"),
            ([en], "td", "cat", "собака", "Вы выбрали dog"), ([en], "dt", "cat", "dog", "Вы выбрали dog"), ([no], "td", "Рим", "столица Испании", "Вы выбрали Мадрид - столица Испании"), ([no], "dt", "Рим", "Осло", "Вы выбрали Осло - столица Норвегии")):
        await ask(pg, url, sets, type_, card); got = await pick(pg, wrong)
        good = got.startswith(want) and (sets[0] is not en or "собака" in got) and not await pg.evaluate(OVERFLOW)
        spk = await pg.evaluate("[document.querySelectorAll('#fb .mx .spk').length,document.querySelectorAll('#fb .mx .hw').length]")
        check(good and spk[1] == 0 and (spk[0] == 1 or sets[0] is no), f"{sets[0][1]} {type_}: {got!r} {spk}")
        if type_ == "td": await shot(pg, f"выбрали-{sets[0][1]}")
    s = await pg.evaluate("(()=>{const m=document.querySelector('.mx'),f=m.closest('.fb');const a=m.getBoundingClientRect(),b=f.getBoundingClientRect();const c=getComputedStyle(m);return {l:a.left-b.left,r:b.right-a.right,b:b.bottom-a.bottom,line:c.borderTopWidth,after:!!(f.querySelector('.reveal-card').compareDocumentPosition(m)&4)}})()")
    check(s["after"] and s["line"] == "1px" and max(s["l"], s["r"], s["b"]) <= 2.5, f"блок под правильным ответом, отделён линией, до краёв плашки {s}")
    # несколько наборов: одинаковые карточки - одна, одно значение у разных карточек - до двух
    two = [("a", "zh", ZH), ("b", "zh", [("猫", "māo", "кошка"), ("鱼", "yú", "рыба"), ("小猫", "xiǎomāo", "кошка"), ("大猫", "dàmāo", "кошка")])]
    await ask(pg, url, two, "td", "狗"); got = await pick(pg, "кошка")
    check(got.count("猫") == 2 and "小猫" in got and "大猫" not in got, f"несколько наборов: без повторов и не больше двух: {got!r}")
    await ask(pg, url, [zh, en, no], "td", "cat"); got = await pick(pg, None); check(got.startswith("Вы выбрали") and not any(c in got for c, *_ in ZH + NO), f"смешанное занятие: карточка своего типа {got!r}")
    # без второго блока
    await ask(pg, url, [zh], "td", "狗"); check(await pick(pg, "собака") == "", "верный ответ - без второго блока")
    await ask(pg, url, [zh], "tone", "狗"); check(await pick(pg, None) == "" and "Неверно" in await pg.inner_text("#fb"), "тоны - без второго блока")
    await ask(pg, url, [zh], "rct", "狗"); await pg.click("#rshow"); await pg.click("[data-rg='0']"); await settle(pg); check(await pg.evaluate(MX) == "" and await pg.query_selector("#fb .fb") is not None, "«вспомни сам» - без второго блока")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_write(b, url):
    ctx, pg = await demo_page(b, P390, True); zh, en, no = ("zh1", "zh", ZH), ("en1", "en", EN), ("no1", "none", NO)
    for sets, type_, card, typed, want in (
            ([zh], "wp", "狗", "mao1", "Вы написали 猫 māo - кошка"), ([zh], "wp", "狗", "māo", "Вы написали 猫 māo - кошка"), ([zh], "wd", "狗", "Кошка", "Вы написали 猫 māo - кошка"),
            ([zh], "wt", "狗", "猫", "Вы написали 猫 māo - кошка"), ([zh], "wd", "狗", "телевизор", "Вы написали телевизор"), ([zh], "wd", "狗", "<b>x</b>", "Вы написали <b>x</b>"),
            ([en], "wt", "cat", "a Dog", "Вы написали dog"), ([en], "wd", "cat", "дом", "Вы написали house"), ([no], "wt", "Рим", "Осло", "Вы написали Осло - столица Норвегии")):
        await ask(pg, url, sets, type_, card); await pg.fill("#ans", typed); await pg.click("#chk"); await settle(pg); got = await pg.evaluate(MX)
        check(got.startswith(want) and not await pg.evaluate(OVERFLOW), f"{sets[0][1]} {type_} «{typed}»: {got!r}")
    await ask(pg, url, [zh], "wd", "狗"); await pg.click("#idk"); await settle(pg); check(await pg.evaluate(MX) == "", "«Не знаю» - без второго блока")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_other(b, url):
    ctx, pg = await demo_page(b, P390, True); await pg.goto(url + "#/"); await settle(pg)
    async def num(t, n):
        await pg.evaluate("([t,n])=>Promise.all([import('./js/quiz.js'),import('./js/numbers.js')]).then(([q,m])=>{ q.runQuiz({cards:m.NUM_CARDS,noStar:true,title:'x',idsStr:''},{next:i=>i?null:m.makeNumQ(t,m.NUM_CARDS[n]),total:1,onFinish(){}}); })", [t, n]); await settle(pg)
    zh = await pg.evaluate("import('./js/numbers.js').then(m=>m.NUM_CARDS.map(c=>c.t))")
    for t in ("ncz", "nzc"):
        await num(t, 14); got = await pick(pg, None); v = await pg.evaluate("document.querySelector('#qp').__q.options.find((x,k)=>document.querySelector(`.opt[data-k='${k}']`).classList.contains('wrong'))")
        n = zh.index(v) if t == "ncz" else int(v); check(got.startswith(f"Вы выбрали {zh[n]} ") and got.endswith(f"- {n}"), f"«Числа» {t}: {got!r}"); await shot(pg, f"выбрали-{t}")
    for typed, want in (("40", "Вы написали 四十 sìshí - 40"), ("777", "Вы написали 777")):
        await num("nrp", 14); await pg.fill("#ans", typed); await pg.click("#chk"); await settle(pg); got = await pg.evaluate(MX); check(got == want, f"«Числа», ввод {typed}: {got!r}")
    for keys, want in (("四十", "Вы собрали 四十 sìshí - 40"), ("四四", "Вы собрали 四四")):
        await num("nb", 14)
        for ch in keys: await pg.click(f"#af .keypad button:has-text('{ch}')")
        await pg.click("#chk"); await settle(pg); got = await pg.evaluate(MX); check(got == want, f"«Числа», сборка {keys}: {got!r}")
    await shot(pg, "собрали")
    # «Предложения»
    for t in ("tr", "reply", "build"):
        await pg.evaluate("""t=>Promise.all([import('./js/quiz.js'),import('./js/phrases.js')]).then(async([q,m])=>{ const bank=await m.loadBank(); const u=t==='reply'?bank.pairs[3]:bank.sents.find(x=>x.words.length>4); window.__bank=bank;
          q.runQuiz({cards:[],noStar:true,title:'x',idsStr:''},{next:i=>i?null:m.makePhQ(t,m.phCard(u),{bank,pool:bank.sents,pairs:bank.pairs,isKnown:()=>true}),total:1,onFinish(){}}); })""", t); await settle(pg)
        if t == "build":
            await pg.click("#php [data-ti] >> nth=0"); await pg.click("#chk"); await settle(pg); check(await pg.evaluate(MX) == "", "«Предложения», сборка: второго блока нет"); continue
        got = await pick(pg, None)
        ok = await pg.evaluate("""([got,t])=>{ const q=document.querySelector('#qp').__q, k=[...document.querySelectorAll('.opt')].findIndex(x=>x.classList.contains('wrong')), v=q.options[k]; const u=window.__bank.sents.find(x=>t==='tr'?x.ru===v:x.text===v);
          return !!u&&got.includes(u.text)&&got.includes(u.ru)&&/[āáǎàēéěèīíǐìōóǒòūúǔù]/.test(got)&&got.startsWith('Вы выбрали') }""", [got, t])
        check(ok and not await pg.evaluate(OVERFLOW), f"«Предложения» {t}: {got!r}"); await shot(pg, f"выбрали-{t}")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_tables(b, url):
    ctx, pg = await demo_page(b, P390, True)
    async def go(mode, key, opts):
        await pg.goto(url + "#/"); await pg.evaluate(put_set("z", cards(ZH), "Набор", lang="zh") + f";localStorage.setItem('{key}',JSON.stringify({json.dumps(opts)}));localStorage.setItem('kartochki_settings',JSON.stringify({{sayAsk:false,test:true}}))")
        await pg.evaluate(f"history.replaceState(null,'','#/{mode}')"); await pg.reload(); await settle(pg)
        if await pg.query_selector("#go"): await pg.click("#go"); await settle(pg)
    for mode, key, opts in (("study/z/exam", "kartochki_exam_opts", {"n": "all", "match": False}), ("study/z/test", "kartochki_test_opts", {"dir": "td", "n": "all"}), ("daily", "kartochki_daily_opts", {})):
        await go(mode, key, opts); seen = []; quiet = True
        for _ in range(140):
            q = await pg.evaluate("(()=>{const q=document.querySelector('#qp')&&document.querySelector('#qp').__q;return q?{kind:q.kind,type:q.type}:null})()")
            if not q: break
            if q["kind"] == "choice":
                await pg.evaluate("late=>{const q=document.querySelector('#qp').__q; const k=q.options.findIndex(x=>late?x===q.ans:x!==q.ans); document.querySelector(`.opt[data-k='${k}']`).click(); }", len(seen) > 30)
                if "exam" in mode: quiet &= not await pg.query_selector(".mx,.reveal-card")
            elif q["kind"] == "write": await pg.fill("#ans", "кошка"); await pg.click("#chk")
            elif q["kind"] == "recall": await pg.click("#rshow"); await pg.click("[data-rg='0']")
            else: break
            seen.append(q["type"]); await next_q(pg) if await pg.query_selector("#nx") else None; await settle(pg)
        t = await pg.evaluate("[...document.querySelectorAll('td span')].map(x=>x.innerText.trim()).filter(x=>x.startsWith('ваш ответ'))")
        full = [x for x in t if " - " in x]
        check(len(seen) >= 4 and len(full) >= 3 and quiet and not await pg.evaluate(OVERFLOW), f"{mode}: таблица ошибок с переводом ({len(seen)} вопросов {seen[-3:]}; {len(full)} из {len(t)}), во время экзамена пусто: {full[:2]}"); await shot(pg, "таблица-" + mode.replace("/", "-"))
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_speed(b, url):
    ctx, pg = await demo_page(b, P390, True); rows = [(chr(0x4E00 + 7 * k), ["mā", "má", "mǎ", "mà"][k % 4], f"слово номер {k}; значение {k}") for k in range(2000)]
    cdp = await ctx.new_cdp_session(pg)
    await ask(pg, url, [("big", "zh", rows)], "wd", rows[5][0]); await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    RUN = """()=>{ const t=performance.now(); document.querySelector('#chk').click(); return performance.now()-t; }"""   # для сравнения - верный ответ: подбора нет
    await pg.fill("#ans", "слово номер 5; значение 5"); base = await pg.evaluate(RUN); await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    await ask(pg, url, [("big", "zh", rows)], "wd", rows[5][0]); await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4}); await pg.fill("#ans", "значение 1999")
    r = await pg.evaluate("""()=>new Promise(d=>{ let long=0; new PerformanceObserver(l=>l.getEntries().forEach(e=>long=Math.max(long,e.duration))).observe({entryTypes:['longtask']});
      const t=performance.now(); document.querySelector('#chk').click(); const shown=performance.now()-t; const f=()=>{ if(document.querySelector('.mx')) setTimeout(()=>d({shown,total:performance.now()-t,long}),60); else setTimeout(f,5); }; f(); })""")
    check((await pg.evaluate(MX)).endswith("слово номер 1999; значение 1999") and r["shown"] < base + 25, f"2000 карточек, процессор ×4: ответ показан за {r['shown']:.0f} мс (верный - {base:.0f}), перевод - через {r['total']:.0f} мс, самая долгая задача {r['long']:.0f} мс")
    await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    # подбор сломан - ответ всё равно показан
    await ask(pg, url, [("zh1", "zh", ZH)], "wd", "狗"); await pg.evaluate("Object.defineProperty(window.__deck.cards[3],'d',{get(){ throw new Error('сломано') }})"); pg.errs.clear()
    await pg.fill("#ans", "кошка"); await pg.click("#chk"); await settle(pg)
    check(await pg.query_selector("#nx") is not None and "собака" in await pg.inner_text("#fb") and not any("JS" in e for e in pg.errs), f"ошибка подбора не мешает ответу и «Далее»")
    await ctx.close()


async def part_pairs(b, _):
    A = "mix@example.com"; U = uid_of(A); M = f"users/{U}/meta/mix"
    long_ = "很" * 41
    rows = ZH + [(long_, "hěn", "очень длинное"), ("喵", "miāo", "кошка")]
    data = {"sets/s": {"title": "Набор", "lang": "zh", "ownerId": U, "public": False, "shared": False, "createdAt": 1, "updatedAt": 1, "cards": cards(rows)}, f"users/{U}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"},
            M: {"pairs": {f"a{k}|b{k}": {"a": f"a{k}", "b": f"b{k}", "k": "en", "n": 1, "s": 0, "at": 100 + k} for k in range(299)}}}
    with fake_site() as url:
        ctx, pg = await device(b, url, data, user=A)
        async def one(type_, card, do):
            await pg.goto(url + "#/set/s"); await settle(pg)
            await pg.evaluate("""([type,t])=>Promise.all([import('./js/quiz.js'),import('./js/deck.js')]).then(async([q,d])=>{ const deck=await d.loadDeck('s'), c=deck.cards.find(x=>x.t===t), w={wd:'wtd'}[type];
              q.runQuiz(deck,{next:i=>i?null:q.makeQ(w||type,c,deck),total:1,onFinish(){}}); })""", [type_, card]); await pg.wait_for_selector("#qp"); await do(); await settle(pg)
        async def choose(v): await pg.evaluate("v=>{ const q=document.querySelector('#qp').__q; let k=q.options.indexOf(v); if(k<0){ k=q.options.findIndex(x=>x!==q.ans); q.options[k]=v; } document.querySelector(`.opt[data-k='${k}']`).click(); }", v)
        async def write(v): await pg.fill("#ans", v); await pg.click("#chk")
        async def saved():
            await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(250); return (await server_get(pg)).get(M, {}).get("pairs", {})
        await one("dt", "狗", lambda: choose("猫")); before = (await server_get(pg))[M]["pairs"]; check("狗|猫" not in before, "сразу после ответа в базу не пишется")
        key = "|".join(sorted(["狗", "猫"])); s = await saved(); v = s.get(key, {})
        check(v.get("n") == 1 and v.get("s") == 0 and v.get("k") == "zh" and [v["a"], v["b"]] == sorted(["狗", "猫"]) and v.get("at", 0) > 20000, f"выбор: пара записана {v}")
        await one("dt", "猫", lambda: choose("狗")); v = (await saved())[key]; check(v["n"] == 2 and v["s"] == 0, f"наоборот - та же пара {v}")
        await one("wd", "书", lambda: write("гора")); k2 = "|".join(sorted(["书", "山"])); s = await saved(); check(s.get(k2, {}).get("s") == 1, f"ввод: s прибавлен {s.get(k2)}")
        check(len(s) == 300 and "a0|b0" not in s and "a1|b1" in s, f"не больше 300 пар, лишняя - самая старая ({len(s)})")
        n0 = len(s); await one("td", "狗", lambda: choose("кошка")); check((await saved())[key]["n"] == 2, "одно значение у двух карточек - пара не записывается")
        await one("dt", "狗", lambda: choose(long_)); s = await saved(); check(not any(long_ in k for k in s), "длинные термины не записываются")
        async def ovr(): await write("чай"); await settle(pg); await pg.evaluate("document.querySelector('#ovr').click()")
        await one("wd", "书", ovr); s = await saved(); check("|".join(sorted(["书", "茶"])) not in s, "«засчитать» - пара не записана")
        # «Подбор»
        await pg.evaluate("location.hash='#/study/s/match'"); await pg.wait_for_selector(".mt"); await settle(pg)
        pair = await pg.evaluate("""()=>{ const T=%s; const all=[...document.querySelectorAll('.mt')], f=x=>all.find(b=>b.innerText.split('\\n').some(l=>l.trim()===x)); const has=T.filter(c=>f(c[0])&&f(c[2])&&[...c[0]].length<9&&c[2]!=='кошка'); f(has[0][0]).click(); f(has[1][2]).click(); return [has[0][0],has[1][0]]; }""" % json.dumps(rows))
        s0 = s; s = await saved(); k3 = "|".join(sorted(pair)); check(s.get(k3, {}).get("s", 0) == s0.get(k3, {}).get("s", 0) + 1, f"«Подбор»: пара {k3} записана как неслучайная {s.get(k3)}")
        # резервная копия: туда и обратно, без удвоения
        r = await pg.evaluate("""async()=>{ const m=await import('./js/backup.js'); const d=await m.makeBackup(); const same=m.mixDiff(d.mix,d.mix), all=m.mixDiff({},d.mix);
          const bad=m.mixDiff({},{x:{a:'<b>',b:'y',k:'zh',n:2,s:9,at:1e9},y:5,z:{a:'',b:'q',k:'zh',n:1},w:{a:'p',b:'q',k:'zh<',n:1}}); return {n:Object.keys(d.mix||{}).length,same:Object.keys(same).length,all:Object.keys(all).length,bad}; }""")
        check(r["n"] == len(s) and r["same"] == 0 and r["all"] == r["n"] and list(r["bad"]) == ["<b>|y"] and r["bad"]["<b>|y"]["s"] == 2, f"копия: {r['n']} пар, повтор ничего не меняет, мусор отброшен {r['bad']}")
        check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()
        # гость: пары остаются в браузере
        ctx, pg = await device(b, url, {"sets/s": {**data["sets/s"], "public": True}}); await one("dt", "狗", lambda: choose("猫"))
        await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); g = await pg.evaluate("JSON.parse(localStorage.getItem('kartochki_mix_v1')||'{}')"); check(g.get(key, {}).get("n") == 1, f"гость: пара в браузере {g}"); await ctx.close()


PARTS = {"choice": part_choice, "write": part_write, "other": part_other, "tables": part_tables, "speed": part_speed, "pairs": part_pairs}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with server() as url:
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url)
        await b.close()
    sys.exit(check.finish("Перевод неверного ответа"))

if __name__ == "__main__": asyncio.run(main())
