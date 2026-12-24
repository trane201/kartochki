import { kindTts, setKind, setVoice } from "./kinds.js";
import { settings } from "./settings.js";
import { FSRS_LEECH, fsDay, fsRetr, progFs, progSm } from "./srs.js";
import { store, user, alive } from "./state.js";
import { getSetC, mySetsC, saveProgressAs } from "./store.js";
import { saveSoon } from "./saver.js";
import { PROGRESS_SAVE_MS, STAR_SAVE_MS, app, plural, today } from "./util.js";

/* ---------- Колода: один или несколько наборов + прогресс ---------- */
export async function resolveIds(idsStr){
  if(idsStr!=="all") return [...new Set(idsStr.split(",").filter(Boolean))];
  const [m,studying]=await Promise.all([mySetsC(),store.studying()]);
  return [...new Set([...m.map(s=>s.id),...studying.map(s=>s.id)])];
}
export async function loadDeck(idsStr, starOnly){
  const lv=alive(), uid=user?user.uid:null;
  const book=import("./answers.js"), ids=await resolveIds(idsStr);   // учёт ответа главной не нужен - грузится вместе с колодой
  book.catch(()=>{ /* ошибка загрузки - ниже, где он нужен */ });
  const sets=(await Promise.all(ids.map(id=>getSetC(id,ids.length>1)))).filter(Boolean);   // из нескольких наборов недоступные пропускаем
  if(!sets.length){ if(lv()) notFound(); return null; }
  const {answerBook}=await book, progs={}, own={}, dirty={};
  await Promise.all(sets.map(async s=>{ const p=await store.getProgress(s.id);
    progs[s.id]={known:new Set(p.known||[]),srs:p.srs||{},fsrs:p.fsrs||{},miss:p.miss||{},missAt:p.missAt||{},starred:new Set(p.starred||[])}; own[s.id]=!!user&&s.ownerId===user.uid; }));
  let cards=[]; sets.forEach(s=>{ const f=cardKind(s); s.cards.forEach(c=>cards.push({...c,sid:s.id,...f})); });
  if(starOnly){ cards=cards.filter(c=>progs[c.sid].starred.has(c.id));
    if(!cards.length){ if(lv()) app.innerHTML=`<p class="small"><a href="#/">← Назад</a></p><div class="panel">Отмеченных карточек нет. Отмечайте трудные карточки звёздочкой ☆ во время занятий или в списке карточек.</div>`; return null; } }
  // dirty[sid] - что изменилось с последней записи; на сервер уходят только эти изменения
  const mark=(sid,kind,id)=>{ const d=dirty[sid]||={known:new Set(),starred:new Set(),srs:new Set(),fsrs:new Set(),miss:new Set()}; d[kind].add(id); saveSoon(flushAll,kind==="starred"?STAR_SAVE_MS:PROGRESS_SAVE_MS); };
  // старые данные без missAt: такие ошибки просто не считаются «недавними»
  const flush=sid=>{ const d=dirty[sid]; delete dirty[sid];
    const p=progs[sid], s=sets.find(x=>x.id===sid), patch={};
    if(d.known.size){ patch.knownAdd=[...d.known].filter(x=>p.known.has(x)); patch.knownDel=[...d.known].filter(x=>!p.known.has(x)); }
    if(d.starred.size){ patch.starAdd=[...d.starred].filter(x=>p.starred.has(x)); patch.starDel=[...d.starred].filter(x=>!p.starred.has(x)); }
    for(const f of ["srs","fsrs"]){ const e=[...d[f]].filter(x=>p[f][x]).map(x=>[x,p[f][x]]); if(e.length) patch[f]=Object.fromEntries(e); }
    if(d.miss.size){ patch.miss=Object.fromEntries([...d.miss].map(x=>[x,p.miss[x]||0]));
      const at=[...d.miss].filter(x=>p.missAt[x]!=null); if(at.length) patch.missAt=Object.fromEntries(at.map(x=>[x,p.missAt[x]])); }
    if(!own[sid]){ patch.title=s.title; patch.opened=Date.now(); }
    saveProgressAs(uid,sid,patch); };
  const flushAll=()=>Object.keys(dirty).forEach(flush);
  const deck={
    ...answerBook(c=>progs[c.sid],(c,f)=>mark(c.sid,f,c.id),true),   // учёт ответа, расписания, ошибки, «знаю»
    ids:sets.map(s=>s.id), sets, cards, ...deckKinds(cards), progs, idsStr, starOnly:!!starOnly, q:starOnly?"/star":"",
    title: (idsStr==="all"?"Все наборы":sets.length===1?sets[0].title:plural(sets.length,"набор","набора","наборов"))+(starOnly?" · ★":""),
    back: sets.length===1&&idsStr!=="all"?`#/set/${sets[0].id}`:"#/",
    isKnown:c=>progs[c.sid].known.has(c.id),
    isStar:c=>progs[c.sid].starred.has(c.id),
    toggleStar(c){ const starred=progs[c.sid].starred, on=!starred.has(c.id); on?starred.add(c.id):starred.delete(c.id); mark(c.sid,"starred",c.id); return on; },
    flushAll
  };
  return deck;
}
/* Тип набора на каждой карточке: kind (zh/en/код языка/none), tts - голос языка набора (или null),
   voice - включена ли озвучка у набора, lang - голос для кнопки озвучки и автоозвучки ("off" - не озвучивать). */
