// Разбор импорта: строки карточек, заголовки, таблицы, Quizlet, Anki, план; случайные и испорченные данные
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, mod, random } from "./env.mjs";
const F = await mod("files.js"), I = await mod("import.js"), Z = await mod("size.js"), { MAX_CARDS } = await mod("util.js");
const tpd = c => [c.t, c.p, c.d, c.n].filter(x => x !== undefined);

test("строка карточки: разделители, пиньинь, заметка", () => {
  const one = (s, n = 3, sep = "auto") => { const r = F.parseCards(s, sep, n).cards[0]; return r && tpd(r); };
  assert.deepEqual(one("丁=dīng — гвоздь"), ["丁", "dīng", "гвоздь"]); assert.deepEqual(one("水\tshuǐ\tвода\tзаметка"), ["水", "shuǐ", "вода", "заметка"]);
  assert.deepEqual(one("水 - вода // см. 冰"), ["水", "вода", "см. 冰"]); assert.deepEqual(one("house - дом - здание", 2), ["house", "дом - здание"]);
  assert.deepEqual(one("dog; собака", 2), ["dog", "собака"]); assert.equal(one("нет разделителя"), undefined);
  assert.deepEqual(F.parseCards("a - б\n\nплохая\n - в\nг - ", "auto", 2).bad, [3, 4, 5]);
});

test("фразы: тире в переводе, пиньинь, пара", () => {
  assert.deepEqual(F.parsePhraseLine("你好！ - - Привет! - Привет."), { t: "你好！", p: "", d: "- Привет! - Привет." });
  assert.deepEqual(F.parsePhraseLine("我 叫 萨沙。=wǒ jiào Sàshā - меня зовут Саша"), { t: "我 叫 萨沙。", p: "wǒ jiào Sàshā", d: "меня зовут Саша" });
});

test("заголовки «#»: папки, строки до первого заголовка, номера строк", () => {
  const s = I.textSource("a - 1\n# HSK 1 / Урок 1\n水 - вода\nплохая\n# Урок 2\n火 - огонь", "t", "файл", "x").sets;
  assert.deepEqual(s.map(x => [x.folder, x.title, x.key]), [["", "файл", "x:0"], ["HSK 1", "Урок 1", "x:1"], ["", "Урок 2", "x:2"]]);
  const p = I.parseSet(s[1], "zh"); assert.equal(p.cards.length, 1); assert.deepEqual(p.bad, [{ n: 4, s: "плохая" }]);
});

test("таблица: колонка «Набор» делит лист, заголовки не становятся карточками", () => {
  const src = { id: "t", type: "table" }, s = I.tableSets(src, [{ name: "Лист1", rows: [["Набор", "Термин", "Пиньинь", "Перевод"], ["А / Б", "水", "shuǐ", "вода"], ["", "火", "huǒ", "огонь"]] }], "файл");
  assert.deepEqual(s.map(x => [x.folder, x.title]), [["А", "Б"], ["", "файл"]]); assert.deepEqual(I.parseSet(s[0], "zh").cards.map(tpd), [["水", "shuǐ", "вода"]]);
});

test("Quizlet: запятая и «;» определяются сами", () => {
  const src = I.textSource("cat,кошка;dog,собака;big house,большой дом;", "q", "", "q"); assert.deepEqual(src.det, { term: "comma", card: "semi" });
  assert.deepEqual(I.parseSet(src.sets[0], "en").cards.map(tpd), [["cat", "кошка"], ["dog", "собака"], ["big house", "большой дом"]]);
});

test("Anki: колоды, кавычки, HTML", () => {
  const src = I.textSource('#separator:tab\n#html:true\n#deck column:3\n水\tвода<br>жидкость\tКит::Урок 1\n"火ок"\t"огонь ""жар"""\tКит::Урок 2', "a", "", "a");
  assert.deepEqual(src.sets.map(x => [x.folder, x.title]), [["Кит", "Урок 1"], ["Кит", "Урок 2"]]);
  assert.equal(I.parseSet(src.sets[0], "zh").cards[0].d, "вода жидкость"); assert.equal(I.parseSet(src.sets[1], "zh").cards[0].d, 'огонь "жар"');
  assert.equal(I.ankiClean("{{c1::вода::подсказка}} [sound:a.mp3]&nbsp;&#1078;&#x110000;", true), "вода ж&#x110000;");
});

test("план: повтор названия, деление больших наборов, карточки не теряются", () => {
  const cards = n => Array.from({ length: n }, (_, k) => ({ id: "i" + k, t: "t" + k, d: "d" + k })), it = (title, n, dup = "add") => ({ include: true, title, folder: "", kind: "en", cards: cards(n), dup });
  assert.deepEqual(I.buildPlan([it("А", MAX_CARDS + 5)], []).ops.map(o => [o.title, o.cards.length]), [["А (1)", MAX_CARDS], ["А (2)", 5]]);
  const mine = [{ id: "s", title: " а ", folder: "", cards: cards(3) }];
  const add = I.buildPlan([it("А", 5)], mine); assert.deepEqual(add.ops.map(o => [o.type, o.cards.length]), [["add", 2]]);
  assert.deepEqual(I.buildPlan([it("А", 5, "new")], mine).ops.map(o => [o.type, o.title]), [["create", "А (2)"]]); assert.equal(I.buildPlan([it("А", 5, "skip")], mine).ops.length, 0);
  const full = I.buildPlan([it("А", MAX_CARDS + 7)], mine); assert.equal(full.ops.reduce((a, o) => a + o.cards.length, 0) + 3, MAX_CARDS + 7);
});

test("размер набора: байты UTF-8, часть не больше предела базы", () => {
  assert.ok(Z.docBytes({ a: "水" }) - Z.docBytes({ a: "" }) === 3);
  const big = Array.from({ length: 2000 }, (_, k) => ({ id: "c" + k, t: "水" + k, d: "вода", n: "заметка ".repeat(40) })), parts = Z.splitCards(big, MAX_CARDS);
  assert.ok(parts.length > 1 && parts.every(p => Z.docBytes({ cards: p }) < Z.DOC_MAX_BYTES)); assert.equal(parts.flat().length, 2000);
  assert.ok(Z.sizeProblem({ title: "x", cards: big })); assert.ok(!Z.sizeProblem({ title: "x", cards: big.slice(0, 100) }));
});

test(`случайный текст: не падает, у каждой карточки есть термин и перевод, id не повторяются (зерно ${SEED})`, () => {
  const r = random(), P = ["水", "shuǐ", "вода", "house", " - ", " — ", "=", "\t", ";", ",", ":", " // ", "\n", "\n", "\r\n", "# ", "#", " / ", "#separator:tab\n", "#deck column:2\n", "#html:true\n", '"', '""', "<b>", "&amp;", "&#99999999;", "{{c1::", "}}", "::", "|", "\u0000", "\ufeff", "😀", " "];
  for (let k = 0; k < 6000; k++) {
    const text = Array.from({ length: r.int(0, 40) }, () => r.pick(P)).join(""), src = I.textSource(text, "f", r.pick(["", "база"]), "r");
    for (const raw of src.sets) for (const kind of ["zh", "en", "none", "phr", I.guessKind(raw)]) {
      const { cards, bad } = I.parseSet(raw, kind);
      for (const c of cards) assert.ok(c.t && c.d && typeof c.t === "string", JSON.stringify([text, c]));
      assert.equal(new Set(cards.map(c => c.id)).size, cards.length, "id " + JSON.stringify(text)); assert.ok(bad.every(b => b && b.n > 0));
    }
  }
});
