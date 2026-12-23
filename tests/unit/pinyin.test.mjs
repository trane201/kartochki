// Пиньинь и проверка введённых ответов
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, mod, random } from "./env.mjs";
const P = await mod("pinyin.js"), K = await mod("kinds.js");

test("пиньинь: цифры и знаки тонов - одно и то же, тон различает", () => {
  const same = (a, b, t = true) => P.pinyinKey(a, t) === P.pinyinKey(b, t);
  for (const [a, b] of [["ni3 hao3", "nǐ hǎo"], ["NI3HAO3", "nǐhǎo"], ["nü3", "nǚ"], ["nv3", "nǚ"], ["lu:4", "lǜ"], ["shi2er4", "shí'èr"], ["ma5", "ma"]]) assert.ok(same(a, b), `${a} = ${b}`);
  assert.ok(!same("ma1", "mā má") && !same("mai3", "mài")); assert.ok(same("mai3", "mài", false), "без тонов - верно");
});

test("пиньинь: разбор на слоги и сборка возвращают исходное", () => {
  for (const s of ["nǐ hǎo", "xiūxi", "míngbai", "shí'èr", "lǜsè", "Běijīng", "zhuàngguān", "yuán", "ér", "nǚ'ér", "guó"]) {
    const x = P.parsePinyin(s); assert.equal(P.buildPinyin(x, x.filter(y => y.syl).map(y => y.tone)), s);
  }
  assert.deepEqual([P.markSyl("hao", 3), P.markSyl("gui", 4), P.markSyl("liu", 2), P.markSyl("dou", 1), P.markSyl("lüe", 4)], ["hǎo", "guì", "liú", "dōu", "lüè"]);
});

test("варианты для «Тонов»: разные, верный среди них", () => {
  for (const s of ["nǐ hǎo", "mā", "xiūxi", "zhōngguó rén"]) for (let k = 0; k < 50; k++) {
    const o = P.toneOptions(s); assert.equal(o.correct, s); assert.ok(o.options.includes(s)); assert.equal(new Set(o.options).size, o.options.length); assert.ok(o.options.length >= 4);
  }
});

test("ответ-перевод: регистр, знаки, один из вариантов, одна опечатка", () => {
  const f = P.answerMatches;
  for (const [g, c] of [["Привет", "привет"], ["дом", "дом; здание"], ["здание", "дом, здание"], ["ёлка", "елка"], ["учиться", "учиться (в школе)"], [" вода ", "вода"], ["мужчина/муж", "мужчина/муж"]]) assert.equal(f(g, c), true, `${g} = ${c}`);
  assert.equal(f("здравствуте", "здравствуйте"), "typo"); assert.equal(f("дам", "дом"), false, "короткое слово - опечатка не прощается");
  assert.equal(f("", "дом"), false); assert.equal(f("...", "дом"), false); assert.equal(f("дома нет", "дом"), false);
});

test("английский ответ: артикли и to не ошибка, «почти верно» - одна буква в длинном слове", () => {
  const f = P.enMatch;
  for (const [g, c] of [["the house", "house"], ["Go", "to go"], ["an apple", "apple"], ["colour", "color; colour"]]) assert.equal(f(g, c), true, `${g} = ${c}`);
  assert.equal(f("recieve", "receive"), false, "перестановка - две ошибки"); assert.equal(f("aple", "apple"), "typo"); assert.equal(f("cot", "cat"), false); assert.equal(f("the", "house"), false);
});

test(`случайные строки: не падает, верный ответ всегда принимается, разметка экранирована (зерно ${SEED})`, () => {
  const r = random(), A = [..."aāeéiǐoòuüǚv nghzcs12345'-.,;/()<>&\"ёЁжx水 \t\u0000😀"];
  for (let k = 0; k < 20000; k++) {
    const s = Array.from({ length: r.int(0, 12) }, () => r.pick(A)).join("");
    P.pinyinKey(s, true); P.parsePinyin(s); assert.ok(!/<(?!\/?span)/.test(P.toneHtml(s)), s);
    if (P.normAns(s)) assert.equal(P.answerMatches(s, s), true, JSON.stringify(s));
    if (P.enNorm(s)) assert.equal(P.enMatch(s, s), true, JSON.stringify(s));
    if (P.toneable({ p: s })) assert.ok(P.toneOptions(s).options.length >= 2, JSON.stringify(s));
  }
});

test("тип набора: старые и неизвестные значения", () => {
  const zh = [{ t: "水", d: "вода" }], en = [{ t: "house", d: "дом" }, { t: "apple", d: "яблоко" }];
  assert.equal(K.setKind({ lang: "zh-CN", cards: zh }), "zh"); assert.equal(K.setKind({ lang: "en-US", cards: en }), "en"); assert.equal(K.setKind({ lang: "auto", cards: zh }), "zh");
  assert.equal(K.setKind({ cards: en }), "en"); assert.equal(K.setKind({ lang: "off", cards: zh }), "zh"); assert.equal(K.setVoice({ lang: "off" }), false); assert.equal(K.setVoice({ lang: "zh" }), true);
});
