// Единое правило учёта ответа: applyAnswer (srs.js), answerBook (answers.js), метка версии (progfix.js), личная поправка (calib.js)
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, at, junk, mod, random } from "./env.mjs";
const S = await mod("srs.js"), P = await mod("progfix.js"), A = await mod("answers.js"), C = await mod("calib.js"), ST = await mod("stats.js"), U = await mod("util.js");
const DAY = 864e5, ZONES = ["Pacific/Honolulu", "America/New_York", "UTC", "Europe/Moscow", "Asia/Shanghai", "Asia/Vladivostok"], NOON = Date.UTC(2026, 5, 10, 12);
const due = x => S.fsDay(x.due);
const book = p => { const pr = { known: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {}, ...p }, marks = []; return { pr, marks, ...A.answerBook(() => pr, (c, f) => marks.push(f + c.id), true) }; };
const card = { id: "c", sid: "s" };
// случайная запись «после нескольких дней занятий»
function history(r, days = r.int(0, 6)) { let st = {}; for (let d = days; d > 0; d--) st = S.applyAnswer(st, r.int(1, 4), { now: Date.now() - d * r.int(1, 3) * DAY }); return st; }

test(`случайные занятия: повторы за день срок не отодвигают, после верного - не раньше завтра, после ошибки - сегодня (зерно ${SEED})`, () => {
  const r = random(); assert.ok(S.fsrsApi(), "ts-fsrs загружена");
  for (let k = 0; k < 400; k++) { const tz = r.pick(ZONES); let day = Date.UTC(2026, r.int(0, 11), r.int(1, 28), 6), st = {};   // в этот час ни в одном из поясов занятие не переходит через полночь
    const id = "k" + k;
    for (let d = 0; d < 12; d++) {
      let first = null, wrong = null, plain = true;   // plain - только «помню» и «не помню», как у проверенных сайтом ответов
      for (let n = r.int(1, 8), m = 0; m < n; m++) at(day + m * 6e5, tz, () => {
        const t = U.today(), g = r.pick([1, 3, 3, 3, 2, 4]), was = st; if (g !== 1 && g !== 3) plain = false; st = S.applyAnswer(st, g, { id });
        assert.ok(P.marked(st.srs) && P.marked(st.fsrs), "метка версии"); assert.ok(st.fsrs.last <= Date.now() && st.fsrs.stab > 0 && st.fsrs.diff >= 1 && st.fsrs.diff <= 10);
        if (g === 1) { assert.ok(st.srs.due === t && due(st.fsrs) === t, "после ошибки - на сегодня");
          if (wrong) { assert.equal(st.srs.ease, was.srs.ease); assert.equal(st.srs.lapses, wrong.srs.lapses); assert.equal(st.fsrs.lapses, wrong.fsrs.lapses); assert.equal(st.fsrs.diff, st.fsrs === was.fsrs ? was.fsrs.diff : st.fsrs.diff); }
          wrong = st; return; }
        assert.ok(st.srs.due > t && due(st.fsrs) > t && st.fsrs.state === 2, `верно, а карточка на сегодня ${JSON.stringify(st)}`);
        if (wrong && !plain) first = null;   // после ошибки «легко» вправе дать больше, чем «помню» до неё
        if (first) { assert.ok(st.srs.due <= first.srs.due, "SM-2 не дальше первого верного"); assert.ok(due(st.fsrs) <= due(first.fsrs), `FSRS не дальше первого верного ${due(st.fsrs) - t} ${due(first.fsrs) - t}`); }
        else first = st;
        const again = S.applyAnswer(st, 3, { id }); assert.ok(again.srs === st.srs && again.fsrs === st.fsrs && !again.first, "ещё раз верно - тренировка");
      });
      day += r.int(1, 9) * DAY;
    } }
});

test("верно раньше срока в другой день: SM-2 не меняется, FSRS учитывает", () => {
  const st = at(NOON - 2 * DAY, "UTC", () => S.applyAnswer(S.applyAnswer({}, 4), 3)), x = at(NOON, "UTC", () => S.applyAnswer(st, 3));
  assert.equal(x.srs, st.srs); assert.ok(x.fsrs.stab > st.fsrs.stab && x.fsrs.last === NOON && x.first);
});

