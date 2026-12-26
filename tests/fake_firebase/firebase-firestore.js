/* Поддельный Firestore для автотестов скорости и офлайна (подменяет модуль с gstatic).
   Повторяет то, что важно для сайта: «сервер» с задержкой сети, локальный кэш на устройстве
   (переживает перезагрузку, как persistentLocalCache), запись сначала в кэш, потом на сервер,
   слушатели onSnapshot (сначала кэш, затем сервер, затем изменения).
   Настройки: window.__fsLatency (мс на запрос, по умолчанию 300), первое соединение - ещё 2 задержки.
   Журнал запросов: window.__fsLog [{op, target, src, docs, t0, t1}]. Данные: localStorage __fake_server / __fake_cache. */
const LSget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const LSset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const server = LSget("__fake_server", {});          // путь документа -> данные
const cache = LSget("__fake_cache", {});            // путь -> данные или null (известно, что документа нет)
const synced = new Set(LSget("__fake_synced", [])); // цели (документы/запросы), уже полученные с сервера
const saveAll = () => { LSset("__fake_server", server); LSset("__fake_cache", cache); LSset("__fake_synced", [...synced]); };
window.__fsLog = window.__fsLog || [];
const lat = () => window.__fsLatency ?? 300;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let connected = false, connecting = null;
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

async function net(op, target, fn) {
  const t0 = performance.now();
  if (!navigator.onLine) { await sleep(window.__fsOfflineDelay ?? 1500); window.__fsLog.push({ op, target, src: "offline", t0, t1: performance.now() });
    const e = new Error("Failed to get document because the client is offline."); e.code = "unavailable"; throw e; }
  if (!connected) { connecting ||= sleep(2 * lat()).then(() => { connected = true; }); await connecting; }
  await sleep(lat());
  if (window.__fsDeny && op !== "write" && target.includes(window.__fsDeny)) { const e = new Error("Missing or insufficient permissions."); e.code = "permission-denied"; throw e; }   // «правила базы не опубликованы»
  const r = fn(); const docs = r && r.__docs != null ? r.__docs : undefined;
  window.__fsLog.push({ op, target, src: "server", docs, t0, t1: performance.now() });
  return r;
}

// ---------- ссылки ----------
export const persistentLocalCache = o => ({ kind: "persistent", ...o });
export const persistentMultipleTabManager = () => ({});
export function initializeFirestore(app, settings) { return { app, settings, terminated: false }; }
export const getFirestore = app => ({ app });
const join = segs => segs.join("/");
export function collection(db, ...segs) { return { type: "coll", path: join(segs) }; }
export function doc(a, ...segs) {
  if (a && a.type === "coll") { const id = segs.length ? segs[0] : Math.random().toString(36).slice(2, 12); return { type: "doc", path: a.path + "/" + id, id }; }
  const path = join(segs); return { type: "doc", path, id: segs[segs.length - 1] };
}
export const where = (f, op, v) => ({ f, op, v });
export const orderBy = (f, dir) => ({ order: f, dir });   // порядок не поддерживается - сайт сортирует сам
export const collectionGroup = (db, id) => ({ type: "coll", path: "**/" + id, cg: id });
export const query = (coll, ...w) => ({ type: "query", path: coll.path, cg: coll.cg, wheres: w.filter(x => !x.order) });
const tkey = t => t.type === "doc" ? "d:" + t.path : "q:" + t.path + "?" + JSON.stringify(t.wheres || []);

