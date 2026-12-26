import { HANZI, compsOf, isZhCard } from "./hanzi.js";
import { normAns, pinyinKey } from "./pinyin.js";
import { alive } from "./state.js";

/* ---------- Чем карточки похожи ----------
   Для похожих вариантов ответа (научный режим) и раздела «Что я путаю» (pairs.js). */
// похожие неправильные варианты (бета): общий ключ или компонент (hanzi.json), тот же слог пиньиня в другом тоне, похожий перевод
/* Признаки карточки для сравнения считаются один раз и запоминаются (WeakMap по объекту карточки):
   подбор вариантов вызывается на каждом вопросе, а в колоде ежедневного теста бывает больше тысячи карточек. */
const FEAT=new WeakMap();
function feat(x){ let f=FEAT.get(x); if(f&&f.hz===!!HANZI) return f;
  const zh=isZhCard(x), ds=HANZI&&zh?[...x.t].map(compsOf).filter(Boolean):[];
  f={hz:!!HANZI, k0:zh&&x.p?pinyinKey(x.p,false):"", k1:zh?pinyinKey(x.p||"",true):String(x.p||"").trim().toLowerCase(),
    parts:new Set(ds.flatMap(d=>d.parts)), rads:new Set(ds.map(d=>d.rad).filter(Boolean)),
    words:new Set(normAns(x.d).split(" ").filter(z=>z.length>=3))};
  f.syl=f.k0.split("|").filter(Boolean); FEAT.set(x,f); return f; }
// большой набор: признаки считаем заранее, частями, пока открыт экран «Начать» - первый вопрос появляется без задержки
export function warmFeats(cards){ if(cards.length<=WARM_PART) return; const live=alive(); let i=0;
  const step=()=>{ if(!live()) return; cards.slice(i,i+WARM_PART).forEach(feat); i+=WARM_PART; if(i<cards.length) setTimeout(step,WARM_PAUSE_MS); };
  setTimeout(step,WARM_PAUSE_MS); }
const WARM_PART=200, WARM_PAUSE_MS=30;
const meets=(a,b)=>{ for(const v of a) if(b.has(v)) return true; return false; };
export const pinKey=x=>feat(x).k1;   // пиньинь с тонами (для омофонов)
export function simScore(c,x){
  let sc=0; const a=feat(c), b=feat(x);
  if(HANZI){ if(meets(b.parts,a.parts)) sc+=3; if(meets(b.rads,a.rads)) sc+=2; }
  if(a.k0&&b.k0){ if(a.k0===b.k0) sc+=3; else if(a.syl.some(y=>b.syl.includes(y))) sc+=2; }
  if(meets(b.words,a.words)) sc+=2;
  return sc;
}
