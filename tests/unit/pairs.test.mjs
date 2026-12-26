// «Что я путаю»: правила пар (pairs.js), запись изменениями (stats.js, store.js), резервная копия (backup.js), план занятия (trainers/pairs.js)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SEED, mod, random } from "./env.mjs";
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL("../../hanzi.json", import.meta.url), "utf8")) });
const P = await mod("pairs.js"), ST = await mod("stats.js"), S = await mod("store.js"), B = await mod("backup.js"), T = await mod("trainers/pairs.js"), G = await mod("state.js"), U = await mod("util.js"), H = await mod("hanzi.js"), SIM = await mod("similar.js"), Q = await mod("quiz.js");
const no = () => 0, sim = () => 3, zh = (t, p, d) => ({ id: t, sid: "s", t, p, d, kind: "zh", tts: "zh-CN", lang: "zh-CN" }), en = (t, p, d) => ({ id: t, sid: "s", t, p, d, kind: "en" });
const t = U.today();

test("пара активна: ввод, две ошибки или одна у похожих слов; 60 дней без ошибок и 3 дня верных - нет", () => {
  const p = x => ({ a: "a", b: "b", k: "zh", n: 1, s: 0, at: t, ...x });
  assert.equal(P.isActive(p({ s: 1 }), no, t), true); assert.equal(P.isActive(p({ n: 2 }), no, t), true);
  assert.equal(P.isActive(p(), no, t), false); assert.equal(P.isActive(p(), sim, t), true); assert.equal(P.isActive(p(), () => 2, t), false);
  assert.equal(P.isActive(p({ n: 0 }), sim, t), false); assert.equal(P.isActive(null, sim, t), false);
  assert.equal(P.isActive(p({ n: 5, at: t - 59 }), no, t), true); assert.equal(P.isActive(p({ n: 5, at: t - 60 }), no, t), false);
  assert.equal(P.isActive(p({ n: 5, at: t - 9, r: 2, rd: t }), no, t), true); assert.equal(P.isActive(p({ n: 5, at: t - 9, r: 3, rd: t }), no, t), false);
  assert.equal(P.isActive(p({ n: 6, at: t, r: 3, rd: t }), no, t), true, "новая ошибка обнуляет счёт (и с устройства со старой версией)");
});
test("счёт дней: один раз в день, не в день ошибки, после ошибки - сначала", () => {
  let p = { n: 2, s: 0, at: 100 };
  assert.equal(P.goodStep(p, 100), null, "день ошибки не идёт в счёт"); assert.deepEqual(P.goodStep(p, 101), { r: 1, rd: 101 });
  p = { ...p, r: 1, rd: 101 }; assert.equal(P.goodStep(p, 101), null); assert.deepEqual(P.goodStep(p, 104), { r: 2, rd: 104 });
  p = { ...p, at: 105 }; assert.equal(P.goodDays(p), 0); assert.equal(P.goodStep(p, 105), null); assert.deepEqual(P.goodStep(p, 106), { r: 1, rd: 106 });
});
test("похожесть: общая часть иероглифа и тот же слог в другом тоне", async () => {
  await H.loadHanzi(true);
  for (const [a, b] of [[zh("那", "nà", "тот"), zh("哪", "nǎ", "какой")], [zh("买", "mǎi", "покупать"), zh("卖", "mài", "продавать")], [zh("请", "qǐng", "просить"), zh("情", "qíng", "чувство")], [zh("他", "tā", "он"), zh("地", "dì", "земля")]]) assert.ok(SIM.simScore(a, b) >= 3, a.t + b.t);
  assert.ok(SIM.simScore(zh("茶", "chá", "чай"), zh("山", "shān", "гора")) < 3);
});

/* Хранилище-заглушка: meta/mix, как в базе - n и s прибавляются, остальное заменяется */
async function withPairs(pairs, f) {
  const box = { mix: structuredClone(pairs), days: 0 };
  G.setStore({ demo: false, getMix: async () => structuredClone(box.mix), saveStats: p => { box.sent = structuredClone(p.mix); S.mixAdd(box.mix, p.mix); }, dropMix: async k => { delete box.mix[k]; } }); G.setUser({ uid: "u" });
  ST.resetStatsPend(); await P.loadPairs(); try { await f(box); } finally { G.setUser(null); ST.resetStatsPend(); } }
const na = zh("那", "nà", "тот"), na3 = zh("哪", "nǎ", "какой"), KEY = P.pairKey("那", "哪"), rec = x => ({ [KEY]: { a: KEY[0], b: KEY[2], k: "zh", n: 2, s: 1, at: t - 5, ...x } });

