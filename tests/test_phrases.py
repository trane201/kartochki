"""Тренажёр «Предложения» (#/phrases) в демо-режиме на ширине iPhone (390 px).

Банк data/phrases.json (поля, полноширинные знаки, допустимый порядок из тех же слов, роли покрывают все слова, у выражений ролей нет);
пиньинь 不/一 как произносятся; у разных предложений разные переводы;
известные слова (обе настройки, 好 внутри 你好, имена и страны - обычные слова, национальность по стране, 刘 из 刘明); подсказка «выучите … (+N)»; сборка (верно, неверно,
другой порядок, плашка возвращается в пул); перевод (4 разных варианта); сборка на слух скрыта без китайского голоса;
ответ на реплику; разбор по членам предложения (линии различаются, настройка, легенда - только присутствующие, ответное слово «да/нет»);
таблица слов после ответа: пиньинь не переносится, значение - по словам (390 px);
свой набор фраз (тире в переводе, ручные пробелы, пара, без разбора); прогресс и повторение; предложения в ежедневном тесте.
Запуск: python tests/test_phrases.py
"""
import asyncio, json, os
from collections import Counter
from playwright.async_api import async_playwright
from helpers import IPHONE, OVERFLOW, ROOT, Checks, demo_page, goto, launch, put_set, server

check = Checks()
BANK = json.load(open(os.path.join(ROOT, "data", "phrases.json"), encoding="utf-8"))
PUNCT = set("，。？！、")
ROLES = set("spoadvxy")
OPTS = "kartochki_phrases_opts"
PROG = "kartochki_progress_v1"

# словарь для проверок: 你好 - одной карточкой (好 из него тоже известно)
WORDS = "我 你 他 她 我们 你们 是 不 也 都 很 吗 呢 什么 谁 叫 名字 姓 老师 学生 留学生 同学 朋友 你好 谢谢 不客气 对不起 没关系 的 中国人 俄罗斯人 再见".split()
CARDS = [{"id": f"c{i}", "t": w, "p": "", "d": f"слово {i}"} for i, w in enumerate(WORDS)]
PHR_LINES = """我叫萨沙。=Wǒ jiào Sàshā. - Меня зовут Саша.
认识你很高兴。我也很高兴。 - - Приятно познакомиться. - Мне тоже.
他 是 我 同屋。 - Он мой сосед по комнате.
你好！| 你好！ - Привет! | Привет!
你忙吗？| 我很忙。 - Ты занят? | Я очень занят.
我们是好朋友。 - Мы хорошие друзья."""


# ---------- банк: проверка данных (без браузера) ----------
def bank_units():
    """Предложения банка (отдельные записи и реплики пар) и пары - как в js/phrases.js."""
    units, pairs = {}, []
    for x in BANK["items"]:
        if x["type"] != "pair": units[x["id"]] = x
        else:
            for l in x["lines"]: units.setdefault(l["id"], l)
            pairs.append(x)
    return units, pairs


def words(x): return [w for k, w in enumerate(x["zh"]) if k not in set(x["pu"])]


def check_entry(x, where, roles_ok=True):
    bad = []
    if not (x.get("zh") and x.get("py") and x.get("ru")): bad.append("нет zh/py/ru")
    if len(x["py"]) != len(x["zh"]): bad.append("py не по словам")
    if any(ch in w for w in x["zh"] for ch in ",.?!;:"): bad.append("полуширинные знаки")
    if x["zh"][-1] not in "。？！": bad.append("нет знака в конце")
    if set(x["pu"]) != {k for k, w in enumerate(x["zh"]) if w in PUNCT}: bad.append("pu не совпадает со знаками")
    if "—" in x["ru"] or "–" in x["ru"]: bad.append("длинное тире в переводе")
    for a in x.get("alt", []):
        if Counter(w for w in a if w not in PUNCT) != Counter(words(x)): bad.append("alt - другие слова")
    r = x.get("roles")
    if r is not None:
        if not roles_ok: bad.append("роли у выражения")
        elif len(r) != len(x["zh"]): bad.append("роли не по словам")
        else:
            for k, w in enumerate(x["zh"]):
                if (w in PUNCT) != (r[k] is None) or (r[k] is not None and r[k] not in ROLES): bad.append(f"роль {w}={r[k]}")
    return [f"{where}: {b}" for b in bad]


