// Ежедневный тест: число вопросов и состав (daily.js), одно слово из нескольких наборов - один раз (deck.js, daily.js)
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, mod, random } from "./env.mjs";
const D = await mod("daily.js"), K = await mod("deck.js"), U = await mod("util.js"), A = await mod("answers.js"), ST = await mod("stats.js"), P = await mod("progfix.js"), S = await mod("settings.js"), R = await mod("srs.js");
const t = U.today(), noon = d => R.dayMs(d) + 432e5;
const sm = (due, int = 10) => P.mark({ reps: 3, int, ease: 2.5, lapses: 0, due: t + due }), fs = (due, stab = 10) => P.mark({ state: 2, stab, diff: 5, reps: 3, lapses: 0, step: 0, last: noon(t + due - stab), due: noon(t + due) });
const started = n => ST.setStats({ days: n ? { [U.dayStr(t)]: { n, ok: n, nw: n } } : {}, daily: {} });
/* Колода: sets{набор: [[слово, срок|null, ошибок назад дней|null]…]} - как loadDeck; оба расписания с одним сроком */
function deckOf(sets, x = {}) {
  const progs = {}, cards = [], marks = [];
  for (const [sid, list] of Object.entries(sets)) { const p = progs[sid] = { known: new Set(), starred: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {} };
    list.forEach(([w, due, miss, d], k) => { const id = sid + k; cards.push({ id, sid, t: w, d: d || "перевод " + String(w).trim(), kind: "en" });
      if (due != null) { p.srs[id] = sm(due); p.fsrs[id] = fs(due); } if (miss != null) { p.miss[id] = 1; p.missAt[id] = t - miss; } }); }
  return { cards, progs, marks, ...K.deckKinds(cards), isStar: c => progs[c.sid].starred.has(c.id), toggleStar(c) { const s = progs[c.sid].starred, on = !s.has(c.id); on ? s.add(c.id) : s.delete(c.id); return on; },
    ...A.answerBook(c => progs[c.sid], (c, f) => marks.push(f + c.id), true), ...x };
}
const many = (n, name, due = null, miss = null) => Array.from({ length: n }, (_, k) => [name + k, due, miss]);
const plans = f => { for (const beta of [false, true]) f((sets) => { const p = (beta ? D.dailyPlanBeta : D.dailyPlanNormal)(D.uniteCopies(deckOf(sets)));
  const sum = Object.values(p.parts).reduce((a, b) => a + b, 0); assert.equal(sum, p.N, "сумма строк равна заголовку"); assert.equal(p.items.length, p.N); return p; }, beta ? "научный" : "обычный"); };
const parts = (due, errors, fresh, seen) => ({ due, errors, fresh, seen });

