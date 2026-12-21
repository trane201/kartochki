// Проверка firestore.rules в эмуляторе Firestore (нужны Java и Node). Запуск - см. tests/rules/README.md
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where, serverTimestamp, arrayUnion, addDoc } from "firebase/firestore";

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
// остальные наборы - как раньше
await t("набор по ссылке читает кто угодно", assertSucceeds(getDoc(doc(anon, "sets/alicePub"))));
await t("закрытый набор читает только владелец", assertSucceeds(getDoc(doc(a, "sets/alicePriv"))));
await t("чужой закрытый набор не читается", assertFails(getDoc(doc(b, "sets/alicePriv"))));
await t("администратор читает чужой закрытый набор (название и число карточек в панели)", assertSucceeds(getDoc(doc(adm, "sets/alicePriv"))));
await t("свои наборы запросом по ownerId", assertSucceeds(getDocs(query(collection(a, "sets"), where("ownerId", "==", "alice")))));
await t("обычный пользователь не может сделать набор общим", assertFails(setDoc(doc(b, "sets/bobS"), { title: "x", cards: [], public: true, shared: true, ownerId: "bob" })));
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
