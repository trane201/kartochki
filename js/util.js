export const firebaseConfig = window.FIREBASE_CONFIG || {};

export const FB_VERSION = "10.12.2";
export const ADMIN_EMAIL = "trane201@mail.ru";   // наборы этого пользователя видны всем ("Общие наборы")
export const NEW_PER_SESSION = 10;          // новых карточек за одно повторение
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const app = $("#app");

export function toast(msg, ms=2600){ const t=$("#toast"); t.textContent=msg; t.classList.add("on"); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove("on"),ms);
  t.onclick=()=>{ clearTimeout(toast.t); t.classList.remove("on"); }; }
export function hash(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619);} return (h>>>0).toString(36); }
export function shuffle(a){ a=a.slice(); for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
export function plural(n, one, few, many){ const m10=n%10, m100=n%100; return n+" "+(m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<10||m100>=20)?few:many); }
export const rid = () => Math.random().toString(36).slice(2,10)+Date.now().toString(36);
export const sleep = ms => new Promise(r=>setTimeout(r,ms));
export const LS = {
  get(k, d){ try{ const v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch{ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch{} }
};
export const tzMs = () => new Date().getTimezoneOffset()*6e4;
export const today = () => Math.floor((Date.now()-tzMs())/864e5);              // номер текущего дня (локально)
export const dayStr = n => new Date(n*864e5).toISOString().slice(0,10);         // номер дня -> "2026-11-24"
export const fmtDay = n => new Date(n*864e5).toLocaleDateString("ru-RU",{day:"numeric",month:"short",timeZone:"UTC"});