test("число вопросов: сумма трёх частей, от 30 до 50", () => {
  assert.equal(D.dailyCount(), 30); assert.equal(D.dailyCount({ due: 26, errors: 7 }), 33); assert.equal(D.dailyCount({ due: 10, errors: 5, fresh: 10 }), 30); assert.equal(D.dailyCount({ due: 10, errors: 11, fresh: 10 }), 31); assert.equal(D.dailyCount({ due: 45, errors: 4, fresh: 10 }), 50);
});
test("пример владельца: 26 к повторению, 23 ошибки, 16 из них уже к повторению, новых нет - 33 вопроса", () => plans((plan, tag) => {
  started(10);   // дневная норма новых уже выбрана
  const p = plan({ a: [...many(16, "оба", -1, 2), ...many(10, "срок", 0), ...many(7, "ошибка", 5, 3), ...many(60, "знаю", 20), ...many(20, "новое")] });
  assert.equal(p.N, 33, tag); assert.deepEqual(p.parts, parts(26, 7, 0, 0), tag); assert.equal(p.rest, 0); assert.ok(p.items.every(x => !/^(знаю|новое)/.test(x.c.t)), "изученных и новых нет");
  assert.ok(p.items.slice(0, 26).every(x => /^(оба|срок)/.test(x.c.t)), "сначала - пора повторить");
}));
test("набралось меньше 30 - добавляются изученные, и только до 30", () => plans((plan, tag) => {
  started(4); const p = plan({ a: [...many(8, "срок", -2), ...many(3, "ошибка", 4, 1), ...many(60, "знаю", 9), ...many(50, "новое")] });
  assert.equal(p.N, 30, tag); assert.deepEqual(p.parts, parts(8, 3, 6, 13), tag); assert.equal(new Set(p.items.map(x => x.c)).size, 30);
}));
test("ровно 30 и 31 - без изученных", () => plans(plan => {
  started(10); assert.deepEqual(plan({ a: [...many(30, "срок", 0), ...many(40, "знаю", 9)] }).parts, parts(30, 0, 0, 0)); const p = plan({ a: [...many(30, "срок", 0), ...many(1, "ошибка", 3, 0), ...many(40, "знаю", 9)] }); assert.equal(p.N, 31); assert.deepEqual(p.parts, parts(30, 1, 0, 0));
}));
test("больше 50: сначала просроченные, лишние - на завтра; новым и ошибкам - что осталось", () => plans((plan, tag) => {
  started(0); let p = plan({ a: [...many(62, "срок", -1), ...many(9, "ошибка", 4, 1), ...many(30, "новое")] }); assert.equal(p.N, 50, tag); assert.deepEqual(p.parts, parts(50, 0, 0, 0)); assert.equal(p.rest, 12);
  p = plan({ a: [...many(40, "срок", -1), ...many(6, "ошибка", 4, 1), ...many(30, "новое")] }); assert.equal(p.N, 50); assert.deepEqual(p.parts, parts(40, 6, 4, 0)); assert.equal(p.rest, 0);
}));
test("старые и исправленные ошибки в число не входят", () => plans(plan => { started(10); const p = plan({ a: [...many(26, "срок", 0), ...many(20, "давно", 9, 7), ...many(20, "знаю", 9)] }); assert.deepEqual(p.parts, parts(26, 0, 0, 4)); }));
test("одни новые: 10 за день, остальные вопросы - по ним же другим видом, все в строке «Новые слова»", () => plans((plan, tag) => {
  started(0); let p = plan({ a: many(40, "новое") }); assert.equal(p.N, 30, tag); assert.deepEqual(p.parts, parts(0, 0, 30, 0)); assert.equal(new Set(p.items.map(x => x.c)).size, 10);
  started(10); p = plan({ a: many(40, "новое") }); assert.equal(new Set(p.items.map(x => x.c)).size, 10, "норма выбрана - всё равно не меньше 10 разных"); assert.deepEqual(p.parts, parts(0, 0, 30, 0));
}));
test("мало карточек: повторённая - в своей строке, поровну", () => plans((plan, tag) => {
  started(0); const p = plan({ a: [["срок", -1], ["ошибка", 3, 1], ["новое", null], ["знаю", 8], ["знаю2", 9]] }); assert.equal(p.N, 30, tag); assert.deepEqual(p.parts, parts(6, 6, 6, 12)); assert.equal(p.items.filter(x => x.dup).length, 25);
}));
test("случайные наборы: сумма строк, пределы, изученные - только до 30", () => {
  const r = random(); for (let k = 0; k < 300; k++) { const n = [r.int(0, 70), r.int(0, 30), r.int(0, 30), r.int(0, 40)], nw = r.int(0, 12); if (!(n[0] + n[1] + n[2] + n[3])) continue; started(nw);
    plans(plan => { const p = plan({ a: [...many(n[0], "a", -r.int(0, 9)), ...many(n[1], "b", r.int(1, 9), r.int(0, 6)), ...many(n[2], "c")], b: many(n[3], "d", r.int(1, 30)) }), want = n[0] + n[1] + Math.min(n[2], Math.max(0, 10 - nw)), m = `зерно ${SEED}, ${n}, ${nw}`;
      assert.equal(p.N, Math.max(30, Math.min(50, want)), m); assert.equal(p.rest, Math.max(0, n[0] - 50), m); if (want >= 30) assert.equal(p.parts.seen, 0, m); if (n[0] <= 50 && want >= 30) assert.equal(p.parts.due, n[0], m); }); }
});