test("верно различили: n, s и at не меняются, пара не создаётся, второй раз за день не считается", async () => {
  await withPairs(rec(), box => { P.pairGood(na, [na3]); P.pairGood(na3, [na]); ST.flushStats(); assert.deepEqual(box.mix, rec({ r: 1, rd: t })); assert.deepEqual([box.sent[KEY].n, box.sent[KEY].s, box.sent[KEY].at], [0, 0, undefined]); });
  await withPairs({}, box => { P.pairGood(na, [na3]); ST.flushStats(); assert.deepEqual(box.mix, {}); });
  await withPairs(rec({ at: t }), box => { P.pairGood(na, [na3]); ST.flushStats(); assert.deepEqual(box.mix, rec({ at: t })); });
  // пару тем временем удалили на другом устройстве
  await withPairs(rec(), box => { P.pairGood(na, [na3]); box.mix = {}; ST.flushStats(); assert.deepEqual(box.mix, {}); });
});
test("ошибка обнуляет счёт, «засчитать» возвращает прежний - и до записи, и после", async () => {
  const was = rec({ r: 2, rd: t - 1 });
  await withPairs(was, async box => { P.savePair(na, na3, true); ST.flushStats(); const p = box.mix[KEY]; assert.deepEqual([p.n, p.s, p.at, P.goodDays(p)], [3, 2, t, 0]); });
  await withPairs(was, box => { P.savePair(na, na3, true)(); ST.flushStats(); assert.deepEqual(box.mix, was); });
  await withPairs(was, box => { const undo = P.savePair(na, na3, true); ST.flushStats(); undo(); ST.flushStats(); assert.deepEqual(box.mix, was); assert.equal(P.goodDays(box.mix[KEY]), 2); });
  // верно сегодня, потом ошибка и «засчитать»: сегодняшний день остаётся в счёте
  await withPairs(was, box => { P.pairGood(na, [na3]); P.savePair(na3, na, true)(); ST.flushStats(); assert.deepEqual(box.mix, rec({ r: 3, rd: t })); });
  await withPairs({}, box => { P.savePair(na, na3, true)(); ST.flushStats(); assert.deepEqual(box.mix, {}); });
});
test("счёт дней продолжается от нового снимка базы, а не от того, что был в начале занятия", async () => {
  await withPairs(rec(), box => { let live = box.mix; G.setStore({ demo: false, getMix: async () => structuredClone(live), peekMix: () => live, saveStats: p => { live = S.mixAdd(structuredClone(live), p.mix); } });
    return P.loadPairs().then(() => { live = rec({ r: 2, rd: t - 1 }); P.pairGood(na, [na3]); ST.flushStats(); assert.deepEqual(live, rec({ r: 3, rd: t })); assert.deepEqual(P.rivalsOf({ cards: [na, na3] }, na, "dt"), [], "пара снята"); }); });
});
test("слово в нескольких наборах - одна карточка, с пиньинем; нет слова или другой тип - пары нет", async () => {
  const set = (id, lang, cards) => ({ id, lang, cards: cards.map(([t, p, d], k) => ({ id: id + k, t, p, d })) }), full = set("b", "zh", [["那", "nà", "тот"], ["哪", "nǎ", "какой"]]);
  await withPairs(rec(), async () => { const l = await P.activePairs([set("a", "zh", [["那", "", "тот"]]), full]); assert.equal(l.length, 1); assert.deepEqual([l[0].a.id, l[0].b.id].sort(), ["b0", "b1"]);
    assert.deepEqual(await P.activePairs([set("a", "zh", [["那", "nà", "тот"]])]), []); assert.deepEqual(await P.activePairs([{ ...full, lang: "ja" }]), []); });
});
test("«Больше не путаю»: пара удаляется вместе с незаписанным, новая ошибка создаёт её заново", async () => {
  await withPairs(rec({ n: 7 }), async box => { P.savePair(na, na3, false); await P.dropPair(KEY); ST.flushStats(); assert.deepEqual(box.mix, {}); P.savePair(na, na3, false); ST.flushStats(); assert.deepEqual(box.mix, rec({ n: 1, s: 0, at: t })); });
});
test("mixAdd: частичное изменение не стирает остальные поля", () => {
  const r = S.mixAdd(rec({ r: 1, rd: t - 2 }), { [KEY]: { a: "x", b: "y", k: "zh", n: 1, s: 0, at: t } })[KEY]; assert.deepEqual([r.n, r.s, r.r, r.rd], [3, 1, 1, t - 2]);
});
test("резервная копия: счёт дней переносится, повтор ничего не меняет, мусор отбрасывается", () => {
  const old = rec({ r: 2, rd: t - 1 }), d = B.mixDiff({}, old); assert.deepEqual(S.mixAdd({}, d), old); assert.deepEqual(B.mixDiff(old, old), {});
  const cur = rec({ r: 1, rd: t - 3 }), d2 = B.mixDiff(cur, old), m = S.mixAdd(structuredClone(cur), d2); assert.deepEqual(m, old); assert.deepEqual(B.mixDiff(m, old), {});
  assert.deepEqual(B.mixDiff(rec({ at: t }), old), {}, "ошибка новее копии - счёт не возвращается"); assert.deepEqual(B.mixDiff(rec({ r: 1, rd: t }), old), {});
  const bad = B.mixDiff({}, rec({ r: 99, rd: 1e9 }))[KEY]; assert.deepEqual([bad.r, bad.rd], [3, t]); assert.equal("r" in B.mixDiff({}, rec({ r: "x", rd: null }))[KEY], false);
});