// ---------- значения-операции ----------
export const arrayUnion = (...v) => ({ __op: "union", v });
export const arrayRemove = (...v) => ({ __op: "remove", v });
export const increment = n => ({ __op: "inc", n });
export const serverTimestamp = () => ({ __op: "ts" });   // в поддельной базе - число мс
export const deleteField = () => ({ __op: "del" });
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.keys(v).sort().map(k => [k, canon(v[k])]) : v;
const same = (a, b) => a === b || (typeof a === "object" && JSON.stringify(canon(a)) === JSON.stringify(canon(b)));   // как в Firestore - по содержимому
const plain = v => v && typeof v === "object" && !Array.isArray(v) && !v.__op;
function resolve(base, v, top = false) {   // top - сам документ; пустой объект внутри него при merge стирает поле, как в настоящем Firestore
  if (v && v.__op === "union") { const a = Array.isArray(base) ? base.slice() : []; v.v.forEach(x => { if (!a.some(y => same(x, y))) a.push(x); }); return a; }
  if (v && v.__op === "remove") return (Array.isArray(base) ? base : []).filter(x => !v.v.some(y => same(x, y)));
  if (v && v.__op === "inc") return (typeof base === "number" ? base : 0) + v.n;
  if (v && v.__op === "ts") return Date.now();
  if (plain(v) && !top && !Object.keys(v).length) return {};
  if (plain(v)) { const o = plain(base) ? { ...base } : {}; for (const [k, x] of Object.entries(v)) { if (x === undefined) continue; if (x && x.__op === "del") { delete o[k]; continue; } o[k] = resolve(o[k], x); } return o; }
  return clone(v);
}
const applyTo = (base, data, merge) => merge ? resolve(base, data, true) : resolve(undefined, data, true);

// ---------- снимки ----------
function docSnap(ref, data, meta) { return { id: ref.id || ref.path.split("/").pop(), ref, exists: () => data != null, data: () => clone(data) ?? undefined, metadata: meta }; }
const inColl = (t, p) => { if (t.cg) { const a = p.split("/"); return a.length >= 2 && a.length % 2 === 0 && a[a.length - 2] === t.cg; }
  const pre = t.path + "/"; return p.startsWith(pre) && !p.slice(pre.length).includes("/"); };
const childrenOf = (store, t) => Object.keys(store).filter(p => inColl(t, p) && store[p] != null)
  .filter(p => (t.wheres || []).every(w => w.op === "==" ? store[p][w.f] === w.v : w.op === "in" ? w.v.includes(store[p][w.f]) : true)).sort();
function querySnap(t, store, meta) {
  const docs = childrenOf(store, t).map(p => docSnap({ path: p, id: p.split("/").pop() }, store[p], meta));
  return { docs, size: docs.length, empty: !docs.length, metadata: meta, forEach: f => docs.forEach(f) };
}
const pendingPaths = new Set();
const metaFor = (fromCache, paths) => ({ fromCache, hasPendingWrites: paths.some(p => pendingPaths.has(p)) });

// ---------- чтение ----------
export async function getDocFromCache(ref) {
  await sleep(2);
  if (!(ref.path in cache)) { const e = new Error("Failed to get document from cache."); e.code = "unavailable"; throw e; }
  window.__fsLog.push({ op: "getDocFromCache", target: ref.path, src: "cache", t0: performance.now(), t1: performance.now() });
  return docSnap(ref, cache[ref.path], metaFor(true, [ref.path]));
}
export async function getDocFromServer(ref) {
  return net("getDoc", ref.path, () => { cache[ref.path] = clone(server[ref.path]) ?? null; synced.add(tkey(ref)); saveAll();
    return Object.assign(docSnap(ref, server[ref.path], metaFor(false, [ref.path])), { __docs: 1 }); });
}
export const getDoc = getDocFromServer;
export async function getDocsFromCache(q) {
  await sleep(2);
  window.__fsLog.push({ op: "getDocsFromCache", target: tkey(q), src: "cache", t0: performance.now(), t1: performance.now() });
  return querySnap(q, cache, metaFor(true, []));
}
export async function getDocsFromServer(q) {
  return net("getDocs", tkey(q), () => {
    // документы, которых больше нет на сервере, убираем из кэша
    childrenOf(cache, { ...q, wheres: [] }).forEach(p => { if (server[p] == null && !pendingPaths.has(p)) delete cache[p]; });
    const ps = childrenOf(server, q); ps.forEach(p => { if (!pendingPaths.has(p)) cache[p] = clone(server[p]); }); synced.add(tkey(q)); saveAll();
    return Object.assign(querySnap(q, cache, metaFor(false, ps)), { __docs: ps.length });
  });
}
export const getDocs = getDocsFromServer;
export async function getCountFromServer(q) { const s = await getDocsFromServer(q); return { data: () => ({ count: s.size }) }; }

