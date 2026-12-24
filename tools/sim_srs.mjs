/* Модель занятий: старая (до 2.9) и новая логика повторения на одном и том же «ученике».
   300 карточек, 90 дней; каждый день - ежедневный тест и 40-150 вопросов «Бесконечного». Память обычная и на 40% слабее.

       node tools/sim_srs.mjs [зёрен=5] [дней=90]

   Новая логика - настоящие модули сайта (answers.js, srs.js, daily.js, calib.js, beta.js), старая - её правила из версии 2.8 (ниже, old…).
   Память ученика модель сайта не видит: своя стабильность каждой карточки (формулы FSRS-6), растёт от первого ответа дня и от первого
   верного ответа после ошибки - остальные повторы за день память не укрепляют. Слабая память: забывание идёт так, будто стабильность
   на 40% меньше. Ограничения модели: память ученика описана теми же формулами FSRS, что и расписание сайта, поэтому научный режим
   здесь в выгодных условиях; «Повторения» в модели нет - в версии 2.8 только оно и разбирало просроченное по SM-2, поэтому «просрочено»
   в старой логике обычного режима показывает того, кто «Повторение» не открывает. «Вспомнил в срок» - первый ответ по каждому назначенному повторению (в старой логике SM-2 не видел ответов
   «Бесконечного», и одно и то же повторение оставалось «просроченным» много дней подряд - оно считается один раз). Вопрос - выбор из 4 вариантов (угадывание 25%) или «вспомни сам»; время ответа случайное, иногда человек отвлёкся. */
import { mod, random } from "../tests/unit/env.mjs";
const S = await mod("srs.js"), A = await mod("answers.js"), ST = await mod("stats.js"), D = await mod("daily.js"), B = await mod("beta.js"), K = await mod("deck.js"), { settings } = await mod("settings.js");
const SEEDS = +process.argv[2] || 5, DAYS = +process.argv[3] || 90, N = 300, DAY = 864e5, WARM = Math.min(14, DAYS >> 1);
const FORGOT = .7;   // «забытая» - вероятность вспомнить меньше 70% при цели 90%
const L = globalThis.FSRS, truth = L.fsrs(L.generatorParameters({ enable_fuzz: false, learning_steps: ["10m"], relearning_steps: ["10m"] }));
const oldF = L.fsrs(L.generatorParameters({ request_retention: .9, enable_fuzz: true, learning_steps: ["10m"], relearning_steps: ["10m"] }));

let clock = Date.UTC(2026, 0, 1, 12); const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(clock); } static now() { return clock; } };
process.env.TZ = "UTC";

/* ---------- Ученик ---------- */
function pupil(r, weak) {
  const mem = new Map(), k = weak ? .6 : 1, W = -truth.parameters.w[20], F = .9 ** (1 / W) - 1;
  const recall = c => { const m = mem.get(c); if (!m) return 0; const t = (clock - m.at) / DAY; return t < .5 ? (m.ok ? .97 : .85) : (1 + F * t / (k * m.card.stability)) ** W; };
  return { recall, seen: c => mem.has(c),
    answer(c, guess) {   // {ok - сайт увидел верный ответ, knew - вспомнил на самом деле, ms}
      const knew = r.next() < recall(c), ok = knew || r.next() < guess, d = S.fsDay(clock), m = mem.get(c), now = new RealDate(clock);
      if (!m) mem.set(c, { card: truth.next(L.createEmptyCard(now), now, 1).card, day: d, at: clock, ok: false });
      else if (m.day !== d) Object.assign(m, { card: truth.next(m.card, now, knew ? 3 : 1).card, day: d, at: clock, ok: knew });
      else if (!m.ok && knew) Object.assign(m, { card: truth.next(m.card, now, 3).card, ok: true, at: clock });
      const ms = r.next() < .1 ? 15e3 + r.next() * 6e4 : knew ? 1200 + r.next() * r.next() * 9e3 : 4e3 + r.next() * 9e3;
      return { ok, knew, ms };
    } };
}