test("вид вопроса с двумя верными ответами не задаётся", () => {
  const f = (a, b) => ["td", "dt", "lt", "ld", "tp", "pt"].filter(k => P.fairPair(k, a, b)).join();
  assert.equal(f(na, na3), "td,dt,lt,ld,tp,pt"); assert.equal(f(zh("他", "tā", "он"), zh("她", "tā", "она")), "td,dt"); assert.equal(f(zh("看", "kàn", "смотреть; читать"), zh("读", "dú", "Читать")), "lt,tp,pt");
  assert.equal(f(zh("他", "tā", "он"), zh("它", "tā", "он, оно")), ""); assert.equal(f(zh("他", "", "он"), zh("它", "", "оно")), "td,dt", "без пиньиня - не на слух"); assert.equal(f(en("their", "", "их"), en("there", "", "там")), "td,dt", "без транскрипции звучание неизвестно"); assert.equal(f(zh("他", "tā", "он"), zh("她", "", "она")), "td,dt");
  assert.equal(f(en("sea", "[siː]", "море"), en("see", "/ˈsi:/", "видеть")), "td,dt", "скобки и ударение"); assert.equal(f(en("sea", "siː", "море"), en("say", "seɪ", "говорить")), "td,dt,lt,ld,tp,pt");
  assert.equal(f({ ...en("a", "", "кокк, цепочки"), kind: "none" }, { ...en("b", "", "кокк, гроздья"), kind: "none" }).slice(0, 5), "td,dt", "определения сравниваются целиком");
  assert.equal(f(en("sea", "siː", "море"), en("see", "siː", "видеть")), "td,dt");
});
test("обычный вопрос с выбором: второе слово пары - среди вариантов, если оно не второй верный ответ", async () => {
  const names = "狗猫茶书山水火木人口手足日月田".split(""), cards = [na, na3, ...names.map((x, k) => zh(x, ["gǒu", "māo", "chá", "shū", "shān", "shuǐ", "huǒ", "mù", "rén", "kǒu", "shǒu", "zú", "rì", "yuè", "tián"][k], "перевод" + k))], ta = zh("他", "tā", "он"), ta1 = zh("她", "tā", "она");
  const has = (deck, type, c, v) => { let n = 0; for (let k = 0; k < 40; k++) { const q = Q.makeQ(type, c, deck); assert.equal(q.options.length, 6); assert.equal(new Set(q.options).size, 6); assert.equal(q.options.filter(o => o === q.ans).length, 1); if (q.options.includes(v)) n++; } return n; };
  for (const similar of [false, true]) { const deck = { cards: [...cards, ta, ta1], similar };
    await withPairs({ ...rec(), [P.pairKey("他", "她")]: { a: "他", b: "她", k: "zh", n: 3, s: 0, at: t } }, () => {
      for (const [ty, f] of [["td", "d"], ["dt", "t"], ["tp", "p"], ["pt", "t"], ["lt", "t"], ["ld", "d"]]) { assert.equal(has(deck, ty, na, na3[f]), 40, ty); assert.equal(has(deck, ty, na3, na[f]), 40, ty); }
      assert.equal(has(deck, "dt", ta, "她"), 40); assert.deepEqual(P.rivalsOf(deck, ta, "lt"), [], "звучат одинаково - на слух не добавляем"); });
    await withPairs(rec({ at: t - 60 }), () => assert.deepEqual(P.rivalsOf(deck, na, "dt"), []));
    await withPairs({ [KEY]: { ...rec()[KEY], k: "ja" } }, () => assert.deepEqual(P.rivalsOf(deck, na, "dt"), [], "другой тип набора"));
  }
  assert.deepEqual(P.rivalsOf({ cards }, na, "dt"), [], "пары не загружены - как раньше");
});

