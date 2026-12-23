// Проверка и слияние прогресса: испорченные данные не роняют сайт, исправные не меняются
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, junk, mod, random } from "./env.mjs";
const P = await mod("progfix.js"), { nextSrs } = await mod("srs.js"), { today } = await mod("util.js");
const NOW = Date.now(), DAY = 864e5, FIELDS = ["known", "starred", "srs", "fsrs", "miss", "missAt"];
const good = () => ({ known: ["a", "b"], starred: ["a"], srs: { a: { reps: 2, int: 3, ease: 2.5, lapses: 0, due: 20000 } }, miss: { b: 2 }, missAt: { b: 20000 }, title: "Набор", opened: 5,
  fsrs: { a: { due: NOW + DAY, stab: 4, diff: 5, reps: 3, lapses: 1, state: 2, last: NOW - DAY, step: 0 } } });
const okFs = x => [0, 1, 2, 3].includes(x.state) && Number.isFinite(x.due) && Number.isFinite(x.stab) && x.stab >= 0 && Number.isFinite(x.diff) && (x.last === null || x.last === undefined || x.last <= Date.now());
const okSm = x => [x.reps, x.int, x.ease, x.lapses, x.due].every(Number.isFinite) && x.due >= 0 && x.due < 2e6 && x.int >= 0 && x.reps >= 0 && x.ease >= 1.3;

test("исправный прогресс не меняется и замечаний нет", () => {
  const { p, issues } = P.checkProg(good(), ["a", "b"]); assert.deepEqual(p, good()); assert.deepEqual(issues, []);
});

test(`любой мусор: не падает, результат годен для занятия, исправленное повторно не меняется (зерно ${SEED})`, () => {
  const r = random();
  for (let k = 0; k < 6000; k++) {
    let raw = good();
    for (let n = r.int(1, 4); n > 0; n--) {
      const f = r.pick(FIELDS);
      if (r.next() < .4) raw[f] = junk(r);
      else if (raw[f] && typeof raw[f] === "object") {
        const id = r.pick(["a", "b", "c"]);
        if (r.next() < .5 || !raw[f][id] || typeof raw[f][id] !== "object") raw[f][id] = junk(r);
        else raw[f][id] = { ...raw[f][id], [r.pick(["due", "int", "ease", "reps", "lapses", "stab", "diff", "state", "last", "step"])]: junk(r) };
      }
    }
    if (r.next() < .03) raw = junk(r);
    const { p } = P.checkProg(raw);
    assert.ok(Array.isArray(p.known) && p.known.every(x => typeof x === "string"));
    for (const x of Object.values(p.srs || {})) assert.ok(okSm(x), "SM-2 " + JSON.stringify(x));
    for (const x of Object.values(p.fsrs || {})) assert.ok(okFs(x), "FSRS " + JSON.stringify(x));
    for (const f of ["miss", "missAt"]) for (const x of Object.values(p[f] || {})) assert.ok(Number.isFinite(x) && x >= 0, f);
    const again = P.checkProg(p); assert.deepEqual(again.issues, [], "второй проход ничего не находит");
    for (const x of Object.values(p.srs || {})) assert.ok(okSm(nextSrs(x, r.int(0, 3))));
  }
});

test("дата последнего повторения из будущего (спешащие часы) исправляется при чтении, остальное остаётся", () => {
  const raw = good(); raw.fsrs.a = { ...raw.fsrs.a, last: NOW + 5 * DAY }; const { p, issues } = P.checkProg(raw, null, NOW);
  assert.deepEqual(p.fsrs.a, { ...good().fsrs.a, last: NOW }); assert.equal(issues.length, 1);
});

test("записи по удалённым карточкам убираются только при проверке со списком карточек", () => {
  assert.deepEqual(P.checkProg(good(), ["b"]).p.known, ["b"]); assert.deepEqual(P.checkProg(good()).p.known, ["a", "b"]);
});

test("запись в базу: даты из будущего ограничиваются сегодняшним днём, срок не трогается", () => {
  const due = NOW + 9 * DAY, x = P.capPatch({ fsrs: { a: { last: NOW + 5 * DAY, due }, b: { last: NOW - DAY, due } }, missAt: { a: today() + 3, b: 5 } }, NOW);
  assert.equal(x.fsrs.a.last, NOW); assert.equal(x.fsrs.a.due, due); assert.equal(x.fsrs.b.last, NOW - DAY); assert.deepEqual(x.missAt, { a: today(), b: 5 });
  for (const v of [null, undefined, 5, [], { fsrs: 1, missAt: "x" }, { fsrs: { a: null } }]) P.capPatch(v);
});

test("прогресс из копии не затирает более свежий", () => {
  const cur = good(), old = good();
  old.fsrs.a = { ...old.fsrs.a, last: NOW - 9 * DAY, stab: 1 }; old.srs.a = { ...old.srs.a, due: 19000 }; old.known = ["a", "b", "c"]; old.starred = ["b"]; old.fsrs.c = { ...cur.fsrs.a };
  const m = P.mergeProg(cur, old);
  assert.deepEqual(Object.keys(m.fsrs), ["c"]); assert.deepEqual(m.srs, {}); assert.deepEqual(m.knownAdd, ["c"]); assert.deepEqual(m.starAdd, ["b"]);
  assert.ok(P.emptyPatch(P.mergeProg(good(), good())), "та же копия ничего не меняет");
  assert.deepEqual(P.mergeProg({}, good()).srs, good().srs, "в пустой прогресс возвращается всё");
});

test("одинаковые id карточек находятся", () => { assert.deepEqual(P.dupIds([{ id: "1", t: "a" }, null, { id: "1", t: "b" }, { id: "2", t: "c" }]), [{ id: "1", a: "a", b: "b" }]); });
