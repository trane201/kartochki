// «Правила»: разбор примеров, оформление текста, название из первой строки, восстановление из копии (js/notes.js)
import "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { examplesText, findRules, parseExamples, restorePlan, textHtml, titleFrom } = await import("../../js/notes.js");

test("примеры: разбор строк, непонятное - целиком", () => {
  const one = s => parseExamples(s)[0];
  assert.deepEqual(one("我去 - wǒ qù - Я иду"), { t: "我去", p: "wǒ qù", d: "Я иду" });
  assert.deepEqual(one("我去=wǒ qù — Я иду"), { t: "我去", p: "wǒ qù", d: "Я иду" });
  assert.deepEqual(one("我去\twǒ qù\tЯ иду"), { t: "我去", p: "wǒ qù", d: "Я иду" });
  assert.deepEqual(one("人 - человек - люди"), { t: "人", d: "человек - люди" });
  assert.deepEqual(one("他在家 - tā zài jiā"), { t: "他在家", p: "tā zài jiā" });
  assert.deepEqual(one("slowly - медленно"), { t: "slowly", d: "медленно" });
  assert.deepEqual(one("cat - [kæt] - кошка"), { t: "cat", p: "[kæt]", d: "кошка" });
  assert.deepEqual(one("cat\tkæt\tкошка"), { t: "cat", p: "[kæt]", d: "кошка" });
  assert.deepEqual(one("人\tчеловек\tлюди"), { t: "人", d: "человек - люди" });
  assert.deepEqual(one("我\twǒ\tя\tпример"), { t: "我", p: "wǒ", d: "я - пример" });
  assert.deepEqual(one("I am - я есть - форма to be"), { t: "I am", d: "я есть - форма to be" });
  for (const s of ["просто строка", "我去", " - ", "x -"]) assert.deepEqual(one(s), { t: s.trim() });
  assert.deepEqual(parseExamples("\n\r\n  \n"), []);
});
test("примеры: текст формы разбирается обратно в то же самое", () => {
  const ex = parseExamples("我去 - wǒ qù - Я иду\n人 - человек - люди\n他在家 - tā zài jiā\nslowly - медленно\ncat - [kæt] - кошка\nпросто строка\n水 - вода // и река\ncat\tkæt\tкошка\n人\tчеловек\tлюди");
  assert.deepEqual(parseExamples(examplesText(ex)), ex);
});
test("текст: сначала экранирование, потом оформление", () => {
  assert.equal(textHtml("а\nб\n\nв"), "<p>а<br>б</p><p>в</p>");
  assert.equal(textHtml("Так:\n- раз\n- **два**\nдальше"), "<p>Так:</p><ul><li>раз</li><li><b>два</b></li></ul><p>дальше</p>");
  assert.equal(textHtml("<b>x</b> & **<i>**"), "<p>&lt;b&gt;x&lt;/b&gt; &amp; <b>&lt;i&gt;</b></p>");
  assert.equal(textHtml("2 ** 3 ** 4 и ****"), "<p>2 ** 3 ** 4 и ****</p>");
  assert.equal(textHtml("-5 градусов"), "<p>-5 градусов</p>");
  assert.equal(textHtml(""), "");
});
test("название: из первой строки, длинная строка остаётся в тексте", () => {
  assert.deepEqual(titleFrom(" Моё ", "а\nб", []), { title: "Моё", text: "а\nб" });
  assert.deepEqual(titleFrom("", "\n**Порядок** слов\nтекст", []), { title: "Порядок слов", text: "текст" });
  const long = "слово ".repeat(40).trim(), r = titleFrom("", long, []); assert.equal(r.text, long); assert.ok(r.title.length <= 81);
  assert.equal(titleFrom("", "", [{ t: "我去" }]).title, "我去"); assert.equal(titleFrom("", "", []).title, "");
});
test("поиск: название, текст без звёздочек, примеры", () => {
  const l = [{ title: "А", text: "**очень** важно", ex: [] }, { title: "Б", text: "", ex: [{ t: "我去", p: "wǒ qù", d: "Иду" }] }];
  assert.deepEqual([findRules(l, "очень важно").length, findRules(l, "иду").length, findRules(l, "б").length, findRules(l, " ").length], [1, 1, 1, 2]);
});
test("раздел: две версии одного правила - последняя, порядок - по времени создания", async () => {
  const { normalizeNote } = await import("../../js/store.js"), r = (id, at, text) => ({ id, title: id, text, ex: [], at });
  const n = normalizeNote({ title: " Т ", items: [r("a", 1, "старая"), r("c", 3, ""), r("b", 2, ""), r("a", 1, "новая"), null, {}] });
  assert.deepEqual([n.title, n.items.map(x => x.id + x.text)], ["Т", ["aновая", "b", "c"]]);
});
test("копия: повторное восстановление ничего не меняет, перенесённые правила не удваиваются", () => {
  const rule = id => ({ id, title: "П " + id, text: "т", ex: [], at: 1 }), copy = [{ id: "n1", title: "Один", items: [rule("a"), rule("b")] }, { id: "n2", title: "Пустой", items: [] }];
  let k = 0; const nid = () => "new" + k++, first = restorePlan([], copy, nid); assert.equal(first.ops.length, 2);
  assert.equal(restorePlan(first.ops.map(o => ({ id: o.id, title: o.title, items: o.add })), copy, nid).ops.length, 0);
  const moved = [{ id: "n1", title: "Один", items: [rule("a")] }, { id: "n3", title: "Другой", items: [rule("b")] }, { id: "n2", title: "Пустой", items: [] }]; assert.equal(restorePlan(moved, copy, nid).ops.length, 0);
  const less = restorePlan([{ id: "n1", title: "Переименован", items: [rule("a")] }], copy.slice(0, 1), nid).ops; assert.deepEqual([less.length, less[0].id, less[0].title, less[0].create, less[0].add.map(r => r.id)], [1, "n1", "Переименован", false, ["b"]]);
  const big = restorePlan([], [{ id: "x", title: "Большой", items: Array.from({ length: 30 }, (_, i) => ({ ...rule("r" + i), text: "я".repeat(40000) })) }], nid); assert.deepEqual([big.ops.length, big.failed.length], [0, 1]);
});
