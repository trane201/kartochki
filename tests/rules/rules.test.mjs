// Проверка firestore.rules в эмуляторе Firestore (нужны Java и Node). Запуск - см. tests/rules/README.md
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, increment, collection, collectionGroup, query, where, serverTimestamp, arrayUnion, arrayRemove, addDoc, writeBatch } from "firebase/firestore";

const RULES = process.env.RULES || new URL("../../firestore.rules", import.meta.url).pathname;
const env = await initializeTestEnvironment({ projectId: "kartochki-rules-test", firestore: { rules: readFileSync(RULES, "utf8"), host: "127.0.0.1", port: 8080 } });
const ADMIN = { uid: "admin", email: "trane201@mail.ru" }, A = { uid: "alice", email: "alice@example.com" }, B = { uid: "bob", email: "bob@example.com" };
const as = u => env.authenticatedContext(u.uid, { email: u.email }).firestore(), anon = env.unauthenticatedContext().firestore();
let fails = 0, n = 0;
async function t(name, p) { n++; try { await p; console.log("OK  ", name); } catch (e) { fails++; console.log("FAIL", name, "-", e.message.split("\n")[0]); } }

await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  const set = (o) => ({ title: "Набор", cards: [{ id: "c1", t: "水", d: "вода" }], description: "", folder: "", lang: "zh", createdAt: 1, updatedAt: 1, ...o });
  await setDoc(doc(db, "sets/adm1"), set({ ownerId: "admin", shared: true, public: true }));
  await setDoc(doc(db, "sets/adm2"), set({ ownerId: "admin", shared: true, public: true }));
  await setDoc(doc(db, "sets/alicePriv"), set({ ownerId: "alice", shared: false, public: false }));
  await setDoc(doc(db, "sets/alicePub"), set({ ownerId: "alice", shared: false, public: true }));
  await setDoc(doc(db, "access/alice"), { sets: ["adm1"] });
  await setDoc(doc(db, "users/alice/progress/adm1"), { known: ["c1"], title: "Набор" });
  await setDoc(doc(db, "users/alice/meta/stats"), { days: {} });
  await setDoc(doc(db, "users/bob/progress/x"), { known: [] });
  await setDoc(doc(db, "users/alice"), { email: "alice@example.com", created: 1, lastLogin: 1 });
});

