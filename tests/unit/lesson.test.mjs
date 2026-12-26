// «Подготовка к уроку»: готовность, порция на день, нагрузка, запись, копия (lesson.js), итог прошедшего урока
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, at, mod, random } from "./env.mjs";
const L = await mod("lesson.js"), R = await mod("srs.js"), U = await mod("util.js"), G = await mod("state.js"), D = await mod("daily.js"), A = await mod("answers.js"), ST = await mod("stats.js");
const t = U.today(), noon = d => R.dayMs(d) + 432e5, ans = (st, g, d) => R.applyAnswer(st, g, { now: noon(d) });
const known = (stab, last, x = {}) => ({ state: 2, stab, diff: 5, reps: 5, lapses: 0, last: noon(last), due: noon(last + Math.round(stab)), od: last, step: 0, ...x });

test("дата урока: только настоящий день, номер дня местный", () => {
  assert.equal(U.dayStr(L.dayNum("2026-12-29")), "2026-12-29"); for (const x of ["2026-02-30", "2026-1-05", "", null, undefined, 5, "2026-12-29T10:00", "завтра"]) assert.equal(L.dayNum(x), null, String(x));
  for (const tz of ["Pacific/Honolulu", "Europe/Moscow", "Asia/Vladivostok", "Pacific/Kiritimati"]) for (const h of [0, 11, 23]) at(new Date(Date.UTC(2026, 11, 28, h)).getTime(), tz, () => {
    const d = new Date(), here = L.dayNum(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); assert.equal(here, U.today(), tz + h); });
});
test("слово готово: не новое, последний ответ верный, вероятность в полдень дня урока - от 85%", () => {
  assert.equal(L.isReady(null, t + 3), false); assert.equal(L.isReady(known(30, t), t + 5), true); assert.equal(L.isReady(known(2, t), t + 7), false);
  assert.equal(L.isReady(known(30, t, { state: 3 }), t + 1), false, "последний ответ неверный"); assert.equal(L.isReady(known(30, t, { state: 1 }), t + 1), false);
  const x = known(10, t); let d = 0; while (L.isReady(x, t + d)) d++; assert.ok(R.fsRetr(x, noon(t + d - 1)) >= .85 && R.fsRetr(x, noon(t + d)) < .85); assert.ok(d > 10, "при стабильности 10 дней 90% - через 10 дней, 85% - позже");
});
test("порция: новые - поровну на дни до урока, кроме последнего; за день не растёт", () => {
  assert.equal(L.newShare(40, 0, 6), 7); assert.equal(L.newShare(33, 7, 6), 0); assert.equal(L.newShare(36, 4, 6), 3); assert.equal(L.newShare(40, 0, 0), 40, "урок завтра"); assert.equal(L.newShare(40, 0, -1), 40, "урок сегодня"); assert.equal(L.newShare(0, 0, 5), 0); assert.equal(L.newShare(5, 12, 3), 0, "начали больше доли");
  const fresh = Array.from({ length: 40 }, () => ({ x: null })), plan = (w, left) => L.lessonPlan(w, t + left, t, noon(t));
  assert.equal(plan(fresh, 7).todo.length, 7); assert.equal(plan(fresh, 2).todo.length, 40); assert.equal(plan(fresh, 1).todo.length, 40); assert.equal(plan(fresh, 0).todo.length, 40);
  // по одному слову: сделано + осталось всегда 7, верно или с ошибкой
  const words = fresh.map(() => ({ st: {}, x: null })); let done = 0;
  for (let k = 0; ; k++) { const p = plan(words, 7), w = p.todo[0]; assert.equal(p.todo.length + done, 7, `шаг ${k}`); if (!w) break; if (k % 3 === 0) { w.st = ans(w.st, 1, t); w.x = w.st.fsrs; assert.equal(plan(words, 7).todo.length + done, 7, "ошибка порцию не меняет"); } w.st = ans(w.st, 3, t); w.x = w.st.fsrs; done++; }
  assert.equal(done, 7);
});
test(`начатое сегодня слово узнаётся по записи (зерно ${SEED})`, () => {
  const r = random();
  for (let k = 0; k < 400; k++) { let st = {}; for (let j = 0, n = 1 + Math.floor(r.next() * 5); j < n; j++) st = ans(st, r.pick([1, 1, 2, 3, 3, 4]), t); assert.equal(L.begunToday(st.fsrs, t), true, JSON.stringify(st.fsrs)); assert.equal(L.begunToday(st.fsrs, t + 1), false); }
  let wrong = 0; for (let k = 0; k < 400; k++) { let st = {}; for (let d = 1 + Math.floor(r.next() * 6), j = 0; d > 0; d -= 1 + Math.floor(r.next() * 3), j++) st = ans(st, r.pick([1, 3, 3]), t - d); st = ans(st, r.pick([1, 3]), t); if (L.begunToday(st.fsrs, t)) wrong++; } assert.equal(wrong, 0, "начатое раньше - не сегодняшнее");
});
test("неготовые: сегодня верно - не спрашиваем, самые забытые раньше, последний день - без новых долей", () => {
  const a = { x: known(1, t - 5) }, b = { x: known(3, t - 4) }, c = { x: known(4, t - 1, { state: 3 }) }, d = { x: known(1, t) }, e = { x: known(60, t - 2) }, p = L.lessonPlan([e, b, d, a, c], t + 5, t, noon(t));
  assert.deepEqual(p.todo, [c, a, b]); assert.deepEqual([p.n, p.ready, p.fresh], [5, 1, 0]); assert.deepEqual(p.rest, [b, d, a, c]);
  const w = L.weakest([e, b, d, a, c, { x: null }], t, noon(t), 4); assert.deepEqual(w.slice(0, 2), [c, { x: null }]); assert.deepEqual(w.slice(2), [a, b]);
});
test("в занятии самые забытые - раньше, наборы чередуются", () => {
  const c = (sid, k) => ({ c: { sid, id: sid + k } }), one = Array.from({ length: 12 }, (_, k) => c("a", k)); assert.deepEqual(D.dailyOrder(one, true), one);
  const mix = [c("a", 0), c("a", 1), c("b", 0), c("a", 2), c("b", 1)]; assert.deepEqual(D.dailyOrder(mix, true).map(x => x.c.id), ["a0", "b0", "a1", "b1", "a2"]);
});
// 40 новых слов за 7 дней: ученик помнит с вероятностью FSRS, новое слово с первого раза - в 6 случаях из 10
function week(r, n, days, skip = []) {
  const words = Array.from({ length: n }, () => ({ st: {}, x: null })), day = t + days, qs = [], ps = [];
  for (let d = t; d < day; d++) { if (skip.includes(d - t)) { qs.push(0); ps.push(0); continue; } let q = 0;
    const todo = L.lessonPlan(words, day, d, noon(d)).todo; ps.push(todo.length);
    for (const w of todo) { const p = !w.x ? .6 : w.x.state === 2 ? R.fsRetr(w.x, noon(d)) : .7; let ok = r.next() < p; q++; for (let k = 0; !ok && k < 3; k++) { w.st = ans(w.st, 1, d); q++; ok = r.next() < .85; } w.st = ans(w.st, ok ? 3 : 1, d); w.x = w.st.fsrs; }
    qs.push(q); }
  return { qs, ps, ready: L.lessonPlan(words, day, day, noon(day)).ready }; }
