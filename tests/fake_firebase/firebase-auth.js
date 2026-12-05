/* Поддельный firebase-auth для автотестов: пользователь сохранён на устройстве (localStorage __fake_user),
   как в настоящем Firebase после входа - onAuthStateChanged срабатывает без сети. */
const subs = new Set();
const cur = () => { try { return JSON.parse(localStorage.getItem("__fake_user")); } catch { return null; } };
const fire = () => { const u = cur(); subs.forEach(cb => cb(u)); };
export const getAuth = () => ({ languageCode: "ru" });
export function onAuthStateChanged(auth, cb) { subs.add(cb); setTimeout(() => cb(cur()), 20); return () => subs.delete(cb); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function signInWithEmailAndPassword(auth, email) {
  await sleep(window.__fsLatency ?? 300);
  localStorage.setItem("__fake_user", JSON.stringify({ uid: "u_" + email.replace(/\W/g, ""), email })); fire();
}
export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
export async function signOut() { localStorage.removeItem("__fake_user"); fire(); }
export async function sendPasswordResetEmail() {}