const a = as(A), b = as(B), adm = as(ADMIN);
// общие наборы администратора
await t("пользователь читает выданный набор", assertSucceeds(getDoc(doc(a, "sets/adm1"))));
await t("пользователь не читает невыданный набор администратора", assertFails(getDoc(doc(a, "sets/adm2"))));
await t("пользователь без записи доступа не читает наборы администратора", assertFails(getDoc(doc(b, "sets/adm1"))));
await t("гость не читает набор администратора", assertFails(getDoc(doc(anon, "sets/adm1"))));
await t("общий список запросом недоступен обычному пользователю", assertFails(getDocs(query(collection(a, "sets"), where("shared", "==", true), where("public", "==", true)))));
await t("администратор читает свои наборы списком", assertSucceeds(getDocs(query(collection(adm, "sets"), where("shared", "==", true), where("public", "==", true)))));
// список наборов (запрос по коллекции) - только свои (ownerId) и у администратора; никакое сочетание public/shared не открывает чужие
for (const [who, db] of [["гость", anon], ["обычный пользователь", b]]) {
  await t(`${who}: список всех наборов недоступен`, assertFails(getDocs(collection(db, "sets"))));
  for (const pub of [undefined, true, false]) for (const sh of [undefined, true, false]) {
    if (pub === undefined && sh === undefined) continue;
    const w = [...(pub === undefined ? [] : [where("public", "==", pub)]), ...(sh === undefined ? [] : [where("shared", "==", sh)])];
    await t(`${who}: нет списка при public=${pub ?? "-"}, shared=${sh ?? "-"}`, assertFails(getDocs(query(collection(db, "sets"), ...w))));
  }
  await t(`${who}: нет списка чужих наборов по ownerId`, assertFails(getDocs(query(collection(db, "sets"), where("ownerId", "==", "alice"), where("public", "==", true)))));
}
await t("пользователь с выдачей: списка наборов администратора нет", assertFails(getDocs(query(collection(a, "sets"), where("ownerId", "==", "admin")))));
await t("гость: свой список невозможен (нет входа)", assertFails(getDocs(query(collection(anon, "sets"), where("ownerId", "==", "alice")))));
await t("подписка: выданный набор открывается по id", assertSucceeds(getDoc(doc(a, "sets/adm1"))));
await t("администратор читает список всех наборов пользователя", assertSucceeds(getDocs(query(collection(adm, "sets"), where("ownerId", "==", "alice")))));
// остальные наборы - как раньше
await t("набор по ссылке читает кто угодно", assertSucceeds(getDoc(doc(anon, "sets/alicePub"))));
await t("закрытый набор читает только владелец", assertSucceeds(getDoc(doc(a, "sets/alicePriv"))));
await t("чужой закрытый набор не читается", assertFails(getDoc(doc(b, "sets/alicePriv"))));
await t("администратор читает чужой закрытый набор (название и число карточек в панели)", assertSucceeds(getDoc(doc(adm, "sets/alicePriv"))));
await t("свои наборы запросом по ownerId", assertSucceeds(getDocs(query(collection(a, "sets"), where("ownerId", "==", "alice")))));
await t("обычный пользователь не может сделать набор общим", assertFails(setDoc(doc(b, "sets/bobS"), { title: "x", cards: [], public: true, shared: true, ownerId: "bob" })));
// поля набора: только те, что пишет приложение, с типами и длиной (наборы, как их пишут версии 2.7 и 2.8)
const good = (o = {}) => ({ title: "Мой", description: "", folder: "", lang: "zh", cards: [{ id: "c1", t: "水", d: "вода" }], public: false, shared: false, ownerId: "bob", createdAt: 1, updatedAt: 2, ...o });
const put = (id, o) => setDoc(doc(b, "sets/" + id), good(o));
await t("набор: обычное сохранение", assertSucceeds(put("bob1")));
await t("набор: с voice и phrases", assertSucceeds(put("bob1", { voice: false, phrases: true })));
await t("набор: createdAt - Timestamp (старые наборы)", assertSucceeds(put("bob1", { createdAt: new Date(1000) })));
await t("набор: длинное описание и папка из резервной копии", assertSucceeds(put("bob1", { description: "о".repeat(5000), folder: "п".repeat(500) })));
await t("набор: лишнее поле запрещено", assertFails(put("bob1", { junk: 1 })));
await t("набор: лишнее поле id запрещено", assertFails(put("bob1", { id: "adm1" })));
await t("набор: описание не строка", assertFails(put("bob1", { description: 5 })));
await t("набор: папка не строка", assertFails(put("bob1", { folder: [] })));
await t("набор: lang не строка", assertFails(put("bob1", { lang: 1 })));
await t("набор: voice не логическое", assertFails(put("bob1", { voice: "no" })));
await t("набор: phrases не логическое", assertFails(put("bob1", { phrases: 1 })));
await t("набор: updatedAt не число", assertFails(put("bob1", { updatedAt: "вчера" })));
await t("набор: слишком длинное описание", assertFails(put("bob1", { description: "о".repeat(20001) })));
await t("набор: слишком длинный lang", assertFails(put("bob1", { lang: "z".repeat(101) })));
await t("набор: пустое название", assertFails(put("bob1", { title: "" })));
await t("набор: больше 2000 карточек", assertFails(put("bob1", { cards: Array(2001).fill("x") })));
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "sets/bobOld"), good({ junk: "старое поле", id: "adm1" })));
await t("старый набор с лишним полем владелец пересохраняет (запись целиком, как в приложении)", assertSucceeds(put("bobOld", { title: "Новое имя" })));
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "sets/bobOld2"), good({ junk: "старое поле" })));
await t("старый набор с лишним полем владелец удаляет", assertSucceeds(deleteDoc(doc(b, "sets/bobOld2"))));
// подколлекции users/{uid}: только progress и meta
await t("прогресс «Предложений» (_phrases) пишется", assertSucceeds(setDoc(doc(b, "users/bob/progress/_phrases"), { srs: { s1: { due: 1 } } }, { merge: true })));
await t("прогресс «Предложений» читается", assertSucceeds(getDoc(doc(b, "users/bob/progress/_phrases"))));
await t("перепутанные пары (meta/mix) пишутся прибавлением, лишние удаляются", assertSucceeds((async () => {
  const d = doc(b, "users/bob/meta/mix"), row = n => ({ a: "狗", b: "猫", k: "zh", n: increment(n), s: increment(0), at: 20000 });
  await setDoc(d, { pairs: { "狗|猫": row(1), "a|b": { a: "a", b: "b", k: "en", n: 1, s: 0, at: 1 } } }, { merge: true });
  await setDoc(d, { pairs: { "狗|猫": row(2), "a|b": deleteField() } }, { merge: true });
  const p = (await getDoc(d)).data().pairs; if (p["狗|猫"].n !== 3 || "a|b" in p) throw new Error(JSON.stringify(p)); })()));
