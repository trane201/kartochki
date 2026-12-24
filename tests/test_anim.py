"""Лёгкие анимации (версия 3.0): быстрые, не мешают и выключаются.

1. css: длительности и кривая - только переменными; анимируются только transform/translate/scale, opacity и цвет.
2. quiz: новый вопрос, полоса прогресса от прежнего значения, галочка, стрелка, «Далее»; 20 ответов подряд в быстром темпе - без пропусков;
   поле ввода в фокусе в том же нажатии.
3. pages: переход проявляется, тихое обновление и первый показ - нет; длинный список не анимируется; #app без transform; итог - процент набегает.
4. calm: «меньше движения» - ни одной анимации и плавной прокрутки, всё работает.

    python tests/test_anim.py [часть…]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
from settle import next_q, settle
from helpers import ROOT, Checks, demo_page, launch, put_set, server

check = Checks()
P390 = {"width": 390, "height": 700}
CARDS = [{"id": f"c{k}", "t": chr(0x4E00 + 37 * k), "p": ["mā", "má", "mǎ", "mà"][k % 4], "d": f"слово {k}"} for k in range(40)]
OK_PROPS = {"transform", "translate", "scale", "opacity", "color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "boxShadow", "visibility", "width"}   # width - точки приветствия и заготовка
ANIMS = """()=>document.getAnimations().map(a=>({on:(a.effect.target.id?'#'+a.effect.target.id:'')+(a.effect.pseudoElement||'')+'.'+(a.effect.target.getAttribute('class')||'').split(' ').join('.'),
  props:[...new Set(a.effect.getKeyframes().flatMap(k=>Object.keys(k)))].filter(k=>!['offset','easing','composite','computedOffset'].includes(k)),end:a.effect.getComputedTiming().endTime,first:a.effect.getKeyframes()[0]}))"""


async def start(pg, url, mode="test", opts=None, key="kartochki_test_opts", cards=CARDS, **st):
    await pg.goto(url + "#/")
    await pg.evaluate(put_set("s", cards, "Набор", lang="zh") + f";localStorage.setItem('kartochki_settings',JSON.stringify({json.dumps({'sayAsk': False, 'sound': False, **st})}));localStorage.setItem('{key}',JSON.stringify({json.dumps(opts or {'dir': 'td', 'n': 'all'})}))")
    await pg.evaluate(f"history.replaceState(null,'','#/study/s/{mode}')"); await pg.reload(); await settle(pg)


async def part_css(b, url):
    css = open(os.path.join(ROOT, "css", "app.css"), encoding="utf-8").read(); css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    bad = []
    for m in re.finditer(r"(?:transition|animation)(?:-duration|-delay)?:([^;}]*)", css):
        v = m[1]
        if re.search(r"infinite|\.45s|flip|\.3s ease-in|0s \.2s|\.05s|none|^\d+ms$", v): continue   # озвучка, загрузка, переворот и улёт карточки, задержки
        if re.search(r"(?<![\w-])\.?\d+m?s", v): bad.append(v)
    check(not bad, f"длительности - только переменными --fast/--norm/--soft {bad[:4]}")
    js = open(os.path.join(ROOT, "js", "util.js"), encoding="utf-8").read(); g = lambda n: re.search(n + r":(\d+)ms", css)[1]
    check(f"norm:{g('--norm')},soft:{g('--soft')}" in js and re.search(r"--ease:(cubic-bezier\([^)]*\))", css)[1] in js and (g("--fast"), g("--norm"), g("--soft")) == ("120", "200", "280"), "числа в app.css и util.js одни и те же: 120, 200, 280 мс")


async def part_quiz(b, url):
    ctx, pg = await demo_page(b, P390, True); await start(pg, url, nOpts="8"); await pg.click("#go")
    a = await pg.evaluate(ANIMS); wraps = [x for x in a if ".optwrap" in x["on"]]
    check(len(wraps) == 8 and max(x["end"] for x in wraps) <= 321 and any("question" in x["on"] for x in a), f"новый вопрос: 8 вариантов друг за другом, задержка не больше 120 мс ({max([x['end'] for x in wraps] or [0]):.0f})")
    await settle(pg)
    await pg.evaluate("()=>{ const q=document.querySelector('#qp').__q; document.querySelector(`.opt[data-k='${q.options.findIndex(x=>x!==q.ans)}']`).click(); }"); a = await pg.evaluate(ANIMS); on = " ".join(x["on"] for x in a)
    check(all(s in on for s in (".ic", "#nx", ".fb")) and "opt.wrong" in on and max(x["end"] for x in a) <= 281, f"неверный ответ: крестик, стрелка, «Далее», разбор, покачивание - не дольше 280 мс")
    odd = {p for x in a for p in x["props"]} - OK_PROPS; check(not odd, f"меняются только положение, прозрачность и цвет {odd}")
    await settle(pg); await next_q(pg); await settle(pg); await pg.evaluate("document.querySelector('.opt').click()"); await next_q(pg)
    bar = [x for x in await pg.evaluate(ANIMS) if x["on"].endswith(".b")]
    check(bar and bar[0]["first"].get("scale", "").startswith("0.5"), f"полоса прогресса - плавно от прежнего значения {bar[:1]}")
    # 20 ответов подряд без единой паузы: клавиши и настоящие нажатия
    await start(pg, url); await pg.click("#go"); n0 = await pg.evaluate("document.querySelector('#qcnt').textContent")
    for _ in range(20): await pg.keyboard.press("2"); await pg.keyboard.press("Enter")
    n1 = await pg.evaluate("document.querySelector('#qcnt').textContent"); check((n0, n1) == ("1 / 40", "21 / 40"), f"20 ответов клавишами подряд: {n0} → {n1}")
    r = await pg.evaluate("""async()=>{ const tap=e=>{ const b=e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:b.x+b.width/2,clientY:b.y+b.height/2})); }, wait=ms=>new Promise(r=>setTimeout(r,ms)); let skip=0, lost=0;
      for(let k=0;k<10;k++){ const q=document.querySelector('#qp'); tap(document.querySelector('.opt')); if(!document.querySelector('.opt:disabled')) lost++; await wait(355); tap(document.querySelector('.optnx')); if(document.querySelector('#qp')===q) skip++; } return [lost,skip,document.querySelector('#qcnt').textContent]; }""")
    check(r == [0, 0, "31 / 40"], f"10 ответов касанием в темпе 0,36 с - все приняты сразу {r}")
    await start(pg, url, "write", {"dir": "wtd", "n": "all"}, "kartochki_write_opts2")
    f = await pg.evaluate("(()=>{ document.querySelector('#go').click(); return document.activeElement.id; })()"); check(f == "ans", "«Ввод»: поле в фокусе в том же нажатии")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_pages(b, url):
    ctx, pg = await demo_page(b, P390, True)
    big = [{"id": f"b{k}", "t": chr(0x4E00 + 7 * k), "p": "mā", "d": f"слово {k}"} for k in range(500)]
    await pg.add_init_script("""window.__fades=[]; const an=Element.prototype.animate; Element.prototype.animate=function(k,o){ window.__fades.push(this.id||this.className); return an.call(this,k,o); };""")
    await start(pg, url, cards=big); await pg.goto(url + "#/"); await pg.reload(); await settle(pg)
    check(await pg.evaluate("window.__fades.length") == 0, "первый показ сайта - без проявления")
    await pg.evaluate("location.hash='#/set/s'"); await pg.wait_for_selector(".mode"); f = await pg.evaluate("window.__fades"); a = await pg.evaluate(ANIMS)
    check(f == ["app"] and len(a) < 12, f"переход: проявляется страница один раз, список карточек не анимируется ({f}, анимаций {len(a)})"); await settle(pg)
    await pg.evaluate("window.__fades.length=0; import('./js/router.js').then(m=>m.softRefresh())"); await pg.wait_for_timeout(600); await settle(pg)
    check(await pg.evaluate("window.__fades.length") == 0, "тихое обновление - без повторного проявления")
    check(await pg.evaluate("(()=>{const s=getComputedStyle(document.querySelector('#app'));return s.transform+s.translate+s.filter})()") == "nonenonenone", "#app без transform")
    await pg.click(".starb >> nth=0"); check("starb" in " ".join(await pg.evaluate("window.__fades")), "звёздочка увеличивается и возвращается")
    # итог: процент набегает и доходит до настоящего
    await start(pg, url, cards=CARDS[:4]); await pg.click("#go")
    for k in range(4):
        await settle(pg); await pg.evaluate("k=>{ const q=document.querySelector('#qp').__q; document.querySelector(`.opt[data-k='${q.options.findIndex(x=>(x===q.ans)===(k>0))}']`).click(); }", k)
        if k < 3: await next_q(pg)
    seen = await pg.evaluate("""()=>new Promise(d=>{ document.querySelector('#nx').click(); const t0=performance.now(), v=[]; const f=()=>{ const s=document.querySelector('.score'); if(s) v.push(parseInt(s.textContent)); if(performance.now()-t0<650) requestAnimationFrame(f); else d(v); }; f(); })""")
    check(seen and seen[0] < 40 and seen[-1] == 75 and seen == sorted(seen), f"итог: процент набегает до 75 ({seen[:1]}…{seen[-1:]})")
    check(not pg.errs, f"без ошибок {pg.errs[:2]}"); await ctx.close()


async def part_calm(b, url):
    ctx, pg = await demo_page(b, P390, True); await pg.emulate_media(reduced_motion="reduce")
    await pg.add_init_script("""window.__smooth=0; const sb=window.scrollBy; window.scrollBy=function(o){ if(o&&o.behavior==='smooth') window.__smooth++; return sb.apply(window,arguments); };""")
    seen = []
    async def look(where):
        n = [x["on"] for x in await pg.evaluate(ANIMS)]
        if n: seen.append((where, n[:3]))
    await start(pg, url, cards=CARDS[:9], nOpts="8"); await look("начать"); await pg.click("#go"); await look("вопрос")
    for k in range(8): await pg.evaluate("document.querySelector(\".opt[data-k='7']\").click()"); await look("ответ"); await next_q(pg); await look("следующий")
    await pg.click("#gear"); await look("панель"); await pg.click("#shok"); await pg.click(".starb"); await look("звёздочка"); await pg.evaluate("document.querySelector('.opt').click()"); await next_q(pg); await look("итог")
    s = await pg.inner_text(".score"); await pg.evaluate("location.hash='#/set/s'"); await pg.wait_for_selector(".mode"); await look("набор"); await pg.evaluate("location.hash='#/study/s/cards'"); await pg.wait_for_selector("#card"); await pg.click("#card"); await look("карточка")
    check(not seen and await pg.evaluate("window.__smooth") == 0, f"«меньше движения»: ни анимаций, ни плавной прокрутки {seen[:3]}")
    check(re.fullmatch(r"\d+%", s) is not None and not pg.errs, f"всё работает, итог сразу ({s}) {pg.errs[:1]}"); await ctx.close()


PARTS = {"css": part_css, "quiz": part_quiz, "pages": part_pages, "calm": part_calm}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with server() as url:
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url)
        await b.close()
    sys.exit(check.finish("Анимации"))

if __name__ == "__main__": asyncio.run(main())
