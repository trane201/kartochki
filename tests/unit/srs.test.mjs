// Расписания: SM-2 (nextSrs), перенос между SM-2 и FSRS. Учёт ответа (applyAnswer) - answers.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, at, mod, random } from "./env.mjs";
const S = await mod("srs.js"), U = await mod("util.js");
const DAY = 864e5, ZONES = ["Pacific/Honolulu", "America/New_York", "UTC", "Europe/Moscow", "Asia/Shanghai", "Asia/Vladivostok", "Pacific/Apia"];

test("SM-2: интервалы и лёгкость - как договорено", () => {
  const T = U.today(), pick = r => [r.reps, r.int, +r.ease.toFixed(2), r.lapses, r.due - T];
  assert.deepEqual([0, 1, 2, 3].map(g => pick(S.nextSrs(null, g))), [[0, 0, 2.3, 1, 0], [1, 1, 2.35, 0, 1], [1, 1, 2.5, 0, 1], [1, 3, 2.65, 0, 3]]);
  const one = { reps: 1, int: 1, ease: 2.5, lapses: 0, due: T };
  assert.deepEqual([1, 2, 3].map(g => pick(S.nextSrs(one, g))), [[2, 2, 2.35, 0, 2], [2, 3, 2.5, 0, 3], [2, 5, 2.65, 0, 5]]);
  const old = { reps: 4, int: 10, ease: 2, lapses: 1, due: T };
  assert.deepEqual([0, 1, 2, 3].map(g => pick(S.nextSrs(old, g))), [[0, 0, 1.8, 2, 0], [5, 12, 1.85, 1, 12], [5, 20, 2, 1, 20], [5, 26, 2.15, 1, 26]]);
});

test(`SM-2 на случайных ответах: интервал не отрицательный и около 10 лет - предел, лёгкость не ниже 1.3 (зерно ${SEED})`, () => {
  const r = random();
  for (let k = 0; k < 3000; k++) {
    let c = null;
    for (let n = 0; n < 25; n++) {
      const g = r.int(0, 3), p = c; c = S.nextSrs(c, g);
      assert.ok(Number.isInteger(c.int) && c.int >= 0 && c.int <= 3650 + n, `int ${c.int}`);
      assert.ok(c.ease >= 1.3 && Number.isFinite(c.ease), `ease ${c.ease}`);
      assert.equal(c.due, U.today() + c.int);
      if (g >= 2 && p && p.reps) assert.ok(c.int > p.int, "верный ответ увеличивает интервал");
      if (g === 0) assert.equal(c.due, U.today(), "ошибка - карточка остаётся на сегодня");
    }
  }
});

test("номер дня меняется в местную полночь во всех поясах", () => {
  for (const tz of ZONES) for (const utc of [Date.UTC(2026, 0, 10, 11, 30), Date.UTC(2026, 6, 10, 23, 30)]) {
    const day = at(utc, tz, () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; });
    assert.equal(at(utc, tz, () => U.today()), day, tz);
    const mid = at(utc, tz, () => { const d = new Date(); return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); });
    assert.equal(at(mid - 1000, tz, () => U.today()), day, tz + " до полуночи"); assert.equal(at(mid + 1000, tz, () => U.today()), day + 1, tz + " после полуночи");
  }
});

test("SM-2 → FSRS: последнее повторение не в будущем в любом поясе и в любой час", () => {
  for (const tz of ZONES) for (let h = 0; h < 48; h++) {
    const ms = Date.UTC(2026, 4, 5, h, 7);
    at(ms, tz, () => {
      for (const g of [0, 1, 2, 3]) {
        const x = S.fsFromSm2(S.nextSrs(null, g));
        assert.ok(x.last <= ms, `${tz} ${h} ч: ${x.last - ms}`); assert.ok(x.stab > 0 && x.diff >= 1 && x.diff <= 10);
      }
    });
  }
});

test("FSRS → SM-2 на лету: тот же день повторения, интервал - сколько ждали, новая и забытая - с начала", () => {
  const now = Date.now(), T = U.today(), x = { due: now + 6 * DAY, stab: 10, diff: 5, reps: 4, lapses: 1, state: 2, last: now - 4 * DAY, step: 0 };
  assert.deepEqual(S.smFromFs(x), { reps: 4, int: 10, ease: 2.5, lapses: 1, due: T + 6 });
  assert.deepEqual(S.smFromFs({ ...x, state: 3, due: now }), { reps: 0, int: 0, ease: 2.5, lapses: 1, due: T });
  assert.equal(S.smFromFs({ ...x, diff: 9 }).ease, 1.3); assert.equal(S.smFromFs({ ...x, diff: 1 }).ease, 2.5);
  const p = { srs: { a: { reps: 2, int: 3, ease: 2.5, lapses: 0, due: T } }, fsrs: { b: x } };
  assert.ok(S.progFs(p, "a").stab === 3 && S.progSm(p, "b").int === 10 && S.progFs(p, "c") === null && S.progSm(p, "c") === null);
  assert.deepEqual(["a", "b", "c"].map(id => S.isNewCard(p, id)), [false, false, true]);
});
