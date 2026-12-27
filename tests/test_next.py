"""«Далее» внизу экрана и стрелка на нажатом варианте (версия 3.0).

1. layout: 390 и 402 px (высота 700) и компьютер, 4, 6 и 8 вариантов, длинные переводы, иероглифы с прописью и пиньинем: «Далее» видна
   сразу после ответа и стоит у нижнего края, нажатый вариант (в том числе самый нижний) и его стрелка видны целиком, варианты
   не меняют высоту и не сдвигаются, текст не заходит под «пилюлю», иероглифы не обрезаны, ничего не вылезает за край.
2. modes: во всех тренажёрах кнопка на всю ширину; прокрутка до конца её не поднимает; «засчитать» - отдельной строкой;
   оценки «вспомни сам» закреплены; у «Карточек» кнопка прежняя; новый вопрос - с начала страницы.
3. guard: первые 350 мс после ответа нажатие «Далее» и стрелки не срабатывает, клавиши - сразу; стрелка = «Далее».
4. exam: стрелка на выбранном варианте отправляет ответ, выбор можно менять, галочек и крестиков нет.
5. bars: плашки (#toast, #upd, #errbar) не закрывают «Далее».
6. webkit: нажатие по краю зоны, фокус без обводки, клавиатура и закреплённая кнопка.

    python tests/test_next.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from settle import settle
from helpers import DEMO_CONFIG, OVERFLOW, Checks, demo_page, launch, put_set, server
from smoke_test import STUB

check = Checks()
SHOTS = os.environ.get("SHOTS")
P390, P402, PC = {"width": 390, "height": 700}, {"width": 402, "height": 700}, {"width": 1200, "height": 850}
ZH = [("你好", "nǐ hǎo", "привет"), ("图书馆", "túshūguǎn", "библиотека; читальный зал в университете"), ("自行车", "zìxíngchē", "велосипед"),
      ("我", "wǒ", "я"), ("不客气", "bú kèqi", "не за что, пожалуйста (вежливый ответ на благодарность)"), ("公共汽车", "gōnggòng qìchē", "городской автобус, общественный транспорт"),
      ("对不起", "duìbuqǐ", "извините"), ("现在", "xiànzài", "сейчас, в настоящее время, теперь - о том, что происходит в момент речи"),
      ("朋友", "péngyou", "друг"), ("商店", "shāngdiàn", "магазин")]
SHORT = [("一", "yī", "один"), ("你们", "nǐmen", "вы"), ("学生", "xuésheng", "ученик"), ("中国人", "zhōngguórén", "китаец"), ("老师", "lǎoshī", "учитель"),
         ("漂亮", "piàoliang", "красивый"), ("床", "chuáng", "кровать"), ("装", "zhuāng", "грузить"), ("双", "shuāng", "пара")]
LONG = [(f"Термин {k}", "", f"Очень длинное определение номер {k}: " + "подробное объяснение понятия со всеми оговорками и примерами, " * (1 + k % 3)) for k in range(9)]
EN = [("apple", "ˈæpl", "яблоко"), ("extraordinarily", "ɪkˈstrɔːdnrəli", "чрезвычайно, необыкновенно"), ("to look forward to", "", "ждать с нетерпением"), ("cat", "kæt", "кот"),
      ("responsibility", "rɪˌspɒnsəˈbɪləti", "ответственность"), ("dog", "dɒɡ", "собака"), ("house", "haʊs", "дом"), ("water", "ˈwɔːtə", "вода")]


def cards(rows): return [{"id": f"c{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(rows)]


SETS = {"zh": (ZH, "zh"), "short": (SHORT, "zh"), "long": (LONG, "none"), "en": (EN, "en")}

# всё о последнем ответе: где вариант, стрелка, «Далее», текст
GEO = r"""k=>{ const r=e=>{const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}};
  const w=document.querySelectorAll('.optwrap')[k], nx=document.querySelector('#nx'), pill=w.querySelector('.optnx i'), ot=w.querySelector('.ot');
  const rg=document.createRange(); rg.selectNodeContents(ot);
  const clip=ot.getBoundingClientRect().right, right=Math.max(...[...rg.getClientRects()].map(x=>Math.min(x.right,clip)),0);
  const z=ot.querySelector('.ohz'), y=ot.querySelector('.opy'), ob=w.querySelector('.opt').getBoundingClientRect(), tb=(ot.querySelector('.ohp')||ot).getBoundingClientRect();
  const fs=e=>parseFloat(getComputedStyle(e).fontSize), text=[...ot.querySelectorAll('*')].filter(e=>!e.closest('.opy')&&e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())&&e.offsetParent);
  // слово из латиницы (пиньинь) разорвано посередине: буквы одного слова на разных строках. Не помещается целиком даже самым мелким
  // шрифтом (13px, NX_MIN в hanzi.js: длинное слово в две колонки) - перенос внутри слова задуман
  const cx=document.createElement('canvas').getContext('2d'); cx.font=`${getComputedStyle(ot).fontWeight} 13px ${getComputedStyle(ot).fontFamily}`;
  const tight=!ot.querySelector('[class^="t"]')&&ot.innerText.split(/\s+/).some(v=>cx.measureText(v).width>ot.clientWidth);
  const broken=(()=>{ if(z||tight) return false; const nd=[]; const tw=document.createTreeWalker(ot,4); while(tw.nextNode()) nd.push(tw.currentNode); let top=null; for(const n of nd){ if(ot.classList.contains('syl')) top=null; for(let i=0;i<n.data.length;i++){ if(/\s/.test(n.data[i])){ top=null; continue; }
    const q=document.createRange(); q.setStart(n,i); q.setEnd(n,i+1); const x=q.getBoundingClientRect(); if(!x.height) continue; if(top!=null&&Math.abs(x.top-top)>8&&!/[-;,]/.test(n.data[i-1]||'')) return true; top=x.top; } } return false; })();
  return {broken,nx:r(nx),pill:pill&&r(pill),zone:pill&&r(w.querySelector('.optnx')),opt:r(w),right,H:innerHeight,W:document.documentElement.clientWidth,top:document.querySelector('header').getBoundingClientRect().bottom,
    nxTop:document.querySelector('#nxw').getBoundingClientRect().top, cutHz:!!z&&(z.scrollWidth>z.clientWidth+1||w.classList.contains('cut')||tb.top<ob.top||tb.bottom>ob.bottom), cutPy:!!y&&(()=>{ const q=document.createRange(); q.selectNodeContents(y); const a=q.getBoundingClientRect(), b=y.getBoundingClientRect(); return a.right>b.right+.6||a.bottom>ob.bottom; })(),
    minFs:Math[z?'max':'min'](...(text.length?text:[ot]).map(fs)), inside:tb.top>=ob.top-1&&tb.bottom<=ob.bottom+1, heights:[...document.querySelectorAll('.opt')].map(o=>o.getBoundingClientRect().height),
    tops:[...document.querySelectorAll('.opt')].map(o=>o.getBoundingClientRect().top+scrollY), over:%s} }""" % OVERFLOW


async def phone(browser, size, dark=False, mobile=True, **settings):
    ctx, pg = await demo_page(browser, size, mobile)
    await pg.emulate_media(color_scheme="dark" if dark else "light")
    return ctx, pg
async def start(pg, url, set_id, mode="test", opts=None, key="kartochki_test_opts", **settings):
    rows, lang = SETS[set_id]
    await pg.goto(url + "#/")
    await pg.evaluate(put_set(set_id, cards(rows), "Набор", lang=lang) + ";" +
                      f"localStorage.setItem('kartochki_settings',JSON.stringify({json.dumps(settings)}));localStorage.setItem({json.dumps(key)},JSON.stringify({json.dumps(opts or {})}))")
    await pg.evaluate(f"history.replaceState(null,'','#/study/{set_id}/{mode}')"); await pg.reload(); await settle(pg)
    if await pg.query_selector("#go"): await pg.click("#go"); await settle(pg)


async def still(pg):
    """Плавная прокрутка закончилась: положение страницы не меняется."""
    await pg.evaluate("()=>new Promise(d=>{ let y=-1,n=0; const f=()=>{ if(scrollY===y){ if(++n>6) return d(); } else { n=0; y=scrollY; } requestAnimationFrame(f); }; f(); })")
    await settle(pg)


async def next_real(pg, sel="#nx"):
    """Нажатие пальцем или мышью, когда защита от двойного нажатия уже закончилась."""
    await pg.wait_for_timeout(360); await pg.click(sel); await settle(pg)


async def shot(pg, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); await pg.screenshot(path=os.path.join(SHOTS, name + ".png"))


def geo_bad(g, before, two=False):
    """Список нарушений вида после ответа."""
    bad = []
    if not (g["nx"]["b"] <= g["H"] + .5 and g["nx"]["b"] >= g["H"] - 20): bad.append(f"«Далее» не у нижнего края: {g['nx']['b']:.0f} из {g['H']}")
    if g["nx"]["h"] < 54 or g["nx"]["w"] < min(g["W"], 860) - 33: bad.append(f"«Далее» {g['nx']['w']:.0f}×{g['nx']['h']:.0f}")
    if g["opt"]["b"] > g["nxTop"] + 1: bad.append(f"вариант под кнопкой: {g['opt']['b']:.0f} > {g['nxTop']:.0f}")
    if g["opt"]["t"] < g["top"] - 1 and g["opt"]["h"] < 300: bad.append("вариант под шапкой")
    if not g["pill"]: bad.append("нет стрелки"); return bad
    p = g["pill"]
    if abs(p["h"] - 22) > .6 or not ((36 <= p["w"] <= 44) if two else (abs(p["w"] - 62) < 1)): bad.append(f"«пилюля» {p['w']:.0f}×{p['h']:.0f}")
    if not 55.5 <= g["zone"]["w"] <= 96.5 or abs(g["zone"]["h"] - g["opt"]["h"]) > 1: bad.append(f"зона нажатия {g['zone']['w']:.0f}×{g['zone']['h']:.0f}")
    if g["right"] > p["l"] - 7: bad.append(f"текст под «пилюлей»: {g['right']:.0f} > {p['l']:.0f}-8")
    if g["cutHz"]: bad.append("иероглиф обрезан")
    if g["broken"]: bad.append("слово разорвано")
    if g["cutPy"]: bad.append("пиньинь обрезан")
    if g["minFs"] < 12.9: bad.append(f"шрифт {g['minFs']}")
    if not g["inside"]: bad.append("текст выше или ниже варианта")
    for f, what in (("heights", "высота вариантов"), ("tops", "положение вариантов")):
        if any(abs(a - c) > .1 for a, c in zip(before[f], g[f])): bad.append(f"{what} {before[f]} → {g[f]}")
    if g["over"]: bad.append("шире экрана")
    return bad


BEFORE = """()=>({heights:[...document.querySelectorAll('.opt')].map(o=>o.getBoundingClientRect().height),tops:[...document.querySelectorAll('.opt')].map(o=>o.getBoundingClientRect().top+scrollY),
  two:!!document.querySelector('.opts.two')&&innerWidth<700, nx:!!document.querySelector('#nxw>*'), empty:getComputedStyle(document.querySelector('#nxw')).display, y:scrollY, n:document.querySelectorAll('.opt').length})"""


async def part_layout(p, b, url, sizes):
    cases = [("zh", "td", {}), ("zh", "dt", {}), ("zh", "dt", {"hwMode": "swap"}), ("short", "dt", {}), ("short", "pt", {}), ("zh", "tp", {}), ("short", "tp", {}), ("long", "td", {}), ("en", "dt", {})]
    for size, name in sizes:
        ctx, pg = await phone(b, size, dark=size is P402, mobile=size is not PC)
        for set_id, dir_, st in cases:
            for n in ("4", "6", "8") if size is not P402 else ("6",):
                bad = []; seen = 0; blank = True
                await start(pg, url, set_id, opts={"dir": dir_, "n": "all"}, nOpts=n, sayAsk=False, **st)
                for i in range(4):
                    if not await pg.query_selector(".opt"): break
                    was = await pg.evaluate(BEFORE); blank &= not was["nx"] and was["empty"] == "none" and was["y"] == 0
                    k = was["n"] - 1 if i < 2 else i % was["n"]
                    await pg.click(f".opt[data-k='{k}']"); await still(pg); seen += 1
                    g = await pg.evaluate(GEO, k); e = geo_bad(g, was, was["two"]); bad += [f"вариант {k + 1}: {x}" for x in e]
                    if i in (0, 3) and n == "6" or e: await shot(pg, f"{name}-{set_id}-{dir_}{st.get('hwMode', '')}-{n}-{i}{'-bad' if e else ''}")
                    await pg.keyboard.press("Enter"); await settle(pg, 30)
                check(seen >= 4 and not bad and blank and not pg.errs, f"[{name}] {set_id} {dir_} {st.get('hwMode', '')} · {n} вариантов: вид после ответа ({seen}) {bad[:3]} {pg.errs[:1]}")
        await ctx.close()


BOX = """()=>{ const r=document.querySelector('#nx,#nxw .grades').getBoundingClientRect(); window.scrollTo(0,99999); const e=document.querySelector('#nx,#nxw .grades').getBoundingClientRect(), fb=document.querySelector('#fb').getBoundingClientRect();
  return {b:r.bottom,w:r.width,l:r.left,end:e.bottom,fb:fb.bottom,t:e.top,H:innerHeight,W:document.documentElement.clientWidth,y:scrollY,over:%s} }""" % OVERFLOW


async def pinned(pg, name, full=True):
    g = await pg.evaluate(BOX)
    ok = g["H"] - 20 <= g["b"] <= g["H"] and abs(g["end"] - g["b"]) < 1 and g["fb"] <= g["t"] + 1 and g["w"] >= min(g["W"], 860) - 33 and not g["over"]
    check(ok, f"{name}: закреплена внизу на всю ширину, в конце страницы не поднимается, разбор не остаётся под ней {g if not ok else ''}")


async def part_tight(p, b, url):
    """Две колонки, длинное слово: переносится, но не заходит под стрелку и не вылезает; обычное слово - целиком."""
    ctx, pg = await phone(b, P390); await start(pg, url, "en", opts={"dir": "dt", "n": "all"}, nOpts="6", sayAsk=False)
    for word, whole in (("responsibility", False), ("water", True)):
        await pg.evaluate("""w=>Promise.all([import('./js/quiz.js'),import('./js/deck.js')]).then(async([q,d])=>{ const deck=await d.loadDeck('en'); deck.cards=deck.cards.filter(c=>c.t.length<15&&!c.t.includes(' '));
          q.runQuiz(deck,{next:i=>i?null:q.makeQ('dt',deck.cards.find(c=>c.t===w),deck),total:1,onFinish(){}}); })""", word); await settle(pg)
        was = await pg.evaluate(BEFORE); k = await pg.evaluate("w=>document.querySelector('#qp').__q.options.indexOf(w)", word); await pg.click(f".opt[data-k='{k}']"); await still(pg)
        g = await pg.evaluate(GEO, k); bad = geo_bad(g, was, was["two"]); lines = await pg.evaluate("k=>{const r=document.createRange();r.selectNodeContents(document.querySelectorAll('.opt .ot')[k]);return new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size}", k)
        check(was["two"] and not bad and (lines == 1) == whole, f"две колонки, «{word}»: {'целиком' if whole else 'перенос внутри слова'}, стрелка на месте ({lines}) {bad}")
    await ctx.close()


async def part_modes(p, b, url):
    ctx, pg = await phone(b, P390)
    for mode, opts, key in (("test", {}, "kartochki_test_opts"), ("write", {"dir": "wtd"}, "kartochki_write_opts2"), ("listen", {}, "kartochki_listen_opts2"), ("tones", {}, "kartochki_tones_opts"), ("endless", {"ts": ["td"]}, "kartochki_endless_opts")):
        await start(pg, url, "zh", mode, opts, key, sayAsk=False)
        if await pg.query_selector("#ans"): await pg.fill("#ans", "zzz"); await pg.click("#chk")
        else: await pg.click(".opt >> nth=0")
        await still(pg); await pinned(pg, mode)
        if mode == "write":
            g = await pg.evaluate("(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(); return [r('#nx').top-r('#ovr').bottom,r('#ovr').width-r('#nx').width,r('#ovr').height]})()")
            check(g[0] >= 7.9 and abs(g[1]) < 1 and g[2] >= 44, f"«засчитать» - отдельной строкой над «Далее», на всю ширину {g}"); await shot(pg, "ввод-неверно")
        await pg.evaluate("scrollTo(0,9999)"); y = await pg.evaluate("scrollY"); await next_real(pg)
        check(await pg.evaluate("scrollY") == 0 and await pg.evaluate("!!document.querySelector('#qp')&&!document.querySelector('#nx')"), f"{mode}: новый вопрос с начала страницы (было {y:.0f}), кнопки внизу нет")
    # оценки «вспомни сам» - прежний вид, закреплены
    await start(pg, url, "zh", "test", {}, "x", beta=True, sayAsk=False)
    await pg.evaluate("Promise.all([import('./js/quiz.js'),import('./js/deck.js')]).then(async([q,d])=>{ const deck=await d.loadDeck('zh'); q.runList(deck,deck.cards.map(c=>()=>q.makeQ('rct',c,deck)),{again(){}},{rich:true}); })"); await settle(pg)
    if await pg.query_selector("#rshow"):
        await pg.click("#rshow"); await still(pg); await pinned(pg, "оценки «вспомни сам»")
        check(await pg.evaluate("new Set([...document.querySelectorAll('[data-rg]')].map(x=>x.getBoundingClientRect().top)).size") == 1, "оценки - в один ряд"); await shot(pg, "оценки")
    else: check(False, "«вспомни сам» не нашёлся")
    # «Карточки»: кнопка листания прежняя
    await start(pg, url, "zh", "cards", {}, "x"); await pg.set_viewport_size(PC); await settle(pg)
    g = await pg.evaluate("(()=>{const e=document.querySelector('#nx'),r=e.getBoundingClientRect();return [r.width,e.textContent.trim(),!!e.querySelector('svg')]})()")
    check(g[0] < 100 and g[1] == "→" and not g[2], f"у «Карточек» кнопка листания прежняя {g}"); await pg.set_viewport_size(P390)
    # «Числа»
    await pg.evaluate("localStorage.setItem('kartochki_numbers_opts',JSON.stringify({modes:['choice']}))")
    for m, act in (("choice", ".opt >> nth=1"), ("build", None)):
        await pg.goto(url + "#/"); await pg.evaluate(f"location.hash='#/numbers/{m}'"); await settle(pg)
        if await pg.query_selector("#go"): await pg.click("#go"); await settle(pg)
        if act: await pg.click(act)
        else: await pg.click("#af .keypad button >> nth=0"); await pg.click("#chk")
        await still(pg); await pinned(pg, f"«Числа», {m}"); await shot(pg, f"числа-{m}")
    # ежедневный тест
    await pg.evaluate("location.hash='#/daily'"); await settle(pg)
    if await pg.query_selector("#go"): await pg.click("#go"); await settle(pg)
    if await pg.query_selector(".opt"): await pg.click(".opt >> nth=0")
    elif await pg.query_selector("#ans"): await pg.fill("#ans", "x"); await pg.click("#chk")
    await still(pg); await pinned(pg, "ежедневный тест")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}")
    await ctx.close()


async def part_phrases(p, b, url):
    ctx, pg = await phone(b, P390)
    await pg.goto(url + "#/")
    words = "我 你 他 是 不 吗 很 好 老师 学生 中国人 什么 名字 叫 这 那 书 的 看 喝 茶 吃 米饭 爸爸 妈妈 朋友 有 没有 去 哪儿 商店 学校 忙 累 高兴 认识 谢谢 再见 你们 我们 她 也 都 和 呢 学习 汉语 喜欢".split()
    await pg.evaluate(put_set("w", [{"id": f"w{k}", "t": w, "p": "", "d": w} for k, w in enumerate(words)], "Слова", lang="zh"))
    for t, act in (("tr", ".opt"), ("reply", ".opt"), ("build", "#php [data-ti]")):
        await pg.evaluate(f"localStorage.setItem('kartochki_phrases_opts',JSON.stringify({{types:[{json.dumps(t)}]}}))")
        await pg.evaluate("history.replaceState(null,'','#/phrases')"); await pg.reload(); await settle(pg)
        await pg.click("#go"); await settle(pg)
        if not await pg.query_selector(act): check(False, f"«Предложения», {t}: вопрос не открылся"); continue
        n = 0; bad = []
        for i in range(3):
            if act == ".opt":
                was = await pg.evaluate(BEFORE); k = was["n"] - 1 - i % was["n"]
                await pg.click(f".opt[data-k='{k}']"); await still(pg)
                bad += geo_bad(await pg.evaluate(GEO, k), was, was["two"])
            else: await pg.click(act + " >> nth=0"); await pg.click("#chk"); await still(pg)
            if i == 0: await shot(pg, f"предложения-{t}")
            await pinned(pg, f"«Предложения», {t}"); n += 1; await next_real(pg)
            if not await pg.query_selector(act): break
        check(not bad, f"«Предложения», {t}: вид ответа ({n}) {bad[:3]}")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}")
    await ctx.close()


CARD = "document.querySelector('#qp')&&document.querySelector('#qcnt').textContent"


async def part_guard(p, b, url):
    ctx, pg = await phone(b, P390)
    await start(pg, url, "zh", opts={"dir": "td", "n": "all"}, sayAsk=False)
    for sel, name in (("#nx", "«Далее»"), (".optnx", "стрелка")):
        q = await pg.evaluate(CARD)
        # два быстрых нажатия: ответ и сразу стрелка/«Далее» в той же точке экрана
        r = await pg.evaluate("""async([sel])=>{ const c=(e)=>e.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1})); c(document.querySelector(".opt[data-k='1']")); while(!document.querySelector(sel)) await new Promise(requestAnimationFrame); c(document.querySelector(sel)); return !!document.querySelector('#nx'); }""", [sel])
        check(r and await pg.evaluate(CARD) == q, f"{name}: сразу после ответа нажатие не срабатывает")
        await next_real(pg, sel); check(await pg.evaluate(CARD) != q, f"{name}: через 350 мс - следующий вопрос")
    # два быстрых нажатия по стрелке: второе приходится на вариант уже нового вопроса и ответом не считается; позже или в другом месте - считается
    r = await pg.evaluate("""async()=>{ const c=(x,y)=>document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:x,clientY:y})), mid=e=>{ const b=e.getBoundingClientRect(); return [b.x+b.width/2,b.y+b.height/2]; };
      document.querySelector(".opt[data-k='1']").scrollIntoView({block:'center'}); c(...mid(document.querySelector(".opt[data-k='1']"))); await new Promise(r=>setTimeout(r,700)); const p=mid(document.querySelector('.optnx')), q=document.querySelector('#qp').__q; c(...p); const nq=document.querySelector('#qp').__q!==q; c(...p); const no=!document.querySelector('#nx');
      await new Promise(r=>setTimeout(r,400)); c(...mid(document.querySelector(".opt[data-k='1']"))); return [nq,no,!!document.querySelector('#nx')]; }""")
    check(r == [True, True, True], f"двойное нажатие на стрелку не отвечает на следующий вопрос {r}"); await next_real(pg, "#nx")
    r = await pg.evaluate("""()=>{ const o=()=>document.querySelector(".opt[data-k='1']"), c=()=>{ const b=o().getBoundingClientRect(); o().dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:b.x+9,clientY:b.y+9})); return !!document.querySelector('#nx'); };
      const a=c(); document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return [a,!document.querySelector('#nx'),c()]; }""")
    check(r == [True, True, True], f"касание, Enter и сразу касание того же места - ответ принят {r}"); await pg.keyboard.press("Enter"); await settle(pg)
    q = await pg.evaluate(CARD); await pg.keyboard.press("1"); await pg.keyboard.press("Enter"); await settle(pg)
    check(await pg.evaluate(CARD) != q, "клавиша варианта и сразу Enter - следующий вопрос без задержки")
    await pg.click(".opt >> nth=0"); await settle(pg)
    a = await pg.evaluate("""()=>{ const x=document.querySelector('.optnx'), s=getComputedStyle(x); const ic=[...document.querySelectorAll('.opt .k .ic')];
      return {label:x.getAttribute('aria-label'), inside:!!x.closest('.opt'), bg:s.backgroundColor, bw:s.borderTopWidth, sh:s.boxShadow, out:s.outlineStyle, same:x.querySelector('path').getAttribute('d')===document.querySelector('#nx path').getAttribute('d'),
        ic:ic.length, r:document.querySelectorAll('.opt.right .k .ic').length, n:document.querySelectorAll('.optnx').length} }""")
    check(a["label"] == "Далее" and not a["inside"] and a["same"] and a["n"] == 1, f"стрелка одна, подпись «Далее», отдельная кнопка, значок тот же {a}")
    check(a["bg"] == "rgba(0, 0, 0, 0)" and a["bw"] == "0px" and a["sh"] == "none" and a["out"] == "none", "вокруг «пилюли» нет ни фона, ни рамки, ни тени, ни обводки")
    check(a["r"] == 1 and a["ic"] in (1, 2), "вместо номера - галочка у верного и крестик у нажатого неверного")
    # фокус с клавиатуры - обводка только у «пилюли»
    await pg.keyboard.press("Shift+Tab")
    f = await pg.evaluate("(()=>{const x=document.querySelector('.optnx'); x.focus({focusVisible:true}); const i=x.querySelector('i'); return [getComputedStyle(x).outlineStyle,getComputedStyle(i).outlineStyle]})()")
    check(f == ["none", "solid"], f"фокус с клавиатуры: обводка только вокруг «пилюли» {f}")
    await ctx.close()


async def part_exam(p, b, url):
    ctx, pg = await phone(b, P390)
    await start(pg, url, "zh", "exam", {"n": "all", "match": False}, "kartochki_exam_opts", sayAsk=False)
    picked = wrote = 0
    for _ in range(14):
        q = await pg.evaluate(CARD)
        if await pg.query_selector("#ans"):
            if not wrote:
                g = await pg.evaluate("(()=>{const r=document.querySelector('#chk').getBoundingClientRect();return [r.width,r.height,!!document.querySelector('#chk svg')]})()")
                check(g[0] >= 357 and g[1] >= 54 and g[2], f"экзамен, ввод: «Далее» на всю ширину {g}"); await shot(pg, "экзамен-ввод")
            wrote += 1; await pg.fill("#ans", "x"); await pg.click("#chk"); await settle(pg); continue
        if not await pg.query_selector(".opt"): break
        was = await pg.evaluate(BEFORE); last = was["n"] - 1
        await pg.click(f".opt[data-k='{last}']"); await still(pg)
        bad = geo_bad(await pg.evaluate(GEO, last), was, was["two"])
        st0 = await pg.evaluate("document.querySelectorAll('.opt')[0].outerHTML")
        await pg.click(".opt[data-k='0'] .ot", position={"x": 4, "y": 8}); await still(pg); bad += geo_bad(await pg.evaluate(GEO, 0), was, was["two"])
        s = await pg.evaluate("""k=>{const o=[...document.querySelectorAll('.opt')]; return {n:document.querySelectorAll('.optnx').length, on:document.querySelector('.optnx').parentNode.querySelector('.opt').dataset.k, sel:o.map(x=>x.classList.contains('sel')),
          marks:document.querySelectorAll('.opt .k .ic,.opt.right,.opt.wrong').length, clean:!(o[k].getAttribute('style')||'').match(/[a-z]+:/), ot:[...o[k].querySelectorAll('.ot')].every(x=>!x.style.fontSize)}}""", last)
        ok = s["n"] == 1 and s["on"] == "0" and s["sel"].count(True) == 1 and not s["marks"] and s["clean"] and s["ot"] and not bad
        if not picked or not ok: check(ok, f"экзамен: выбор меняется, стрелка переходит, прежний вариант как был, без галочек {s if not ok else ''} {bad[:2]}"); await shot(pg, "экзамен-выбор")
        await next_real(pg, ".optnx" if picked % 2 == 0 else "#nx"); picked += 1
        if await pg.evaluate(CARD) == q: check(False, "экзамен: ответ не отправился"); break
        if picked >= 4 and wrote: break
    check(picked >= 2 and wrote, f"экзамен: стрелка и «Далее» отправляют ответ (выбор {picked}, ввод {wrote})")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}")
    await ctx.close()


async def part_bars(p, b, url):
    ctx, pg = await phone(b, P390)
    await start(pg, url, "zh", opts={"dir": "td"}, sayAsk=False); await pg.click(".opt >> nth=0"); await settle(pg)
    await pg.evaluate("""async()=>{ (await import('./js/util.js')).toast('Проверка плашки',60000);
      const d=document.createElement('div'); d.id='upd'; d.innerHTML='<span>Доступна новая версия</span><button class="btn small primary">Обновить</button>'; document.body.appendChild(d); (await import('./js/errors.js')).reportErr(new Error('проверка')); }""")
    await settle(pg)
    g = await pg.evaluate("(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(); return {nx:r('#nx').top,toast:r('#toast').bottom,upd:r('#upd').bottom,err:r('#errbar').bottom,hit:!!document.elementFromPoint(r('#nx').left+20,r('#nx').top+20).closest('#nx')} })()")
    check(all(g[k] <= g["nx"] for k in ("toast", "upd", "err")) and g["hit"], f"плашки выше «Далее» {g}")
    await ctx.close()


async def part_webkit(p, b, url):
    wk = await p.webkit.launch()
    for dark in (False, True):
        ctx = await wk.new_context(viewport=P390, has_touch=True, is_mobile=True, device_scale_factor=2, color_scheme="dark" if dark else "light", service_workers="block")
        await ctx.route("**/config.js", lambda r: r.fulfill(content_type="application/javascript", body=DEMO_CONFIG))
        pg = await ctx.new_page(); await pg.add_init_script("(()=>{ const s=new EventTarget(); Object.assign(s,{speak(){},cancel(){},getVoices:()=>[]}); Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true}); })();" + STUB)
        pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)))
        for set_id, dir_ in (("zh", "td"), ("short", "dt")):
            await start(pg, url, set_id, opts={"dir": dir_, "n": "all"}, nOpts="8" if dir_ == "dt" else "6", sayAsk=False); bad = []
            for i in range(5):
                was = await pg.evaluate(BEFORE); k = was["n"] - 1 - i % 3
                await pg.tap(f".opt[data-k='{k}']"); await still(pg); g = await pg.evaluate(GEO, k); bad += geo_bad(g, was, was["two"])
                o = await pg.evaluate("(()=>{const f=e=>{const s=getComputedStyle(e);return s.outlineStyle!=='none'&&s.outlineWidth!=='0px'}; return [f(document.querySelector('.optnx')),f(document.querySelector('.optnx i')),f(document.querySelector('.opt:disabled'))]})()")
                if any(o): bad.append(f"обводка {o}")
                if i == 0: await shot(pg, f"webkit-{set_id}-{dir_}-{'тёмная' if dark else 'светлая'}")
                q = await pg.evaluate(CARD); z = g["zone"]; await pg.wait_for_timeout(360)
                await pg.touchscreen.tap(z["r"] - 3 if i % 2 else z["l"] + 3, z["t"] + 4 if i % 2 else z["b"] - 4); await settle(pg)   # край зоны, не «пилюля»
                if await pg.evaluate(CARD) == q: bad.append("нажатие по краю зоны не сработало"); break
            check(not bad and not pg.errs, f"WebKit, {'тёмная' if dark else 'светлая'}, {dir_}: вид, обводки нет, нажатие по краю зоны {bad[:3]} {pg.errs[:1]}")
        await start(pg, url, "zh", "write", {"dir": "wtd", "n": "all"}, "kartochki_write_opts2", sayAsk=False)
        ok = True
        for _ in range(3):
            ok &= await pg.evaluate("document.activeElement.id") == "ans"
            await pg.fill("#ans", "zzz"); await pg.set_viewport_size({"width": 390, "height": 400}); await pg.tap("#chk")   # клавиатура открыта: экран ниже
            await still(pg); g1 = await pg.evaluate("[document.querySelector('#nx').getBoundingClientRect().bottom,innerHeight]")
            await pg.set_viewport_size(P390); await still(pg); g2 = await pg.evaluate("[document.querySelector('#nx').getBoundingClientRect().bottom,innerHeight]")
            ok &= all(h - 20 <= y <= h for y, h in (g1, g2)); await pg.wait_for_timeout(360); await pg.tap("#nx")
            ok &= await pg.evaluate("document.activeElement.id") == "ans"; await settle(pg)
        check(ok, "WebKit, «Ввод»: кнопка у нижнего края при открытой и закрытой клавиатуре, фокус в поле - в том же нажатии «Далее»")
        await ctx.close()
    await wk.close()


PARTS = {"layout": ("Вид после ответа, 390 px", lambda p, b, url: part_layout(p, b, url, ((P390, "390"),))), "tight": ("Длинное слово в две колонки", part_tight), "layout402": ("Вид после ответа, 402 px, тёмная тема", lambda p, b, url: part_layout(p, b, url, ((P402, "402"),))),
         "layoutpc": ("Вид после ответа, компьютер", lambda p, b, url: part_layout(p, b, url, ((PC, "компьютер"),))),
         "modes": ("Все тренажёры", part_modes), "phrases": ("«Предложения»", part_phrases), "guard": ("Двойное нажатие и клавиатура", part_guard),
         "exam": ("Экзамен", part_exam), "bars": ("Плашки", part_bars), "webkit": ("WebKit", part_webkit)}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with server() as url:
            for k in sys.argv[1:] or list(PARTS): print(f"--- {PARTS[k][0]}"); await PARTS[k][1](p, b, url)
        await b.close()
    sys.exit(check.finish("«Далее» и стрелка на ответе"))

if __name__ == "__main__": asyncio.run(main())