await t("верно различили: счёт дней дописывается, пара удаляется целиком", assertSucceeds((async () => {
  const d = doc(b, "users/bob/meta/mix"); await setDoc(d, { pairs: { "狗|猫": { r: 1, rd: 20001 } } }, { merge: true });
  const p = (await getDoc(d)).data().pairs["狗|猫"]; if (p.n !== 3 || p.r !== 1 || p.at !== 20000) throw new Error(JSON.stringify(p));
  await setDoc(d, { pairs: { "狗|猫": deleteField() } }, { merge: true }); if ("狗|猫" in (await getDoc(d)).data().pairs) throw new Error("осталась"); })()));
await t("уроки (meta/lesson): создание, правка изменениями, итог, удаление", assertSucceeds((async () => {
  const d = doc(b, "users/bob/meta/lesson"), l = { name: "", day: "2026-12-29", sets: ["x", "y"], note: "", from: "2026-12-22" };
  await setDoc(d, { items: { a: l, b: l } }, { merge: true }); await setDoc(d, { items: { a: { sets: ["y"], res: { ok: 3, n: 4 } }, b: deleteField() } }, { merge: true });
  const i = (await getDoc(d)).data().items; if (JSON.stringify(i.a.sets) !== '["y"]' || i.a.day !== l.day || i.a.res.ok !== 3 || "b" in i) throw new Error(JSON.stringify(i)); })()));