def check_bank():
    items = BANK["items"]
    ids = [x["id"] for x in items]
    check(len(set(ids)) == len(ids), "банк: id записей уникальны")
    units, pairs = bank_units()
    check(400 <= len(items) <= 600, f"банк: записей 400-600 ({len(items)}), предложений {len(units)}, пар {len(pairs)}")
    bad = []
    for x in items:
        if x["type"] == "pair":
            check_pair = [l for l in x["lines"] if l["id"] in {i["id"] for i in items if i["type"] != "pair"}]
            for l in x["lines"]:
                bad += check_entry(l, x["id"])
                same = units.get(l["id"])
                if same is not l and same["zh"] != l["zh"]: bad.append(f"{x['id']}: реплика с id {l['id']} не совпадает с записью")
        else:
            bad += check_entry(x, x["id"], roles_ok=x["type"] == "sentence")
            if x["type"] == "expression" and x.get("roles"): bad.append(f"{x['id']}: роли у выражения")
    check(not bad, f"банк: все записи корректны {bad[:5]}")
    check(all(x.get("roles") is None for x in items if x["type"] == "expression"), "банк: у выражений нет ролей")
    check(sum(1 for u in units.values() if u.get("roles")) > 300, "банк: у большинства предложений есть разбор")
    names = {n["t"] for n in BANK["names"]}
    check({"萨沙", "玛莎", "李军", "刘明", "王", "中国", "俄罗斯"} <= names, "банк: имена и страны в справочнике")
    # 不 и 一 - как произносятся
    bu, yi = [], []
    for u in units.values():
        for k, w in enumerate(u["zh"][:-1]):
            nxt = u["zh"][k + 1]
            if nxt in PUNCT: continue
            t, p = tone1(u["py"][k + 1]), u["py"][k].lower()
            if w == "不" and t == 4 and p != "bú": bu.append("".join(u["zh"]))
            if w == "一" and p != ("yí" if t in (4, 0) else "yì"): yi.append("".join(u["zh"]))
    check(not bu, f"банк: 不 перед слогом 4-го тона - всегда bú {bu[:3]}")
    check(not yi, f"банк: 一 перед 4-м и нейтральным тоном - yí, перед 1-3 - yì {yi[:3]}")
    check(all(w.lower().startswith("bú") for w in [BANK["lex"]["不客气"][0]]), "банк: 不客气 - bú kèqi")
    # у разных китайских предложений - разные переводы (с учётом уточнений в скобках)
    by_ru = {}
    for u in units.values(): by_ru.setdefault(u["ru"].lower(), set()).add("".join(u["zh"]))
    dup = {k: v for k, v in by_ru.items() if len(v) > 1}
    check(not dup, f"банк: у разных предложений разные переводы {list(dup.items())[:3]}")
    pol = [u["ru"] for u in units.values() if "您" in "".join(u["zh"]) and "(вежливо)" not in u["ru"]]
    check(not pol, f"банк: предложения с 您 - с уточнением «(вежливо)» {pol[:3]}")
    fix = {u["id"]: u["ru"] for u in units.values() if u["id"] in ("s089", "s121", "s232", "s279", "e001")}
    check(fix.get("s089") == "Я из Казахстана." and fix.get("s121") == "Иван из Казахстана?" and fix.get("s232") == "То - мой журнал."
          and fix.get("e001") == "Здравствуйте, ребята! (одноклассники, сокурсники)", f"банк: правки переводов {fix}")


TONE_MARKS = ["āēīōūǖ", "áéíóúǘ", "ǎěǐǒǔǚ", "àèìòùǜ"]
def tone1(p):
    """Тон первого слога (0 - нейтральный)."""
    for ch in p.lower():
        for t, cs in enumerate(TONE_MARKS, 1):
            if ch in cs: return t
    return 0


def known_fn(cards):
    """Слово известно, если входит в термин карточки; национальность (страна + 人) - и если известна страна."""
    names = {n["t"] for n in BANK["names"]}
    terms = [c["t"] for c in cards]
    def known(w):
        return any(w in t for t in terms) or (len(w) > 1 and w.endswith("人") and w in names and w[:-1] in names and known(w[:-1]))
    return known


def expected(cards):
    """Независимый расчёт: доступные предложения и подсказка (слово → сколько предложений откроет, если не хватает только его)."""
    known = known_fn(cards)
    units, pairs = bank_units()
    ok, one = [], Counter()
    for u in units.values():
        miss = {w for w in words(u) if not known(w)}
        if not miss: ok.append(u["id"])
        elif len(miss) == 1: one[next(iter(miss))] += 1
    return ok, one, len(units)


# ---------- браузер ----------
async def qinfo(pg):
    return await pg.evaluate("""(()=>{const e=document.querySelector('#qp');if(!e||!e.__q)return null;const q=e.__q,u=q.card.unit;
      return {t:q.type,kind:q.kind,ans:String(q.ans),opts:(q.options||[]).map(String),id:q.card.id,own:!!u.own,roles:!!(u.roles),
        words:u.type==='pair'?null:u.words,alt:u.alt||[],tiles:[...document.querySelectorAll('#php [data-ti] b')].map(b=>b.textContent)}})()""")


