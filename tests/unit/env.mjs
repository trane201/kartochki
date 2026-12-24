/* Окружение быстрых тестов: модули сайта загружаются в Node без браузера.
   Страница - заглушка (любое свойство и вызов возвращают её же), localStorage - в памяти, FSRS - настоящая библиотека сайта. */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const stub = new Proxy(function () {}, {
  get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "then" ? undefined : stub,
  apply: () => stub, set: () => true, construct: () => stub,
});
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => { mem.delete(k); } };
globalThis.window = globalThis;
globalThis.document = stub;
globalThis.location = { hash: "", origin: "", pathname: "/", href: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.addEventListener = () => {};
globalThis.MutationObserver = class { observe() {} };
globalThis.speechSynthesis = { getVoices: () => [], addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "node" }, configurable: true });

// отложенные записи (saver.js) не должны держать процесс теста
const timer = globalThis.setTimeout; globalThis.setTimeout = (...a) => { const t = timer(...a); t.unref?.(); return t; };

const ROOT = new URL("../../", import.meta.url);
globalThis.FSRS = createRequire(import.meta.url)(fileURLToPath(new URL("ts-fsrs.umd.js", ROOT)));
/** Загрузить модуль сайта: await mod("srs.js") */
export const mod = name => import(new URL("js/" + name, ROOT));

/** Случайные данные с известным зерном: падение повторяется при том же зерне (SEED=… node --test) */
export const SEED = +process.env.SEED || Math.floor(Math.random() * 1e9);
export function random(seed = SEED) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(next() * (b - a + 1)), pick = a => a[int(0, a.length - 1)];
  return { next, int, pick };
}
/** Любой мусор, который мог оказаться в базе */
export const junk = r => r.pick([null, undefined, NaN, Infinity, -Infinity, -1, 0, 1, 2.5, 1e20, -1e20, "", "x", "5", "NaN", true, false, [], [1], {}, { a: 1 }, "2026-05-05", "__proto__"]);

/** Выполнить f при часах, стоящих на ms, и в часовом поясе tz */
export function at(ms, tz, f) {
  const now = Date.now, D = Date, oldTz = process.env.TZ;
  process.env.TZ = tz;
  globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(ms); } static now() { return ms; } };
  try { return f(); } finally { globalThis.Date = D; Date.now = now; if (oldTz === undefined) delete process.env.TZ; else process.env.TZ = oldTz; }
}
