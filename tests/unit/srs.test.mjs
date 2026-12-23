// Расписания: SM-2 (nextSrs), перенос в FSRS (fsFromSm2), оценка ответа, FSRS на случайных ответах
import test from "node:test";
import assert from "node:assert/strict";
import { SEED, at, mod, random } from "./env.mjs";
const S = await mod("srs.js"), U = await mod("util.js"), { normProg } = await mod("progfix.js");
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

test("оценка ответа для FSRS", () => {
  const f = S.fsRating;
  assert.equal(f(false, 500, "choice"), 1); assert.equal(f(true, 500, "choice", true), 2);
  assert.deepEqual([2999, 3000, 10000, 10001].map(ms => f(true, ms, "choice")), [4, 3, 3, 2]);
  assert.deepEqual([5999, 6000, 20000, 20001].map(ms => f(true, ms, "write")), [4, 3, 3, 2]);
});

test(`FSRS на случайных и исправленных после порчи записях: не падает, повторение не в будущем (зерно ${SEED})`, () => {
  const r = random(), f = S.fsrsApi(); assert.ok(f, "ts-fsrs загружена");
  for (let k = 0; k < 1500; k++) {
    let ms = Date.UTC(2026, r.int(0, 11), r.int(1, 28), r.int(0, 23), r.int(0, 59)), x = null; const tz = r.pick(ZONES);
    for (let n = 0; n < 8; n++) {
      if (x && r.next() < .3) {   // запись «испортилась»: сбилось одно поле - дальше как в сайте, через нормализацию при чтении
        const bad = { ...x, [r.pick(["due", "stab", "diff", "last", "step", "reps", "lapses", "state"])]: r.pick([null, NaN, -5, "x", ms + 5 * DAY, undefined]) };
        x = at(ms, tz, () => normProg({ known: [], fsrs: { c: bad } }).fsrs.c) || null;
      }
      const rating = r.int(1, 4);
      at(ms, tz, () => { const now = new Date(); x = S.fsFromCard(f.next(x ? S.fsToCard(x) : globalThis.FSRS.createEmptyCard(now), now, rating).card); });
      assert.ok(x.last <= ms, "последнее повторение не позже ответа"); assert.ok(x.due >= ms, "срок - не раньше ответа");
      assert.ok(x.stab > 0 && x.diff >= 1 && x.diff <= 10 && [1, 2, 3].includes(x.state), JSON.stringify(x));
      ms += r.pick([1e3, 6e5, DAY / 2, DAY, 3 * DAY, 40 * DAY, -36e5]);   // в том числе часы перевели назад
    }
  }
});
