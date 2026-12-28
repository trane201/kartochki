import { cardKind, kindCards, wordKey } from "./deck.js";
import { mySets } from "./pairs.js";
import { fullKey, meanKeys, sounds } from "./senses.js";
import { alive } from "./state.js";

/* ---------- Второй верный ответ ----------
   Одно слово бывает в разных наборах с разными значениями (王 - «Ван» и «государь»), а один перевод - у разных слов. Такие карточки ищутся
   во всех доступных пользователю наборах: ответ по ним засчитывается, а среди неправильных вариантов их нет.
   deck.same - {cards - карточки выбранных наборов, near - указатель по ним, wide - по всем наборам (готовится в фоне, см. warmSame)}. */
const word=c=>wordKey(c.kind||"zh",c.t);
/* Указатель: слово (word), значение (mean), точный перевод (full), звучание (sound) → карточки. new Index(cards) считает каждый вид, когда он понадобился:
   неверный ответ в большой колоде не ждёт остальных; add() - сразу все (подготовка в фоне) */
const KEYS={word:c=>[String(c.t).trim()],mean:meanKeys,full:c=>[fullKey(c)],sound:sounds}, idOf=(c,k)=>(c.kind||"zh")+"\u0001"+k;
export class Index{
  constructor(cards=[]){ this.cards=[...cards]; this.maps={}; }
  put(m,cards){ const at=this.maps[m]||=new Map(); for(const c of cards) for(const k of KEYS[m](c)){ const id=idOf(c,k), l=at.get(id); if(l) l.push(c); else at.set(id,[c]); } return at; }
  add(cards){ for(const c of cards) this.cards.push(c); for(const m in KEYS) this.put(m,cards); }
  // карточки, совпавшие с c хотя бы по одному ключу
  get(m,c,keys=KEYS[m](c)){ const at=this.maps[m]||this.put(m,this.cards); return [...new Set(keys.flatMap(k=>at.get(idOf(c,k))||[]))]; }
}
const box=deck=>deck.same||={cards:deck.cards};
const index=deck=>{ const s=box(deck); return s.wide||(s.near||=new Index(s.cards)); };
const isSelf=(a,b)=>a===b||a.id!=null&&a.id===b.id&&a.sid===b.sid;
// карточки того же слова, и сама c - первой
export const sameWord=(deck,c)=>[c,...index(deck).get("word",c).filter(x=>!isSelf(x,c))];
// другие карточки с точно таким же переводом
export const twins=(deck,c)=>index(deck).get("full",c).filter(x=>!isSelf(x,c));

/* Подходит ли карточка x в неправильные варианты вопроса type о c: её ответ не должен быть верным. Сравнивается с тем, что показано в вопросе:
   перевод - со значениями всех карточек этого слова (на слух - и всех, что звучат так же), слово - по показанному переводу или звуку */
export function wrongFor(deck,c,type){
  const ix=index(deck), own=sameWord(deck,c), heard=()=>[...own,...ix.get("sound",c,own.flatMap(sounds))], words=list=>{ const s=new Set([c,...list].map(word)); return x=>!s.has(word(x)); };
  if(type==="td"||type==="ld"){ const s=new Set((type==="td"?own:heard()).flatMap(meanKeys)); return x=>!meanKeys(x).some(k=>s.has(k)); }
  if(type==="tp"){ const s=new Set(own.flatMap(sounds)); return x=>!sounds(x).some(k=>s.has(k)); }
  if(type==="dt") return words(ix.get("mean",c));
  if(type==="lt") return words(heard());
  if(type==="pt") return words(ix.get("sound",c));
  return ()=>true; }
/* Из каких карточек брать неправильные варианты (значения поля field): {cards, fit - wrongFor, far}. Того же типа; если все они тоже верны
   (набор из синонимов) - из остальных наборов (far) */
export function wrongCards(deck,c,type,field){
  const wrong=wrongFor(deck,c,type), fit=x=>!!x[field]&&x[field]!==c[field]&&wrong(x), cards=kindCards(deck,c).filter(fit), wide=box(deck).wide;
  return cards.length||!wide?{cards,fit}:{cards:wide.cards.filter(x=>(x.kind||"zh")===(c.kind||"zh")&&fit(x)),fit,far:true}; }

/* Указатель по всем доступным наборам: один раз на занятие, частями, чтобы не мешать нажатиям. Занятие его не ждёт */
const PART=200, PAUSE_MS=30;
export const setCards=sets=>sets.flatMap(s=>{ const {kind}=cardKind(s); return s.cards.map(c=>({id:c.id,sid:s.id,t:c.t,p:c.p,d:c.d,kind})); });
export async function warmSame(deck){
  const s=box(deck), live=alive(); if(s.wide||s.busy) return; s.busy=true;
  const fill=async cards=>{ const ix=new Index(); for(let i=0;i<cards.length;i+=PART){ if(!live()) return null; ix.add(cards.slice(i,i+PART)); await new Promise(r=>setTimeout(r,PAUSE_MS)); } return ix; };
  try{ const sets=mySets(); sets.catch(()=>{ /* ошибка - ниже, где список нужен */ });
    if(!s.near){ const ix=await fill(s.cards); s.near||=ix; }   // сначала выбранные наборы: первый вопрос большой колоды не считает их сам
    s.wide=await fill(setCards(await sets)); }
  finally{ s.busy=false; } }