/* Слово в нескольких наборах */
const words = { a: [["сыр", 5], ["вода", -3], ["дом", null], ["кот", 7]], b: [["сыр", -1], [" вода ", 0], ["дом", 2], ["лес", null]], c: [["кот", null], ["сыр", -4]] };
const copyOf = (deck, c) => [c, ...deck.copies(c)].map(x => x.id).sort();
const homeDue = deck => K.dueCount(Object.keys(deck.progs).map(id => ({ id, lang: "en", cards: deck.all.filter(c => c.sid === id) })), s => deck.progs[s.id], t);
function modes(f) { const was = S.settings.beta; try { for (const beta of [false, true]) { S.settings.beta = beta; f(beta); } } finally { S.settings.beta = was; } }

test("«Повторение» по всем наборам: слово один раз, копия с самым ранним сроком, новая - последней", () => modes(() => {
  started(0); const deck = deckOf(words); deck.all = deck.cards.slice(); D.uniteReview(deck); assert.deepEqual(deck.cards.map(c => c.id).sort(), ["a1", "a3", "b2", "b3", "c1"]);
  assert.deepEqual(copyOf(deck, deck.cards.find(c => c.id === "c1")), ["a0", "b0", "c1"]); assert.equal(deck.cards.filter(c => K.isDue(deck, c, t)).length, 2); assert.equal(homeDue(deck), 2, "то же число на главной");
  assert.deepEqual(deck.cards.filter(deck.isNew).map(c => c.t), ["лес"], "слово, которое учат в другом наборе, не новое");
}));
test("ответ обновляет все копии: после «Повторения» на главной пусто, следующий срок - самый ранний из копий", () => modes(beta => {
  started(0); const deck = deckOf(words); deck.all = deck.cards.slice(); D.uniteReview(deck); const cheese = deck.cards.find(c => c.id === "c1"); deck.answer(cheese, 3);
  for (const id of ["srsb0", "srsc1", "fsrsa0", "fsrsb0", "fsrsc1"]) assert.ok(deck.marks.includes(id), id);   // a0 спросили раньше срока: SM-2 его не двигает
  assert.equal(homeDue(deck), 1); deck.answer(deck.cards.find(c => c.id === "a1"), 3); assert.equal(homeDue(deck), 0);
  const all = deck.all.map(c => K.dueDay(deck, c, beta)).filter(d => d > t); assert.equal(K.nextDueDay(deck, true), Math.min(...all));
}));
test("звёздочка у слова из нескольких наборов: видна с любой копии, снимается со всех", () => {
  const deck = deckOf(words); deck.progs.b.starred.add("b0"); D.uniteReview(deck); const c = deck.cards.find(x => x.id === "c1"); assert.ok(deck.isStar(c)); assert.equal(deck.toggleStar(c), false); assert.ok(!deck.progs.b.starred.has("b0") && !deck.isStar(c)); assert.equal(deck.toggleStar(c), true); assert.ok(deck.progs.c.starred.has("c1"));
});
test("случайные наборы: число на главной = просроченные в тесте = очередь «Повторения»", () => { const r = random();
  modes(beta => { for (let k = 0; k < 200; k++) { started(0); const set = () => many(r.int(1, 40), "w").map(() => ["w" + r.int(0, 45), r.next() < .3 ? null : r.int(-6, 8), r.next() < .2 ? r.int(0, 9) : null, r.pick(["а", "б", "в", "а, б", "сущ. б; в", "г (а, б)"])]), sets = { a: set(), b: set(), c: set() };
    const one = deckOf(sets); one.all = one.cards.slice(); const n = homeDue(one), p = (beta ? D.dailyPlanBeta : D.dailyPlanNormal)(D.uniteCopies(deckOf(sets))), rev = D.uniteReview(deckOf(sets));
    if (n + p.rest <= 50) assert.ok(p.parts.due >= n, `зерно ${SEED}`); assert.equal(new Set(p.items.filter(x => x.part === "due").map(x => x.c)).size + p.rest, n, `зерно ${SEED}`); assert.equal(rev.cards.filter(c => K.isDue(rev, c, t)).length, n, `зерно ${SEED}`); } });
});
test("случайные наборы: ещё не начатый набор не меняет число «к повторению»", () => { const r = random(); modes(() => { for (let k = 0; k < 200; k++) { const d = () => r.pick(["а", "б", "в", "а, б", "б; в", "в, а"]), set = f => many(r.int(1, 12), "w").map(() => ["w" + r.int(0, 5), f(), null, d()]), a = set(() => r.next() < .3 ? null : r.int(-6, 3)), b = set(() => r.int(-6, 3)), c = set(() => null);
  const n = s => { const x = deckOf(s); x.all = x.cards.slice(); const h = homeDue(x), y = D.uniteReview(x); assert.equal(y.cards.filter(z => K.isDue(y, z, t)).length, h, `зерно ${SEED}`); return h; }; assert.equal(n({ a, b }), n({ a, b, c }), `зерно ${SEED}`); } }); });