test("новая карточка: «помню» - завтра и через 2 дня; «трудно» на новой и на забытой - завтра", () => at(NOON, "UTC", () => {
  const T = U.today(), g = r => { const x = S.applyAnswer({}, r); return [x.srs.due - T, due(x.fsrs) - T]; };
  assert.deepEqual([1, 2, 3].map(g), [[0, 0], [1, 1], [1, 2]]);
  const old = { srs: { reps: 5, int: 12, ease: 2.5, lapses: 0, due: T }, fsrs: { due: NOON, stab: 60, diff: 3, reps: 6, lapses: 0, state: 2, last: NOON - 60 * DAY, step: 0 } };
  const x = S.applyAnswer(S.applyAnswer(old, 1), 2); assert.equal(due(x.fsrs), T + 1); assert.ok(x.fsrs.stab > .1); assert.equal(x.srs.lapses, 1);
}));

test(`битые данные не роняют ответ (зерно ${SEED})`, () => {
  const r = random(), warn = console.warn; console.warn = () => {};
  try { for (let k = 0; k < 3000; k++) {
    const rec = keys => r.next() < .2 ? junk(r) : Object.fromEntries(keys.map(f => [f, r.next() < .5 ? junk(r) : r.pick([1, 2, 5, U.today(), Date.now()])]));
    const p = P.normProg({ known: [], srs: { c: rec(["reps", "int", "ease", "lapses", "due", "v", "ed"]) }, fsrs: { c: rec(["due", "stab", "diff", "reps", "lapses", "state", "last", "step", "v", "od"]) } });
    const g = r.int(1, 4), x = S.applyAnswer({ srs: p.srs.c, fsrs: p.fsrs.c }, g), t = U.today();
    assert.ok(g === 1 ? x.srs.due === t && due(x.fsrs) === t : x.srs.due > t && due(x.fsrs) > t, JSON.stringify([p, g, x]));
    const y = P.normProg({ known: [], srs: { c: x.srs }, fsrs: { c: x.fsrs } }); assert.deepEqual([y.srs.c, y.fsrs.c], [x.srs, x.fsrs], "сохранённое читается как есть");
  } } finally { console.warn = warn; }
});

test(`«засчитать» = сразу верный ответ: расписания, ошибки, «знаю», статистика (зерно ${SEED})`, () => {
  const r = random();
  for (let k = 0; k < 500; k++) {
    const st = history(r), miss = r.int(0, 3), missAt = U.today() - r.int(0, 9), known = r.next() < .5, mk = () => book({ srs: st.srs ? { c: st.srs } : {}, fsrs: st.fsrs ? { c: st.fsrs } : {}, miss: miss ? { c: miss } : {}, missAt: miss ? { c: missAt } : {}, known: new Set(known ? ["c"] : []) });
    const a = mk(), b = mk(), o = { guess: 0, known: r.pick([undefined, true]) }; ST.setStats({ days: {}, daily: {} }); ST.resetStatsPend();
    at(NOON + 400 * DAY, "UTC", () => {
      a.answer(card, 1, { ...o, known: o.known && false }); assert.equal(a.missN(card), miss + 1); const n1 = ST.newToday(); assert.ok(a.recount(card)); assert.ok(!a.recount(card), "второй раз - нечего отменять");
      const cal = structuredClone(ST.stats.cal || {}); assert.equal(ST.newToday(), n1, "новая карточка посчитана один раз"); assert.equal(n1, st.srs ? 0 : 1);
      ST.setStats({ days: {}, daily: {} }); b.answer(card, 3, o); assert.deepEqual(cal, ST.stats.cal || {}, "счётчики поправки");
    });
    const v = x => [x.pr.srs.c, x.pr.fsrs.c, x.missN(card), x.missAt(card) || 0, x.pr.known.has("c")];
    assert.deepEqual(v(a), v(b)); assert.ok(a.marks.includes("srsc") && a.marks.includes("fsrsc") && a.marks.includes("missc"));
  }
});

test("«засчитать» возможно только для последнего неверного ответа", () => {
  const a = book(), c2 = { id: "d", sid: "s" }; a.answer(card, 1); a.answer(c2, 1); assert.ok(!a.recount(card)); assert.ok(a.recount(c2)); a.answer(card, 3); assert.ok(!a.recount(card));
});

test("сроки под кнопками - ровно то, что запишется", () => {
  const r = random(); ST.setStats({ days: {}, daily: {}, cal: { "18_0": { n: 900, ok: 700 } } });
  for (let k = 0; k < 300; k++) { const st = history(r), t = U.today(), c = { id: "c" + k, sid: "s" }, mk = () => book({ srs: st.srs ? { [c.id]: st.srs } : {}, fsrs: st.fsrs ? { [c.id]: st.fsrs } : {} });
    for (const beta of [true, false]) { const days = mk().nextDays(c, beta);
      [1, 2, 3, 4].forEach(g => { const b = mk(); b.answer(c, g); assert.equal(days[g - 1], (beta ? due(b.pr.fsrs[c.id]) : b.pr.srs[c.id].due) - t); }); } }
});

