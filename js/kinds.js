import { settings } from "./settings.js";
import { esc } from "./util.js";

/* ---------- Тип набора (поле lang) ----------
   "zh" - китайский: иероглиф / пиньинь / перевод и все китайские функции (тоны, пропись, разбор, числа);
   "en" - английский: слово / транскрипция (необязательно) / перевод;
   код другого языка ("de", "fr", "ja"…) - другой язык: термин / транскрипция (необязательно) / перевод;
   "none" - не язык: термин / определение, без озвучки и транскрипции.
   Старые наборы хранили в lang язык озвучки: "auto", "zh-CN", "en-US", "fr-FR"…, "off" (без озвучки) или ничего.
   Данные не переписываются - тип вычисляется при чтении (setKind). Озвучка выключена - поле voice:false
   или старое lang:"off" (setVoice). */
// код → [название, голос]
export const LANG_LIST=[["de","Немецкий","de-DE"],["fr","Французский","fr-FR"],["es","Испанский","es-ES"],["it","Итальянский","it-IT"],
  ["pt","Португальский","pt-PT"],["ja","Японский","ja-JP"],["ko","Корейский","ko-KR"],["ru","Русский","ru-RU"],["uk","Украинский","uk-UA"],
  ["pl","Польский","pl-PL"],["cs","Чешский","cs-CZ"],["tr","Турецкий","tr-TR"],["nl","Нидерландский","nl-NL"],["sv","Шведский","sv-SE"],
  ["fi","Финский","fi-FI"],["el","Греческий","el-GR"],["ar","Арабский","ar-SA"],["he","Иврит","he-IL"],["hi","Хинди","hi-IN"],
  ["th","Тайский","th-TH"],["vi","Вьетнамский","vi-VN"],["id","Индонезийский","id-ID"],["ka","Грузинский","ka-GE"],["hy","Армянский","hy-AM"],
  ["la","Латынь",null]];
const LANG_MAP=Object.fromEntries(LANG_LIST.map(x=>[x[0],x]));
export const KINDS=[["zh","Китайский"],["en","Английский"],["other","Другой язык"],["none","Не язык"]];
// набор фраз (китайский): lang "zh" и phrases:true - в обычных тренажёрах это карточки «фраза → перевод», в «Предложениях» - задания
export const isPhraseSet=s=>!!s&&s.phrases===true;
export const setLabel=s=>isPhraseSet(s)?"Фразы (китайский)":kindName(setKind(s));
export const isOther=k=>!!k&&k!=="zh"&&k!=="en"&&k!=="none"&&k!=="mix";
// название типа: «Китайский», «Немецкий», «Не язык»
export const kindName=k=>k==="zh"?"Китайский":k==="en"?"Английский":k==="none"?"Не язык":k==="mix"?"Разные":(LANG_MAP[k]?LANG_MAP[k][1]:"Другой язык");
// «на каком языке» писать термин (подсказка в поле ввода): «по-английски», «на немецком», «на иврите»
const IN_LANG={he:"на иврите",hi:"на хинди",la:"на латыни"};
export const inLang=k=>k==="en"?"по-английски":IN_LANG[k]||(LANG_MAP[k]?"на "+LANG_MAP[k][1].toLowerCase().replace(/[иы]й$/,"ом"):"");
// голос для озвучки (или null - озвучки нет)
export const kindTts=k=>k==="zh"?"zh-CN":k==="en"?(settings.enVoice==="en-GB"?"en-GB":"en-US"):k==="none"||k==="mix"||!k?null:(LANG_MAP[k]?LANG_MAP[k][2]:k);

/* Подписи полей по типу: t - вопрос (иероглиф/слово/термин), p - транскрипция, d - ответ (перевод/определение).
   Большая буква - начало фразы; a - винительный падеж, i - творительный («под словом»), l - предложный («ошибка в слове»). */
const LB={
  zh:{t:"иероглиф",ti:"иероглифом",tl:"иероглифе",p:"пиньинь",pa:"пиньинь",pl:"пиньине",d:"перевод",dl:"переводе"},
  en:{t:"слово",ti:"словом",tl:"слове",p:"транскрипция",pa:"транскрипцию",pl:"транскрипции",d:"перевод",dl:"переводе"},
  other:{t:"термин",ti:"термином",tl:"термине",p:"транскрипция",pa:"транскрипцию",pl:"транскрипции",d:"перевод",dl:"переводе"},
  none:{t:"термин",ti:"термином",tl:"термине",p:"",pa:"",pl:"",d:"определение",dl:"определении"},
  mix:{t:"термин",ti:"термином",tl:"термине",p:"транскрипция",pa:"транскрипцию",pl:"транскрипции",d:"перевод",dl:"переводе"},
  phr:{t:"фраза",ti:"фразой",tl:"фразе",p:"пиньинь",pa:"пиньинь",pl:"пиньине",d:"перевод",dl:"переводе"}
};
const cap=s=>s?s[0].toUpperCase()+s.slice(1):s;
const LBX={};
export function labels(k){ const key=k==="zh"||k==="en"||k==="none"||k==="mix"||k==="phr"?k:k?"other":"zh";
  return LBX[key]||(LBX[key]=Object.assign({},LB[key],{T:cap(LB[key].t),P:cap(LB[key].p),D:cap(LB[key].d)})); }