/* ---------- Логика сайта ---------- */
const cardsOf = () => Array.from({ length: N }, (_, k) => ({ id: "c" + k, sid: "s", t: "w" + k, d: "d" + k, kind: "en" }));
function newSite(beta, r) {
  ST.setStats({ days: {}, daily: {} }); settings.beta = beta;
  const pr = { known: new Set(), srs: {}, fsrs: {}, miss: {}, missAt: {} }, cards = cardsOf();
  const deck = { cards, progs: { s: pr }, isKnown: c => pr.known.has(c.id), ...A.answerBook(() => pr, () => {}, true) };
  return { cards, due: c => K.isDue(deck, c), dueDay: c => beta ? S.fsDay(deck.fsrsState(c)?.due) : deck.srs(c)?.due, fresh: deck.isNew, last: c => pr.fsrs[c.id]?.last || 0, prio: (cs) => B.fsOrder(deck, cs, true), familiar: c => B.familiar(deck, c),
    plan: () => (beta ? D.dailyPlanBeta : D.dailyPlanNormal)(deck), answer: (c, a, recall) => deck.answer(c, a.ok ? 3 : 1, { guess: recall ? 0 : 4 }) };
}
// версия 2.8: FSRS - на каждый ответ, оценка зависит от времени; SM-2 - только по первым ответам ежедневного теста
function oldSite(beta, r) {
  settings.beta = beta; const srs = {}, fsrs = {}, miss = {}, missAt = {}, known = new Set(), cards = cardsOf(), t = () => S.fsDay(clock), sh = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = r.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const toCard = x => ({ due: new Date(x.due), stability: x.stab, difficulty: x.diff, elapsed_days: 0, scheduled_days: 0, reps: x.reps, lapses: x.lapses, state: x.state, learning_steps: x.step, last_review: new Date(x.last) });
  const fsOf = c => fsrs[c.id] || (srs[c.id] ? S.fsFromSm2(srs[c.id]) : null), due = c => { const x = beta ? fsOf(c) : srs[c.id]; return !!x && (beta ? S.fsDay(x.due) : x.due) <= t(); };
  const retr = c => { const x = fsOf(c); return oldF.retrievability(toCard(x), new Date(clock), false); }, recent = c => missAt[c.id] != null && t() - missAt[c.id] < 7, isNew = c => !known.has(c.id) && !srs[c.id] && !miss[c.id];
  const fam = c => { const y = fsOf(c); return !!y && y.state >= 2 && y.stab >= 3; };
  const prio = cs => { const key = new Map(cs.map(c => { const x = fsOf(c); if (!x) return [c, [3, 0]]; const d = S.fsDay(x.due); return [c, d <= t() ? [0, Math.round(retr(c) * 20)] : x.lapses >= 6 || x.diff >= 7 ? [1, Math.round(retr(c) * 20)] : d <= t() + 3 ? [2, d] : [4, d]]; })); return sh(cs).sort((a, b) => key.get(a)[0] - key.get(b)[0] || key.get(a)[1] - key.get(b)[1]); };
  function plan() {
    const items = [], used = new Set(), rec = cards.filter(recent), clampN = x => Math.max(30, Math.min(50, x));
    if (beta) { const ds = cards.filter(due).sort((a, b) => retr(a) - retr(b)), n = clampN(30 + rec.length + Math.max(0, ds.length - 30));
      const add = (l, max) => { let k = 0; for (const c of l) { if (items.length >= n || k >= max) break; if (!used.has(c)) { used.add(c); items.push({ c }); k++; } } };
      add(ds, n); add(rec, n); add(sh(cards.filter(c => !fsOf(c))), 10); add(sh(cards.filter(fsOf)), n); let alt = 0; items.forEach(x => { if (fam(x.c)) x.recall = alt++ % 2 === 0; }); return { N: n, items }; }
    const n = clampN(30 + rec.length), err = cards.filter(c => miss[c.id] > 0).sort((a, b) => miss[b.id] - miss[a.id]), nw = sh(cards.filter(isNew)), lr = sh(cards.filter(c => !isNew(c) && !miss[c.id]));
    const take = (l, s) => { for (const c of l) { if (s <= 0) break; if (used.has(c)) continue; const two = recent(c); used.add(c); items.push({ c }); if (two) items.push({ c }); s -= two ? 2 : 1; } return s; };
    const q1 = Math.round(n * .5), q2 = Math.round(n * .25), q3 = n - q1 - q2; let rest = n - (q1 - take(err, q1)) - (q2 - take(nw, q2)) - (q3 - take(lr, q3)); if (rest > 0) take([...err, ...lr, ...nw], rest); return { N: n, items: items.slice(0, n) };
  }
  return { cards, due, dueDay: c => beta ? S.fsDay(fsOf(c)?.due) : srs[c.id]?.due, fresh: c => !fsOf(c), last: c => fsrs[c.id]?.last || 0, prio, familiar: fam, plan,
    answer(c, a, recall, first) {
      if (first) { known[a.ok ? "add" : "delete"](c.id); srs[c.id] = S.nextSrs(srs[c.id], a.ok ? 2 : 0); }
      const g = recall ? (a.ok ? 3 : 1) : !a.ok ? 1 : a.ms > 1e4 ? 2 : a.ms < 3e3 ? 4 : 3, now = new Date(clock), x = fsOf(c), y = oldF.next(x ? toCard(x) : L.createEmptyCard(now), now, g).card;
      fsrs[c.id] = { due: +y.due, stab: y.stability, diff: y.difficulty, reps: y.reps, lapses: y.lapses, state: y.state, last: clock, step: y.learning_steps || 0 }; if (!a.ok) { miss[c.id] = (miss[c.id] || 0) + 1; missAt[c.id] = t(); }
    } };
}