test("снятые ошибки не возвращаются из копии и из прогресса гостя", () => {
  const old = { miss: { c: 2 }, missAt: { c: 100 }, fsrs: { c: { last: 5 } } }, cur = { miss: { c: 0 }, missAt: { c: 100 }, fsrs: { c: { last: 9 } } };
  assert.ok(!P.takeMiss(cur, old, "c"), "после копии отвечали верно"); assert.ok(P.takeMiss({}, old, "c"), "в аккаунте ничего нет");
  assert.ok(P.takeMiss({ ...cur, missAt: { c: 90 } }, old, "c"), "в копии ошибка позже"); assert.ok(!P.takeMiss({ ...cur, missAt: { c: 110 } }, old, "c"));
  assert.ok(P.takeMiss({ missAt: { c: 100 }, fsrs: { c: { last: 5 } } }, old, "c"), "с тех пор не отвечали");
});

test("верный ответ раньше срока не приближает показ", () => {
  ST.setStats({ days: {}, daily: {} }); const r = random();
  for (let k = 0; k < 500; k++) { const id = "e" + k; let st = {}, day = NOON; for (let j = r.int(2, 6); j > 0; j--) { st = at(day, "UTC", () => S.applyAnswer(st, 3, { id })); day = st.fsrs.due; }
    st = at(day, "UTC", () => S.applyAnswer(st, 3, { id })); const x = at(day + r.int(1, 3) * DAY, "UTC", () => S.applyAnswer(st, 3, { id })); assert.ok(x.fsrs.due >= st.fsrs.due, `${id}: ${(x.fsrs.due - st.fsrs.due) / DAY}`); }
});

test("срок, перенесённый из SM-2, не сдвигается переводом часов", () => {
  const d = at(Date.UTC(2026, 9, 24, 10), "Europe/Berlin", () => S.fsFromSm2({ reps: 1, int: 3, ease: 2.5, lapses: 0, due: U.today() + 3 }).due - 0);
  assert.equal(at(Date.UTC(2026, 9, 25, 10), "Europe/Berlin", () => S.fsDay(d) - U.today()), 2);
});

test("ежедневный тест: из копий - та, чей срок подошёл; разных карточек не меньше 10", async () => {
  const D = await mod("daily.js"); ST.setStats({ days: { [U.dayStr(U.today())]: { n: 10, ok: 10, nw: 10 } }, daily: {} });
  const T = U.today(), pr = { a: { known: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {} }, b: { known: new Set(), srs: { x: P.mark({ reps: 3, int: 9, ease: 2.5, lapses: 0, due: T - 20 }) }, fsrs: {}, miss: {}, missAt: {} } };
  const own = Array.from({ length: 40 }, (_, k) => ({ id: "c" + k, sid: "a", t: "w" + k, d: "d", kind: "en" })), twin = { id: "x", sid: "b", t: "w0", d: "d", kind: "en" };
  for (const beta of [false, true]) { const deck = { cards: own.slice(), progs: pr, copies: c => c === own[0] ? [twin] : c === twin ? [own[0]] : [], ...A.answerBook(c => pr[c.sid], () => {}, true) };
    const p = (beta ? D.dailyPlanBeta : D.dailyPlanNormal)(deck), uniq = new Set(p.items.map(x => x.c)); assert.equal(p.items[0].c, twin); assert.ok(uniq.size === 10 && !uniq.has(own[0]), String(uniq.size)); }
});

test("«засчитать» после полуночи", () => {
  const a = book({}), T = at(NOON, "UTC", () => U.today()); at(NOON + 11.9 * 36e5, "UTC", () => a.answer(card, 1, { known: false }));
  at(NOON + 12.1 * 36e5, "UTC", () => { assert.ok(a.recount(card)); assert.equal(a.pr.srs.c.due, T + 2); assert.ok(due(a.pr.fsrs.c) > T + 1 && a.pr.miss.c === 0 && a.pr.known.has("c")); });
});

test("первый верный ответ дня снимает одну ошибку, следующие - нет", () => {
  const a = book({ miss: { c: 3 }, missAt: { c: U.today() - 2 } });
  a.answer(card, 3); a.answer(card, 3); a.answer(card, 4); assert.equal(a.missN(card), 2);
  a.answer(card, 1); a.answer(card, 3); assert.equal(a.missN(card), 3, "ошибка и повторный верный в тот же день"); assert.equal(a.missAt(card), U.today());
  const b = book(); b.answer(card, 3); assert.equal(b.missN(card), 0);
});

