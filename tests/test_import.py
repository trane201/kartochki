"""Импорт нескольких наборов (#/import) в демо-режиме.

Текст с заголовками «#» (папка из «Папка / Название», строки до первого заголовка), Excel (листы, колонка «Набор»),
несколько файлов сразу, Quizlet (табуляция; запятая и точка с запятой; свой разделитель), Anki .txt (колонка колоды,
вложенные колоды, HTML, выбор полей), Anki .apkg (старый формат; понятная ошибка, если файл не читается),
совпадение названия (добавить / создать новый / пропустить), деление набора больше 2000 карточек, подсказка в редакторе.
iPhone 390 px (и предпросмотр на ширине компьютера) - без выхода за край и без ошибок в консоли.
Запуск: python tests/test_import.py
"""
import asyncio, base64, json, os, sqlite3, sys, tempfile, zipfile
from playwright.async_api import async_playwright
from helpers import (DESKTOP, IPHONE, OVERFLOW, SETS_KEY, Checks, demo_page, goto, launch, put_set, server)

check = Checks()
TMP = tempfile.mkdtemp(prefix="kartochki_import_")

TEXT3 = """случайное=suíbiàn - случайно
# Китайский - урок 5
那=nà - то
谁=shéi - кто
плохая строка

# Учебник / Имена собственные
萨沙=Sàshā - Саша (мужское имя)
# English
apple - [ˈæpl] - яблоко
house - [haʊs] - дом
"""
ANKI_TXT = ('#separator:tab\n#html:true\n#notetype column:1\n#deck column:2\n#tags column:7\n'
            'Китайский\tКитайский::Урок 1\t你好\tnǐ hǎo\tпривет<br>здравствуй\t[sound:nihao.mp3]\ttag\n'
            'Китайский\tКитайский::Урок 1\t"谢谢"\txiè xie\t"спасибо &amp; ""благодарю"""\t\t\n'
            'Китайский\tКитайский::Урок 2::Диалог\t再见\tzài jiàn\tдо&nbsp;свидания<img src="a.png">\t\t\n'
            'Basic\tEnglish\tapple\t<b>яблоко</b>\t\t\t\n')


def write(name, data):
    p = os.path.join(TMP, name)
    with open(p, "wb" if isinstance(data, bytes) else "w", **({} if isinstance(data, bytes) else {"encoding": "utf-8"})) as f: f.write(data)
    return p


