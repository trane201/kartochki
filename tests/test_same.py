"""Одно слово с разными значениями (js/same.js, js/senses.js): 王 - «Ван (китайская фамилия)» в одном наборе и «государь» в другом. Поддельный Firebase.

1. input: занятие по одному набору, значение из другого засчитывается со строкой в разборе; два ответа; ввод иероглифа; значение из набора, который
   не выдан, - нет; список всех наборов ещё не загрузился - занятие не ждёт, проверка по выбранным.
2. choice: вопросы с выбором - верного ответа среди неправильных вариантов нет (после подготовки списка - и по другим наборам).
3. counts: 王 с разными значениями - две карточки, 人 с общим значением - одна: главная = «Статистика» = «Повторение» = ежедневный тест.
Правила - tests/unit/senses.test.mjs и daily.test.mjs.

    python tests/test_same.py [часть…]        SHOTS=папка - сохранить снимки
"""
import asyncio, re, sys
from playwright.async_api import async_playwright
from settle import settle
from helpers import DESKTOP, IPHONE, OVERFLOW, Checks, launch
from fakefb import device, fake_site, server_get
from test_daily import A, ROWS, U, progress, sset
from test_lesson import go, shot, today

check = Checks()
card = lambda k, t, p, d: {"id": k, "t": t, "p": p, "d": d}
REST = [card(f"r{k}", t, p, d) for k, (t, p, d) in enumerate([("狗", "gǒu", "сущ. собака"), ("猫", "māo", "сущ. кошка"), ("茶", "chá", "чай"), ("书", "shū", "книга"), ("山", "shān", "гора"), ("水", "shuǐ", "вода"), ("火", "huǒ", "огонь")])]
MINE = [card("w", "王", "wáng", "Ван (китайская фамилия)"), card("l", "长", "cháng", "прил. длинный"), card("q", "谁", "shéi / shuí", "мест. кто"), card("m", "人", "rén", "сущ. человек")] + REST
GIVEN = [card("w", "王", "wáng", "сущ. государь"), card("l", "长", "zhǎng", "гл. расти"), card("m", "人", "rén", "человек, люди"), card("k", "国君", "guójūn", "государь"), card("a", "亡", "wáng", "погибать")]
HIDDEN = [card("w", "王", "wáng", "тайна")]
ASK = """([type,t,cfg])=>Promise.all([import('./js/quiz.js'),import('./js/deck.js'),import('./js/router.js'),import('./js/srs.js').then(m=>m.loadFSRS())]).then(async([q,d,r])=>{
  const deck=window.__deck=await d.loadDeck('mine'), c=deck.cards.find(x=>x.t===t); if(cfg.warm) r.warmDeck(deck); q.runQuiz(deck,{next:i=>i?null:q.makeQ(type,c,deck),total:1,onFinish(){}}); })"""
FB = "(()=>{const f=document.querySelector('#fb>.fb');return {h:f.querySelector('b').innerText,note:(f.querySelector(':scope>.small')||{}).innerText||'',card:f.querySelector('.reveal-card').innerText.replace(/\\s+/g,' ').trim(),ok:f.classList.contains('right')}})()"


def data(t, prog=False):
    d = {"sets/mine": sset("Мой", MINE, "zh"), "sets/given": sset("Выданный", GIVEN, "zh", ownerId="admin", shared=True), "sets/hid": sset("Не выданный", HIDDEN, "zh", ownerId="admin", shared=True),
         "sets/bridge": sset("Мост", [card("b", "王", "wáng", "Ван; государь")], "zh", ownerId="admin", shared=True), f"access/{U}": {"sets": ["given", "bridge"]}, f"users/{U}/meta/prefs": {"welcomeSeen": True, "seenVersion": "999"}}
    if prog:   # и 40 изученных слов, чтобы вопросы в тесте не повторялись
        d[f"users/{U}/progress/more"] = progress(t, {f"n{k}": (30, None) for k in range(40)})
        d["sets/more"] = sset("Ещё", [card(f"n{k}", f"слово{k}", "", f"перевод {k}") for k in range(40)], "zh"); d[f"users/{U}/progress/mine"] = progress(t, {"w": (-1, None), "m": (-2, None), "r0": (0, None)}); d[f"users/{U}/progress/given"] = progress(t, {"w": (-3, None), "m": (-1, None), "l": (5, None)})
    return d


async def ask(pg, type_, term, vals, warm=True):
    await pg.evaluate(ASK, [type_, term, {"warm": warm}]); await settle(pg)
    if warm: await pg.wait_for_function("window.__deck.same.wide", timeout=8000)
    for k, v in enumerate(vals): await pg.fill("#ans2" if k else "#ans", v)
    await pg.click("#chk"); await settle(pg); return await pg.evaluate(FB)


