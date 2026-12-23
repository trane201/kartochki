import { ADMIN_EMAIL } from "./util.js";

/* Общее изменяемое состояние приложения.
   Импортированные переменные ES-модуля доступны другим модулям только для чтения,
   поэтому они меняются через функции set…(). */
export let store;                 // хранилище: demoStore() или firebaseStore() (store.js)
export let user = null;           // вошедший пользователь или null
export let cleanup = null;        // что сделать при уходе со страницы (снять обработчики, дописать прогресс)
export let afterLogin = null;     // куда вернуться после входа
export const setStore = v => { store = v; };
export const setUser = v => { user = v; };
export const setCleanup = f => { cleanup = f; };
export const setAfterLogin = h => { afterLogin = h; };
export const isAdmin = () => !!user && (user.email||"").toLowerCase()===ADMIN_EMAIL;
// номер открытой страницы: отложенные действия (таймеры, ответы сервера) выполняются, только если страница не сменилась
let pageNo = 0;
export const nextPage = () => { pageNo++; };   // только route()
export const alive = () => { const n=pageNo; return ()=>n===pageNo; };
