import { alive } from "./router.js";
import { settings } from "./settings.js";
import { sheetOpen } from "./ui.js";
import { $$, esc, toast } from "./util.js";

/* ---------- Озвучка ---------- */
export const canSpeak = "speechSynthesis" in window;
export const LANGS=[["auto","Автоматически"],["zh-CN","Китайский"],["en-US","Английский"],["fr-FR","Французский"],["de-DE","Немецкий"],["es-ES","Испанский"],["it-IT","Итальянский"],["ja-JP","Японский"],["ko-KR","Корейский"],["ru-RU","Русский"],["off","Без озвучки"]];
export function langFor(text, setLang){
  if(setLang&&setLang!=="auto") return setLang;
  if(/[\u3040-\u30ff]/.test(text)) return "ja-JP";
  if(/[\uac00-\ud7af]/.test(text)) return "ko-KR";
  if(/[\u3400-\u9fff]/.test(text)) return "zh-CN";
  if(/[а-яё]/i.test(text)) return "ru-RU";
  return "en-US";
}
/* подсветка значка на время воспроизведения */
export let playTimer=null;
export function setPlaying(text){
  clearTimeout(playTimer);
  $$(".spk.playing").forEach(b=>b.classList.remove("playing"));
  if(text){ $$(".spk").forEach(b=>{ if(b.dataset.say===text) b.classList.add("playing"); });
    playTimer=setTimeout(()=>setPlaying(null),Math.min(15000,1500+text.length*400)); }   // страховка, если браузер не сообщит о конце
}
export let sfxEnd=0;   // когда закончится звук ответа: озвучка ждёт его, чтобы не звучать одновременно
export const setSfxEnd=t=>{ sfxEnd=t; };
export const isIOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
/* Голоса. В Chromium (Chrome, Яндекс, Edge) getVoices() при первом вызове часто пустой - список приходит позже
   событием voiceschanged. Голос выбираем строго под язык: иначе браузер читает китайский русским голосом или молчит. */