/* ---------- Автоопределение типа по полю термина ---------- */
const RX={han:/[㐀-鿿豈-﫿]/,kana:/[぀-ヿ]/,hangul:/[가-힯ᄀ-ᇿ]/,cyr:/[а-яёіїєґ]/i,ukr:/[іїєґ]/i,
  ar:/[؀-ۿ]/,he:/[֐-׿]/,el:/[Ͱ-Ͽ]/,th:/[฀-๿]/,hi:/[ऀ-ॿ]/,ka:/[Ⴀ-ჿ]/,hy:/[԰-֏]/};
const PINYIN=/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;
// латиница: признаки языков - буквы и частые служебные слова
const LATIN=[["de",/[äöüß]/,/^(der|die|das|ein|eine|und|nicht|ich|zu|mit|von)$/],["fr",/[éèêëçâîôûœ]/,/^(le|la|les|un|une|des|du|et|est|je|l)$/],
  ["es",/[ñ¡¿]/,/^(el|los|las|una|y|es|yo|que|muy)$/],["it",/[ìò]/,/^(il|lo|gli|uno|di|che|non|sono)$/],["pt",/[ãõ]/,/^(os|um|uma|não|você|obrigado)$/],
  ["pl",/[ąęłśżźćń]/,/^(nie|jest|się|i|w)$/],["cs",/[řěůťď]/,null],["tr",/[ğşı]/,null],["vi",/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/,null]];
export function detectKind(terms){
  const ts=(terms||[]).map(x=>String(x||"").trim()).filter(Boolean).slice(0,300); if(!ts.length) return null;
  const n=ts.length, share=re=>ts.filter(t=>re.test(t)).length/n;
  if(share(RX.kana)>=.15) return "ja";
  if(share(RX.han)>=.3) return "zh";
  if(share(RX.hangul)>=.3) return "ko";
  for(const k of ["ar","he","el","th","hi","ka","hy"]) if(share(RX[k])>=.3) return k;
  if(share(RX.cyr)>=.3) return share(RX.ukr)>=.15?"uk":"none";   // русские термины - скорее понятия, чем язык
  if(share(PINYIN)>=.5) return "zh";
  // латиница: слова (буквы, пробелы, апостроф, дефис) - язык; цифры, формулы, знаки - «не язык»
  const words=ts.filter(t=>/^[\p{L}\s'’.,!?()-]+$/u.test(t)&&/[a-z]/i.test(t)).length/n;
  if(words<.7) return "none";
  let best=null, bestN=0;
  for(const [code,letters,stop] of LATIN){
    const hits=ts.filter(t=>letters.test(t.toLowerCase())||(stop&&stop.test(t.toLowerCase().split(/[\s']/)[0]))).length;
    if(hits>bestN){ best=code; bestN=hits; } }
  return bestN>=Math.max(1,n*.2)?best:"en";
}

/* ---------- Тип и озвучка набора с учётом старых значений lang ---------- */
const KCACHE=new WeakMap();
export function setKind(s){
  if(!s) return "zh";
  if(KCACHE.has(s)) return KCACHE.get(s);
  const l=String(s.lang||"").trim().toLowerCase(), base=l.split(/[-_]/)[0];
  let k;
  if(base==="zh"||base==="cmn") k="zh";
  else if(base==="en") k="en";
  else if(l==="none") k="none";
  else if(LANG_MAP[base]) k=base;
  else {   // нет, "auto", "off" или неизвестное значение: иероглифы - китайский, иначе - по содержимому
    const ts=(s.cards||[]).map(c=>c&&c.t);
    k=ts.some(t=>RX.han.test(t||""))&&!ts.some(t=>RX.kana.test(t||""))?"zh":(detectKind(ts)||"none");
  }
  KCACHE.set(s,k); return k;
}
export const setVoice=s=>!!s&&s.voice!==false&&String(s.lang||"").toLowerCase()!=="off";

/* ---------- Вывод транскрипции ---------- */
export const enBrackets=v=>{ const s=String(v).trim().replace(/^[[/]+|[\]/]+$/g,"").trim(); return s?`[${s}]`:""; };
// у английского - в квадратных скобках; у остальных языков - как записано (пиньинь раскрашивается в pinyin.js)
export const plainPron=(k,v)=>k==="en"?esc(enBrackets(v)):esc(v);