await t("чужие уроки не читаются и не пишутся", Promise.all([assertFails(getDoc(doc(b, "users/alice/meta/lesson"))), assertFails(setDoc(doc(b, "users/alice/meta/lesson"), { items: {} }))]));
await t("чужие перепутанные пары не читаются и не пишутся", Promise.all([assertFails(getDoc(doc(b, "users/alice/meta/mix"))), assertFails(setDoc(doc(b, "users/alice/meta/mix"), { pairs: {} }))]));
await t("статистика и настройки пишутся", assertSucceeds(Promise.all([setDoc(doc(b, "users/bob/meta/stats"), { days: {} }, { merge: true }), setDoc(doc(b, "users/bob/meta/prefs"), { beta: true }, { merge: true })])));
await t("свой прогресс читается списком", assertSucceeds(getDocs(collection(b, "users/bob/progress"))));
await t("свой прогресс удаляется", assertSucceeds(deleteDoc(doc(b, "users/bob/progress/x"))));
await t("чужая подколлекция не пишется", assertFails(setDoc(doc(b, "users/bob/files/x"), { a: 1 })));
await t("вложенная подколлекция не пишется", assertFails(setDoc(doc(b, "users/bob/progress/x/more/y"), { a: 1 })));
// access
await t("пользователь читает свою запись доступа", assertSucceeds(getDoc(doc(a, "access/alice"))));
await t("пользователь не читает чужую запись доступа", assertFails(getDoc(doc(b, "access/alice"))));
await t("пользователь не может выдать себе набор", assertFails(setDoc(doc(b, "access/bob"), { sets: ["adm1"] })));
await t("пользователь не может изменить свою запись доступа", assertFails(updateDoc(doc(a, "access/alice"), { sets: ["adm1", "adm2"] })));
await t("пользователь не может удалить свою запись доступа", assertFails(deleteDoc(doc(a, "access/alice"))));
await t("администратор выдаёт набор (merge, arrayUnion)", assertSucceeds(setDoc(doc(adm, "access/bob"), { sets: arrayUnion("adm1") }, { merge: true })));
await t("после выдачи пользователь читает набор", assertSucceeds(getDoc(doc(b, "sets/adm1"))));
await t("администратор не может записать в доступ лишнее поле", assertFails(setDoc(doc(adm, "access/bob"), { sets: [], x: 1 }, { merge: true })));
await t("администратор забирает набор", assertSucceeds(setDoc(doc(adm, "access/bob"), { sets: [], revoked: ["adm1"] }, { merge: true })));
await t("после отзыва набор не читается", assertFails(getDoc(doc(b, "sets/adm1"))));
await t("администратор читает все записи доступа", assertSucceeds(getDocs(collection(adm, "access"))));
// «Правила»: notes/{id} и access/{uid}.notes
const note = (o = {}) => ({ title: "Порядок слов", items: [{ id: "r1", title: "Время", text: "Время - в начале", ex: [{ t: "我明天去。", p: "wǒ míngtiān qù", d: "Я пойду завтра." }], at: 1 }], ownerId: "admin", createdAt: 1, updatedAt: 1, ...(!o.ownerId || o.ownerId === "admin" ? { shared: true } : {}), ...o });
const asList = (db, uid) => getDocs(query(collection(db, "notes"), where("ownerId", "==", uid)));
await t("правила: владелец создаёт раздел", assertSucceeds(setDoc(doc(adm, "notes/n1"), note())));
await t("правила: второй раздел администратора", assertSucceeds(setDoc(doc(adm, "notes/n2"), note({ title: "Счётные слова" }))));
await t("правила: обычный пользователь создаёт свой раздел", assertSucceeds(setDoc(doc(a, "notes/al1"), note({ ownerId: "alice" }))));
await t("правила: чужим именем раздел не создать", assertFails(setDoc(doc(a, "notes/al2"), note({ ownerId: "admin" }))));
await t("правила: гость не создаёт и не читает", Promise.all([assertFails(setDoc(doc(anon, "notes/g"), note({ ownerId: "x" }))), assertFails(getDoc(doc(anon, "notes/n1"))), assertFails(getDocs(collection(anon, "notes")))]));
await t("правила: чужой раздел не читается по id", Promise.all([assertFails(getDoc(doc(a, "notes/n1"))), assertFails(getDoc(doc(b, "notes/al1")))]));
await t("правила: чужие разделы не читаются списком", Promise.all([assertFails(asList(a, "admin")), assertFails(asList(b, "alice")), assertFails(getDocs(collection(a, "notes")))]));
await t("правила: свои разделы читаются списком", assertSucceeds(asList(a, "alice")));
await t("правила: сам себе доступ не выдаёт", Promise.all([assertFails(setDoc(doc(a, "access/alice"), { notes: ["n1"] }, { merge: true })), assertFails(setDoc(doc(as({ uid: "eve", email: "eve@example.com" }), "access/eve"), { notes: ["n1"] }))]));
await t("правила: администратор выдаёт раздел (есть запись доступа)", assertSucceeds(setDoc(doc(adm, "access/alice"), { notes: arrayUnion("n1") }, { merge: true })));
await t("правила: администратор выдаёт раздел тому, у кого нет наборов", assertSucceeds(setDoc(doc(adm, "access/carol"), { notes: arrayUnion("n1") }, { merge: true })));
const carol = as({ uid: "carol", email: "carol@example.com" });
await t("правила: выданный раздел читается", Promise.all([assertSucceeds(getDoc(doc(a, "notes/n1"))), assertSucceeds(getDoc(doc(carol, "notes/n1")))]));
await t("правила: выданные наборы читаются по-прежнему, без наборов - нет", Promise.all([assertSucceeds(getDoc(doc(a, "sets/adm1"))), assertFails(getDoc(doc(carol, "sets/adm1")))]));
await t("правила: невыданный раздел не читается", assertFails(getDoc(doc(a, "notes/n2"))));
await t("правила: выданный раздел не меняется и не удаляется", Promise.all([assertFails(setDoc(doc(a, "notes/n1"), note({ title: "x" }))), assertFails(updateDoc(doc(a, "notes/n1"), { items: [] })), assertFails(deleteDoc(doc(a, "notes/n1")))]));
await t("правила: выданный раздел не читается списком", assertFails(asList(a, "admin")));
await t("правила: администратор забирает раздел", assertSucceeds(setDoc(doc(adm, "access/alice"), { notes: arrayRemove("n1") }, { merge: true })));
await t("правила: обычный пользователь не ставит shared", Promise.all([assertFails(setDoc(doc(a, "notes/al3"), note({ ownerId: "alice", shared: true }))), assertFails(updateDoc(doc(a, "notes/al1"), { shared: true })), assertSucceeds(setDoc(doc(a, "notes/al4"), note({ ownerId: "alice", shared: false })))]));
await t("правила: чужой текст под id удалённого выданного раздела никому не виден", assertSucceeds((async () => {
  await deleteDoc(doc(adm, "notes/n1")); await assertFails(getDoc(doc(carol, "notes/n1"))); await assertSucceeds(setDoc(doc(b, "notes/n1"), note({ ownerId: "bob" }))); await assertFails(getDoc(doc(carol, "notes/n1")));
  await deleteDoc(doc(b, "notes/n1")); await setDoc(doc(adm, "notes/n1"), note()); await assertSucceeds(getDoc(doc(carol, "notes/n1"))); })()));
