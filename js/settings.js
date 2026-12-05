import { store, user } from "./state.js";
import { LS } from "./util.js";

/* ---------- Настройки (в браузере) ---------- */
export const settings = { beta:false, hand:true, nOpts:"6", tones:true, autoSpeak:false, front:"t", revFront:"t", pron:"front", shuffle:false, onlyNew:false, decomp:false, sound:true, showPron:true, sayAsk:true, toneSound:false, enVoice:"en-US", ...LS.get("kartochki_settings",{}) };
export const saveSettings = () => { settings.hand=settings.hwMode!=="print"; LS.set("kartochki_settings", settings); if(settings.hand) loadHandFont();
  if(saveSettings.beta!==settings.beta){ saveSettings.beta=settings.beta; if(typeof store!=="undefined"&&store&&user&&store.savePrefs) store.savePrefs({beta:!!settings.beta}); } };   // бета-режим - в профиле
/* Рукописный вариант иероглифов: классический печатный кайшу 楷体 - AR PL KaitiM GB (Arphic Public License), fonts/kaiti/.
   Шрифт нарезан на 46 частей по unicode-range (tools/build_kaiti.py) - браузер скачивает только части с нужными знаками. */
export const HAND_CSS="fonts/kaiti/kaiti.css";
// подключается при первом выводе иероглифа (hz в hanzi.js), а не при запуске: главной шрифт не нужен
export function loadHandFont(){ if(document.getElementById("handcss")) return;
  const l=document.createElement("link"); l.id="handcss"; l.rel="stylesheet"; l.href=HAND_CSS; document.head.appendChild(l); }
// пропись: both - печатный + пропись, swap - пропись + печатный (пропись крупно), print - только печатный, hand - только пропись
if(!["both","swap","print","hand"].includes(settings.hwMode)) settings.hwMode=settings.hand===false?"print":"both";
settings.hand=settings.hwMode!=="print";
saveSettings.beta=settings.beta;