/* ---------- День занятий ---------- */
function run(make, beta, weak, seed) {
  const r = random(seed), site = make(beta, r), man = pupil(r, weak), sum = { q: 0, over: 0, inTime: 0, inTimeN: 0, lost: 0, lostEarly: 0, mem: 0, days: 0 };
  const load = random(seed + 1), met = new Set();   // met - назначенные повторения, которые уже состоялись
  Math.random = r.next;
  for (let day = 0; day < DAYS; day++) {
    clock = Date.UTC(2026, 0, 1 + day, 12); const warm = day >= WARM, today = new Set(); let q = 0;
    if (warm) for (const c of site.cards) if (man.seen(c)) { const p = man.recall(c); sum.mem += p / N; if (p < FORGOT) { sum.lost++; if (!site.due(c)) sum.lostEarly++; } }
    const ask = (c, recall, first) => { clock += 8e3; q++; const wasDue = site.due(c), term = c.id + "|" + site.dueDay(c), a = man.answer(c, recall ? 0 : .25);
      if (warm && wasDue && !today.has(c) && !met.has(term)) { met.add(term); sum.inTimeN++; if (a.knew) sum.inTime++; } today.add(c); site.answer(c, a, recall, first); return a.ok; };
    // ежедневный тест: ошибка возвращается через 3-5 вопросов, не больше 3 раз
    { const base = site.plan().items, done = new Set(), back = []; let i = 0;
      while (base.length || back.length) { const b = back.findIndex(x => x.at <= i || !base.length), x = b >= 0 ? back.splice(b, 1)[0] : base.shift(); i++;
        const first = !done.has(x.c); done.add(x.c); if (!ask(x.c, !!x.recall, first) && (x.n || 0) < 3) back.push({ c: x.c, n: (x.n || 0) + 1, at: i + r.int(3, 5) }); } }
    // «Бесконечный»: правила trainers/endless.js
    { const n = load.int(40, 150), lastAt = new Map(), missed = new Set(); let back = [], round = [], lastC = null;
      for (let i = 0; i < n; i++) { let c, rn = 0; const b = back.findIndex(x => x.at <= i && x.c !== lastC);
        if (b >= 0) ({ c, n: rn } = back.splice(b, 1)[0]);
        else { const free = x => !back.some(y => y.c === x) && x !== lastC && (!lastAt.has(x) || i - lastAt.get(x) >= 8), ok = site.cards.filter(free), top = l => l[r.int(0, Math.min(5, l.length) - 1)], mix = l => l.map(x => [r.next(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
          if (beta) { const weakL = site.prio(ok.filter(x => missed.has(x) || site.due(x))), fresh = mix(ok.filter(x => !lastAt.has(x))).map(x => [x, site.fresh(x) ? 0 : site.last(x) || 1]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
            c = weakL.length && (r.next() < .6 || !fresh.length) ? top(weakL) : fresh.length ? top(fresh) : top(site.prio(ok)); }
          else { if (!round.some(free)) round = [...round, ...mix(site.cards.filter(x => !round.includes(x)))]; c = round.find(free) || ok[0]; }
          round = round.filter(x => x !== c); }
        lastAt.set(c, i); lastC = c;
        if (ask(c, beta && !rn && site.familiar(c) && r.next() < .5, false)) missed.delete(c); else { missed.add(c); if (!beta || rn < 3) back.push({ c, n: rn + 1, at: i + r.int(3, 5) }); } } }
    if (warm) { sum.q += q; sum.over += site.cards.filter(site.due).length; sum.days++; }
  }
  return { q: sum.q / sum.days, over: sum.over / sum.days, inTime: sum.inTime / Math.max(1, sum.inTimeN) * 100, early: sum.lostEarly / Math.max(1, sum.lost) * 100, lost: sum.lost / sum.days, mem: sum.mem / sum.days * 100, dueN: sum.inTimeN / sum.days };
}
const avg = (make, beta, weak) => { const a = Array.from({ length: SEEDS }, (_, k) => run(make, beta, weak, 100 + k * 17)); return Object.fromEntries(Object.keys(a[0]).map(k => [k, a.reduce((s, x) => s + x[k], 0) / a.length])); };
const cols = [["q", "вопросов в день"], ["over", "просрочено к концу дня"], ["inTime", "вспомнил в срок, %"], ["early", "забытые, которые сайт считает ранними, %"], ["lost", "забытых карточек"], ["mem", "помнит в среднем, %"], ["dueN", "повторений в срок за день"]];
console.log(`${N} карточек, ${DAYS} дней (показатели - с ${WARM + 1}-го), повторов модели: ${SEEDS}\n`);
for (const beta of [false, true]) for (const weak of [false, true]) {
  const o = avg(oldSite, beta, weak), n = avg(newSite, beta, weak);
  console.log(`${beta ? "Научный" : "Обычный"} режим, память ${weak ? "на 40% слабее" : "обычная"}`);
  for (const [k, l] of cols) console.log(`  ${l.padEnd(44)} было ${o[k].toFixed(1).padStart(6)}   стало ${n[k].toFixed(1).padStart(6)}`);
}