await t("правила: правка - убрать старое и добавить новое правило одной записью", assertSucceeds((async () => {
  const w = writeBatch(a), d = doc(a, "notes/al1"), old = (await getDoc(d)).data().items[0], h = { title: "Порядок слов", ownerId: "alice", createdAt: 1, updatedAt: 3 };
  w.set(d, { ...h, items: arrayRemove(old) }, { merge: true }); w.set(d, { ...h, items: arrayUnion({ ...old, text: "Новый текст" }) }, { merge: true }); await w.commit();
  const it = (await getDoc(d)).data().items; if (it.length !== 1 || it[0].text !== "Новый текст") throw new Error(JSON.stringify(it)); })()));
await t("правила: удаление правила и переименование - только изменённые поля", assertSucceeds((async () => {
  const d = doc(a, "notes/al1"); await setDoc(d, { title: "Другое", updatedAt: 4 }, { merge: true }); await setDoc(d, { updatedAt: 5, items: arrayRemove((await getDoc(d)).data().items[0]) }, { merge: true });
  const v = (await getDoc(d)).data(); if (v.items.length || v.title !== "Другое") throw new Error(JSON.stringify(v)); await setDoc(d, note({ ownerId: "alice" })); })()));
await t("правила: забранный раздел не читается", assertFails(getDoc(doc(a, "notes/n1"))));
await t("правила: администратор читает любой раздел и список пользователя", Promise.all([assertSucceeds(getDoc(doc(adm, "notes/al1"))), assertSucceeds(asList(adm, "alice"))]));
await t("правила: администратор чужой раздел не меняет и не удаляет", Promise.all([assertFails(updateDoc(doc(adm, "notes/al1"), { title: "x" })), assertFails(setDoc(doc(adm, "notes/al1"), note({ ownerId: "admin" }))), assertFails(deleteDoc(doc(adm, "notes/al1")))]));
await t("правила: добавление без интернета - arrayUnion с merge", assertSucceeds(setDoc(doc(a, "notes/al1"), { title: "Порядок слов", ownerId: "alice", createdAt: 1, updatedAt: 2, items: arrayUnion({ id: "r2", title: "Место", text: "", ex: [], at: 2 }) }, { merge: true })));
await t("правила: владельца сменить нельзя", assertFails(updateDoc(doc(a, "notes/al1"), { ownerId: "bob" })));
for (const [name, o] of [["лишнее поле", { junk: 1 }], ["пустое название", { title: "" }], ["название не строка", { title: 5 }], ["длинное название", { title: "п".repeat(201) }], ["items не список", { items: {} }], ["больше 500 правил", { items: Array(501).fill("x") }], ["updatedAt не число", { updatedAt: "вчера" }]])
  await t(`правила: ${name} - отказ`, assertFails(setDoc(doc(a, "notes/al1"), note({ ownerId: "alice", ...o }))));
