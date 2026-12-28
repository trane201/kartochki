import { lev, normAns, pinyinKey } from "./pinyin.js";

/* ---------- Значения перевода ----------
   Одно правило на весь сайт: проверка введённого, поиск «Вы написали», похожие варианты, пары «Что я путаю», вопросы с выбором и объединение
   копий. Сам текст карточки не меняется - на экране он показывается как записан. */
const SEP=/[,;/]/;
// пометки части речи: только с точкой («часть» и «союз» без точки - это слова) и только в начале значения; там же - нумерация «1)»
const POS=["сущ","мод\\.\\s*гл","гл","прил","нареч","мест","числ","част","предл","союз","межд","сч\\.\\s*сл","сч[её]тн\\.\\s*сл","вводн\\.\\s*сл","суф","преф"];
const HEAD=new RegExp(`^(?:(?:(?:${POS.join("|")})\\.|\\d+\\))\\s*)+`,"i");
const noBrackets=s=>{ for(let was=null;was!==s;){ was=s; s=s.replace(/\([^()]*\)/g," "); } return s; };   // и вложенные
const uniq=a=>[...new Set(a)], split=s=>noBrackets(s).split(SEP).map(x=>x.replace(/\s+/g," ").trim());
/* Список допустимых значений: «сущ. одноклассник, сокурсник, товарищ (по учебе)» → одноклассник, сокурсник, товарищ. Запятая в скобках не делит.
   «Не язык»: пометок не бывает. Ничего не осталось («сущ.», «(вежливо)») - весь текст как есть */
export function senses(text,kind){
  const s=String(text??"").trim(), all=split(s).map(x=>kind==="none"?x:x.replace(HEAD,"")).filter(x=>normAns(x));
  return all.length?uniq(all):s?[s]:[]; }
// значение для сравнения: без регистра, ё, знаков и скобок; кроме скобок и знаков ничего нет - они и сравниваются
const key=s=>normAns(s)||normAns(s.replace(/[()]/g," "))||s.trim().toLowerCase();
const KEYS=new WeakMap();
const keep=(c,k,make)=>{ let m=KEYS.get(c); if(!m) KEYS.set(c,m={}); return m[k]??=make(); };   // считается один раз на карточку
const kindOf=c=>c.kind||"zh";
export const senseKeys=(c,kind=kindOf(c))=>keep(c,"d"+(kind==="none"),()=>uniq(senses(c.d,kind).map(key)));
// значения вместе с пометкой: «сущ человек» (точку не поставили) - тоже верно; одна пометка - не ответ
const markedKeys=c=>keep(c,"m",()=>uniq([wholeKey(c),...split(String(c.d??"")).filter(x=>normAns(x.replace(HEAD,""))).map(key)]));
// по каким значениям сравнивать разные слова: определение - только целиком, запятые в нём - не варианты
const wholeKey=c=>keep(c,"w",()=>key(String(c.d??"").trim()));
export const meanKeys=c=>kindOf(c)==="none"?[wholeKey(c)].filter(Boolean):senseKeys(c);
export const sameSense=(a,b)=>{ const x=meanKeys(a); return meanKeys(b).some(v=>x.includes(v)); };
// точно такой же перевод: те же значения и те же уточнения в скобках («учить (что-то)» и «учить (кого-то)» - разные)
export const fullKey=c=>keep(c,"f",()=>kindOf(c)==="none"?String(c.d??"").trim().toLowerCase().replace(/\s+/g," ")
  :senseKeys(c).slice().sort().join("|")+"("+(String(c.d??"").match(/\([^()]*\)/g)||[]).map(x=>key(x)).sort().join("|"));

/* Введённый перевод: matcher(cards) - true, "typo" (опечатка в одну букву в значении от 5 букв) или false. cards - карточки, чьи значения верны.
   Несколько значений - в любом порядке, и каждое должно быть верным */