test("копии карточки в других наборах: оба расписания у всех, ошибка - у показанной", () => {
  ST.setStats({ days: {}, daily: {} });
  const pr = { s: null, t: null }; for (const k in pr) pr[k] = { known: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {} };
  const b = A.answerBook(c => pr[c.sid], () => {}, false), c2 = { id: "z", sid: "t" }; b.copies = () => [c2];
  b.answer(card, 1); assert.ok(pr.s.srs.c.due === pr.t.srs.z.due && due(pr.t.fsrs.z) === U.today() && pr.s.miss.c === 1 && !pr.t.miss.z);
  b.recount(card); assert.ok(pr.t.srs.z.due === U.today() + 1 && due(pr.t.fsrs.z) === U.today() + 2);
});

test("смена режима ничего не теряет: ответ одинаково меняет оба расписания, недостающее выводится на лету", () => at(NOON, "UTC", () => {
  const T = U.today(), fsOnly = { due: NOON + 5 * DAY, stab: 7, diff: 4, reps: 3, lapses: 0, state: 2, last: NOON - 2 * DAY, step: 0 }, a = book({ fsrs: { c: fsOnly } });
  assert.equal(a.srs(card).due, T + 5); assert.ok(!a.isNew(card) && !a.pr.srs.c, "до ответа в прогресс не пишется");
  const sm = S.nextSrs({ reps: 3, int: 6, ease: 2.5, lapses: 0, due: T }, 2), b = book({ srs: { c: sm } }); b.answer(card, 3); const f1 = b.pr.fsrs.c; b.answer(card, 3);
  assert.ok(f1.last <= Date.now() && b.pr.fsrs.c === f1 && f1.reps === 4 && b.pr.srs.c === sm, "сегодня уже ответили верно в старой версии - тренировка");
  a.answer(card, 3); assert.equal(a.pr.srs.c.due, T + 5, "раньше срока - выведенная запись сохранена как есть"); assert.ok(a.pr.fsrs.c.stab > 7);
}));

/* ---------- Метка версии: завышенные сроки старых версий ---------- */
test("записи без метки: интервал и стабильность до 14 дней, срок - не позже ответа + 14 дней; с меткой - как есть", () => at(NOON, "UTC", () => {
  const T = U.today(), sm = { reps: 5, int: 63, ease: 2.7, lapses: 0, due: T + 60 }, fs = { due: NOON + 60 * DAY, stab: 63, diff: 4, reps: 8, lapses: 0, state: 2, last: NOON - 3 * DAY, step: 0 };
  const rd = (s, f) => { const p = P.normProg({ known: [], srs: { c: s }, fsrs: { c: f } }); return [p.srs.c, p.fsrs.c]; }, [s1, f1] = rd(sm, fs);
  assert.deepEqual([s1.int, s1.due - T, s1.reps], [14, 11, 5]); assert.deepEqual([f1.stab, due(f1) - T], [14, 11]);
  assert.deepEqual(rd(s1, f1), [s1, f1], "повторное чтение ничего не меняет");
  const s2 = P.mark(sm), f2 = P.mark(fs); assert.deepEqual(rd(s2, f2), [s2, f2]);
  const [s3, f3] = rd({ ...P.mark(sm), due: T + 61 }, { ...P.mark(fs), due: NOON + 61 * DAY }); assert.ok(s3.int === 14 && f3.stab === 14, "старая версия сайта записала поверх - метка не действует");
  const [s4, f4] = rd({ ...sm, int: 6, due: T + 3 }, { ...fs, stab: 5, due: NOON + 2 * DAY }); assert.ok(s4.int === 6 && f4.stab === 5 && !s4.v, "короткие сроки не трогаются");
  assert.equal(due(rd(sm, { ...fs, last: null })[1]), T, "дата ответа неизвестна, а срок далеко - повторить сейчас");
  const x = S.applyAnswer({ srs: { ...s1, due: T }, fsrs: f1 }, 3); assert.ok(P.marked(x.srs) && P.marked(x.fsrs) && x.srs.int > 14);
}));