async def part_input(b, url, t):
    for name, vp in (("390", IPHONE), ("компьютер", DESKTOP)):
        ctx, pg = await device(b, url, data(t), user=A, viewport=vp, settings={"hzInput": True}); await go(pg, url, "#/set/mine", ".mode"); other = "Засчитано: другое значение этого слова."
        r = await ask(pg, "wtd", "王", ["Государь"]); check(r["ok"] and r["h"] == "Верно!" and r["note"] == other and "Ван (китайская фамилия)" in r["card"], f"{name}: «государь» засчитан, карточка - как спрошена {r}")
        check(not await pg.evaluate(OVERFLOW), f"{name}: разбор не вылезает за край"); await shot(pg, f"другое-значение-{name}")
        r = await ask(pg, "wtd", "王", ["ван"]); check(r["ok"] and not r["note"], f"{name}: свой ответ - без строки {r}")
        r = await ask(pg, "wtd", "王", ["тайна"]); check(not r["ok"], f"{name}: значение из не выданного набора не засчитано {r}")
        r = await ask(pg, "w2td", "长", ["zhǎng", "расти"]); check(r["ok"] and r["note"] == other and "прил. длинный" in r["card"], f"{name}: два ответа - от другой карточки {r}"); await shot(pg, f"два-ответа-{name}")
        check(await pg.evaluate("[...document.querySelectorAll('#af input')].every(x=>x.classList.contains('right'))"), f"{name}: оба поля зелёные")
        r = await ask(pg, "w2td", "长", ["cháng", "расти"]); check(not r["ok"] and r["h"] == "Ошибка в переводе", f"{name}: пиньинь и перевод от разных карточек - ошибка {r}")
        r = await ask(pg, "w2td", "谁", ["shuí", "Кто"]); check(r["ok"] and not r["note"], f"{name}: второе чтение {r}")
        check(not pg.errs, f"{name}: без ошибок {pg.errs[:1]}"); await ctx.close()
    # ввод иероглифа: 国君 и 王 (выданный набор) - точно один перевод
    ctx, pg = await device(b, url, data(t) | {"sets/mine": sset("Мой", [card("k", "国君", "guójūn", "государь")] + REST, "zh")}, user=A, settings={"hzInput": True}); await go(pg, url, "#/set/mine", ".mode")
    r = await ask(pg, "wdt", "国君", ["王"]); check(r["ok"] and r["note"] == "Засчитано: другое слово с тем же переводом." and "国君" in r["card"], f"ввод иероглифа: другое слово с тем же переводом {r}"); await ctx.close()
    # список всех наборов не пришёл: занятие не ждёт
    ctx, pg = await device(b, url, data(t), user=A); await go(pg, url, "#/set/mine", ".mode"); await pg.evaluate("import('./js/state.js').then(m=>{ m.store.studying=()=>new Promise(()=>{}); })")
    r = await ask(pg, "wtd", "人", ["Человек"], warm=False); check(r["ok"], f"без списка: обычная проверка {r}")
    await go(pg, url, "#/study/mine/write", "#go"); await pg.evaluate("import('./js/state.js').then(m=>{ m.store.studying=()=>new Promise(()=>{}); })"); await pg.click("#go"); await pg.wait_for_selector("#ans"); check(True, "без списка: занятие начинается"); await ctx.close()