// ---------- слушатели ----------
const listeners = new Set();
window.__fsSubs = () => listeners.size;   // живые подписки - для проверки утечек
function notifyLocal(paths) {
  for (const l of listeners) if (paths.some(p => l.covers(p))) l.emit(true);
}
export function onSnapshot(t, a, b, c) {
  const opts = plain(a) ? a : {}, cb = plain(a) ? b : a, err = plain(a) ? c : b;
  const l = { dead: false, last: null,
    covers: p => t.type === "doc" ? p === t.path : inColl(t, p),
    emit(fromCache) { if (l.dead) return;
      const snap = t.type === "doc" ? docSnap(t, cache[t.path], metaFor(fromCache, [t.path])) : querySnap(t, cache, metaFor(fromCache, childrenOf(cache, t)));
      const sig = JSON.stringify(t.type === "doc" ? snap.data() ?? null : snap.docs.map(d => [d.id, d.data()]));
      if (sig === l.last && !opts.includeMetadataChanges) return; l.last = sig; cb(snap); } };
  listeners.add(l);
  window.__fsLog.push({ op: "onSnapshot", target: tkey(t), src: "listen", t0: performance.now(), t1: performance.now() });
  if (synced.has(tkey(t)) || (t.type === "doc" && t.path in cache)) setTimeout(() => l.emit(true), 3);
  const fetch = t.type === "doc" ? getDocFromServer(t) : getDocsFromServer(t);
  fetch.then(() => l.emit(false), e => { if (!synced.has(tkey(t)) && e.code !== "permission-denied") l.emit(true); if (err && e.code !== "unavailable") err(e); });
  return () => { l.dead = true; listeners.delete(l); };
}
// изменение «с другого устройства» (для тестов): window.__fakeRemote(path, data|null)
window.__fakeRemote = (path, data) => { if (data == null) delete server[path]; else server[path] = data; saveAll();
  setTimeout(() => { if (data == null) cache[path] = null; else cache[path] = clone(data); saveAll(); for (const l of listeners) if (l.covers(path)) l.emit(false); }, lat()); };

// то же, но устройство об этом ещё не знает (снимок не пришёл)
window.__fakeServer = (path, data) => { server[path] = data; saveAll(); };

// ---------- запись ----------
let queue = Promise.resolve(), pendingN = 0;
function write(ops) {
  const paths = ops.map(o => o.ref.path);
  for (const o of ops) cache[o.ref.path] = o.del ? null : applyTo(cache[o.ref.path], o.data, o.merge);
  paths.forEach(p => pendingPaths.add(p)); pendingN++; saveAll(); notifyLocal(paths);
  const p = queue.then(async () => {
    while (!navigator.onLine) await sleep(300);    // без сети запись ждёт в очереди, как в Firestore
    await net("write", paths.join(","), () => {
      for (const o of ops) { if (o.del) delete server[o.ref.path]; else server[o.ref.path] = applyTo(server[o.ref.path], o.data, o.merge); }
      saveAll();
    });
  }).finally(() => { pendingN--; paths.forEach(x => pendingPaths.delete(x)); });
  queue = p.catch(() => {});
  return p;
}
export const setDoc = (ref, data, o = {}) => write([{ ref, data, merge: !!o.merge }]);
export const deleteDoc = ref => write([{ ref, del: true }]);
export const updateDoc = (ref, data) => write([{ ref, data, merge: true }]);
export async function addDoc(coll, data) { const ref = doc(coll); await write([{ ref, data, merge: false }]); return ref; }
export function writeBatch() { const ops = []; return { set(ref, data, o = {}) { ops.push({ ref, data, merge: !!o.merge }); return this; }, delete(ref) { ops.push({ ref, del: true }); return this; }, commit: () => write(ops) }; }
export const waitForPendingWrites = () => queue;
export const terminate = async () => {};
export const clearIndexedDbPersistence = async () => { for (const k of Object.keys(cache)) delete cache[k]; synced.clear(); saveAll(); };
