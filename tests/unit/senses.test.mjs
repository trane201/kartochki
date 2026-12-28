// Проверка введённого: значения перевода и чтения пиньиня (senses.js), другая карточка того же слова (same.js), вопросы с выбором без второго верного ответа
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, mod, random } from "./env.mjs";
const N = await mod("senses.js"), Q = await mod("quiz.js"), X = await mod("same.js"), P = await mod("pairs.js"), SIM = await mod("similar.js"), M = await mod("mix.js"), T = await mod("trainers/pairs.js"), S = await mod("settings.js");
S.settings.hzInput = true;
let id = 0; const card = (kind, t, p, d, sid = "s") => ({ id: "c" + id++, sid, t, p, d, kind }), zh = (...a) => card("zh", ...a), en = (...a) => card("en", ...a), no = (t, d) => card("none", t, "", d);
const ask = (type, c, given, deck = { cards: [c] }, tones = true) => Q.checkInput(Q.makeQ(type, c, deck), given, tones, deck);
const yes = (d, given, kind = "zh") => assert.equal(ask("wtd", card(kind, "x", "", d), given).ok, true, `«${d}» ← «${given}»`), nope = (d, given, kind = "zh") => assert.equal(ask("wtd", card(kind, "x", "", d), given).ok, false, `«${d}» ← «${given}»`);

test("список значений: скобки, пометки части речи, нумерация", () => {
  const f = (a, b, k) => assert.deepEqual(N.senses(a, k), b, a);
  f("сущ. одноклассник, сокурсник, товарищ (по учебе)", ["одноклассник", "сокурсник", "товарищ"]); f("товарищ (по учёбе, работе) / друг", ["товарищ", "друг"]); f("1) сущ. дом; 2) мод. гл. мочь", ["дом", "мочь"]); f("сущ. гл. труд", ["труд"]); f("сущ. 1) дом", ["дом"]);
  for (const m of ["сущ.", "гл.", "мод. гл.", "прил.", "нареч.", "мест.", "числ.", "част.", "предл.", "союз.", "межд.", "сч. сл.", "счётн. сл.", "счетн. сл.", "вводн. сл.", "суф.", "преф.", "Сущ.", "мод.гл."]) { f(m + " слово", ["слово"]); f(m + "слово, " + m + " дело", ["слово", "дело"]); f(m, [m]); }
  f("часть, доля", ["часть", "доля"]); f("часть речи", ["часть речи"]); f("союз", ["союз"]); f("союз писателей", ["союз писателей"]); f("глава", ["глава"]); f("прилежный", ["прилежный"]); f("человек сущ. мужского рода", ["человек сущ. мужского рода"]);
  f("сущ., гл. работа", ["работа"]); f("(вежливо)", ["(вежливо)"]); f("", []); f("a (б (в, г), д), е", ["a", "е"]); f("гл. город, 1) порт", ["гл. город", "1) порт"], "none");
});
test("перевод: примеры владельца", () => {
  yes("сущ. человек", "Человек"); yes("част. вопросительная частица", "Вопросительная частица"); for (const x of ["Одноклассник", "сокурсник", "товарищ", "товарищ (по учебе)", "сокурсник, одноклассник", "товарищ; одноклассник / сокурсник"]) yes("сущ. одноклассник, сокурсник, товарищ (по учебе)", x);
  yes("кто, чей", "чей, кто"); yes("кто, чей", "кто"); yes("сущ. человек", "сущ. человек"); yes("сущ. человек", "сущ человек"); yes("сущ. одноклассник, гл. труд", "гл труд"); nope("сущ., гл. труд", "сущ"); yes("ёлка", "елка"); yes("сущ.", "сущ"); yes("(вежливо)", "вежливо"); assert.match(ask("wtd", zh("人", "rén", "сущ. человек"), "челавек").note, /опечаткой/);
});
test("перевод: неверное не засчитывается", () => {
  nope("сущ. человек", "собака"); nope("сущ. человек", "сущ"); nope("сущ. человек", "сущ."); nope("кто, чей", "кто, что"); nope("кто, чей", "чей, кто, где"); nope("сущ. одноклассник, сокурсник", "одноклассник, учитель"); nope("товарищ (по учебе, работе)", "работе"); nope("товарищ (по учебе)", "по учебе");
  nope("часть", "ь"); nope("часть", ""); nope("союз", " , "); nope("часть, доля", "дол"); nope("союз писателей", "писателей"); nope("гл. работа", "гл"); nope("1) дом; 2) здание", "1"); nope("дом", "том");
});
test("английские наборы и «не язык»", () => {
  yes("сущ. кот, кошка", "кошка, кот", "en"); nope("кот", "собака", "en"); yes("столица Франции", "Столица Франции", "none"); yes("гл. город, порт", "гл город", "none"); nope("гл. город", "город", "none"); yes("гл. город, порт", "порт, гл. город", "none");
  const cat = en("cat", "kæt", "кот"); assert.equal(ask("wdt", cat, "a cat").ok, true); assert.equal(ask("wdt", cat, "dog").ok, false); assert.equal(ask("wtp", cat, "kæt").ok, true); assert.equal(ask("wtp", cat, "kɒt").ok, false);
  assert.equal(ask("wdt", no("Периметр", "сумма длин сторон"), "периметр!").ok, true);
});
test("пиньинь: несколько чтений", () => {
  const who = p => zh("谁", p, "кто"), ok = (p, g, tones = true) => ask("wtp", who(p), g, undefined, tones);
  for (const p of ["shéi / shuí", "shéi/shuí", "shéi, shuí", "shéi; shuí"]) { for (const g of ["shéi", "shuí", "shei2", "shui2", "shuí / shéi", "shéi, shuí", p]) assert.equal(ok(p, g).ok, true, `${p} ← ${g}`);
    for (const g of ["shēi", "shuì", "shéi, shuì", "shéi, shén", "shén", "", " / "]) assert.equal(ok(p, g).ok, false, `${p} ← ${g}`); assert.equal(ok(p, "shuì").note, "Слоги верные, но тоны другие."); assert.equal(ok(p, "shén").note, "");
    for (const g of ["shei", "shui", "shui, shei", "shuì"]) assert.equal(ok(p, g, false).ok, true); assert.equal(ok(p, "shen", false).ok, false); }
  const say = zh("你好，我是安娜", "nǐ hǎo, wǒ shì Ānnà", "привет, я Анна"); assert.equal(ask("wtp", say, "nǐ hǎo").ok, false, "запятая во фразе - не второе чтение"); assert.equal(ask("wtp", say, "ni3 hao3 wo3 shi4 an1 na4").ok, true);
  const yes2 = zh("是，是", "shì, shì", "да, да"); assert.equal(ask("wtp", yes2, "shì").ok, false); assert.equal(ask("wtp", zh("哪儿", "nǎr / nǎlǐ", "где"), "nǎr").ok, true);
  const c = who("shéi / shuí"), two = (a, b, tones) => ask("w2td", c, [a, b], undefined, tones); assert.equal(two("shuí", "кто").ok, true); assert.equal(two("shuì", "кто").ok, false); assert.equal(two("shui", "кто", false).ok, true); assert.equal(two("shuí", "где").ok, false);
});