async def part_choice(b, url, t):
    ctx, pg = await device(b, url, data(t), user=A); await go(pg, url, "#/set/mine", ".mode")
    r = await pg.evaluate("""async ()=>{ const q=await import('./js/quiz.js'), d=await import('./js/deck.js'), s=await import('./js/same.js'), out={};
      const run=(deck,type,t,sid)=>{ const c=deck.cards.find(x=>x.t===t&&(!sid||x.sid===sid)), all=new Set(); for(let k=0;k<80;k++) q.makeQ(type,c,deck).options.forEach(o=>all.add(o)); return [...all]; };
      const both=await d.loadDeck('mine,given'), own=await d.loadDeck('mine'); await s.warmSame(own);
      for(const [n,deck] of [['оба набора',both],['один набор, список готов',own]]) out[n]={td:run(deck,'td','王','mine'),ld:run(deck,'ld','王','mine'),lt:run(deck,'lt','王','mine'),tp:run(deck,'tp','长','mine'),pt:run(deck,'pt','王','mine')};
      out.dt=run(both,'dt','国君'); return out; }""")
    for n in ("оба набора", "один набор, список готов"):
        x = r[n]; check(not {"сущ. государь", "государь"} & set(x["td"]) and not {"сущ. государь", "государь", "погибать"} & set(x["ld"]) and "亡" not in x["lt"] + x["pt"] and "zhǎng" not in x["tp"] and len(x["td"]) > 7, f"{n}: второго верного ответа нет ни в одном виде {x['td']}")
    check("王" not in r["dt"], f"перевод - слово: «государь» - 王 не предлагается {r['dt']}")
    # занятие целиком: на каждом вопросе ровно один верный вариант
    await go(pg, url, "#/study/mine,given/test", "#go"); await pg.click("#go"); bad = []
    for _ in range(40):
        if not await pg.query_selector("#qp"): break
        q = await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return [q.card.t,q.type,q.options,q.ans]})()")
        if q[0] == "王" and q[1] == "td" and sum(("государь" in o) or ("Ван" in o) for o in q[2]) != 1: bad.append(q)
        await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;document.querySelectorAll('.opt')[q.options.indexOf(q.ans)].click()})()"); await pg.wait_for_selector("#nx"); await pg.evaluate("document.querySelector('#nx').click()"); await pg.wait_for_timeout(40)
    check(not bad and not pg.errs, f"тест по двум наборам: {bad} {pg.errs[:1]}"); await ctx.close()


async def part_counts(b, url, t):
    """К повторению: 王 «Ван», 王 «государь» (разные), 人 в двух наборах (одна), 狗 - итого 4."""
    for beta in (False, True):
        tag = "научный" if beta else "обычный"; ctx, pg = await device(b, url, data(t, True), user=A, settings={"beta": beta}); await go(pg, url, "#/", ".setcard")
        # в наборе «Мост» 王 «Ван; государь» ещё не начато - числа от этого не меняются
        check("4 карточки ждут повторения" in await pg.inner_text("main"), f"{tag}: на главной 4")
        await go(pg, url, "#/stats", ".tiles"); tile = await pg.evaluate("[...document.querySelectorAll('.tile')].find(x=>x.innerText.includes('к повторению')).querySelector('b').innerText"); check(tile == "4", f"{tag}: в «Статистике» {tile}")
        if beta: check(await pg.evaluate("document.querySelector('.fc b').innerText") == "4", "научный: прогноз на сегодня - 4")
        await go(pg, url, "#/daily", "#go"); rows = dict(await pg.evaluate(ROWS)); check(rows["Пора повторить"] == 4, f"{tag}: состав теста {rows}")
        due = await pg.evaluate("import('./js/daily.js').then(async m=>{const k=await import('./js/deck.js'), d=await m.loadDailyDeck();return d.cards.filter(c=>k.isDue(d,c)||d.copies(c).some(x=>k.isDue(d,x))).length})"); check(due == 4, f"{tag}: просроченных слов в тесте {due}")
        await go(pg, url, "#/study/all/review", "#go"); check("К повторению сегодня: 4" in await pg.inner_text(".panel"), f"{tag}: в «Повторении» 4"); await pg.click("#go"); seen = []
        while await pg.query_selector("#sh"):
            await pg.click("#sh"); seen.append(re.sub(r"\s+", " ", await pg.inner_text(".face.back"))); await pg.click("[data-g='2']"); await settle(pg)
        check(sum("Ван" in x for x in seen) == 1 and sum("государь" in x and "王" in x for x in seen) == 1 and sum("человек" in x for x in seen) == 1, f"{tag}: оба значения 王 спросили отдельно, 人 - один раз ({len(seen)})")
        await pg.evaluate("import('./js/saver.js').then(m=>m.flushSaves())"); await pg.wait_for_timeout(250); s = await server_get(pg); a, g = s[f"users/{U}/progress/mine"], s[f"users/{U}/progress/given"]
        check(all(x["due"] > t for x in (a["srs"]["w"], g["srs"]["w"], a["srs"]["m"], g["srs"]["m"])), f"{tag}: расписания обновлены"); await go(pg, url, "#/", ".setcard"); check("ждут повторения" not in await pg.inner_text("main") and not pg.errs, f"{tag}: на главной пусто {pg.errs[:1]}"); await ctx.close()


PARTS = {"input": part_input, "choice": part_choice, "counts": part_counts}


async def main():
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            t = await today(b, url)
            for k in sys.argv[1:] or list(PARTS): print(f"--- {k}"); await PARTS[k](b, url, t)
        await b.close()
    sys.exit(check.finish("Разные значения слова"))

if __name__ == "__main__": asyncio.run(main())
