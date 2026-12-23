import { beta, fsOrder } from "./beta.js";
import { fsOf, progDue } from "./deck.js";
import { hz, hzPy } from "./hanzi.js";
import { isPhraseSet, setKind } from "./kinds.js";
import { SYL_RE, toneHtml } from "./pinyin.js";
import { loadHandFont, settings } from "./settings.js";
import { FSL, fsDay, fsFromCard, fsFromSm2, fsToCard, fsrsApi, nextSrs } from "./srs.js";
import { store, user } from "./state.js";
import { PH_PROG, mySetsC, saveProgressAs, sharedSetsC } from "./store.js";
export { PH_PROG };   // запись прогресса (не набор: в списках наборов её нет, isSvcProg)
import { canSpeak, spkBtn, voiceOk } from "./tts.js";
import { LS, PROGRESS_SAVE_MS, esc, shuffle, today, toast } from "./util.js";

/* ---------- «Предложения»: банк, известные слова, прогресс, задания ----------
   Банк data/phrases.json (tools/build_phrases.py): предложения и выражения по словам с пиньинем, пары реплик, члены предложения.
   Предложение доступно, если все его слова «известны»: есть в карточках китайских наборов пользователя (или в изученных карточках),
   слово может быть частью термина (好 из 你好); имена и страны - обычные слова, национальность (俄罗斯人) - если известна страна. Прогресс - users/{uid}/progress/_phrases
   (known, srs SM-2, fsrs, miss, missAt по id предложения или пары). */
export const PH_MIN=5;                    // меньше доступных - занятие не начинается, показываем, что выучить
export const PH_HINT_TOP=5;               // «Чтобы открыть больше, выучите: …» - столько слов
export const PH_MIN_WORDS=2;              // сборка: в предложении от 2 слов
export const PH_MIN_WORDS_REPLY=3;        // реплика из пары - в сборке, если в ней от 3 слов (не считая знаков)
export const PH_EXTRA_MAX=2;              // лишних плашек в сборке
export const PH_SLOW=0.6;                 // «медленно» - скорость озвучки
export const PH_OPTS_KEY="kartochki_phrases_opts";
export const PH_TYPES=[["build","Сборка","Перевод → собрать по-китайски"],["tr","Перевод","Китайский → выбрать перевод"],
  ["listen","Сборка на слух","Прослушать и собрать"],["reply","Ответ на реплику","Выбрать ответ на реплику"]];
export const PH_TYPE_NAME={pb:"Сборка",pt:"Перевод",pl:"Сборка на слух",pr:"Ответ на реплику"};
const T2Q={build:"pb",tr:"pt",listen:"pl",reply:"pr"};
// known: "sets" - слова из моих наборов, "learned" - только изученные; py - пиньинь на плашках; pyAsk - в предложении и вариантах;
// roles - разбор по членам предложения; src - источники (банк, мои наборы фраз)
export const phOpt=()=>({known:"sets",types:["build","tr","listen","reply"],py:true,pyAsk:true,roles:true,n:"10",src:["bank","sets"],...LS.get(PH_OPTS_KEY,{})});
export const savePhOpt=o=>LS.set(PH_OPTS_KEY,o);
/* Выключенные наборы (настройка «Наборы»): слова выключенного набора не считаются известными, фразы выключенного набора фраз
   не задаются. Хранится список выключенных (новые наборы включены сами) - в настройках раздела и в профиле (meta/prefs phOff). */
export const phOff=()=>new Set(Array.isArray(phOpt().off)?phOpt().off:[]);
export function setPhOff(ids,fromProfile=false){
  const o=phOpt(), a=[...new Set(ids)].sort(); o.off=a; savePhOpt(o);
  if(!fromProfile&&store&&user&&store.savePrefs) store.savePrefs({phOff:a});
}
export const PUNCT_RE=/^[，。？！、；：,.?!]$/;
// знак препинания в пиньине (по словам): «.», «,», «?», «!»
const isPu=(u,k)=>u.pu.has(k);