await t("правила: доступ - notes только списком", assertFails(setDoc(doc(adm, "access/bob"), { notes: "n1" }, { merge: true })));
await t("правила: владелец удаляет свой раздел", assertSucceeds(deleteDoc(doc(a, "notes/al1"))));
// прогресс и профиль
await t("пользователь читает свой прогресс", assertSucceeds(getDoc(doc(a, "users/alice/progress/adm1"))));
await t("пользователь пишет свой прогресс", assertSucceeds(setDoc(doc(a, "users/alice/progress/adm1"), { known: ["c1"] }, { merge: true })));
await t("чужой прогресс не читается", assertFails(getDoc(doc(b, "users/alice/progress/adm1"))));
await t("чужой прогресс не пишется", assertFails(setDoc(doc(b, "users/alice/progress/adm1"), { known: [] })));
await t("чужая статистика не читается", assertFails(getDoc(doc(b, "users/alice/meta/stats"))));
await t("запрос по группе progress недоступен обычному пользователю", assertFails(getDocs(collectionGroup(b, "progress"))));
await t("администратор читает чужой прогресс", assertSucceeds(getDoc(doc(adm, "users/alice/progress/adm1"))));
await t("администратор - запрос по группе progress", assertSucceeds(getDocs(collectionGroup(adm, "progress"))));
await t("администратор - запрос по группе meta", assertSucceeds(getDocs(collectionGroup(adm, "meta"))));
await t("администратор исправляет существующий прогресс", assertSucceeds(setDoc(doc(adm, "users/alice/progress/adm1"), { known: [] })));
await t("администратор не создаёт чужой прогресс", assertFails(setDoc(doc(adm, "users/alice/progress/new1"), { known: [] })));
await t("администратор не удаляет чужой прогресс", assertFails(deleteDoc(doc(adm, "users/alice/progress/adm1"))));
await t("администратор не пишет чужую статистику", assertFails(setDoc(doc(adm, "users/alice/meta/stats"), { days: {} })));
await t("пользователь пишет профиль (e-mail, регистрация, вход)", assertSucceeds(setDoc(doc(b, "users/bob"), { email: "bob@example.com", created: 5, lastLogin: serverTimestamp() })));
await t("профиль: лишнее поле запрещено", assertFails(setDoc(doc(b, "users/bob"), { email: "bob@example.com", created: 5, lastLogin: serverTimestamp(), admin: true })));
await t("профиль: чужой e-mail запрещён", assertFails(setDoc(doc(b, "users/bob"), { email: "x@example.com", created: 5, lastLogin: serverTimestamp() })));
await t("профиль: время входа только серверное", assertFails(setDoc(doc(b, "users/bob"), { email: "bob@example.com", created: 5, lastLogin: 123 })));
await t("чужой профиль не пишется", assertFails(setDoc(doc(b, "users/alice"), { email: "bob@example.com", created: 5, lastLogin: serverTimestamp() })));
await t("чужой профиль не читается", assertFails(getDoc(doc(b, "users/alice"))));
await t("администратор читает список профилей", assertSucceeds(getDocs(collection(adm, "users"))));
await t("обычный пользователь не читает список профилей", assertFails(getDocs(collection(b, "users"))));
// обратная связь - как раньше
const fb = u => ({ uid: u.uid, email: u.email, type: "bug", text: "текст", status: "new", version: "1.9", ua: "ua", device: "d", page: "#/", createdAt: serverTimestamp() });
await t("отзыв: пользователь отправляет", assertSucceeds(addDoc(collection(b, "feedback"), fb(B))));
await t("отзыв: пользователь не читает", assertFails(getDocs(collection(b, "feedback"))));
await t("отзыв: администратор читает", assertSucceeds(getDocs(collection(adm, "feedback"))));

console.log(`\nИТОГ (правила): ${fails ? "проблем: " + fails : "всё в порядке"} (${n} проверок)`);
await env.cleanup();
process.exit(fails ? 1 : 0);