test("метка переживает исправление записи и резервную копию", () => {
  const T = U.today(), now = Date.now(), srs = { reps: "5", int: 40, ease: 2.5, lapses: 0, due: T + 40, v: `2:${T + 40}`, ed: T - 9 }, fsrs = { due: now + 40 * DAY, stab: 40, diff: 5, reps: 5, lapses: 0, state: 2, last: now + 9e6, step: 0, v: `2:${now + 40 * DAY}`, od: T };
  const p = P.normProg({ known: [], srs: { c: srs }, fsrs: { c: fsrs } }); assert.ok(p.srs.c.int === 40 && p.srs.c.reps === 5 && p.srs.c.ed === T - 9 && p.fsrs.c.stab === 40 && p.fsrs.c.od === T);
  const m = P.mergeProg({}, JSON.parse(JSON.stringify({ srs: { c: srs }, fsrs: { c: fsrs } }))); assert.ok(P.marked(m.srs.c) && P.marked(m.fsrs.c) && m.fsrs.c.stab === 40);
});

/* ---------- Личная поправка ---------- */
// человек, у которого забывание идёт в 1/k раз быстрее расчёта: ответы при предсказанной вероятности r
function answers(k, n, guess, r) { const D = -S.fsrsApi().parameters.w[20], cal = {};
  for (let i = 0; i < n; i++) { const s = r.int(14, 19), q = (s / 20) ** (1 / D) - 1, p = (1 + q / k) ** D, g = guess ? 1 / guess : 0, key = `${s}_${guess}`, c = cal[key] ||= { n: 0, ok: 0 }; c.n++; if (r.next() < g + (1 - g) * p) c.ok++; }
  return cal; }
test("поправка находит скорость забывания, учитывает угадывание и смягчается при малом числе ответов", () => {
  const r = random(7);
  for (const guess of [0, 4]) { const { mult } = C.fitMult(answers(.7, 30000, guess, r)); assert.ok(Math.abs(mult - .7) < .05, `варианты ${guess}: ${mult}`); }
  assert.ok(Math.abs(C.fitMult(answers(1, 30000, 4, r)).mult - 1) < .05); assert.equal(C.fitMult(answers(.3, 30000, 0, r)).mult, .6); assert.equal(C.fitMult(answers(3, 30000, 0, r)).mult, 1.3);
  assert.deepEqual(C.fitMult(answers(.3, 299, 0, r)), { n: 299, mult: 1 });
  const bad = { "18_0": { n: 400, ok: 400 }, x: 5, "99_1": { n: 9, ok: 1 }, "18_4": { n: "5" }, "17_0": null }; const f = C.fitMult(bad); assert.ok(f.n === 400 && f.mult > 1 && f.mult <= 1.3);
  assert.match(C.calText({ "18_0": { n: 100, ok: 90 } }), /Осталось 200/); assert.match(C.calText({ "18_0": { n: 1000, ok: 840 } }), /вспомните 90%, на деле - 84%\. Интервалы сокращены/);
});
test("поправка меняет срок, но не сохранённую стабильность", () => {
  const T = U.today(), old = { srs: { reps: 5, int: 20, ease: 2.5, lapses: 0, due: T }, fsrs: { due: Date.now(), stab: 20, diff: 5, reps: 5, lapses: 0, state: 2, last: Date.now() - 20 * DAY, step: 0 } };
  const a = S.applyAnswer(old, 3, { id: "c" }), b = S.applyAnswer(old, 3, { id: "c", mult: .6 }); assert.equal(a.fsrs.stab, b.fsrs.stab); assert.ok(b.fsrs.due < a.fsrs.due); assert.deepEqual(a.srs, b.srs);
});
test("в счётчики идут только первые ответы дня по повторению новой логики", () => {
  const now = Date.now(), x = { due: now, stab: 5, diff: 5, reps: 3, lapses: 0, state: 2, last: now - 5 * DAY, step: 0, v: `2:${now}` };
  assert.equal(C.calKey(x, 4), "18_4"); assert.equal(C.calKey(x, 0), "18_0"); assert.equal(C.calKey({ ...x, last: now }, 0), null); assert.equal(C.calKey({ ...x, v: "1:" + now }, 0), null); assert.equal(C.calKey(undefined, 0), null);
});

test("порция по умолчанию: медиана за 14 дней, 15-50, кратно 5; меньше 3 дней - 20", () => {
  const t = U.today(), d = o => Object.fromEntries(Object.entries(o).map(([k, n]) => [U.dayStr(t - k), { n, ok: 0 }]));
  assert.deepEqual([{}, { 1: 90, 2: 90 }, { 1: 10, 2: 33, 3: 400 }, { 1: 5, 2: 6, 3: 7 }, { 1: 90, 5: 80, 13: 99 }, { 0: 1, 1: 30, 2: 40, 3: 34, 4: 30 }, { 15: 50, 16: 50, 17: 50 }].map(x => ST.dayPortion(d(x))), [20, 20, 35, 15, 50, 30, 20]);
});