async def tap_words(pg, ws):
    for w in ws:
        await pg.evaluate("w=>{const b=[...document.querySelectorAll('#php [data-ti]')].find(x=>!x.classList.contains('used')&&x.querySelector('b').textContent===w);b.click();}", w)


async def answer(pg, ok):
    """Ответ на задание верно/неверно, затем «Далее». Возвращает сведения о задании."""
    i = await qinfo(pg)
    if not i: return None
    if i["kind"] == "tiles":
        if ok: await tap_words(pg, i["words"]); await pg.click("#chk")
        else: await pg.click("#idk")
    else:
        k = i["opts"].index(i["ans"])
        await pg.click(f".opt[data-k='{k if ok else (k + 1) % len(i['opts'])}']")
    await pg.wait_for_timeout(60)
    await pg.click("#nx"); await pg.wait_for_timeout(60)
    return i


async def set_opts(pg, **o):
    await pg.evaluate(f"localStorage.setItem('{OPTS}',JSON.stringify({{...JSON.parse(localStorage.getItem('{OPTS}')||'{{}}'),...{json.dumps(o)}}}))")


async def main():
    check_bank()
    with server() as url:
        async with async_playwright() as p:
            b = await launch(p)
            ctx, pg = await demo_page(b, IPHONE[1], True)
            await pg.goto(url + "#/"); await pg.wait_for_timeout(300)
            await pg.evaluate(put_set("z1", CARDS, "Слова урока", lang="zh"))

            # --- известные слова (модуль напрямую) ---
            r = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); await m.loadBank();
              const sets=[{id:'a',cards:[{id:'1',t:'你好'},{id:'2',t:'我们'},{id:'3',t:'是'}]}];
              const all=m.knownCtx(sets,{},'sets'), lr=m.knownCtx(sets,{a:{known:['1'],srs:{'2':{reps:0,lapses:0}},fsrs:{}}},'learned');
              return {hao:all.isKnown('好'),men:all.isKnown('们'),ma:all.isKnown('吗'),sasha:all.isKnown('萨沙'),eluosi:all.isKnown('俄罗斯'),
                lHao:lr.isKnown('好'),lWomen:lr.isKnown('我们'),lShi:lr.isKnown('是'),lName:lr.isKnown('玛莎')}; })()""")
            check(r["hao"] and r["men"] and not r["ma"], f"известные слова: 好 из 你好, 们 из 我们, 吗 - нет {r}")
            check(not r["sasha"] and not r["eluosi"], "известные слова: имена и страны без наборов не известны")
            check(r["lHao"] and not r["lWomen"] and not r["lShi"] and not r["lName"], "«Только изученные»: слова карточек с верным ответом")
            # имена, страны, национальности - по наборам
            r = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); const bank=await m.loadBank();
              const base=[{id:'1',t:'我'},{id:'2',t:'他'},{id:'3',t:'是'},{id:'4',t:'叫'},{id:'5',t:'姓'}];
              const av=cards=>{ const ctx=m.knownCtx([{id:'a',cards}],{},'sets'), a=m.phAvail(bank,ctx), t=new Set(a.sents.map(u=>u.text));
                return {usa:t.has('他是美国人。'),sasha:t.has('我叫萨沙。'),liu:t.has('我姓刘。'),natK:ctx.isKnown('美国人'),liuK:ctx.isKnown('刘'),
                  rel:ctx.isKnown('人'),hint:[...a.hint,...a.hintAny].map(x=>x[0]),byNames:a.byNames}; };
              return {none:av(base),usa:av([...base,{id:'6',t:'美国'}]),sasha:av([...base,{id:'7',t:'萨沙'}]),liu:av([...base,{id:'8',t:'刘明'}]),
                lrn:(()=>{ const c=m.knownCtx([{id:'a',cards:[...base,{id:'6',t:'美国'}]}],{a:{known:['1','2','3']}},'learned'); return c.isKnown('美国人'); })()}; })()""")
            n0 = r["none"]
            check(not n0["usa"] and not n0["natK"], f"без 美国 в наборах предложение с 美国人 недоступно {n0['usa']}")
            check(r["usa"]["usa"] and r["usa"]["natK"] and not r["usa"]["rel"], "с 美国 в наборе 美国人 засчитывается по стране (人 отдельно не нужен), предложение доступно")
            check(not n0["sasha"] and r["sasha"]["sasha"], "我叫萨沙。 недоступно без 萨沙 в наборах и доступно с ним")
            check(not n0["liu"] and r["liu"]["liuK"] and r["liu"]["liu"], "фамилия 刘 засчитывается, если в наборе есть 刘明")
            check(not r["lrn"], "«Только изученные»: страна без верного ответа не открывает национальность")
            # ответное слово «да/нет»: в «是，这是我的书。» первый 是 - ответ (без линии), второй - сказуемое
            r = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); const bank=await m.loadBank();
              const one=t=>{ const u=bank.byText.get(t), d=document.createElement('div'); d.innerHTML=`<div class="phblk">${m.sentHtml(u,{roles:true})}</div>`; document.body.appendChild(d);
                m.wireSent(d,u,true); const ws=[...d.querySelectorAll('.phs .phw')], tip=k=>{ ws[k].click(); return d.querySelector('.phtip').textContent; };
                const res={roles:u.roles,cls:ws.map(x=>x.className),leg:d.querySelector('.phleg')?d.querySelector('.phleg').textContent:'',tips:[tip(0),tip(2)]}; d.remove(); return res; };
              return {yes:one('是，这是我的书。'),no:one('不是，她是学生。'),plain:one('这是我的书。')}; })()""")
            y = r["yes"]
            check(y["roles"][0] == "y" and y["roles"][3] == "p", f"банк: в «是，这是我的书。» первый 是 - ответ, второй - сказуемое {y['roles']}")
            check("ответное слово: да" in y["tips"][0] and "сказуемое" not in y["tips"][0] and "сказуемое" in y["tips"][1],
                  f"нажатие: первый 是 - «ответное слово: да», второй - «сказуемое» {y['tips']}")
            check("r-p" not in y["cls"][0] and "r-p" in y["cls"][2], f"ответное слово без линии сказуемого {y['cls'][:3]}")
            check("ответ «да/нет»" in y["leg"] and "ответ" not in r["plain"]["leg"], f"легенда: «ответ» - только если есть в предложении ({y['leg']} / {r['plain']['leg']})")
            check("ответное слово: нет" in r["no"]["tips"][0], f"不是，… - «ответное слово: нет» {r['no']['tips'][0]}")
            py = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); const sets=[{id:'f',phrases:true,lang:'zh',title:'Ф',cards:[{id:'1',t:'我 不 是 老师 。',d:'Я не учитель.'},{id:'2',t:'我 有 一 本 书 。',d:'У меня есть книга.'},{id:'3',t:'我 有 一 个 哥哥 。',d:'У меня есть брат.'}]}];
              const o=m.phSetUnits(sets,new Set()); return o.sents.map(u=>u.py.join(' ')); })()""")
            check("bú shì" in py[0] and "yì běn" in py[1] and "yí gè" in py[2], f"свои фразы без пиньиня: 不/一 собираются как произносятся {py}")
            check(n0["byNames"] > 0 and any(w in ("萨沙", "玛莎", "李军", "刘", "王", "李", "安娜", "伊万") for w in n0["hint"]), f"имена участвуют в подсказке «выучите…» {n0['hint']}")

            # --- раздел: «Доступно N из M» и подсказка ---
            ok_ids, one, total = expected(CARDS)
            await goto(pg, url, "#/phrases", 1200)
            cnt = await pg.inner_text("#phcount")
            check(f"Доступно {len(ok_ids)} " in cnt and f"из {total}" in cnt, f"раздел: «{cnt}», ожидалось {len(ok_ids)} из {total}")
            hint = await pg.inner_text(".phhint")
            top = one.most_common(1)[0]
            check(f"{top[0]}" in hint and f"(+{top[1]})" in hint and hint.startswith("Чтобы открыть больше, выучите:"), f"подсказка «выучите»: {hint[:90]}")
            check(not await pg.evaluate(OVERFLOW), "раздел: не шире экрана")
            check(await pg.query_selector("#phtile") is None, "раздел открыт (плитка - на главной)")
            await goto(pg, url, "#/", 600)
            check(await pg.query_selector("#phtile") is not None, "главная: плитка «Предложения» при китайских наборах")
            # «Только изученные»: часть слов выучена
            learned = CARDS[:12]
            await pg.evaluate(f"localStorage.setItem('{PROG}',JSON.stringify({{z1:{{known:{json.dumps([c['id'] for c in learned])}}}}}))")
            await set_opts(pg, known="learned")
            await goto(pg, url, "#/phrases", 1000)
            ok_l, _, _ = expected(learned)
            txt = await pg.inner_text("#app")
            check(f"Доступно {len(ok_l)} " in txt, f"«Только изученные»: доступно {len(ok_l)}")
            await set_opts(pg, known="sets")
            await pg.evaluate(f"localStorage.removeItem('{PROG}')")
            # мало предложений - понятное сообщение
            await pg.evaluate(put_set("z2", [{"id": "x", "t": "谢谢", "d": "спасибо"}], "Мало", lang="zh"))
            await pg.evaluate(put_set("z1", CARDS[:2], "Слова урока", lang="zh"))
            await goto(pg, url, "#/phrases", 1000)
            few = await pg.query_selector("#phfew")
            check(few is not None and "мало предложений" in (await few.inner_text()) and await pg.query_selector("#go") is None, "меньше 5 доступных: сообщение со словами и без «Начать»")
            await pg.evaluate(put_set("z1", [{"id": "n1", "t": "我", "p": "", "d": "я"}, {"id": "n2", "t": "叫", "p": "", "d": "звать"}, {"id": "n3", "t": "是", "p": "", "d": "быть"}], "Слова урока", lang="zh"))
            await goto(pg, url, "#/phrases", 1000)
            nm = await pg.query_selector("#phfew #phnames")
            check(nm is not None and "萨沙, 玛莎" in await nm.inner_text(), "мало предложений из-за имён: «Добавьте в набор имена из уроков (например, 萨沙, 玛莎)…»")
            await pg.evaluate(put_set("z1", CARDS, "Слова урока", lang="zh"))

            # --- сборка: верно, неверно, другой порядок, плашка обратно в пул ---
            await set_opts(pg, types=["build"], n="10", roles=True, py=True)
            await goto(pg, url, "#/phrases/go", 1200)
            i = await qinfo(pg)
            check(i and i["kind"] == "tiles" and len(i["tiles"]) - len(i["words"]) in (0, 1, 2) and Counter(i["words"]) <= Counter(i["tiles"]),
                  f"сборка: плашки - слова предложения и до 2 лишних {i and (i['words'], i['tiles'])}")
            # лишние плашки - только из известных слов (незнакомые имена и страны не подставляются)
            known, extra_bad, n_extra = known_fn(CARDS), [], 0
            for _ in range(10):
                i2 = await qinfo(pg)
                if not i2 or i2["kind"] != "tiles": break
                ex = list((Counter(i2["tiles"]) - Counter(i2["words"])).elements()); n_extra += len(ex)
                extra_bad += [w for w in ex if not known(w)]
                await answer(pg, True)
            check(n_extra > 0 and not extra_bad, f"сборка: лишние плашки только из известных слов (лишних {n_extra}, незнакомых {extra_bad})")
            await goto(pg, url, "#/phrases/go", 1200)
            i = await qinfo(pg)
            await tap_words(pg, i["words"][:1])
            await pg.click("#phb [data-bi]")
            back = await pg.evaluate("[document.querySelectorAll('#phb [data-bi]').length,document.querySelectorAll('#php .used').length]")
            check(back == [0, 0], "сборка: нажатие на собранную плашку возвращает её в пул")
            check(not await pg.evaluate(OVERFLOW), "сборка: плашки переносятся, не шире экрана")
            await tap_words(pg, i["words"]); await pg.click("#chk"); await pg.wait_for_timeout(100)
            check("Верно" in await pg.inner_text("#fb"), "сборка: верный порядок засчитан")
            has_lines = await pg.evaluate("document.querySelectorAll('#fb .phw[class*=\"r-\"]').length")
            leg = await pg.evaluate("[...document.querySelectorAll('#fb .phleg .phln')].map(x=>[...x.classList].find(c=>c.startsWith('r-')))")
            present = await pg.evaluate("[...new Set([...document.querySelectorAll('#fb .phs .phw')].map(x=>[...x.classList].find(c=>/^r-[spoad]$/.test(c))).filter(Boolean))]")
            if i["roles"]:
                check(has_lines > 0 and sorted(leg) == sorted(present), f"разбор: подчёркивания, легенда - только присутствующие роли {leg} / {present}")
                await pg.click("#fb .phs .phw >> nth=0"); await pg.wait_for_timeout(50)
                tip = await pg.inner_text("#fb .phtip")
                check("·" in tip and "主语" in tip or "谓语" in tip or "宾语" in tip or "定语" in tip or "状语" in tip or "обращение" in tip or "частица" in tip or "ответное слово" in tip, f"разбор: нажатие на слово - роль и значение «{tip}»")
            check(await pg.query_selector("#fb .phwt") is not None, "после ответа - разбор по словам")
            # таблица слов на 390 px: пиньинь одной строкой, значение переносится только между словами
            lay = await pg.evaluate("""(()=>{ const lines=r=>new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size, bad=[];
              document.querySelectorAll('#fb .phwt .phwp').forEach(c=>{ const r=document.createRange(); r.selectNodeContents(c); if(lines(r)>1) bad.push('py:'+c.textContent); });
              document.querySelectorAll('#fb .phwt .phwd').forEach(c=>{ const t=c.firstChild; if(!t) return; const re=/\\S+/g; let m;
                while((m=re.exec(t.textContent))){ const r=document.createRange(); r.setStart(t,m.index); r.setEnd(t,m.index+m[0].length); if(lines(r)>1) bad.push('d:'+m[0]); } });
              return {rows:document.querySelectorAll('#fb .phwt tr').length,bad}; })()""")
            check(lay["rows"] > 0 and not lay["bad"], f"таблица слов: пиньинь не переносится, значение - по словам ({lay})")
            check(not await pg.evaluate(OVERFLOW), "ответ с разбором: не шире экрана")
            await pg.click("#nx"); await pg.wait_for_timeout(80)
            i = await qinfo(pg)
            wrong = i["words"][::-1] if len(set(i["words"])) > 1 else None
            if wrong and wrong not in [[w for w in a] for a in i["alt"]]:
                await tap_words(pg, wrong); await pg.click("#chk"); await pg.wait_for_timeout(80)
                fb = await pg.inner_text("#fb")
                check("Неверно" in fb and "ваш ответ" in fb, "сборка: неверный порядок - «Неверно» и правильный ответ")
            # другой допустимый порядок (alt) - проверка движка
            alt = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); const B=await m.loadBank();
              const u=B.sents.find(x=>x.alt.length); return {alt:m.checkBuild(u,u.alt[0],B),main:m.checkBuild(u,u.words,B),rev:m.checkBuild(u,u.words.slice().reverse(),B),id:u.id}; })()""")
            check(alt["alt"] and alt["main"] and not alt["rev"], f"сборка: другой допустимый порядок засчитывается ({alt['id']})")

            # --- линии членов предложения различимы (и в тёмной теме) ---
            for scheme in ("light", "dark"):
                await pg.emulate_media(color_scheme=scheme)
                st = await pg.evaluate("""(async()=>{ const m=await import('./js/phrases.js'); const d=document.createElement('div'); d.className='phblk'; d.id='rtest';
                  d.innerHTML=m.sentHtml({id:'t',zh:['我','是','老师','的','书','。'],py:['wǒ','shì','lǎoshī','de','shū','.'],pu:new Set([5]),roles:['s','p','a','a','o',null],text:'',ru:''},{roles:true})
                    +m.sentHtml({id:'t2',zh:['我','很','好','。'],py:['wǒ','hěn','hǎo','.'],pu:new Set([3]),roles:['s','d','p',null],text:'',ru:''},{roles:true});
                  document.body.appendChild(d);
                  const g=c=>{ const s=getComputedStyle(d.querySelector('.'+c+'>.phz'),'::after'); return {bb:s.borderBottomStyle,bt:s.borderTopStyle,mask:s.maskImage||s.webkitMaskImage,bg:s.backgroundImage,col:s.color}; };
                  const r={s:g('r-s'),p:g('r-p'),o:g('r-o'),a:g('r-a'),d:g('r-d'),bgc:getComputedStyle(document.body).backgroundColor}; d.remove(); return r; })()""")
                ok = (st["s"]["bb"] == "solid" and st["s"]["bt"] == "none" and st["p"]["bb"] == "solid" and st["p"]["bt"] == "solid"
                      and st["o"]["bb"] == "dashed" and "url" in st["a"]["mask"] and "gradient" in st["d"]["bg"] and st["s"]["col"] != st["bgc"])
                check(ok, f"линии ({scheme}): одна, двойная, пунктир, волнистая, точка-тире - разные по форме, цвет не цвет фона")
            await pg.emulate_media(color_scheme="light")

            # --- разбор выключен настройкой ---
            await set_opts(pg, roles=False)
            await goto(pg, url, "#/phrases/go", 1000)
            await answer_build(pg)
            check(await pg.evaluate("document.querySelectorAll('#fb .phw[class*=\"r-\"]').length") == 0 and await pg.query_selector("#fb .phleg") is None,
                  "«Разбор по членам предложения: Выкл» - без подчёркиваний и легенды")
            await set_opts(pg, roles=True)

            # --- перевод: 4 разных варианта ---
            await set_opts(pg, types=["tr"])
            await goto(pg, url, "#/phrases/go", 1000)
            good = True
            for _ in range(6):
                i = await qinfo(pg)
                good &= i["kind"] == "choice" and len(i["opts"]) == 4 and len(set(i["opts"])) == 4 and i["ans"] in i["opts"]
                await answer(pg, True)
            check(good, "перевод: 4 варианта без повторов, правильный среди них")

            # --- ответ на реплику ---
            await set_opts(pg, types=["reply"])
            await goto(pg, url, "#/phrases/go", 1000)
            i = await qinfo(pg)
            check(i and i["t"] == "pr" and len(set(i["opts"])) == 4 and i["ans"] in i["opts"], f"ответ на реплику: 4 разных ответа {i and i['t']}")
            hid = await pg.evaluate("document.getElementById('phht').hidden")
            await pg.click("#phhb"); await pg.wait_for_timeout(50)
            check(hid and not await pg.evaluate("document.getElementById('phht').hidden"), "ответ на реплику: перевод реплики - по «Подсказке»")
            said = await pg.evaluate("window.__said.map(x=>x.text)")
            qtxt = await pg.inner_text("#qp")
            check(any(s and s in qtxt for s in said), "ответ на реплику: реплика звучит")
            await answer(pg, True)

            # --- прогресс: ошибки сохраняются и идут первыми в следующем занятии; счётчик на плитке ---
            await pg.evaluate(f"localStorage.removeItem('{PROG}')")
            await set_opts(pg, types=["build", "tr"], n="10")
            await goto(pg, url, "#/phrases/go", 1000)
            wrong_ids = []
            for k in range(10):
                i = await answer(pg, k not in (1, 4, 7))
                if i and k in (1, 4, 7): wrong_ids.append(i["id"])
            check("Повторить ошибки (3)" in await pg.inner_text("#app"), "итог: «Повторить ошибки (3)»")
            await pg.wait_for_timeout(2600)
            pr = await pg.evaluate(f"JSON.parse(localStorage.getItem('{PROG}')||'{{}}')._phrases")
            check(pr and len(pr.get("srs", {})) >= 10 and all(pr["srs"][x]["reps"] == 0 and pr["miss"][x] == 1 for x in wrong_ids) and len(pr.get("known", [])) >= 7,
                  f"прогресс: SM-2, ошибки и «выучено» по предложениям в progress/_phrases ({pr and len(pr.get('srs', {}))})")
            await goto(pg, url, "#/", 800)
            tile = await pg.inner_text("#phtile")
            check("к повторению: 3" in tile, f"плитка: «к повторению: 3» ({tile.splitlines()[-2:]})")
            check("Открытые по ссылке" not in await pg.inner_text("#app"), "прогресс «Предложений» не показывается как набор")
            await goto(pg, url, "#/phrases/go", 1000)
            first = []
            for _ in range(3):
                i = await answer(pg, True); first.append(i["id"])
            check(sorted(first) == sorted(wrong_ids), f"повторение: сначала предложения с ошибкой {first} / {wrong_ids}")

            # --- свой набор фраз ---
            await goto(pg, url, "#/new", 600)
            await pg.fill("#ti", "Мои фразы"); await pg.click("#kd [data-v='phr']"); await pg.wait_for_timeout(400)
            await pg.fill("#tx", PHR_LINES); await pg.wait_for_timeout(500)
            pv = await pg.inner_text("#pv")
            check("我 · 叫 · 萨沙" in pv and "他 · 是 · 我 · 同屋" in pv, "редактор фраз: разбивка на слова в предпросмотре (авто и пробелами)")
            check("Не распознаны" not in pv, "редактор фраз: все строки распознаны")
            await pg.click("#sv"); await pg.wait_for_timeout(700)
            st = await pg.evaluate(f"Object.values(JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))).find(s=>s.title==='Мои фразы')")
            ds = [c["d"] for c in st["cards"]]
            check(st.get("phrases") is True and st["lang"] == "zh", "набор фраз: тип сохранён (lang zh, phrases)")
            check("- Приятно познакомиться. - Мне тоже." in ds and st["cards"][0].get("p") == "Wǒ jiào Sàshā.", "набор фраз: тире в переводе и пиньинь не ломают разбор")
            u = await pg.evaluate(f"""(async()=>{{ const m=await import('./js/phrases.js'); await m.loadBank(); const s=Object.values(JSON.parse(localStorage.getItem('kartochki_demo_sets_v1'))).find(s=>s.title==='Мои фразы');
              const r=m.phSetUnits([s],m.termDict([{{lang:'zh',cards:{json.dumps(CARDS)}}}])); return {{s:r.sents.map(x=>[x.words,x.py.filter(Boolean),!!x.roles]),p:r.pairs.map(x=>x.lines.map(l=>l.ru))}}; }})()""")
            manual = [x for x in u["s"] if x[0] == ["他", "是", "我", "同屋"]]
            check(bool(manual), "набор фраз: ручная разбивка пробелами")
            check(["Wǒ", "jiào", "Sàshā"] in [x[1][:3] for x in u["s"]], "набор фраз: пиньинь по словам из пиньиня фразы")
            check(["Ты занят?", "Я очень занят."] in u["p"], "набор фраз: пара «реплика | ответ»")
            check(not any(x[2] for x in u["s"]), "набор фраз: без разбора по членам предложения")
            await set_opts(pg, src=["sets"], types=["build", "tr", "reply"], n="10")
            await goto(pg, url, "#/phrases", 1000)
            check("Из ваших наборов фраз" in await pg.inner_text("#app"), "раздел: счётчик своих фраз и настройка «Источник»")
            await goto(pg, url, "#/phrases/go", 1000)
            own_all, kinds, no_lines = True, set(), True
            for _ in range(10):
                i = await qinfo(pg)
                if not i: break
                own_all &= i["own"]; kinds.add(i["t"])
                await (answer_now(pg, i))
                no_lines &= await pg.evaluate("document.querySelectorAll('#fb .phw[class*=\"r-\"]').length") == 0
                await pg.click("#nx"); await pg.wait_for_timeout(60)
            check(own_all, "источник «Мои наборы фраз»: только свои фразы")
            check(no_lines, "свои фразы: без подчёркиваний")
            await set_opts(pg, src=["bank", "sets"])

            # --- сборка на слух скрыта без китайского голоса ---
            await set_opts(pg, types=["listen", "tr"])
            await goto(pg, url, "#/phrases", 1000)
            check(await pg.query_selector("[data-pm='types'][data-v='listen']") is not None, "с китайским голосом «Сборка на слух» есть")
            await pg.evaluate("sessionStorage.setItem('__voiceLangs',JSON.stringify(['en-US']))")
            await pg.reload(); await pg.wait_for_timeout(1500)
            await goto(pg, url, "#/phrases", 1000)
            check(await pg.query_selector("[data-pm='types'][data-v='listen']") is None, "без китайского голоса «Сборки на слух» нет в настройках")
            await goto(pg, url, "#/phrases/go", 1000)
            ts = set()
            for _ in range(5):
                i = await answer(pg, True)
                if i: ts.add(i["t"])
            check("pl" not in ts, f"без голоса нет заданий на слух {ts}")
            await pg.evaluate("sessionStorage.removeItem('__voiceLangs')")
            await pg.reload(); await pg.wait_for_timeout(1200)

            # --- ежедневный тест ---
            await set_opts(pg, types=["build", "tr", "reply"])
            await goto(pg, url, "#/daily", 1500)
            info = await pg.inner_text(".panel")
            check("Предложения: 5" in info, "ежедневный тест: до 5 заданий «Предложений» в составе")
            await pg.click("#go"); await pg.wait_for_timeout(300)
            total = int((await pg.inner_text("#qcnt")).split("/")[1].split()[0])
            n_ph, n = 0, 0
            while n < 120:
                i = await pg.evaluate("(()=>{const e=document.querySelector('#qp');return e&&e.__q?{ph:!!e.__q.card.unit}:null})()")
                if not i: break
                n_ph += i["ph"]
                if i["ph"]: await answer(pg, True)
                else:
                    q = await pg.evaluate("(()=>{const q=document.querySelector('#qp').__q;return {kind:q.kind,ans:String(q.ans),opts:(q.options||[]).map(String)}})()")
                    if q["kind"] == "recall": await pg.click("#rshow"); await pg.click("[data-rg='2']")
                    else: await pg.click(f".opt[data-k='{q['opts'].index(q['ans'])}']")
                    await pg.wait_for_timeout(40); await pg.click("#nx"); await pg.wait_for_timeout(40)
                n += 1
            res = await pg.inner_text("#app")
            check(n_ph == 5 and "Предложения: 5 из 5" in res and f"из {total}" in res, f"ежедневный тест: 5 предложений в счёте ({n_ph}, всего {total}) и строка в итоге")
            check(not pg.errs, f"нет ошибок в консоли {pg.errs[:3]}")
            await b.close()
    return check.finish("ИТОГ (Предложения)")


async def answer_build(pg):
    i = await qinfo(pg)
    if i["kind"] == "tiles": await tap_words(pg, i["words"]); await pg.click("#chk")
    else: await pg.click(f".opt[data-k='{i['opts'].index(i['ans'])}']")
    await pg.wait_for_timeout(80)


async def answer_now(pg, i):
    if i["kind"] == "tiles": await tap_words(pg, i["words"]); await pg.click("#chk")
    else: await pg.click(f".opt[data-k='{i['opts'].index(i['ans'])}']")
    await pg.wait_for_timeout(60)


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