/* ---------- Банк ---------- */
export let BANK=null; let bankP=null;
export function loadBank(){
  if(BANK) return Promise.resolve(BANK);
  return bankP||=fetch("data/phrases.json").then(r=>{ if(!r.ok) throw new Error("Не удалось загрузить банк предложений"); return r.json(); })
    .then(d=>BANK=prepBank(d)).catch(e=>{ bankP=null; throw e; });
}
function mkUnit(x,o){
  const pu=new Set(x.pu||x.zh.map((w,k)=>PUNCT_RE.test(w)?k:-1).filter(k=>k>=0));
  const words=x.zh.filter((w,k)=>!pu.has(k));
  return {id:x.id,type:o.type||x.type||"sentence",zh:x.zh,py:x.py||x.zh.map(()=>""),ru:x.ru,pu,roles:x.roles||null,
    alt:(x.alt||[]).map(a=>a.filter(w=>!PUNCT_RE.test(w))),near:x.near||[],topic:o.topic||x.topic||"",lv:x.lv||o.lv||1,
    words,text:x.zh.join(""),src:o.src||"bank",label:o.label||"",inPair:false};
}
// пиньинь предложения по словам: знаки - без пробела перед ними
export const pyStr=u=>u.zh.reduce((out,w,k)=>{ const p=u.py[k]||""; if(!p) return out; return isPu(u,k)?out+p:out+(out?" ":"")+p; },"");
function prepBank(d){
  const names=new Map((d.names||[]).map(n=>[n.t,n])), lex=d.lex||{}, units=new Map(), pairs=[];
  for(const x of d.items){
    if(x.type!=="pair"){ units.set(x.id,mkUnit(x,{})); continue; }
    const lines=x.lines.map(l=>{ let u=units.get(l.id); if(!u){ u=mkUnit(l,{type:"sentence",topic:x.topic,lv:x.lv}); units.set(u.id,u); } u.inPair=true; return u; });
    pairs.push({id:x.id,type:"pair",lines,topic:x.topic,lv:x.lv,src:"bank",words:[...new Set(lines.flatMap(l=>l.words))]});
  }
  const sents=[...units.values()];
  // предложения с одинаковым переводом: собранное любое из них засчитывается
  const byRu=new Map(); sents.forEach(u=>{ (byRu.get(u.ru)||byRu.set(u.ru,[]).get(u.ru)).push(u); });
  const byText=new Map(sents.map(u=>[u.text,u])), ansByAsk=new Map();   // ответы на одну и ту же реплику
  pairs.forEach(p=>{ const k=p.lines[0].text; (ansByAsk.get(k)||ansByAsk.set(k,[]).get(k)).push(p.lines[1].text); });
  return {roles:d.roles||{},topics:d.topics||{},names,lex,units,sents,pairs,byRu,byText,ansByAsk};
}
// значение и пиньинь слова: из карточки пользователя (точное совпадение), иначе из словаря банка или списка имён
export let userDict=new Map();
export function wordInfo(w){
  const n=BANK&&BANK.names.get(w), l=BANK&&BANK.lex[w], u=userDict.get(w);
  const p=(u&&u.p)||(n&&n.p)||(l&&l[0])||"", d=(u&&u.d)||(n&&n.d)||(l&&l[1])||"";
  return p||d?{p,d,name:!!n}:null;
}

/* ---------- Известные слова ---------- */
// у карточки был хотя бы один верный ответ: «выучено», история SM-2 с верным ответом или FSRS в повторении
export function learnedCard(p,id){
  if(!p) return false;
  if((p.known||[]).includes(id)) return true;
  const s=p.srs&&p.srs[id]; if(s&&((s.reps||0)>0||(s.lapses||0)>0)) return true;
  const f=p.fsrs&&p.fsrs[id]; return !!f&&(f.state===2||f.state===3||(f.lapses||0)>0);
}
// китайские наборы пользователя: свои и выданные; prog - прогресс по ним
export async function phSources(){
  const [mine,shared,studying]=await Promise.all([mySetsC(),user&&!store.demo?sharedSetsC():[],store.studying()]);
  const seen=new Set(), sets=[];
  [...mine,...shared].forEach(s=>{ if(!seen.has(s.id)&&setKind(s)==="zh"){ seen.add(s.id); sets.push(s); } });
  return {sets,phSets:sets.filter(isPhraseSet),prog:Object.fromEntries(studying.map(p=>[p.id,p]))};
}
export function knownCtx(sets,prog,mode){
  const terms=[], dict=new Map();
  for(const s of sets){ const p=prog[s.id];
    for(const c of s.cards){ const t=String(c.t||"").trim(); if(!t) continue;
      if(!dict.has(t)) dict.set(t,{p:c.p||"",d:c.d||""});
      if(mode!=="learned"||learnedCard(p,c.id)) terms.push(t); } }
  userDict=dict;
  const cache=new Map();
  // слово известно, если равно термину карточки или содержится в нём (имена и страны - так же, как остальные слова);
  // национальность «страна + 人» (俄罗斯人) - ещё и если известна страна
  const isKnown=w=>{ let k=cache.get(w); if(k==null){ k=terms.some(t=>t.includes(w))||isNat(w)&&isKnown(w.slice(0,-1)); cache.set(w,k); } return k; };
  return {isKnown};
}
// национальность из справочника имён и стран: 俄罗斯人 = 俄罗斯 + 人
const isNat=w=>!!BANK&&w.length>1&&w.endsWith("人")&&BANK.names.has(w)&&BANK.names.has(w.slice(0,-1));
/* Доступные предложения и пары; hint - слова, которые откроют больше всего предложений (у них не хватает только этого слова) */
export function phAvail(bank,ctx){
  const ok=new Set(), missing=new Map();
  for(const u of bank.sents){ const m=[...new Set(u.words.filter(w=>!ctx.isKnown(w)))]; if(m.length) missing.set(u,m); else ok.add(u); }
  const pairs=bank.pairs.filter(p=>p.lines.every(l=>ok.has(l)));
  const one=new Map(), any=new Map();
  missing.forEach(m=>{ if(m.length===1) one.set(m[0],(one.get(m[0])||0)+1); m.forEach(w=>any.set(w,(any.get(w)||0)+1)); });
  const top=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,PH_HINT_TOP);
  // byNames - предложения, которым не хватает только имён и стран
  let byNames=0; missing.forEach(m=>{ if(m.every(w=>bank.names.has(w))) byNames++; });
  return {sents:bank.sents.filter(u=>ok.has(u)),pairs,total:bank.sents.length,hint:top(one),hintAny:top(any),byNames};
}
// «Чтобы открыть больше, выучите: 的 (+23), 呢 (+12)»
export const hintHtml=(a,lead="Чтобы открыть больше, выучите:")=>{
  const list=a.hint.length?a.hint:a.hintAny; if(!list.length) return "";
  return `<p class="small phhint" style="margin:6px 0 0">${lead} ${list.map(([w,n])=>{ const i=wordInfo(w);
    return `<b class="phk" title="${esc(i?i.d:"")}">${esc(w)}</b>${i&&i.p?` <span class="muted">${toneHtml(i.p)}</span>`:""} (+${n})`; }).join(", ")}${a.hint.length?"":` <span class="muted">- в скобках, во скольких предложениях встречается слово</span>`}</p>`;
};

