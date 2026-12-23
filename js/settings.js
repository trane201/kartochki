import { store, user } from "./state.js";
import { LS } from "./util.js";

/* ---------- Настройки (в браузере) ---------- */
export const settings = { beta:false, hzInput:false, hand:true, nOpts:"6", tones:true, autoSpeak:false, front:"t", revFront:"t", pron:"front", shuffle:false, onlyNew:false, decomp:false, sound:true, showPron:true, sayAsk:true, toneSound:false, enVoice:"en-US", ...LS.get("kartochki_settings",{}) };
export const saveSettings = () => { settings.hand=settings.hwMode!=="print"; LS.set("kartochki_settings", settings); if(settings.hand) loadHandFont();
  if(saveSettings.beta!==settings.beta){ saveSettings.beta=settings.beta; if(typeof store!=="undefined"&&store&&user&&store.savePrefs) store.savePrefs({beta:!!settings.beta}); } };   // бета-режим - в профиле
/* Значения, которые можно взять из файла резервной копии; у остальных настроек - только «да/нет». Файл мог прислать кто угодно */
const SETTING_VALUES={hwMode:["both","swap","print","hand"],front:["t","d"],revFront:["t","d"],pron:["front","back"],nOpts:["4","6","8"],enVoice:["en-US","en-GB"]};
export function applySettings(from){
  for(const [k,v] of Object.entries(settings)){ if(!Object.hasOwn(from,k)) continue;
    const x=SETTING_VALUES[k]?String(from[k]):from[k]; if(SETTING_VALUES[k]?SETTING_VALUES[k].includes(x):typeof x==="boolean"&&typeof v==="boolean") settings[k]=x; }
  saveSettings(); }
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
/* Ввод иероглифов с клавиатуры (вид вопроса «Ввод: иероглиф» у китайских карточек) - по умолчанию выключен: у многих нет китайской
   раскладки. Тем, у кого он уже выбран в сохранённых настройках «Ввода» или бесконечного режима, включается сам (один раз). */
if(typeof LS.get("kartochki_settings",{}).hzInput!=="boolean"){
  const w=LS.get("kartochki_write_opts2",{}), e=LS.get("kartochki_endless_opts",{});
  settings.hzInput=w.dir==="wdt"||(Array.isArray(e.ts)?e.ts.includes("wdt"):(e.sel||[]).includes("write"));
  LS.set("kartochki_settings",settings);
}
export const nOpts=()=>Math.max(2,+settings.nOpts||6);   // сколько вариантов показывать в вопросах с выбором