export function senseMatcher(given,kind){
  const g=key(String(given)), parts=uniq(senses(given,kind).map(key));
  return cards=>{ if(!g) return false;
    const ok=uniq(cards.flatMap(c=>[...senseKeys(c,kind),...markedKeys(c)])), one=v=>ok.includes(v)||(ok.some(x=>x.length>=5&&lev(v,x)<=1)?"typo":false);
    const r=one(g); if(r===true) return true;
    const all=parts.map(one); return all.length&&all.every(Boolean)?all.includes("typo")?"typo":true:r; }; }

/* ---------- Чтения пиньиня ----------
   «shéi / shuí» - два чтения, верно любое. «nǐ hǎo, wǒ shì…» у фразы - одно: в каждой части должно хватать слогов на все иероглифы */
const HAN=/[㐀-鿿豈-﫿]/, TONED=/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/g;
const nSyl=s=>Math.max(pinyinKey(s,false).split("|").length-1,(s.match(TONED)||[]).length);
export function readings(p,t=""){
  const s=String(p??""), all=s.split(SEP).map(x=>x.trim()).filter(Boolean); if(all.length<2) return [s];
  const need=Math.min(...String(t).split("/").map(x=>[...x].filter(ch=>HAN.test(ch)&&ch!=="儿").length));
  return all.every(x=>nSyl(x)>=Math.max(1,need))?all:[s]; }
// ключи чтений карточки (с тонами или без) и запись целиком
export const pinKeys=(c,tones)=>keep(c,"p"+tones,()=>uniq([String(c.p??""),...readings(c.p,c.t)].map(x=>pinyinKey(x,tones)).filter(Boolean)));
// звучание: у китайского - чтения с тонами, у остальных - транскрипция; скобки и ударения не важны. Пусто - неизвестно
export const sounds=c=>{ if(!c.p) return []; if(kindOf(c)==="zh") return pinKeys(c,true);
  const s=String(c.p).toLowerCase().replace(/[^\p{L}\p{M}:]|[ˈˌʹʼ]/gu,"").replace(/:/g,"ː"); return s?[s]:[]; };
// введённый пиньинь: matcher(c) - верно одно из чтений или несколько, и каждое верно
export function pinMatcher(given,tones){
  const s=String(given), g=pinyinKey(s,tones), parts=s.split(SEP).filter(x=>x.trim()).map(x=>pinyinKey(x,tones));
  return c=>{ const ok=pinKeys(c,tones); return !!g&&(ok.includes(g)||parts.length>1&&parts.every(x=>ok.includes(x))); }; }

/* ---------- Одно слово в нескольких наборах ----------
   Карточки одного слова → группы с общим значением перевода (и через третью: «Ван» - «Ван, государь» - «государь»). Разные значения - разные группы.
   Новая карточка (isNew) две начатые группы не соединяет, а входит в первую: иначе число «к повторению» зависело бы от наборов, которых ещё не открывали */
export function sameMeaning(cards,kind,isNew=()=>false){
  if(cards.length<2) return [cards];
  const groups=[], order=cards.map((c,n)=>[n,isNew(c)]).sort((a,b)=>a[1]-b[1]);
  order.forEach(([n,fresh])=>{ const ks=senseKeys(cards[n],kind), fit=groups.filter(x=>ks.length?ks.some(k=>x.keys.has(k)):!x.keys.size), begun=fresh&&fit.find(x=>!x.fresh),
      mine=begun?[begun,...fit.filter(x=>x.fresh)]:fit, g=mine[0]||{keys:new Set(),at:[],fresh};
    if(!mine.length) groups.push(g); ks.forEach(k=>g.keys.add(k)); g.at.push(n);
    mine.slice(1).forEach(x=>{ x.keys.forEach(k=>g.keys.add(k)); g.at.push(...x.at); groups.splice(groups.indexOf(x),1); }); });
  groups.forEach(g=>g.at.sort((a,b)=>a-b)); groups.sort((a,b)=>a.at[0]-b.at[0]);
  return groups.map(g=>g.at.map(n=>cards[n])); }