const van = zh("王", "wáng", "Ван (китайская фамилия)"), lord = zh("王", "wáng", "государь", "b"), long = zh("长", "cháng", "длинный"), grow = zh("长", "zhǎng", "расти", "b"), rest = "狗猫茶书山水火木口手".split("").map((t, k) => zh(t, ["gǒu", "māo", "chá", "shū", "shān", "shuǐ", "huǒ", "mù", "kǒu", "shǒu"][k], "перевод" + k));
const wide = (cards, all) => ({ cards, same: { cards, wide: new X.Index(all) } }), OTHER = "Засчитано: другое значение этого слова.";
test("одно слово с разными значениями: подходит любая карточка того же слова из всех наборов", () => {
  const deck = wide([van, long], [van, lord, long, grow, ...rest]), one = ask("wtd", van, "государь", deck); assert.equal(one.ok, true); assert.equal(one.note, OTHER); assert.equal(ask("wtd", van, "ван", deck).note, "", "свой ответ - без строки"); assert.equal(ask("wtd", van, "Ван, государь", deck).ok, true); assert.equal(ask("wtd", van, "король", deck).ok, false);
  assert.equal(ask("wtd", van, "государь", { cards: [van, lord] }).ok, true, "список ещё не готов - выбранные наборы"); assert.equal(ask("wtd", van, "государь", { cards: [van] }).ok, false);
  assert.equal(ask("wtd", van, "государь", wide([van], [van, { ...lord, kind: "ja" }])).ok, false, "другой тип набора");
  const two = (c, a, b, t = true) => ask("w2td", c, [a, b], deck, t); assert.equal(two(long, "cháng", "длинный").note, ""); const g = two(long, "zhǎng", "расти"); assert.deepEqual([g.ok, g.note, g.title, g.res.map(x => x.ok)], [true, OTHER, "Верно!", [true, true]]);
  assert.equal(two(long, "cháng", "расти").ok, false, "пиньинь и перевод - от разных карточек"); assert.equal(two(long, "zhǎng", "длинный").ok, false); assert.equal(two(long, "chang", "расти", false).ok, false); assert.equal(two(long, "zhang", "расти", false).ok, true); assert.equal(two(long, "cháng", "длинный, расти").ok, false); assert.equal(two(van, "wáng", "государь, ван").ok, true); assert.equal(two(van, "", "государь").ok, false);
  assert.equal(ask("wtp", long, "zhǎng", deck).ok, false, "один пиньинь - как раньше");
});
test("ввод иероглифа: другое слово с точно таким же переводом", () => {
  const he = zh("他", "tā", "мест. он"), it = zh("它", "tā", "он, оно", "b"), he2 = zh("彼", "bǐ", "Он", "b"), deck = wide([he], [he, it, he2]);
  const r = ask("wdt", he, "彼", deck); assert.deepEqual([r.ok, r.note], [true, "Засчитано: другое слово с тем же переводом."]); assert.equal(ask("wdt", he, "它", deck).ok, false, "перевод совпал не полностью"); assert.equal(ask("wdt", he, "她", deck).ok, false);
  assert.equal(ask("w2dt", he, ["彼", "bǐ"], deck).ok, true); assert.equal(ask("w2dt", he, ["彼", "tā"], deck).ok, false); assert.equal(ask("w2dt", he, ["它", "tā"], deck).ok, false);
  const learn = zh("学", "xué", "учить (что-то)"), teach = zh("教", "jiāo", "учить (кого-то)"), d2 = wide([learn], [learn, teach]); assert.equal(ask("wdt", learn, "教", d2).ok, false, "уточнение в скобках другое");
  const a = zh("谁", "shéi", "кто"), b = zh("谁", "shuí", "кто", "b"); assert.equal(ask("w2dt", a, ["谁", "shuí"], wide([a], [a, b])).note, "Засчитано: другое чтение этого слова.");
  const big = en("big", "", "большой"), large = en("large", "", "прил. большой", "b"); assert.equal(ask("wdt", big, "large", wide([big], [big, large])).ok, true);
});
test("вопросы с выбором: второго верного ответа среди вариантов нет", () => {
  const F = { td: "d", dt: "t", tp: "p", pt: "t", lt: "t", ld: "d" }, king = zh("国君", "guójūn", "сущ. государь"), who = zh("谁", "shéi / shuí", "кто"), who2 = zh("孰", "shú", "который, кто"), all = [van, lord, long, grow, king, who, who2, zh("望", "wàng", "смотреть"), zh("亡", "wáng", "умирать"), zh("谁", "shuí", "чей"), ...rest];
  const seen = (type, c, deck) => { const s = new Set(); for (let k = 0; k < 60; k++) { const q = Q.makeQ(type, c, deck); assert.equal(q.options.filter(o => o === q.ans).length, 1); assert.equal(new Set(q.options).size, 6); q.options.forEach(o => s.add(o)); } return s; };
  for (const similar of [false, true]) for (const deck of [{ cards: all, similar }, { ...wide(all.filter(x => x !== lord), all), similar }]) {
    const never = (type, c, list) => { const s = seen(type, c, deck); for (const v of list) assert.ok(!s.has(v), `${type} ${c.t} (${c.d}): «${v}» среди вариантов`); };
    never("td", van, ["государь", "сущ. государь"]); never("td", king, ["государь"]); never("dt", king, ["王"]); never("dt", who, ["孰"]); never("td", who, ["который, кто", "чей"]); never("dt", zh("皇", "huáng", "государь"), ["王", "国君"]);
    never("tp", long, ["zhǎng"]); never("tp", grow, ["cháng"]); never("tp", who, ["shuí"]); never("pt", van, ["亡"]); never("pt", who, ["谁"].filter(x => x !== who.t)); never("lt", van, ["亡"]); never("ld", van, ["государь", "умирать", "сущ. государь"]); never("lt", zh("亡", "wáng", "умирать"), ["王"]); never("ld", long, ["расти"]);
    assert.ok(seen("td", rest[0], deck).size > 8, "остальные варианты - на месте");
  }
});
test("вопросы с выбором: пара из «Что я путаю» и набор из синонимов", () => {
  const king = zh("国君", "guójūn", "государь"), a = zh("他", "tā", "он"), b = zh("她", "tā", "она"), sets = cards => [{ id: "s", lang: "zh", cards }];
  assert.deepEqual(T.pairTypes({ a: van, b: king }).sort(), ["dt", "lt", "td"].filter(t => Q.QT[t].need(van)).sort()); const r = T.pairRules(sets([van, king, { ...lord }])).types({ a: van, b: king }); assert.ok(!r.includes("td") && !r.includes("dt"), "у 王 в другом наборе - то же значение");
  assert.ok(T.pairRules(sets([a, b])).types({ a, b }).includes("td"));
  const s1 = zh("大夫", "dàifu", "врач"), s2 = zh("医生", "yīshēng", "врач, доктор"), q = Q.makeQ("td", s1, wide([s1, s2], [s1, s2, ...rest])); assert.ok(q.options.length > 2 && !q.options.includes(s2.d), "варианты - из остальных наборов"); 
  // других наборов нет: не вопрос из одного варианта, а другой вид или ввод
  const small = cards => ["td", "dt", "tp", "pt", "lt", "ld"].forEach(ty => cards.forEach(c => { if (!Q.QT[ty].need(c)) return; const y = Q.makeQ(ty, c, { cards }); assert.ok(y.kind === "write" || y.options.length > 1, `${ty} ${c.t}`); }));
  small([s1, s2]); small([van, lord]); small([en("big", "", "большой"), en("large", "", "большой")]); const noP = zh("行", "", "ладно"), sh = ["是", "事", "试"].map(x => zh(x, "shì", "зн" + x)); small([...sh, noP]);
  assert.ok(Q.makeQ("tp", sh[0], wide([...sh, noP], [...sh, noP, ...rest])).options.length > 2, "карточка без пиньиня вариантом не считается");
  const far = Q.makeQ("dt", s1, wide([s1, s2], [s1, s2, ...rest])); S.settings.showPron = true; for (const o of far.options) if (o !== s1.t) assert.match(far.optHtml(o), /[āáǎàēéěèīíǐìōóǒòūúǔù]/, "пиньинь - у всех вариантов");
});
test("перевод - иероглиф: под верным вариантом - его пиньинь, а не другой карточки того же слова", () => {
  S.settings.showPron = true; const q = Q.makeQ("dt", grow, { cards: [long, grow, ...rest] }), h = q.optHtml("长"); assert.match(h, /zhǎng/); assert.ok(!/cháng/.test(h));
});
test("похожие слова: «сущ.» - не общее слово; «Вы написали» находит по одному из чтений и значений", async () => {
  assert.equal(SIM.simScore(zh("人", "rén", "сущ. человек"), zh("书", "shū", "сущ. книга")), 0); assert.ok(SIM.simScore(zh("人", "rén", "сущ. человек"), zh("者", "zhě", "суф. человек")) >= 2); assert.ok(!P.sameSound(zh("人", "rén", "a"), zh("书", "shū", "b"))); assert.ok(P.sameSound(zh("谁", "shéi / shuí", "a"), zh("X", "shuí", "b")));
  globalThis.requestAnimationFrame ||= f => f(); const dog = zh("狗", "gǒu", "сущ. собака"), who = zh("谁", "shéi / shuí", "мест. кто, чей"), cards = [dog, who, ...rest], find = (type, given, tones = true) => M.findMix(Q.makeQ(type, dog, { cards }), given, { cards }, tones).list().map(x => x.t);
  assert.deepEqual(find("wtp", "shuí"), ["谁"]); assert.deepEqual(find("wtp", "shei", false), ["谁"]); assert.deepEqual(find("wtp", "shuì"), ["谁", "水"], "тоны другие - приблизительно"); assert.deepEqual(find("wtd", "Чей"), ["谁"]); assert.deepEqual(find("wtd", "чей, кто"), ["谁"]); assert.deepEqual(find("wtd", "мест"), []);
});
test("случайные переводы: каждое значение и все вместе в любом порядке - верно, чужое - нет", () => { const r = random(), w = ["дом", "собака", "красивый", "идти", "учитель", "остров", "молоко", "вчера"], mark = ["", "", "сущ. ", "гл. ", "1) ", "мод. гл. ", "сущ. 2) "], tail = ["", "", " (разг.)", " (а, б)"];
  for (let k = 0; k < 400; k++) { const own = [...new Set(Array.from({ length: r.int(1, 4) }, () => r.pick(w)))], d = own.map(x => r.pick(mark) + x + r.pick(tail)).join(r.pick([", ", "; ", " / ", ","])), c = zh("x", "", d), other = w.find(x => !own.includes(x)), m = `«${d}», зерно ${SEED}`;
    for (const x of own) assert.equal(ask("wtd", c, x).ok, true, m + " " + x); assert.equal(ask("wtd", c, own.slice().reverse().join(", ")).ok, true, m); assert.equal(ask("wtd", c, other).ok, false, m + " " + other); assert.equal(ask("wtd", c, [...own, other].join(", ")).ok, false, m); }
});