export function cardKind(s){
  const kind=setKind(s), voice=setVoice(s), raw=String(s.lang||"");
  // у старых наборов с точным голосом («en-GB», «fr-CA») он сохраняется
  const tts=kind==="none"?null:/^[a-z]{2,3}-[A-Za-z]{2,4}$/.test(raw)&&raw.split("-")[0].toLowerCase()===kind&&kind!=="en"?raw:kindTts(kind);
  return {kind, tts, voice, lang:voice&&tts?tts:"off"};
}
// deck.kind - общий тип колоды ("mix" - разные), hasZh - есть китайские карточки, byKind - карточки по типу (для вариантов ответа)
export function deckKinds(cards){
  const byKind=new Map(); cards.forEach(c=>{ const k=c.kind||"zh"; (byKind.get(k)||byKind.set(k,[]).get(k)).push(c); });
  return {kind:byKind.size===1?[...byKind.keys()][0]:byKind.size?"mix":"zh", hasZh:byKind.has("zh"), byKind};
}
// карточки того же типа, что c (из них берутся неправильные варианты)
export const kindCards=(deck,c)=>(deck.byKind&&deck.byKind.size>1&&deck.byKind.get(c.kind||"zh"))||deck.cards;
export function notFound(){
  app.innerHTML=`<div class="panel center" style="padding:30px"><h1>Набор не найден</h1>
  <p class="muted">Возможно, его удалили или автор закрыл доступ по ссылке.</p>${user?"":`<p>Если это ваш набор - <a href="#/login">войдите</a>.</p>`}<p><a href="#/">На главную</a></p></div>`;
}
/* Научный режим для колоды: включён переключателем и у колоды нет noBeta («искусственные» колоды без расписания - «Числа»).
   fsOf - состояние FSRS карточки; у колоды без fsrsState расписания нет (null), а не ошибка. */
export const betaOn=deck=>!!settings.beta&&!(deck&&deck.noBeta);
export const fsOf=(deck,c)=>deck&&typeof deck.fsrsState==="function"?deck.fsrsState(c)||null:null;
const smOf=(deck,c)=>deck&&typeof deck.srs==="function"?deck.srs(c)||null:null;
// подошёл ли срок карточки: в бета-режиме - по FSRS, иначе - по SM-2 (p - прогресс набора)
export const progDue=(p,id,t=today())=>{ if(settings.beta){ const x=progFs(p,id); return !!x&&fsDay(x.due)<=t; } const r=progSm(p,id); return !!r&&r.due<=t; };
export const isDue=(deck,c,t=today())=>{ if(betaOn(deck)){ const x=fsOf(deck,c); return !!x&&fsDay(x.due)<=t; } const r=smOf(deck,c); return !!r&&r.due<=t; };
// день следующего повторения (после сегодня, after=true - строго позже сегодняшнего дня) - по тому же расписанию, что и отбор
export const nextDueDay=(deck,after)=>{ const t=today(), ds=deck.cards.map(c=>{ const B=betaOn(deck), x=B?fsOf(deck,c):smOf(deck,c); return x?(B?fsDay(x.due):x.due):null; })
  .filter(x=>x!=null&&(!after||x>t)); return ds.length?Math.min(...ds):null; };
// прогноз на 7 дней (бета): сколько карточек подойдёт в каждый день; просроченные - в «сегодня»
export function forecast7(list){ const t=today(), out=Array(7).fill(0); list.forEach(x=>{ if(!x) return; const d=Math.max(0,fsDay(x.due)-t); if(d<7) out[d]++; }); return out; }
export const WK=["вс","пн","вт","ср","чт","пт","сб"];
export const forecastHtml=f=>`<div class="fc">${f.map((n,k)=>`<span><b>${n}</b><small>${k?k===1?"завт.":WK[new Date((today()+k)*864e5).getUTCDay()]:"сег."}</small></span>`).join("")}</div>`;
// недавняя ошибка: за RECENT_DAYS дней, и верные ответы её ещё не сняли (первый верный ответ дня уменьшает miss на 1)
export const RECENT_DAYS=7;
export const recentMiss=(deck,c)=>deck.missN(c)>0&&today()-(deck.missAt(c)??-Infinity)<RECENT_DAYS;
// срочность подошедших карточек: FSRS - меньше вероятность вспомнить, SM-2 - больше просрочка относительно своего интервала
export function byUrgency(deck,cards,beta,t=today()){
  const key=new Map(cards.map(c=>{ if(beta) return [c,fsRetr(fsOf(deck,c))]; const r=deck.srs(c); return [c,-(t-r.due)/Math.max(1,r.int)]; }));
  return cards.slice().sort((a,b)=>key.get(a)-key.get(b));
}
export const leech=x=>!!x&&(x.lapses||0)>=FSRS_LEECH;
export const LONG_DAYS=21;   // интервал (SM-2) или стабильность (FSRS) от 3 недель - «в долгой памяти»
// к повторению / новые (нет ни одного расписания) / в долгой памяти - по расписанию, выбранному переключателем беты
export const dueInfo=deck=>{ let due=0,fresh=0,long=0; const B=betaOn(deck);
  deck.cards.forEach(c=>{ const s=B?fsOf(deck,c):smOf(deck,c); if(!s){ fresh++; return; }
    if(isDue(deck,c)) due++; if((B?s.stab:s.int)>=LONG_DAYS) long++; });
  return {due,fresh,long}; };