// предложения закрыты из-за имён: подсказать добавить имена в набор
export const namesHtml=a=>a.byNames?`<p class="small" id="phnames" style="margin:6px 0 0">Добавьте в набор имена из уроков (например, 萨沙, 玛莎), чтобы открыть диалоги.</p>`:"";

/* ---------- Свои наборы фраз ---------- */
/* Слова для разбивки фраз: термины китайских наборов пользователя (кроме наборов фраз), словарь банка и имена.
   Разбивка - самое длинное совпадение слева направо, иначе по одному иероглифу; пробелы во фразе - ручная разбивка. */
const PH_SEG_MAX=8;
export function termDict(sets){
  const words=new Set();
  sets.forEach(s=>{ if(setKind(s)!=="zh"||isPhraseSet(s)) return; s.cards.forEach(c=>String(c.t||"").split(/[\s,，、;；/|]+/).forEach(w=>{ if(w&&[...w].length<=PH_SEG_MAX&&/^[\u3400-\u9fff]+$/.test(w)) words.add(w); })); });
  if(BANK){ Object.keys(BANK.lex).forEach(w=>words.add(w.replace(/\s+/g,""))); BANK.names.forEach((v,w)=>words.add(w)); }
  return words;
}
const HALF={",":"，",".":"。","?":"？","!":"！",";":"；",":":"："};
export const phraseLines=t=>String(t).split("|").map(x=>x.trim()).filter(Boolean);
export function segText(line,dict){
  const s=line.trim().replace(/[,.?!;:]/g,ch=>HALF[ch]), out=[];
  if(/\S\s+\S/.test(s)){   // слова разделены пробелами
    s.split(/\s+/).forEach(tok=>(tok.match(/[，。？！、；：…]|[^，。？！、；：…]+/g)||[]).forEach(x=>out.push(x))); return out; }
  const ch=[...s.replace(/\s+/g,"")];
  for(let i=0;i<ch.length;){
    if(PUNCT_RE.test(ch[i])||ch[i]==="…"){ out.push(ch[i++]); continue; }
    let L=Math.min(PH_SEG_MAX,ch.length-i);
    for(;L>1;L--){ const w=ch.slice(i,i+L).join(""); if(dict.has(w)) break; }
    out.push(ch.slice(i,i+L).join("")); i+=L;
  }
  return out;
}
// пиньинь по словам: из пиньиня фразы (по пробелам или по слогам), иначе - из словаря
const PY_PU={"，":",","。":".","？":"?","！":"!","、":",","；":";","：":":","…":"…"};
function pyWords(tokens,pu,p){
  const words=tokens.filter((w,k)=>!pu.has(k)), n=[...words.join("")].length;
  let per=null;
  if(p){ const parts=p.split(/\s+/).map(x=>x.replace(/^[^\p{L}]+|[^\p{L}'’]+$/gu,"")).filter(Boolean);
    if(parts.length===words.length) per=parts;
    else{ const syl=p.match(SYL_RE)||[]; if(syl.length===n){ let k=0; per=words.map(w=>{ const m=[...w].length, x=syl.slice(k,k+m); k+=m; return x.reduce((a,b)=>a+(a&&/^[aoeāáǎàōóǒòēéěè]/i.test(b)?"'":"")+b,""); }); } } }
  let wi=0;
  const out=tokens.map((w,k)=>{ if(pu.has(k)) return PY_PU[w]||w; const x=per?per[wi]:((wordInfo(w)||{}).p||""); wi++; return x; });
  if(!per) tokens.forEach((w,k)=>{ if((w==="不"||w==="一")&&k+1<tokens.length&&!pu.has(k+1)&&out[k+1]) out[k]=sandhi(w,out[k+1]); });
  return out;
}
// 不 и 一 - как произносятся: 不 перед 4-м тоном - bú; 一 перед 4-м и нейтральным - yí, перед 1-3 - yì
const TONE_MARKS=["āēīōūǖ","áéíóúǘ","ǎěǐǒǔǚ","àèìòùǜ"];
const tone1=p=>{ for(const ch of p.toLowerCase()){ const t=TONE_MARKS.findIndex(m=>m.includes(ch)); if(t>=0) return t+1; } return 0; };
export function sandhi(w,next){ const t=tone1(next); return w==="不"?(t===4?"bú":"bù"):(t===4||t===0?"yí":"yì"); }
function ownUnit(id,text,p,ru,o){
  const zh=segText(text,o.dict), pu=new Set(zh.map((w,k)=>PUNCT_RE.test(w)||w==="…"?k:-1).filter(k=>k>=0));
  const py=pyWords(zh,pu,p);
  if(py.length&&py[0]&&!pu.has(0)) py[0]=py[0][0].toUpperCase()+py[0].slice(1);
  return {...mkUnit({id,zh,py,ru,pu:[...pu]},{src:o.sid,label:o.label,type:"sentence"}),own:true};
}
// предложения и пары из наборов фраз; id - «набор~карточка» (у реплик пары - ~a, ~b)
export function phSetUnits(sets,dict){
  const sents=[], pairs=[];
  sets.forEach(s=>s.cards.forEach(c=>{
    const id=s.id+"~"+c.id, o={dict,sid:s.id,label:s.title};
    const T=phraseLines(c.t), D=String(c.d).split("|").map(x=>x.trim()).filter(Boolean), P=String(c.p||"").split("|").map(x=>x.trim());
    if(T.length===2&&D.length===2){
      const lines=T.map((t,k)=>{ const u=ownUnit(id+"~"+"ab"[k],t,P.length===2?P[k]:"",D[k],o); u.inPair=true; return u; });
      sents.push(...lines); pairs.push({id,type:"pair",lines,topic:"",lv:1,src:s.id,label:s.title,own:true,words:[...new Set(lines.flatMap(l=>l.words))]});
    } else sents.push(ownUnit(id,T.join(" "),P.join(" "),D.join(" "),o));
  }));
  return {sents,pairs};
}

// данные раздела: банк, известные слова, доступные предложения и пары; фразы из своих наборов фраз доступны всегда
export async function phLoad(o=phOpt()){
  const [bank,src]=await Promise.all([loadBank(),phSources()]);
  const off=new Set(Array.isArray(o.off)?o.off:[]), on=s=>!off.has(s.id);
  src.offN=src.sets.filter(s=>!on(s)).length;   // выключено наборов (для подсказки «включите наборы»)
  const ctx=knownCtx(src.sets.filter(on),src.prog,o.known), av=phAvail(bank,ctx), own=phSetUnits(src.phSets.filter(on),termDict(src.sets));
  const useOwn=o.src.includes("sets")&&own.sents.length>0, useBank=o.src.includes("bank")||!useOwn;
  // своя фраза совпадает с предложением банка - в занятии одна (своя)
  const ownTxt=new Set(useOwn?own.sents.map(u=>u.text):[]), bs=av.sents.filter(u=>!ownTxt.has(u.text)), bp=av.pairs.filter(p=>p.lines.every(l=>bs.includes(l)));
  return {bank,src,ctx,av,own,useBank,useOwn,sents:[...(useBank?bs:[]),...(useOwn?own.sents:[])],pairs:[...(useBank?bp:[]),...(useOwn?own.pairs:[])]};
}
/* Ежедневный тест: до PH_DAILY заданий «Предложений» сверх обычных - сначала к повторению, затем новые доступные;
   виды заданий - включённые в настройках тренажёра. Нет доступных - null (тест как раньше). */
export const PH_DAILY=5;
export async function phDaily(){
  const o=phOpt(), d=await phLoad(o); if(!d.src.sets.length) return null;
  const cards=[...d.sents,...d.pairs].filter(u=>phTypesFor(u,o.types).length).map(phCard); if(!cards.length) return null;
  const deck=await phDeck(), t=today();
  const due=cards.filter(c=>{ if(beta(deck)){ const x=fsOf(deck,c); return !!x&&fsDay(x.due)<=t; } const r=deck.srs(c); return !!r&&r.due<=t; });
  const fresh=shuffle(cards.filter(c=>!deck.srs(c)&&!deck.pr.fsrs[c.id]));
  const pick=[...phOrder(deck,due),...fresh].slice(0,PH_DAILY);
  return pick.length?{cards:pick,deck,env:{bank:d.bank,deck,pool:d.sents,pairs:d.pairs,isKnown:d.ctx.isKnown}}:null;
}

/* ---------- Прогресс «Предложений» ---------- */
// «колода» для runQuiz/runBetaQuiz: состояние FSRS и SM-2 по id предложения; первый ответ в занятии обновляет SM-2 и «выучено»
export async function phDeck(){
  const uid=user?user.uid:null, p=await store.getProgress(PH_PROG);
  const pr={known:new Set(p.known||[]),srs:p.srs||{},fsrs:p.fsrs||{},miss:p.miss||{},missAt:p.missAt||{}};
  const dirty={known:new Set(),srs:new Set(),fsrs:new Set(),miss:new Set()}, first=new Set();
  let timer=null;
  const flush=()=>{ clearTimeout(timer); timer=null; const patch={};
    if(dirty.known.size) patch.knownAdd=[...dirty.known];
    if(dirty.srs.size) patch.srs=Object.fromEntries([...dirty.srs].map(x=>[x,pr.srs[x]]));
    if(dirty.fsrs.size) patch.fsrs=Object.fromEntries([...dirty.fsrs].map(x=>[x,pr.fsrs[x]]));
    if(dirty.miss.size){ patch.miss=Object.fromEntries([...dirty.miss].map(x=>[x,pr.miss[x]||0])); patch.missAt=Object.fromEntries([...dirty.miss].filter(x=>pr.missAt[x]!=null).map(x=>[x,pr.missAt[x]])); }
    Object.values(dirty).forEach(s=>s.clear());
    if(Object.keys(patch).length) saveProgressAs(uid,PH_PROG,patch); };
  const mark=(k,id)=>{ dirty[k].add(id); clearTimeout(timer); timer=setTimeout(flush,PROGRESS_SAVE_MS); };
  return {title:"Предложения",back:"#/phrases",backLabel:"К предложениям",cards:[],progs:{},noStar:true,kind:"zh",hasZh:true,phrases:true,pr,
    isStar:()=>false,toggleStar:()=>false,isKnown:c=>pr.known.has(c.id),setKnown(){},
    srs:c=>pr.srs[c.id],setSrs(c,s){ pr.srs[c.id]=s; mark("srs",c.id); },
    fsrsState:c=>pr.fsrs[c.id]||(pr.srs[c.id]?fsFromSm2(pr.srs[c.id]):null),
    fsrsReview(c,rating){
      const prev=pr.fsrs[c.id]||(pr.srs[c.id]?fsFromSm2(pr.srs[c.id]):null);   // до ответа: FSRS или перенос из SM-2
      if(!first.has(c.id)){ first.add(c.id);   // SM-2 и «выучено» - по первому ответу в занятии
        this.setSrs(c,nextSrs(pr.srs[c.id],rating-1)); if(rating>1&&!pr.known.has(c.id)){ pr.known.add(c.id); mark("known",c.id); } }
      const f=fsrsApi(); if(!f) return; const now=new Date();
      let nx; try{ nx=f.next(prev?fsToCard(prev):FSL.createEmptyCard(now),now,rating); }catch{ nx=f.next(FSL.createEmptyCard(now),now,rating); }   // битое состояние - как новая
      pr.fsrs[c.id]=fsFromCard(nx.card); mark("fsrs",c.id);
    },
    miss(c){ pr.miss[c.id]=(pr.miss[c.id]||0)+1; pr.missAt[c.id]=today(); mark("miss",c.id); },
    unmiss(c){ if(pr.miss[c.id]){ pr.miss[c.id]--; mark("miss",c.id); } },
    missN:c=>pr.miss[c.id]||0,
    save(){}, flushAll:flush};
}
// сколько предложений ждёт повторения (по расписанию, выбранному переключателем научного режима) - для плитки на главной
export function phDue(p){ if(!p) return 0; const t=today(); const ids=new Set([...Object.keys(p.srs||{}),...Object.keys(p.fsrs||{})]);
  let n=0; ids.forEach(id=>{ if(progDue(p,id,t)) n++; }); return n; }

/* ---------- Задания ---------- */
// «карточка» предложения или пары для runQuiz: t - текст (у пары - ответ), d - перевод
export function phCard(u){
  if(u.type==="pair"){ const b=u.lines[1]; return {id:u.id,t:b.text,p:pyStr(b),d:b.ru,kind:"zh",tts:"zh-CN",voice:true,lang:"zh-CN",unit:u,sid:PH_PROG}; }
  return {id:u.id,t:u.text,p:pyStr(u),d:u.ru,kind:"zh",tts:"zh-CN",voice:true,lang:"zh-CN",unit:u,sid:PH_PROG};
}
export const canListen=()=>canSpeak&&voiceOk("zh-CN");
const minWords=u=>u.inPair?PH_MIN_WORDS_REPLY:PH_MIN_WORDS;
// какие виды заданий подходят предложению при выбранных в настройках
export function phTypesFor(u,types){
  if(u.type==="pair") return types.includes("reply")?["reply"]:[];
  const out=[]; const long=u.words.length>=minWords(u);
  if(types.includes("build")&&long) out.push("build");
  if(types.includes("tr")) out.push("tr");
  if(types.includes("listen")&&long&&canListen()) out.push("listen");
  return out;
}
// порядок занятия: научный режим - приоритет FSRS; иначе - сначала к повторению и новые, затем остальные
export function phOrder(deck,cards){
  if(beta(deck)) return fsOrder(deck,cards,true);
  const t=today(), due=[], fresh=[], rest=[];
  cards.forEach(c=>{ const s=deck.srs(c); (!s?fresh:s.due<=t?due:rest).push(c); });
  return [...shuffle(due),...shuffle(fresh),...rest.sort((a,b)=>deck.srs(a).due-deck.srs(b).due)];
}

// лишние плашки: похожие слова (他/她, 吗/呢, 也/不, 这/那 …), которых нет в предложении
const SWAP={他:"她",她:"他",吗:"呢",呢:"吗",也:"不",不:"也",这:"那",那:"这",我:"你",你:"我",是:"叫",叫:"是",很:"也",都:"也",的:"了",们:"的",
  他们:"她们",她们:"他们",我们:"你们",你们:"我们",什么:"谁",谁:"什么",哪:"那",您:"你"};
function extraTiles(u,bank,isKnown=()=>true){
  const have=new Set(u.words), out=[];
  for(const w of shuffle(u.words)){ const x=SWAP[w]; if(x&&!have.has(x)&&!out.includes(x)&&isKnown(x)) out.push(x); if(out.length>=PH_EXTRA_MAX) break; }
  if(!out.length&&bank){ const near=u.near.map(id=>bank.units.get(id)).filter(Boolean).flatMap(n=>n.words).filter(w=>!have.has(w)&&(bank.lex[w]||bank.names.has(w))&&isKnown(w));
    if(near.length) out.push(near[Math.floor(Math.random()*near.length)]); }
  return out.slice(0,Math.random()<0.5?1:PH_EXTRA_MAX);
}
const sameSeq=(a,b)=>a.length===b.length&&a.every((w,k)=>w===b[k]);
// принятые ответы сборки: порядок слов, допустимые варианты, другие предложения банка с тем же переводом
function accepted(u,bank){ const out=[u.words,...u.alt]; if(bank&&u.src==="bank") (bank.byRu.get(u.ru)||[]).forEach(x=>{ if(x!==u) out.push(x.words,...x.alt); }); return out; }
export const checkBuild=(u,given,bank)=>Array.isArray(given)&&given.length>0&&accepted(u,bank).some(s=>sameSeq(s,given));

/* Вывод предложения: пиньинь над словом, подчёркивание по члену предложения под иероглифами (школьные линии),
   нажатие на слово - его роль и значение. roles=false - без подчёркиваний. */
const LINE_ROLES=["s","p","o","a","d"];
export function sentHtml(u,o={}){
  const r=o.roles&&u.roles, mode=settings.hwMode;
  if(settings.hand) loadHandFont();
  const words=u.zh.map((w,k)=>isPu(u,k)?`<span class="phpu">${esc(w)}</span>`
    :`<span class="phw${r&&r[k]?" r-"+r[k]:""}" data-k="${k}" role="button" tabindex="0"><span class="phpy">${toneHtml(u.py[k]||"")}</span><span class="phz${mode==="hand"?" hw":""}" lang="zh-CN">${esc(w)}</span></span>`).join("");
  const present=r?LINE_ROLES.filter(x=>r.includes(x)):[], yn=!!r&&r.includes("y");
  return `<div class="phs" data-u="${esc(u.id)}">${words}</div>${mode==="both"||mode==="swap"?`<div class="phhw hw" lang="zh-CN">${esc(u.text)}</div>`:""}
    ${present.length||yn?`<div class="phleg">${present.map(x=>`<span><i class="phln r-${x}"></i>${esc(roleName(x).split(" · ")[0])}</span>`).join("")}${yn?`<span class="phleg-y">без линии - ответ «да/нет»</span>`:""}</div>`:""}
    <div class="phtip small" hidden></div>`;
}
export const roleName=r=>(BANK&&BANK.roles[r])||(r==="y"?"ответное слово":r);
// роль слова для подсказки; ответное слово (是，… 不是，…) - «ответное слово: да» или «…: нет»
const roleTip=(u,r)=>r!=="y"?roleName(r):`${roleName(r)}: ${u.zh.some((w,j)=>u.roles[j]==="y"&&/[不没]/.test(w))?"нет":"да"}`;
// разбор по словам: слово - пиньинь - значение
export function wordsHtml(u){
  const seen=new Set(), rows=[];
  u.zh.forEach((w,k)=>{ if(isPu(u,k)||seen.has(w)) return; seen.add(w); const i=wordInfo(w);
    rows.push(`<tr><td class="phwz">${hz(w,"zh")}</td><td class="phwp">${toneHtml(ctxPy(u,k))}</td><td class="phwd">${esc(i?i.d:"")}</td></tr>`); });
  return `<table class="phwt small">${rows.join("")}</table>`;
}
// нажатие на слово в разобранном предложении: роль и значение
export function wireSent(root,u,roles){
  root.querySelectorAll(".phs .phw").forEach(el=>{ const show=()=>{ const k=+el.dataset.k, w=u.zh[k], i=wordInfo(w), r=roles&&u.roles&&u.roles[k];
      const tip=el.closest(".phblk").querySelector(".phtip");
      root.querySelectorAll(".phw.on").forEach(x=>x.classList.remove("on")); el.classList.add("on");
      tip.hidden=false; tip.innerHTML=`<b>${esc(w)}</b> ${toneHtml(ctxPy(u,k))}${i?` - ${esc(i.d)}`:""}${r?` · <span class="phrole">${esc(roleTip(u,r))}</span>`:""}`; };
    el.onclick=show; el.onkeydown=e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); show(); } }; });
}
const wordPy=w=>{ const i=wordInfo(w); return i?i.p:""; };
// пиньинь слова в предложении (不/一 - как произносятся); заглавная начала предложения - только у имён
function ctxPy(u,k){ const w=u.zh[k], d=wordPy(w), p=u.py[k]||""; if(!p) return d;
  return d&&d[0]===d[0].toLowerCase()&&p[0]!==p[0].toLowerCase()?p[0].toLowerCase()+p.slice(1):p; }

