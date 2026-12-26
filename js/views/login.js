import { afterLogin, setAfterLogin, store, user } from "../state.js";
import { $, app, esc, toast } from "../util.js";

/* ---------- Вход ---------- */
export const authErr=c=>({"auth/invalid-email":"Неверный формат почты","auth/missing-password":"Введите пароль",
  "auth/weak-password":"Пароль должен быть не короче 6 символов","auth/email-already-in-use":"Эта почта уже зарегистрирована - нажмите «Войти»",
  "auth/invalid-credential":"Неверная почта или пароль","auth/wrong-password":"Неверная почта или пароль","auth/user-not-found":"Пользователь не найден",
  "auth/too-many-requests":"Слишком много попыток, попробуйте позже","auth/network-request-failed":"Нет соединения с интернетом",
  "auth/operation-not-allowed":"Вход по почте не включён в настройках Firebase (Authentication → Sign-in method)"}[c]||("Ошибка: "+c));
export function viewLogin(){
  if(user){ location.hash=afterLogin||"#/"; setAfterLogin(null); return; }
  app.innerHTML=`<div class="panel" style="max-width:420px;margin:20px auto">
    <h1>Вход</h1>
    <form id="f"><label for="em">Почта</label><input type="email" id="em" autocomplete="email" required>
    <label for="pw">Пароль</label><input type="password" id="pw" autocomplete="current-password" minlength="6">
    <div class="row" style="margin-top:18px"><button class="btn primary" type="submit">Войти</button>
    <button class="btn" type="button" id="up">Зарегистрироваться</button></div></form>
    <p class="small"><a href="#" id="rs">Забыли пароль?</a> · <a href="#/help">Как пользоваться</a></p><p class="muted small" id="privacy">Администратор сайта может видеть ваш e-mail, даты входа, прогресс, а также ваши наборы и правила вместе с содержимым. Другим пользователям они не видны.</p><div id="e"></div></div>`;
  const em=$("#em"), pw=$("#pw"), e=$("#e");
  const run=async fn=>{ e.innerHTML=""; try{ await fn(); }catch(x){ e.innerHTML=`<div class="err">${esc(authErr(x.code||x.message))}</div>`; } };
  $("#f").onsubmit=ev=>{ ev.preventDefault(); run(()=>store.signIn(em.value.trim(),pw.value)); };
  $("#up").onclick=()=>run(()=>store.signUp(em.value.trim(),pw.value));
  $("#rs").onclick=ev=>{ ev.preventDefault(); if(!em.value.trim()) return e.innerHTML=`<div class="err">Введите почту, на неё придёт ссылка для сброса</div>`;
    run(async()=>{ await store.reset(em.value.trim()); toast("Письмо для сброса пароля отправлено"); }); };
}