test(`40 новых слов за 7 дней: в среднем 10-22 вопроса в день, к уроку готово почти всё (зерно ${SEED})`, () => {
  const r = random(), runs = Array.from({ length: 60 }, () => week(r, 40, 7)), by = f => [...Array(7).keys()].map(k => runs.reduce((a, x) => a + x[f][k], 0) / runs.length), days = by("qs"), avg = days.reduce((a, x) => a + x) / 7, ready = runs.reduce((a, x) => a + x.ready, 0) / runs.length;
  console.log(`# слов по дням: ${by("ps").map(x => x.toFixed(1)).join(" · ")}; вопросов с повторами ошибок: ${days.map(x => x.toFixed(1)).join(" · ")}, в среднем ${avg.toFixed(1)}; готово к уроку ${ready.toFixed(1)} из 40`);
  // в последний день новых слов уже нет - вопросов меньше
  assert.ok(avg >= 10 && avg <= 22, `в среднем ${avg}`); days.forEach((x, k) => assert.ok(x <= 25 && (x >= 9 || k === 6), `день ${k + 1}: ${x}`)); assert.ok(ready >= 37, String(ready));
  const load = L.lessonLoad(Array.from({ length: 40 }, () => ({ x: null })), t + 7, t); console.log(`# прогноз в форме: ${JSON.stringify(load)}`); assert.equal(load.perDay, 7); assert.ok(Math.abs(load.max - Math.max(...days)) <= 4, `прогноз ${load.max}, на деле ${Math.max(...days)}`);
  const miss = Array.from({ length: 40 }, () => week(r, 40, 7, [2, 3])), m = miss.reduce((a, x) => a + x.ready, 0) / miss.length; console.log(`# два дня пропущено: готово ${m.toFixed(1)}`); assert.ok(m >= 35, `пропуск распределяется сам: ${m}`);
});
test("нагрузка: 40 слов, 6 дней - 8 новых в день; большие наборы считаются быстро", () => {
  const w = n => Array.from({ length: n }, () => ({ x: null })); assert.equal(L.lessonLoad(w(40), t + 6, t).perDay, 8); assert.equal(L.lessonLoad(w(40), t + 1, t).perDay, 40); assert.equal(L.lessonLoad(w(40), t, t).max >= 40, true); assert.ok(L.lessonLoad(w(400), t + 5, t).max > 40);
  const mix = [...w(1500), ...Array.from({ length: 1500 }, (_, k) => ({ x: known(1 + k % 200, t - k % 60) }))], s = performance.now(), x = L.lessonLoad(mix, t + 60, t); assert.ok(performance.now() - s < 1500, `${performance.now() - s} мс`); assert.equal(x.n, 3000);
  assert.deepEqual(L.lessonLoad([], t + 5, t).max, 0);
});
test("запись: чистка чужих и битых данных, предел уроков", () => {
  assert.equal(L.toLesson("a", null), null); assert.equal(L.toLesson("a", { res: { ok: 1, n: 2 } }), null, "обрывок удалённого урока"); assert.equal(L.toLesson("a b", { day: "2026-12-29" }), null);
  assert.deepEqual(L.toLesson("a", { day: "2026-12-29", name: 5, sets: ["x", "x", 7, "y/z"], note: {}, from: "нет", res: { ok: 9, n: 4 } }), { id: "a", name: "", day: L.dayNum("2026-12-29"), sets: ["x"], note: "", from: null, res: { ok: 4, n: 4 } });
  const l = (id, d) => ({ id, day: t + d }); assert.equal(L.canAdd([l("a", 0), l("b", 5), l("c", -1)], t), true); assert.equal(L.canAdd([l("a", 0), l("b", 5), l("c", 9)], t), false);
});
test("копия: повтор не удваивает, наборы и раздел - новые id, прошедших не больше 10", () => {
  const item = (d, x = {}) => ({ name: "Урок", day: U.dayStr(t + d), sets: ["old", "here"], note: "n1", from: U.dayStr(t - 20), ...x }), raw = { a: item(3), b: item(5), c: item(6), d: item(9), p: item(-3, { res: { ok: 3, n: 4 } }), bad: { x: 1 } };
  const o = { ids: new Map([["old", "new"], ["here", "copy"]]), have: new Set(["here"]), noteOf: id => id === "n1" ? "n2" : "", t }, d = L.lessonsDiff([], raw, o);
  assert.deepEqual(Object.keys(d).sort(), ["a", "b", "c", "p"], "не больше трёх будущих"); assert.deepEqual(d.a, { ...item(3), sets: ["new", "here"], note: "n2" }); assert.deepEqual(d.p.res, { ok: 3, n: 4 });
  const cur = Object.entries(d).map(([id, x]) => L.toLesson(id, x)); assert.deepEqual(L.lessonsDiff(cur, { a: raw.a, b: raw.b, c: raw.c, p: raw.p }, o), {}); assert.deepEqual(L.lessonsDiff([], [1], o), {}); assert.deepEqual(L.lessonsDiff([], null, o), {});
  const many = Object.fromEntries(Array.from({ length: 15 }, (_, k) => ["p" + k, item(-1 - k)])); assert.deepEqual(Object.keys(L.lessonsDiff([], many, o)).sort(), [...Array(10).keys()].map(k => "p" + k).sort());
});
test("одинаковые слова - одно; ответ обновляет все копии, новое слово считается в норму дня один раз", () => {
  const c = (sid, id, w, kind = "zh") => ({ sid, id, t: w, d: "x", kind }), progs = { a: {}, b: {} }; for (const p of Object.values(progs)) Object.assign(p, { known: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {} });
  progs.b.fsrs.b1 = known(9, t - 1); const cards = [c("a", "a1", "狗"), c("a", "a2", "猫"), c("b", "b1", " 狗"), c("b", "b2", "猫"), c("b", "b3", "猫", "ja")], deck = { ...A.answerBook(x => progs[x.sid], () => {}, true), cards };
  D.uniteCopies(deck, all => all.find(x => deck.fsrsState(x)) || all[0]); assert.deepEqual(deck.cards.map(x => x.id), ["b1", "a2", "b3"]);
  ST.setStats({ days: {}, daily: {} }); ST.resetStatsPend(); const n = ST.newToday(); deck.answer(deck.cards[1], 3); assert.equal(ST.newToday(), n + 1); assert.ok(progs.a.fsrs.a2 && progs.b.fsrs.b2); deck.answer(deck.cards[0], 3); assert.equal(ST.newToday(), n + 1); assert.ok(progs.a.fsrs.a1); assert.deepEqual(Object.keys(progs.b.fsrs).sort(), ["b1", "b2"]);
});