// env: {bank, pool: доступные предложения (для неправильных вариантов), opt}
export function makePhQ(type,c,env){
  const u=c.unit, o=env.opt||phOpt(), bank=env.bank;
  const name=PH_TYPE_NAME[T2Q[type]];
  const base={type:T2Q[type],typeName:name,card:c,deck:env.deck,
    sumHtml:`<b>${hz(u.type==="pair"?u.lines[0].text:u.text,"zh")}</b><br><span class="muted small">${esc(u.type==="pair"?u.lines[0].ru:u.ru)}</span><br><span class="muted small">${name}${u.label?" · "+esc(u.label):""}</span>`};
  const roles=o.roles!==false;
  const fbWrap=(ok,given,inner)=>`<div class="fb ${ok?"right":"wrong"}"><b>${ok?"Верно!":given&&given.length?"Неверно":"Правильный ответ"}</b>${inner}</div>`;
  const sentBlock=(x,big)=>`<div class="phblk${big?" big":""}">${sentHtml(x,{roles})}<div class="phru">${esc(x.ru)}${spkBtn({t:x.text,lang:"zh-CN",kind:"zh",tts:"zh-CN"},"inline")}</div></div>`;
  const label=u.label?`<div class="muted small">${esc(u.label)}</div>`:"";
  if(type==="build"||type==="listen"){
    const tiles=shuffleTiles([...u.words.map((w,k)=>({w,py:ctxPy(u,wordIdx(u,k))})),...extraTiles(u,bank,env.isKnown).map(w=>({w,py:wordPy(w),extra:true}))],u.words);
    const endPu=u.pu.has(u.zh.length-1)?u.zh[u.zh.length-1]:"";
    let built=[];
    const listen=type==="listen";
    const q={...base,kind:"tiles",noHw:true,ownAsk:listen,say:listen?"listen":"after",ans:u.words.join(""),
      head:listen?"Прослушайте":"Переведите на китайский",prompt:"Соберите предложение из плашек и нажмите «Проверить»",
      askHtml:listen?`<button class="bigplay spk" data-say="${esc(u.text)}" data-lang="zh-CN" aria-label="Прослушать">${PLAY}</button>
        <div class="row phlisten"><button type="button" class="btn small" data-say="${esc(u.text)}" data-lang="zh-CN">Повторить</button><button type="button" class="btn small" data-say="${esc(u.text)}" data-lang="zh-CN" data-rate="${PH_SLOW}">Медленно</button></div>${label}`
        :`<div class="phrutask">${esc(u.ru)}</div>${label}`,
      ansHtml:`${hz(u.text,"zh")} <span class="small">${toneHtml(pyStr(u))}</span>`,
      givenHtml:g=>g&&g.length?esc(g.join("")):"-",
      check:g=>checkBuild(u,g,bank),
      bodyHtml:cfg=>`<form id="af" autocomplete="off"><div class="phb" id="phb"></div>
        <div class="phpool" id="php">${tiles.map((t,k)=>`<button type="button" class="ptile${bank&&bank.names.has(t.w)?" name":""}" data-ti="${k}"><b lang="zh-CN">${esc(t.w)}</b>${o.py!==false&&t.py?`<small>${toneHtml(t.py)}</small>`:""}</button>`).join("")}</div>
        <div class="row phctl"><button type="button" class="btn small" id="nbs" aria-label="Стереть последнюю">⌫ Стереть</button><button type="button" class="btn small" id="nbc">Очистить</button></div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" id="chk">${cfg.exam?"Далее":"Проверить"}</button>${cfg.exam?"":`<button class="btn ghost" type="button" id="idk">Не знаю</button>`}</div></form>`,
      wire(api){
        const draw=()=>{ const b=document.getElementById("phb"); if(!b) return;
          b.innerHTML=built.length?built.map(k=>`<button type="button" class="ptile in" data-bi="${k}"><b lang="zh-CN">${esc(tiles[k].w)}</b>${o.py!==false&&tiles[k].py?`<small>${toneHtml(tiles[k].py)}</small>`:""}</button>`).join("")+(endPu?`<span class="phend">${esc(endPu)}</span>`:"")
            :`<span class="muted small phph">Нажимайте на плашки по порядку</span>`;
          document.querySelectorAll("#php [data-ti]").forEach(x=>x.classList.toggle("used",built.includes(+x.dataset.ti)));
          b.querySelectorAll("[data-bi]").forEach(x=>x.onclick=()=>{ if(api.isAnswered()) return; built=built.filter(k=>k!==+x.dataset.bi); draw(); }); };
        q.press=k=>{ if(api.isAnswered()) return; if(k==="back") built.pop(); else if(k==="clear") built=[]; else if(!built.includes(k)) built.push(k); draw(); };
        let longT=null, longDone=false;
        document.querySelectorAll("#php [data-ti]").forEach(x=>{ const k=+x.dataset.ti;
          x.onclick=()=>{ if(longDone){ longDone=false; return; } q.press(k); };
          // долгое нажатие на имя или страну - подсказка
          if(x.classList.contains("name")){ const t=tiles[k], i=wordInfo(t.w);
            const start=()=>{ longDone=false; clearTimeout(longT); longT=setTimeout(()=>{ longDone=true; toast(`${t.w} ${i?i.p:""} - ${i?i.d+" · ":""}имя собственное`); },500); };
            const stop=()=>clearTimeout(longT);
            x.addEventListener("pointerdown",start); x.addEventListener("pointerup",stop); x.addEventListener("pointerleave",stop); x.addEventListener("pointercancel",stop);
            x.addEventListener("contextmenu",e=>e.preventDefault()); } });
        document.getElementById("nbs").onclick=()=>q.press("back"); document.getElementById("nbc").onclick=()=>q.press("clear");
        document.getElementById("af").onsubmit=e=>{ e.preventDefault(); if(api.isAnswered()) return api.next(); if(built.length) api.submit(built.map(k=>tiles[k].w)); else toast("Сначала соберите предложение"); };
        const idk=document.getElementById("idk"); if(idk) idk.onclick=()=>{ if(!api.isAnswered()) api.submit([]); };
        draw(); },
      key(e){ if(e.key==="Backspace"){ e.preventDefault(); q.press("back"); return true; } if(e.key==="Escape"){ e.preventDefault(); q.press("clear"); return true; }
        if(/^[1-9]$/.test(e.key)&&+e.key<=tiles.length){ e.preventDefault(); q.press(+e.key-1); return true; }
        if(e.key==="Enter"){ e.preventDefault(); const f=document.getElementById("af"); f.requestSubmit?f.requestSubmit():document.getElementById("chk").click(); return true; } return false; },
      lock(ok){ document.getElementById("phb").classList.add(ok?"right":"wrong"); document.querySelectorAll("#af button").forEach(b=>{ if(b.type!=="submit") b.disabled=true; });
        document.getElementById("chk").style.display="none"; const idk=document.getElementById("idk"); if(idk) idk.style.display="none"; },
      fbHtml:(ok,g)=>fbWrap(ok,g,`${!ok&&g&&g.length?`<div class="small" style="margin-top:4px">ваш ответ: <span class="ans" lang="zh-CN">${esc(g.join(""))}</span>, правильно:</div>`:""}${sentBlock(u,true)}${label}${wordsHtml(u)}`),
      afterFb(){ wireSent(document.getElementById("fb"),u,roles); }};
    return q;
  }
  if(type==="tr"){
    const opts=[u.ru,...trWrong(u,env)];
    return {...base,kind:"choice",say:"ask",head:"Переведите",prompt:"Выберите перевод",
      askHtml:`<div class="phask">${hz(u.text,"zh")}</div>${o.pyAsk!==false?`<div class="pron">${toneHtml(pyStr(u))}</div>`:""}${label}`,
      options:shuffle(opts),ans:u.ru,optHtml:v=>esc(v),ansHtml:esc(u.ru),
      fbHtml:(ok,g)=>fbWrap(ok,g,`${sentBlock(u,true)}${wordsHtml(u)}`),afterFb(){ wireSent(document.getElementById("fb"),u,roles); }};
  }
  // ответ на реплику: реплика показывается и звучит, перевод - по «Подсказке»
  const [a,b]=u.lines, py=o.pyAsk!==false;
  const opts=[b.text,...replyWrong(u,env)];
  return {...base,kind:"choice",head:"Реплика",prompt:"Выберите ответ",sayText:canListen()?a.text:"",
    askHtml:`${spkBtn({t:a.text,lang:"zh-CN",kind:"zh",tts:"zh-CN"})}<div class="phask">${hz(a.text,"zh")}</div>${py?`<div class="pron">${toneHtml(pyStr(a))}</div>`:""}
      <div class="phhintw"><button type="button" class="btn small ghost" id="phhb">Подсказка</button><div class="small muted" id="phht" hidden>${esc(a.ru)}</div></div>${label}`,
    wireAsk(){ const h=document.getElementById("phhb"); if(h) h.onclick=e=>{ e.stopPropagation(); h.remove(); document.getElementById("phht").hidden=false; }; },
    options:shuffle(opts),ans:b.text,ansHtml:`${hz(b.text,"zh")} <span class="small">${toneHtml(pyStr(b))}</span>`,
    optHtml:v=>{ const x=(bank&&bank.byText.get(v))||null; return py?hzPy(`<span lang="zh-CN">${hz(v,"zh")}</span>`,x?toneHtml(pyStr(x)):""):`<span lang="zh-CN">${hz(v,"zh")}</span>`; },
    fbHtml:(ok,g)=>fbWrap(ok,g,`<div class="phblk small-blk">${sentHtml(a,{roles:false})}<div class="phru">${esc(a.ru)}</div></div>${sentBlock(b,true)}${wordsHtml(b)}`),
    afterFb(){ wireSent(document.getElementById("fb"),b,roles); wireSent(document.getElementById("fb"),a,false); }};
}
const PLAY=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a4.5 4.5 0 010 7M18.5 6a8 8 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
// индекс k-го слова (без знаков) в u.zh
function wordIdx(u,k){ let n=-1; for(let i=0;i<u.zh.length;i++){ if(!u.pu.has(i)&&++n===k) return i; } return k; }
// перемешать плашки так, чтобы правильный порядок не шёл подряд с начала
function shuffleTiles(tiles,words){
  for(let n=0;n<8;n++){ const s=shuffle(tiles); if(words.length<2||!sameSeq(s.slice(0,words.length).map(t=>t.w),words)) return s; }
  return shuffle(tiles);
}
const shared=(a,b)=>{ const s=new Set(a.words); return b.words.filter(w=>s.has(w)).length; };
// неправильные переводы: близкие предложения (near), затем с наибольшим числом общих слов; переводы не повторяются
function trWrong(u,env){
  const bank=env.bank, used=new Set([u.ru]), out=[];
  const add=x=>{ if(x&&out.length<3&&!used.has(x.ru)&&x.ru){ used.add(x.ru); out.push(x.ru); } };
  if(bank) u.near.forEach(id=>add(bank.units.get(id)));
  const pool=(env.pool&&env.pool.length>=8?env.pool:bank?bank.sents:env.pool||[]).filter(x=>x!==u&&x.type!=="pair");
  const rnd=new Map(pool.map(x=>[x,Math.random()]));
  pool.slice().sort((a,b)=>shared(u,b)-shared(u,a)||rnd.get(a)-rnd.get(b)).forEach(add);
  if(out.length<3&&bank) shuffle(bank.sents).forEach(add);
  return out;
}
// неправильные ответы на реплику: ответы из пар других тем (заведомо не подходят), похожие по словам - вперёд
function replyWrong(u,env){
  const bank=env.bank, [a,b]=u.lines, used=new Set([b.text]), usedRu=new Set([b.ru]), out=[];
  const okAns=new Set(((bank&&bank.ansByAsk.get(a.text))||[]));   // другие верные ответы на такую же реплику
  const add=x=>{ if(out.length<3&&!used.has(x.text)&&!usedRu.has(x.ru)&&!okAns.has(x.text)){ used.add(x.text); usedRu.add(x.ru); out.push(x.text); } };
  const pairs=(env.pairs&&env.pairs.length>=6?env.pairs:bank?bank.pairs:[]).filter(p=>p!==u);
  const rnd=new Map(pairs.map(p=>[p,Math.random()]));
  const other=pairs.filter(p=>p.topic!==u.topic).sort((x,y)=>shared(b,y.lines[1])-shared(b,x.lines[1])||rnd.get(x)-rnd.get(y));
  other.forEach(p=>add(p.lines[1]));
  if(out.length<3) pairs.forEach(p=>add(p.lines[1]));
  return out;
}