export let voices=[];
export const loadVoices=()=>{ try{ voices=(speechSynthesis.getVoices()||[]).slice(); }catch{ voices=[]; } return voices; };
export const voicesReady=!canSpeak?Promise.resolve():new Promise(res=>{
  if(loadVoices().length) return res();
  let n=0; const t=setInterval(()=>{ if(loadVoices().length||++n>=12){ clearInterval(t); res(); } },250);   // ждём до 3 с
  try{ speechSynthesis.addEventListener("voiceschanged",()=>{ if(loadVoices().length){ clearInterval(t); res(); } }); }catch{}
});
if(canSpeak) try{ speechSynthesis.addEventListener("voiceschanged",loadVoices); }catch{}
export const vLang=v=>String(v.lang||"").replace(/_/g,"-").toLowerCase().replace(/^cmn(-hans|-hant)?/,"zh");
export function pickVoice(lang){
  const L=lang.toLowerCase(), base=L.split("-")[0];
  const same=voices.filter(v=>{ const x=vLang(v); return x.split("-")[0]===base
    && !(base==="zh"&&/-(hk|mo)\b|yue/.test(x+" "+String(v.name).toLowerCase())); });   // кантонский - другой язык
  if(!same.length) return null;
  const rank=v=>(vLang(v)===L?0:base==="zh"&&/-tw\b/.test(vLang(v))?1:2)*10+(v.localService===false?0:1);   // точный язык, затем онлайн-голос
  return same.sort((a,b)=>rank(a)-rank(b))[0];
}
// есть ли голос для языка (пока список голосов не пришёл - считаем, что есть)
export const voiceOk=lang=>!!lang&&lang!=="off"&&(!canSpeak?false:!voices.length||!!pickVoice(lang));
// можно ли спросить карточку на слух: у типа набора есть язык и для него есть голос (старые наборы без типа - как раньше)
export const canHear=c=>canSpeak&&(c.kind?!!c.tts&&voiceOk(c.tts):true);
export const LANG_RU={zh:"китайский",ja:"японский",ko:"корейский",en:"английский",fr:"французский",de:"немецкий",es:"испанский",it:"итальянский",ru:"русский",pt:"португальский",uk:"украинский",pl:"польский",cs:"чешский",tr:"турецкий",nl:"нидерландский",sv:"шведский",fi:"финский",el:"греческий",ar:"арабский",he:"иврит",hi:"хинди",th:"тайский",vi:"вьетнамский",id:"индонезийский",ka:"грузинский",hy:"армянский"};
export const NO_VOICE_KEY="kartochki_novoice";
export function noVoice(lang, manual){   // голоса нужного языка в системе нет - объясняем один раз за сеанс, дальше коротко
  const base=lang.split("-")[0], name=LANG_RU[base]||lang;
  let shown=[]; try{ shown=JSON.parse(sessionStorage.getItem(NO_VOICE_KEY)||"[]"); }catch{}
  if(!shown.includes(base)){
    shown.push(base); try{ sessionStorage.setItem(NO_VOICE_KEY,JSON.stringify(shown)); }catch{}
    const how=/Windows/.test(navigator.userAgent)
      ? `Windows: Параметры → Время и язык → Речь → Добавить голоса → ${name}, затем перезапустите браузер.`
      : `Добавьте голос «${name}» в настройках речи системы и перезапустите браузер.`;
    toast(`Нет голоса для языка «${name}», поэтому озвучка не работает. ${how} Или откройте сайт в Chrome или Edge - там есть встроенные голоса.`,12000);
  } else if(manual) toast(`Нет голоса для языка «${name}» - озвучка недоступна`);
}
export function speakFail(err){
  if(speakFail.shown) return; speakFail.shown=true;
  toast(`Браузер не смог озвучить слово${err?` (${err})`:""}. Попробуйте ещё раз или откройте сайт в Chrome или Edge.`,8000);
}
export function speak(text, lang, manual, rate){
  if(!canSpeak||!text||lang==="off") return;
  if(/^en-(us|gb)$/i.test(lang||"")) lang=settings.enVoice==="en-GB"?"en-GB":"en-US";   // английский - выбранным вариантом произношения
  if(!manual&&sheetOpen()) return;   // занятие на паузе под панелью
  try{
    const id=speak.id=(speak.id||0)+1;
    let busy=false; try{ busy=speechSynthesis.speaking||speechSynthesis.pending; if(busy) speechSynthesis.cancel(); }catch{}
    // Chromium теряет фразу, если speak() идёт сразу за cancel(), - даём ему паузу; на iPhone говорим сразу (в рамках нажатия)
    const wait=Math.max(sfxEnd-Date.now(), busy&&!isIOS?80:0);
    const go=()=>{ if(speak.id===id) speakNow(text,lang,id,manual,rate); };
    if(wait<=0&&(voices.length||isIOS)) return go();
    if(isIOS&&!speak.unlocked){ const z=new SpeechSynthesisUtterance(" "); z.volume=0; speechSynthesis.speak(z); }   // iPhone: озвучка должна начаться прямо в ответ на нажатие
    const lv=alive();
    if(manual) setPlaying(text);   // кнопка сразу показывает, что нажатие принято
    voicesReady.then(()=>setTimeout(()=>{ if(lv()) go(); else if(speak.id===id) setPlaying(null); },Math.max(0,sfxEnd-Date.now(),busy&&!isIOS?80:0)));
  }catch(e){ if(manual) speakFail(e&&e.message); }
}
export function speakNow(text, lang, id, manual, rate){
  try{
    if(!manual&&sheetOpen()){ setPlaying(null); return; }   // отложенная автоозвучка дождалась открытия панели
    speak.unlocked=true;
    if(!voices.length) loadVoices();
    const v=pickVoice(lang);
    if(!v&&voices.length){ setPlaying(null); return noVoice(lang,manual); }   // голоса этого языка нет - не читаем чужим голосом
    try{ if(speechSynthesis.speaking||speechSynthesis.pending) speechSynthesis.cancel(); }catch{}
    const u=new SpeechSynthesisUtterance(text); u.lang=v?v.lang:lang; if(v) u.voice=v; u.rate=(lang.startsWith("zh")?0.8:0.95)*(rate||1);   // rate - «медленно» в «Предложениях»
    setPlaying(text);
    let started=false;
    u.onstart=()=>{ started=true; };
    u.onend=()=>{ if(speak.id===id) setPlaying(null); };
    u.onerror=e=>{ if(speak.id===id) setPlaying(null);
      if(manual&&!["interrupted","canceled"].includes(e.error)) speakFail(e.error); };
    try{ if(speechSynthesis.paused) speechSynthesis.resume(); }catch{}   // Chromium иногда «застревает» на паузе
    speechSynthesis.speak(u);
    if(manual) setTimeout(()=>{ if(speak.id===id&&!started&&!speechSynthesis.speaking){ setPlaying(null); speakFail(); } },4000);   // браузер так и не начал говорить
  }catch(e){ setPlaying(null); if(manual) speakFail(e&&e.message); }
}
export const SPK_SVG=`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a4.5 4.5 0 010 7M18.5 6a8 8 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
// кнопки нет, если у набора выключена озвучка или в системе нет голоса для его языка (подсказка - на странице набора)
export const spkBtn = (c, cls="") => canSpeak&&c.lang!=="off"&&(!c.kind||voiceOk(langFor(c.t,c.lang))) ? `<button class="spk ${cls}" data-say="${esc(c.t)}" data-lang="${esc(langFor(c.t,c.lang))}" title="Озвучить" aria-label="Озвучить">${SPK_SVG}</button>` : "";
document.addEventListener("click",e=>{ const b=e.target.closest("[data-say]"); if(b){ e.preventDefault(); e.stopPropagation(); speak(b.dataset.say,b.dataset.lang,true,+b.dataset.rate||1); } },true);
export const autoSay = c => { if(settings.autoSpeak&&c&&c.lang!=="off") speak(c.t, langFor(c.t,c.lang)); };