const pair = (a, b, at = t) => ({ key: P.pairKey(a.t, b.t), p: { n: 2, s: 1, at }, a, b }), three = () => ["dt", "td", "lt"];
const some = n => Array.from({ length: n }, (_, k) => pair(zh("甲" + k, "jiǎ", "a" + k), zh("乙" + k, "yǐ", "b" + k), t - k));
test("план занятия: до 20 вопросов, на пару не меньше двух, оба слова, не подряд, свежие ошибки раньше", () => {
  for (let k = 0; k < 300; k++) { const n = 1 + k % 25, ps = some(n), plan = T.pairPlan(ps, three), used = new Set(plan.map(q => q.x));
    assert.ok(plan.length <= 20 && plan.length >= Math.min(20, n * 2)); assert.deepEqual([...used].map(x => ps.indexOf(x)).sort((a, b) => a - b), [...Array(Math.min(n, 10)).keys()]);
    for (const x of used) { const q = plan.filter(z => z.x === x); assert.ok(q.length >= 2 && q.some(z => z.c === x.a) && q.some(z => z.c === x.b), "оба слова"); assert.equal(new Set(q.map(z => z.c.t + z.t)).size, q.length); }
    if (n > 1) plan.forEach((q, i) => i && assert.notEqual(q.x, plan[i - 1].x, "одна пара подряд")); }
  // у пар разное число видов вопроса, у одной - ни одного
  for (let k = 0; k < 200; k++) { const ps = some(4), types = x => [["dt", "td", "lt"], ["lt"], ["dt", "td"], []][ps.indexOf(x)], plan = T.pairPlan(ps, types);
    assert.ok(!plan.some(q => q.x === ps[3])); for (const x of ps.slice(0, 3)) assert.ok(new Set(plan.filter(q => q.x === x).map(q => q.c)).size === 2); plan.forEach((q, i) => i && assert.notEqual(q.x, plan[i - 1].x)); }
  assert.deepEqual(T.pairPlan(some(2), () => []), []);
});
test(`возврат ошибок: через 2-4 вопроса, одна пара не подряд, занятие заканчивается (зерно ${SEED})`, () => {
  const r = random();
  for (let k = 0; k < 600; k++) { const n = 1 + k % 12, qu = T.pairQueue(some(n), three), log = []; let q; const share = r.pick([0, .2, .6, 1]);
    for (let i = 0; (q = qu.next(i)); i++) { assert.ok(i < 200, "бесконечное занятие"); if (n > 1 && i) assert.notEqual(q.x, log[i - 1].q.x, "подряд"); const ok = r.next() >= share; log.push({ q, ok }); if (!ok) qu.wrong(q, i); }
    assert.equal(qu.done, qu.N);
    log.forEach(({ q, ok }, i) => { if (ok || (q.n || 0) >= 3) return; const j = log.findIndex((z, m) => m > i && z.q.c === q.c && z.q.x === q.x); assert.ok(j > 0, "ошибка вернулась"); if (n > 1) assert.ok(j - i - 1 <= 9, `через ${j - i - 1}`); });
    if (n > 2 && share === .2) log.forEach(({ q }, i) => { const w = log.map((z, m) => m < i && !z.ok && z.q.c === q.c ? m : -1).filter(m => m >= 0); if (q.n === 1 && w.length === 1) assert.ok(i - w[0] - 1 >= 2, "рано"); }); }
});
test("чем отличаются: свои части и тоны", async () => {
  await H.loadHanzi(true);
  const own = l => l && l.map(s => s.parts.filter(p => p.own).map(p => p.p).join("")).join(), all = l => l && l.map(s => s.parts.map(p => p.p).join("+")).join();
  let d = P.pairDiff(na, na3); assert.deepEqual([all(d.signs.a), own(d.signs.a), all(d.signs.b), own(d.signs.b), d.tones], ["那", "", "口+那", "口", [[0, 4, 3]]]);
  d = P.pairDiff(zh("买", "mǎi", ""), zh("卖", "mài", "")); assert.deepEqual([own(d.signs.a), own(d.signs.b), d.tones], ["", "十", [[0, 3, 4]]]);
  d = P.pairDiff(zh("请", "qǐng", ""), zh("情", "qíng", "")); assert.deepEqual([own(d.signs.a), own(d.signs.b)], ["讠", "忄"]);
  d = P.pairDiff(zh("人", "rén", ""), zh("入", "rù", "")); assert.deepEqual([d.signs, d.tones, d.same], [null, null, false], "простые знаки не делятся");
  d = P.pairDiff(zh("他", "tā", ""), zh("她", "tā", "")); assert.equal(d.same, true);
  d = P.pairDiff(zh("老师", "lǎoshī", ""), zh("老实", "lǎoshi", "")); assert.deepEqual([d.signs.a.map(s => s.ch), d.tones], [["师"], [[1, 1, 0]]]);
  assert.equal(P.pairDiff(en("sea", "", ""), en("see", "", "")), null);
});