test("разный тип набора - разные слова", () => { const set = lang => ({ lang, cards: [{ id: "x", t: "a", d: "б" }] }); assert.equal(K.dueCount([set("en"), set("fr")], () => ({ srs: { x: sm(-1) }, fsrs: {} }), t), 2); assert.equal(K.dueCount([set("en"), set("en")], () => ({ srs: { x: sm(-1) }, fsrs: {} }), t), 1); });
test("разные значения слова - разные карточки: объединяет хотя бы одно общее значение, в том числе через третью карточку", () => modes(beta => {
  const sets = { a: [["王", -1, null, "Ван (китайская фамилия)"], ["人", -2, null, "сущ. человек"]], b: [["王", -3, null, "государь"], ["人", -1, null, "люди, человек"]] }, ids = l => l.map(g => g.map(c => c.id).join("+")).sort();
  const deck = deckOf(sets); deck.all = deck.cards.slice(); assert.deepEqual(ids(K.copyGroups(deck.all)), ["a0", "a1+b1", "b0"]); assert.equal(homeDue(deck), 3); D.uniteReview(deck); assert.equal(deck.cards.length, 3);
  const wang = deck.cards.find(c => c.id === "a0"); assert.deepEqual(deck.copies(wang), []); deck.answer(wang, 3); assert.ok(deck.progs.a.srs.a0.due > t && deck.progs.b.srs.b0.due < t, "ответ о фамилии не отодвигает «государь»"); assert.equal(homeDue(deck), 2);
  // «Ван, государь» связывает обе, даже если её срок не подошёл
  const three = deckOf({ ...sets, c: [["王", 5, null, "Ван; государь"]] }); three.all = three.cards.slice(); assert.deepEqual(ids(K.copyGroups(three.all)), ["a0+b0+c0", "a1+b1"]); assert.equal(homeDue(three), 2);
  assert.equal((beta ? D.dailyPlanBeta : D.dailyPlanNormal)(D.uniteCopies(three)).parts.due >= 2, true);
  // та же карточка ещё не начата (выданный набор не открывали): группы не соединяет, число не зависит от того, есть ли этот набор в списке
  const fresh = deckOf({ ...sets, c: [["王", null, null, "Ван; государь"]] }); fresh.all = fresh.cards.slice(); assert.equal(homeDue(fresh), 3); D.uniteCopies(fresh); assert.deepEqual(ids(fresh.cards.map(c => [c, ...fresh.copies(c)])), ["a0+c0", "a1+b1", "b0"]);
}));