def apkg_old(path):
    """Небольшая колода Anki в старом формате (collection.anki2): 2 типа заметок, вложенные колоды, HTML и звук."""
    db_path = os.path.join(TMP, "c.anki2")
    if os.path.exists(db_path): os.remove(db_path)
    db = sqlite3.connect(db_path)
    db.execute("create table col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text)")
    db.execute("create table notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld text, csum integer, flags integer, data text)")
    db.execute("create table cards (id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text)")
    models = {"101": {"id": 101, "name": "Chinese", "flds": [{"name": n, "ord": i} for i, n in enumerate(["Hanzi", "Pinyin", "Meaning", "Audio"])]},
              "102": {"id": 102, "name": "Basic", "flds": [{"name": "Front", "ord": 0}, {"name": "Back", "ord": 1}]}}
    decks = {"1": {"id": 1, "name": "Default"}, "11": {"id": 11, "name": "Китайский::Урок 1"}, "12": {"id": 12, "name": "Китайский::Урок 2"}, "13": {"id": 13, "name": "English"}}
    db.execute("insert into col values (1,0,0,0,11,0,0,0,'{}',?,?,'{}','{}')", (json.dumps(models), json.dumps(decks)))
    notes = [(101, 11, ["你好", "nǐ hǎo", "привет", "[sound:nihao.mp3]"]), (101, 11, ["谢谢", "xiè xie", "спасибо<br>благодарю", ""]),
             (101, 12, ["再见", "zài jiàn", "до&nbsp;свидания", '<img src="a.png">']), (102, 13, ["apple", "<b>яблоко</b>"])]
    for k, (mid, did, f) in enumerate(notes):
        db.execute("insert into notes values (?,?,?,?,?,?,?,?,?,?,?)", (1000 + k, "g%d" % k, mid, 0, 0, "", "\x1f".join(f), f[0], 0, 0, ""))
        db.execute("insert into cards values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (2000 + k, 1000 + k, did, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""))
    db.commit(); db.close()
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(db_path, "collection.anki2"); z.writestr("media", "{}")
    return path


def apkg_unreadable(path):
    """Новый формат (collection.anki21b), который не удаётся прочитать (испорченные данные zstd)."""
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("collection.anki21b", b"\x28\xb5\x2f\xfd" + os.urandom(200)); z.writestr("collection.anki2", b"dummy"); z.writestr("meta", b"\x08\x03")
    return path


async def xlsx(pg, sheets):
    """Файл Excel из листов {имя: строки} - через SheetJS сайта."""
    b64 = await pg.evaluate("""async sheets=>{ const X=await (await import('./js/files.js')).loadXLSX(), wb=X.utils.book_new();
      for(const [n,rows] of Object.entries(sheets)) X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),n);
      return X.write(wb,{type:'base64',bookType:'xlsx'}); }""", sheets)
    return base64.b64decode(b64)


async def xls(pg, sheets):
    """Старый Excel (.xls, BIFF8) - полная сборка SheetJS из lib/."""
    b64 = await pg.evaluate("""async sheets=>{ const X=await (await import('./js/files.js')).loadXLSXFull(), wb=X.utils.book_new();
      for(const [n,rows] of Object.entries(sheets)) X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),n);
      return X.write(wb,{type:'base64',bookType:'biff8'}); }""", sheets)
    return base64.b64decode(b64)


async def excel(browser, url):
    """SheetJS: версия, старый .xls, первый лист в редакторе, .csv, экспорт в Excel и обратно."""
    ctx, pg = await demo_page(browser, IPHONE[1], True); await pg.goto(url + "#/import"); await pg.wait_for_selector("#iff", state="attached")
    v = await pg.evaluate("import('./js/files.js').then(m=>m.loadXLSX()).then(X=>X.version)")
    check(v == "0.20.3", f"SheetJS для .xlsx - 0.20.3 (в 0.18.5 известные уязвимости): {v}")
    two = {"Урок 1": [["Термин", "Транскрипция", "Перевод"], ["你好", "nǐ hǎo", "привет"], ["谢谢", "xièxie", "спасибо"]], "Урок 2": [["再见", "zàijiàn", "до свидания"]]}
    old = await xls(pg, two); v = await pg.evaluate("window.XLSX.version")
    check(v == "0.20.3" and old[:4] == b"\xd0\xcf\x11\xe0", f"SheetJS для .xls - 0.20.3: {v}")
    await pg.reload(); await pg.wait_for_selector("#iff", state="attached")
    it = await files(pg, [write("old.xls", old)])
    check([(x["title"], x["n"]) for x in it] == [("Урок 1", 2), ("Урок 2", 1)] and it[0]["cards"][0][:3] == ["你好", "nǐ hǎo", "привет"], f"импорт .xls: листы - наборы {[(x['title'], x['n']) for x in it]}")
    for name, data in (("old.xls", old), ("new.xlsx", await xlsx(pg, two)), ("t.csv", "\ufeffТермин,Перевод\n你好,\"привет, здравствуй\"\n谢谢,спасибо\n")):
        await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#sets"); await pg.evaluate("location.hash='#/new'"); await pg.wait_for_selector("#impf", state="attached")
        await pg.set_input_files("#impf", [write(name, data)]); await pg.wait_for_function("document.querySelector('#impi').textContent.startsWith('Загружено')", timeout=8000)
        t = await pg.input_value("#tx"); check("你好" in t and "谢谢" in t and "再见" not in t and "Термин" not in t, f"редактор, {name}: первый лист, без заголовка")
    await pg.evaluate(put_set("ex1", [{"id": "a", "t": "你好", "p": "nǐ hǎo", "d": "привет", "n": "=1+1"}, {"id": "b", "t": "-5", "d": "минус пять"}], "Экспорт"))
    await pg.evaluate("location.hash='#/'"); await pg.wait_for_selector("#sets"); await pg.evaluate("location.hash='#/set/ex1'"); await pg.wait_for_selector("#xx")
    async with pg.expect_download() as dl: await pg.click("#xx")
    path = await (await dl.value).path(); d = await dl.value
    rows = await pg.evaluate("async b=>{ const X=await (await import('./js/files.js')).loadXLSX(); const wb=X.read(b,{type:'base64',cellFormula:true}); const ws=wb.Sheets[wb.SheetNames[0]]; return [X.utils.sheet_to_json(ws,{header:1,raw:false}), Object.values(ws).some(c=>c&&c.f)]; }", base64.b64encode(open(path, "rb").read()).decode())
    check(d.suggested_filename == "Экспорт.xlsx" and rows[0][1][:4] == ["你好", "nǐ hǎo", "привет", "=1+1"] and not rows[1], f"экспорт в Excel читается обратно, «=…» - текст, а не формула {rows[0][1:]}")
    check(not pg.errs, f"Excel: без ошибок в консоли {pg.errs[:3]}"); await ctx.close()


async def reset(pg, url, sets=()):
    await pg.evaluate(f"localStorage.setItem('{SETS_KEY}','{{}}')")
    for s in sets: await pg.evaluate(s)
    await goto(pg, url, "#/"); await goto(pg, url, "#/import", 700)


async def items(pg):
    return await pg.evaluate("""[...document.querySelectorAll('.impset')].map(b=>({title:b.querySelector('[data-f=title]').value,
      folder:b.querySelector('[data-f=folder]').value, kind:b.querySelector('[data-f=kind]').value, n:parseInt(b.querySelector('.impn').textContent),
      cards:[...b.querySelectorAll('.impcards tr')].map(r=>[...r.cells].map(c=>c.innerText.trim())), bad:(b.querySelector('.impbad')||{}).textContent||'',
      dyn:b.querySelector('.impdyn').innerText}))""")


async def paste(pg, text):
    await pg.fill("#itx", text); await pg.wait_for_timeout(700)
    return await items(pg)


async def files(pg, paths, wait=1500):
    await pg.set_input_files("#iff", paths); await pg.wait_for_timeout(wait)
    return await items(pg)


async def do_import(pg):
    await pg.click("#igo")
    await pg.wait_for_selector(".impdone", timeout=20000)
    return await pg.evaluate(f"Object.values(JSON.parse(localStorage.getItem('{SETS_KEY}')||'{{}}'))")


def by_title(sets, title, folder=None):
    return next((s for s in sets if s["title"] == title and (folder is None or (s.get("folder") or "") == folder)), None)


async def run(browser, url):
    ctx, pg = await demo_page(browser, IPHONE[1], True)
    await pg.goto(url + "#/"); await pg.wait_for_timeout(500)

    # ---------- кнопка на главной ----------
    check(await pg.query_selector("#impbtn") is not None, "главная: кнопка «Импорт наборов»")
    await pg.click("#impbtn"); await pg.wait_for_timeout(700)
    check((await pg.evaluate("location.hash")) == "#/import", "кнопка открывает #/import")
    check("# Учебник / Имена собственные" in await pg.inner_text(".impex"), "на экране - пример текста с заголовками")

    # ---------- текст с тремя заголовками ----------
    it = await paste(pg, TEXT3)
    check(len(it) == 4, f"текст: 3 заголовка + строки до первого = 4 набора ({len(it)})")
    check(it[0]["title"] == "" and "Введите название" in it[0]["dyn"], "строки до первого заголовка - набор без названия, просит название")
    check(await pg.evaluate("document.querySelector('.impset').classList.contains('warnb')"), "набор без названия выделен")
    check(await pg.is_disabled("#igo"), "без названия «Импортировать» недоступна")
    check(it[1]["title"] == "Китайский - урок 5" and it[1]["kind"] == "zh" and it[1]["n"] == 2, f"«Китайский - урок 5»: китайский, 2 карточки ({it[1]['kind']}, {it[1]['n']})")
    check(it[1]["cards"][0][:3] == ["那", "nà", "то"], f"первые карточки в предпросмотре ({it[1]['cards'][:1]})")
    check("5" in it[1]["bad"] and "плохая строка" in it[1]["bad"], f"нераспознанная строка с номером ({it[1]['bad']})")
    check(it[2]["title"] == "Имена собственные" and it[2]["folder"] == "Учебник", f"папка из «Папка / Название» ({it[2]['folder']} / {it[2]['title']})")
    check(it[3]["kind"] == "en" and it[3]["n"] == 2, f"английский набор определён ({it[3]['kind']})")
    check(not await pg.evaluate(OVERFLOW), "предпросмотр текста на 390 px не шире экрана")
    await pg.fill(".impset >> nth=0 >> [data-f=title]", "Разное"); await pg.wait_for_timeout(200)
    await pg.fill(".impset >> nth=3 >> [data-f=folder]", "Языки"); await pg.select_option(".impset >> nth=3 >> [data-f=kind]", "none"); await pg.wait_for_timeout(200)
    check("Будет создано 4 набора" in await pg.inner_text("#isum"), "итог: будет создано 4 набора")
    sets = await do_import(pg)
    check(len(sets) == 4, f"создано 4 набора ({len(sets)})")
    s = by_title(sets, "Имена собственные")
    check(s and s["folder"] == "Учебник" and s["lang"] == "zh" and s["public"] is False, "набор в папке, китайский, непубличный")
    e = by_title(sets, "English")
    check(e and e["folder"] == "Языки" and e["lang"] == "none" and all("p" not in c for c in e["cards"]), "правки названия, папки и типа в предпросмотре применяются")
    check(by_title(sets, "Разное") is not None, "набор без названия создан под введённым названием")
    links = await pg.evaluate("[...document.querySelectorAll('.implist a')].map(a=>a.getAttribute('href'))")
    check(len(links) == 4 and all(l.startswith("#/set/") for l in links), "в итоге - ссылки на созданные наборы")
    prog = await pg.evaluate("localStorage.getItem('kartochki_progress_v1')")
    check(not prog or all(k not in prog for k in [x["id"] for x in sets]), "прогресс по новым наборам не создан")

    # ---------- Excel: 2 листа и колонка «Набор» ----------
    await reset(pg, url)
    x1 = await xlsx(pg, {"Урок 1": [["Термин", "Транскрипция", "Перевод"], ["你好", "nǐ hǎo", "привет"], ["谢谢", "xièxie", "спасибо"]],
                          "Урок 2": [["再见", "zàijiàn", "до свидания"]]})
    x2 = await xlsx(pg, {"Лист1": [["Набор", "Слово", "Перевод"], ["Учебник / Урок A", "cat", "кошка"], ["Учебник / Урок A", "dog", "собака"], ["Урок B", "red", "красный"]]})
    it = await files(pg, [write("two.xlsx", x1)])
    check([i["title"] for i in it] == ["Урок 1", "Урок 2"], f"Excel с 2 листами - 2 набора по названиям листов ({[i['title'] for i in it]})")
    check(it[0]["n"] == 2, f"строка заголовков пропущена ({it[0]['n']} карточки)")
    await reset(pg, url)
    it = await files(pg, [write("col.xlsx", x2)])
    check(sorted((i["folder"], i["title"], i["n"]) for i in it) == [("", "Урок B", 1), ("Учебник", "Урок A", 2)], f"колонка «Набор» делит лист, папка из значения ({[(i['folder'], i['title'], i['n']) for i in it]})")

    # ---------- несколько файлов сразу ----------
    await reset(pg, url)
    it = await files(pg, [write("two.xlsx", x1), write("Мой список.txt", "кот - cat\nпёс - dog\n"), write("темы.txt", "# Тема 1\na - а\n# Тема 2\nb - б\n")])
    titles = [i["title"] for i in it]
    check(titles == ["Урок 1", "Урок 2", "Мой список", "Тема 1", "Тема 2"], f"несколько файлов: листы, файл без заголовков - по имени файла, заголовки ({titles})")
    check(len(await pg.query_selector_all(".impfile")) == 3, "список выбранных файлов")
    await pg.click(".impfile >> nth=0 >> [data-rm]"); await pg.wait_for_timeout(300)
    check(len(await items(pg)) == 3, "файл можно убрать из списка")
    sets = await do_import(pg)
    check(sorted(s["title"] for s in sets) == ["Мой список", "Тема 1", "Тема 2"], "наборы из файлов созданы")

    # ---------- Quizlet ----------
    await reset(pg, url)
    it = await paste(pg, "# Quizlet\nпривет\thello\nкошка\tcat, kitty\nдом\thouse - home\n")
    check(it[0]["n"] == 3 and it[0]["cards"][1][-1] == "cat, kitty" and it[0]["cards"][2][-1] == "house - home", f"Quizlet, табуляция ({it[0]['cards']})")
    check(await pg.evaluate("[...document.querySelectorAll('[data-sep].on')].map(b=>b.dataset.v).join()") == "tab,nl", "определено: табуляция, новая строка")
    it = await paste(pg, "# Q1\nпривет,hello;кошка,cat;собака,dog;\n# Q2\nдом,house;сад,garden;\n")
    check([i["n"] for i in it] == [3, 2] and it[0]["cards"][0][-1] == "hello", f"Quizlet, запятая и точка с запятой, 2 набора ({[i['n'] for i in it]})")
    check(await pg.evaluate("[...document.querySelectorAll('[data-sep].on')].map(b=>b.dataset.v).join()") == "comma,semi", "определено: запятая, точка с запятой")
    check(await pg.evaluate("document.querySelector('.impopt').open"), "выбор разделителей открыт, когда они не обычные")
    await pg.click("[data-sep=card][data-v=nl]"); await pg.wait_for_timeout(300)
    check((await items(pg))[0]["n"] == 1, "ручной выбор «Новая строка» меняет разбор")
    it = await paste(pg, "# Свой\nкот::cat|пёс::dog\n")
    if not await pg.evaluate("document.querySelector('.impopt').open"): await pg.click(".impopt summary")
    await pg.click("[data-sep=term][data-v=custom]"); await pg.fill("[data-sepc=term]", "::")
    await pg.click("[data-sep=card][data-v=custom]"); await pg.fill("[data-sepc=card]", "|"); await pg.wait_for_timeout(700)
    it = await items(pg)
    check(it[0]["n"] == 2 and it[0]["cards"][1][0] == "пёс" and it[0]["cards"][1][-1] == "dog", f"свои разделители ({it[0]['cards']})")
    check(await pg.evaluate("document.activeElement.dataset.sepc") == "card", "поле своего разделителя не теряет фокус при разборе")

    # ---------- Anki .txt ----------
    await reset(pg, url)
    it = await files(pg, [write("anki.txt", ANKI_TXT)])
    got = [(i["folder"], i["title"], i["n"]) for i in it]
    check(got == [("Китайский", "Урок 1", 2), ("Китайский / Урок 2", "Диалог", 1), ("", "English", 1)], f"Anki .txt: колоды → наборы, вложенные → папки ({got})")
    c = it[0]["cards"]
    check(c[0][:3] == ["你好", "nǐ hǎo", "привет здравствуй"] and c[1][2] == 'спасибо & "благодарю"', f"Anki: HTML, <br>, сущности, кавычки ({c})")
    check(it[1]["cards"][0][2] == "до свидания", f"Anki: &nbsp;, картинка и звук убраны ({it[1]['cards']})")
    check(await pg.evaluate("document.querySelectorAll('.impmap').length") == 1, "выбор полей - для типа заметок с 4 полями, не для двух полей")
    check(await pg.evaluate("[...document.querySelectorAll('.impmap select')].map(s=>s.value).join()") == "t,p,d", "поля по умолчанию: термин, пиньинь, перевод (поле только со звуком не показано)")
    await pg.select_option(".impmap select >> nth=1", "n"); await pg.wait_for_timeout(300)
    it = await items(pg)
    check("nǐ hǎo" not in it[0]["cards"][0][1] and "nǐ hǎo" in it[0]["cards"][0][2], f"смена поля на «Заметка» действует на все колоды файла ({it[0]['cards'][0]}, {it[1]['cards'][0]})")
    await pg.select_option(".impmap select >> nth=1", "p"); await pg.wait_for_timeout(300)

    # ---------- Anki .apkg ----------
    await reset(pg, url)
    it = await files(pg, [apkg_old(os.path.join(TMP, "deck.apkg")), apkg_unreadable(os.path.join(TMP, "new.apkg"))], 4000)
    got = [(i["folder"], i["title"], i["n"]) for i in it]
    check(got == [("Китайский", "Урок 1", 2), ("Китайский", "Урок 2", 1), ("", "English", 1)], f".apkg (старый формат): колоды и карточки ({got})")
    check(it[0]["cards"][1][:3] == ["谢谢", "xiè xie", "спасибо благодарю"] and it[2]["cards"][0][-1] == "яблоко", f".apkg: поля и HTML ({it[0]['cards']})")
    err = await pg.inner_text("#ifl")
    check("Выгрузите колоду из Anki как текст (.txt) с названием колоды" in err and "Поддержка старых версий Anki" in err, f"нечитаемый .apkg - понятное сообщение ({err[-120:]})")
    sets = await do_import(pg)
    check(len(sets) == 3 and by_title(sets, "Урок 1", "Китайский")["lang"] == "zh", "наборы из .apkg созданы")

    # ---------- совпадение названия: три варианта ----------
    old = [{"id": "a", "t": "кот", "d": "cat"}, {"id": "b", "t": "пёс", "d": "dog"}]
    for dup, want in (("add", 3), ("new", 2), ("skip", 2)):
        await reset(pg, url, [put_set("d1", old, "Дубль", folder="Папка", lang="none")])
        it = await paste(pg, "# Папка / Дубль\nкот - cat\nконь - horse\n")
        if dup == "add":
            check("уже есть" in it[0]["dyn"] and await pg.input_value("[data-f=dup]") == "add", "совпадение названия: по умолчанию «добавить новые карточки»")
            check("повторов пропущено: 1" in it[0]["dyn"], f"видно, сколько повторов пропущено ({it[0]['dyn'][-80:]})")
        await pg.select_option("[data-f=dup]", dup); await pg.wait_for_timeout(200)
        if dup == "skip":
            check(await pg.is_disabled("#igo") and "Будет создано 0 наборов, добавлено в существующие 0" in await pg.inner_text("#isum"),
                  "«пропустить»: импортировать нечего")
            sets = await pg.evaluate(f"Object.values(JSON.parse(localStorage.getItem('{SETS_KEY}')))")
        else:
            sets = await do_import(pg)
        d1 = next(s for s in sets if s["id"] == "d1")
        if dup == "add":
            check(len(sets) == 1 and len(d1["cards"]) == 3 and [c["id"] for c in d1["cards"][:2]] == ["a", "b"], f"«добавить»: +1 карточка, повтор пропущен, старые id ({len(d1['cards'])})")
        elif dup == "new":
            n = by_title(sets, "Дубль (2)", "Папка")
            check(len(sets) == 2 and n and len(n["cards"]) == 2 and len(d1["cards"]) == 2, "«создать новый»: набор «Дубль (2)»")
        else:
            check(len(sets) == 1 and len(d1["cards"]) == 2, "«пропустить»: ничего не создано и не изменено")

    # ---------- больше 2000 карточек ----------
    await reset(pg, url)
    big = "# Большой\n" + "\n".join(f"слово{i} - word{i}" for i in range(2500))
    it = await paste(pg, big)
    check(it[0]["n"] == 2500 and "разделён на 2 части" in it[0]["dyn"], f"набор больше 2000 - предупреждение о делении ({it[0]['dyn'][:80]})")
    sets = await do_import(pg)
    p1, p2 = by_title(sets, "Большой (1)"), by_title(sets, "Большой (2)")
    check(p1 and p2 and len(p1["cards"]) == 2000 and len(p2["cards"]) == 500, "части «Большой (1)» 2000 и «Большой (2)» 500")
    full = [{"id": f"x{i}", "t": f"t{i}", "d": f"d{i}"} for i in range(1990)]
    await reset(pg, url, [put_set("f1", full, "Почти полный", lang="none")])
    it = await paste(pg, "# Почти полный\n" + "\n".join(f"new{i} - новое{i}" for i in range(30)))
    check("Добавится 10 карточек" in it[0]["dyn"] and "20" in it[0]["dyn"], f"добавление сверх 2000 - остаток отдельным набором ({it[0]['dyn'][-120:]})")
    sets = await do_import(pg)
    f1 = next(s for s in sets if s["id"] == "f1"); r = by_title(sets, "Почти полный (2)")
    check(len(f1["cards"]) == 2000 and r and len(r["cards"]) == 20, "в существующий - до 2000, остальное - «Почти полный (2)»")

    # ---------- подсказка в редакторе ----------
    await goto(pg, url, "#/new")
    await pg.fill("#tx", "a - а\nb - б"); await pg.wait_for_timeout(300)
    check(await pg.query_selector("#tomulti") is None, "редактор: без «#» подсказки нет")
    await pg.fill("#tx", TEXT3); await pg.wait_for_timeout(300)
    check("Похоже, здесь несколько наборов" in await pg.inner_text("#multi"), "редактор: подсказка при вставке текста с «#»")
    await pg.click("#tomulti"); await pg.wait_for_timeout(900)
    check((await pg.evaluate("location.hash")) == "#/import" and len(await items(pg)) == 4, "«Открыть импорт наборов» переносит текст на экран импорта")
    check(not await pg.evaluate(OVERFLOW), "экран импорта на 390 px не шире экрана")
    check(not pg.errs, f"iPhone: без ошибок в консоли {pg.errs[:3]}")
    await ctx.close()

    # ---------- компьютер: предпросмотр не шире экрана ----------
    ctx, pg = await demo_page(browser, DESKTOP[1], False)
    await pg.goto(url + "#/import"); await pg.wait_for_timeout(700)
    it = await paste(pg, TEXT3)
    await files(pg, [os.path.join(TMP, "anki.txt")])
    check(len(await items(pg)) == 7 and not await pg.evaluate(OVERFLOW), "компьютер: текст и файл вместе, не шире экрана")
    check(not pg.errs, f"компьютер: без ошибок в консоли {pg.errs[:3]}")
    await ctx.close()


async def main():
    with server() as url:
        async with async_playwright() as p:
            browser = await launch(p)
            await excel(browser, url)
            await run(browser, url)
            await browser.close()
    sys.exit(check.finish("Импорт наборов"))

asyncio.run(main())
