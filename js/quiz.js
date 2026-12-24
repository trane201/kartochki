import { beta, fsOrder, leechBtn, runBetaQuiz, wireLeech } from "./beta.js";
import { kindCards } from "./deck.js";
import { HANZI, compsOf, decompHtml, fitNx, fitOpts, hwBtn, hz, hzPy, isZhCard, pronHtml, termCls, undoNx, zhHan } from "./hanzi.js";
import { inLang, labels } from "./kinds.js";
import { findMix, mixHtml, mixLine } from "./mix.js";
import { NUM_KEYS_D, NUM_PY, buildHtml, joinPy, makeNumQ } from "./numbers.js";
import { answerMatches, enMatch, isPinyin, normAns, pHtml, pinyinKey, toneHtml, toneOptions, toneable } from "./pinyin.js";
import { flushSaves } from "./saver.js";
import { settings, nOpts } from "./settings.js";
import { sfx } from "./sfx.js";
import { cleanup, setCleanup, alive } from "./state.js";
import { reportErr, setErrCtx } from "./errors.js";
import { recordAnswer } from "./stats.js";
import { SPK_SVG, autoSay, canHear, canSpeak, langFor, speak, spkBtn } from "./tts.js";
import { SB, backLabel, bindSeg, fitTop, gearBtn, groupSettings, modeHead, nSeg, noTypes, openGear, resultIn, soundSeg, starHtml, topLink, wireStar } from "./ui.js";
import { $, $$, LS, anim, app, calm, esc, icon, sheetOpen, shuffle, toast } from "./util.js";

/* ---------- Типы вопросов ---------- */
export const QT={
  td:{name:"Тест: иероглиф → перевод",need:()=>true,kind:"choice"},
  dt:{name:"Тест: перевод → иероглиф",need:()=>true,kind:"choice"},
  tp:{name:"Тест: иероглиф → пиньинь",need:c=>hasP(c),kind:"choice"},
  pt:{name:"Тест: пиньинь → иероглиф",need:c=>hasP(c),kind:"choice"},
  lt:{name:"Аудирование: что прозвучало",need:c=>canHear(c),kind:"choice"},
  ld:{name:"Аудирование: перевод на слух",need:c=>canHear(c),kind:"choice"},
  tone:{name:"Тоны: выбор тонов",need:c=>isZhCard(c)&&toneable(c),kind:"choice"},
  wtp:{name:"Ввод: пиньинь",need:c=>hasP(c)},
  wdt:{name:"Ввод: иероглиф",need:c=>!isZhCard(c)||!!settings.hzInput},   // китайский - только если включён ввод иероглифов
  wtd:{name:"Ввод: перевод",need:()=>true},
  // раздел «Числа» (карточки чисел генерируются, см. NUM_CARDS)
  nb:{num:true,name:"Числа: сборка из иероглифов",need:c=>c.num!=null,kind:"build"},
  nrh:{num:true,name:"Числа: иероглифы → цифры",need:c=>c.num!=null},
  nrp:{num:true,name:"Числа: пиньинь → цифры",need:c=>c.num!=null},
  nra:{num:true,name:"Числа: на слух → цифры",need:c=>c.num!=null&&canSpeak},
  ncz:{num:true,name:"Числа: число → по-китайски",need:c=>c.num!=null,kind:"choice"},
  nzc:{num:true,name:"Числа: по-китайски → число",need:c=>c.num!=null,kind:"choice"},
  // «вспомни сам» (бета): пользователь вспоминает и оценивает себя сам
  rct:{name:"Вспомни: иероглиф → перевод и пиньинь",need:()=>true,kind:"recall"},
  rcd:{name:"Вспомни: перевод → иероглиф",need:()=>true,kind:"recall"},
  rcl:{name:"Вспомни: на слух",need:c=>canHear(c),kind:"recall"}
};
/* Что доступно карточке по типу набора: транскрипция - не у «не языка»; на слух - если у языка набора есть голос
   (у старых наборов «без озвучки» аудирование было и осталось). */
export const hasP=c=>!!c.p&&c.kind!=="none";
// название вида вопроса по типу набора: у китайского - как в QT, у остальных - «Тест: слово → перевод» и т.п.
const QN={td:"Тест: {t} → {d}",dt:"Тест: {d} → {t}",tp:"Тест: {t} → {p}",pt:"Тест: {p} → {t}",wtp:"Ввод: {p}",wdt:"Ввод: {t}",wtd:"Ввод: {d}",
  ld:"Аудирование: {d} на слух",rct:"Вспомни: {t} → {d}",rcd:"Вспомни: {d} → {t}"};
export function qName(t,kind){
  if(!QN[t]||!kind||kind==="zh") return QT[t].name;
  const L=labels(kind); return (QN[t]+(t==="rct"&&L.p?" и {p}":"")).replace(/\{(\w)\}/g,(_,k)=>L[k]);
}
export const RECALL_TYPES=["rct","rcd","rcl"];
export const RECALL_GRADES=["Не вспомнил","Трудно","Вспомнил","Легко"];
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
export function pickWrong(pool,c,field,deck,k){
  if(!deck.similar) return shuffle(pool).slice(0,k);
  const want=new Set(pool), byVal=new Map(); kindCards(deck,c).forEach(x=>{ const v=x[field]; if(want.has(v)&&!byVal.has(v)) byVal.set(v,x); });
  return [...byVal.entries()].map(([v,x])=>[v,simScore(c,x)+Math.random()*0.9]).sort((a,b)=>b[1]-a[1]).slice(0,k).map(a=>a[0]);
}
export const Q_FIELD={td:"d",dt:"t",tp:"p",lt:"t",ld:"d",pt:"p"};
export const enoughOpts=(deck,t)=>!Q_FIELD[t]||new Set(deck.cards.map(c=>c[Q_FIELD[t]]).filter(Boolean)).size>=2;
// неправильные варианты «пиньинь → иероглиф»: без омофонов (тот же пиньинь - иначе правильных ответов два)
export const ptPool=(c,deck)=>{ const k=pinKey(c); return [...new Set(kindCards(deck,c).filter(x=>x.t!==c.t&&pinKey(x)!==k).map(x=>x.t))]; };
// c - карточка (тип набора): пиньинь раскрашивается только у китайского, крупно - короткие иероглифы
export const fieldHtml=(f,v,c)=>f==="p"?pHtml(c||{},v):f==="t"?`<span class="${[...v].length<=3&&isZhCard(c)?"big-opt":""}">${hz(v,c&&c.kind)}</span>`:esc(v);
/* Вопрос по карточке c. Вид вопроса (ключ QT) → своя функция; x - общее для всех видов: подписи полей, настройки, «экзамен» */
export function makeQ(type,c,deck,o={}){
  if(QT[type]&&QT[type].num) return makeNumQ(type,c);
  const ex=!!o.exam, x={ex,showPron:ex?false:settings.showPron,sayAsk:ex?true:settings.sayAsk,L:labels(c.kind),zh:isZhCard(c)};
  if(type==="tone") return toneQ(type,c,x);
  if(type==="pt") return pinyinToTermQ(type,c,deck,x);
  if(QT[type]&&QT[type].kind==="recall") return recallQ(type,c,x);
  return CHOICE_FIELD[type]?choiceQ(type,c,deck,x):writeQ(type,c,x);
}
const CHOICE_FIELD={td:"d",dt:"t",tp:"p",lt:"t",ld:"d"};   // что в вариантах ответа
const termHtml=(c,withP)=>`<div${termCls(c.t)}>${hz(c.t,c.kind)}</div>${withP?pronHtml(c):""}`;
function toneQ(type,c,{ex}){
  const to=toneOptions(c.p);
  return {type,kind:"choice",card:c,head:"Иероглиф",prompt:"Выберите правильные тоны",askHtml:termHtml(c)+`<div class="muted small" style="margin-top:8px">${esc(c.d)}</div>`,
    ans:to.correct,options:to.options,optHtml:v=>`<span style="font-size:22px">${toneHtml(v)}</span>`,say:ex?"none":settings.toneSound?"ask":"after",ansHtml:toneHtml(to.correct)};
}
// пиньинь → иероглиф: под вариантами пиньинь не показываем и до ответа не озвучиваем
function pinyinToTermQ(type,c,deck,{ex,L,zh}){
  return {type,kind:"choice",card:c,head:L.P,prompt:"Выберите "+L.t,askHtml:`<div class="pybig">${pHtml(c)}</div>`,
    ans:c.t,options:shuffle([c.t,...pickWrong(ptPool(c,deck),c,"t",deck,nOpts()-1)]),optHtml:v=>zh?hzPy(fieldHtml("t",v,c),"",false):fieldHtml("t",v,c),say:ex?"none":"after",ansHtml:fieldHtml("t",c.t,c)};
}
// «вспомни сам»: показан иероглиф, перевод или звук; ответ - после «Показать»
function recallQ(type,c,{L,zh}){
  const listen=type==="rcl", withP=L.p&&(zh||hasP(c))?" и "+L.pa:"";
  return {type,kind:"recall",card:c,head:listen?"Прослушайте и вспомните":type==="rcd"?L.D:L.T,
    prompt:`Вспомните ${type==="rcd"?L.t:L.d}${withP}, затем нажмите «Показать»`,
    askHtml:listen?"":type==="rcd"?esc(c.d):termHtml(c),say:listen?"listen":"none",ans:"",ansHtml:`${hz(c.t,c.kind)} ${pHtml(c)} - ${esc(c.d)}`};
}
function choiceQ(type,c,deck,{ex,showPron,sayAsk,L,zh}){
  const field=CHOICE_FIELD[type], listen=type==="lt"||type==="ld";
  const same=kindCards(deck,c);   // варианты - только из наборов того же типа и языка
  const ans=c[field], pool=[...new Set(same.map(x=>x[field]).filter(Boolean))].filter(x=>x!==ans);
  // иероглиф в варианте - в одну строку (hzPy), пиньинь под ним - только в «перевод → иероглиф» с «показывать пиньинь»
  const optHtml=v=>{ if(field!=="t"||!zh) return fieldHtml(field,v,c);
    if(type==="dt"&&showPron){ const pc=same.find(x=>x.t===v&&x.p); return hzPy(fieldHtml("t",v,c),pc?pHtml(pc):""); }
    return hzPy(fieldHtml("t",v,c),"",false); };
  return {type,kind:"choice",card:c,head:listen?"Прослушайте":type==="dt"?L.D:L.T,
    prompt:listen?(type==="lt"?"Что прозвучало?":"Что означает услышанное слово?"):"Выберите "+{td:L.d,dt:L.t,tp:L.pa}[type],
    askHtml:listen?"":type==="dt"?esc(c.d):termHtml(c,type==="td"&&showPron),ans,options:shuffle([ans,...pickWrong(pool,c,field,deck,nOpts()-1)]),optHtml,
    say:choiceSay(type,ex,sayAsk),ansHtml:fieldHtml(field,ans,c)};
}
// когда озвучить: вопрос на слух - "listen", сразу с вопросом - "ask", после ответа - "after", никогда - "none" (экзамен: звук подсказал бы ответ)
function choiceSay(type,ex,sayAsk){
  if(type==="lt"||type==="ld") return "listen";
  if(ex&&type!=="td") return "none";
  return type!=="dt"&&sayAsk?"ask":"after";
}
function writeQ(type,c,{ex,showPron,sayAsk,L,zh}){
  const dir={wtp:"tp",wdt:"dt",wtd:"td"}[type], ans=dir==="tp"?c.p:dir==="dt"?c.t:c.d;
  return {type,kind:"write",card:c,dir,head:dir==="dt"?L.D:L.T,prompt:"Напишите "+{tp:L.pa,dt:L.t,td:L.d}[dir],
    askHtml:dir==="dt"?esc(c.d):termHtml(c,dir==="td"&&showPron),ans,ansHtml:dir==="tp"?pHtml(c,ans):esc(ans),
    field:{tp:"p",dt:"t",td:"d"}[dir], inLabel:{tp:L.p,dt:L.t,td:L.d}[dir].toUpperCase(),
    placeholder:{tp:zh&&isPinyin(ans||"")?"ni3 hao3 или nǐ hǎo":L.p,dt:zh?"иероглифами":inLang(c.kind)||L.t,td:c.kind==="none"?L.d:"на русском"}[dir],
    say:dir==="td"?(sayAsk?"ask":"after"):(ex?"none":"after")};
}
export function checkWrite(q,given,tonesReq){
  if(!String(given).trim()) return {ok:false,note:""};
  if(q.numeric){ const g=String(given).replace(/\s+/g,""); return {ok:/^\d{1,3}$/.test(g)&&+g===+q.ans,note:/^\d+$/.test(g)?"":"Введите число цифрами."}; }
  const k=q.card&&q.card.kind;
  if(q.dir==="tp"&&(!isZhCard(q.card)||!isPinyin(q.ans))){   // транскрипция вроде [ˈæpəl] - сравниваем как текст, без скобок и знаков ударения
    const clean=v=>String(v).replace(/[[\]/ˈˌ]/g," ");
    const m=answerMatches(clean(given),clean(q.ans)); return {ok:!!m,note:m==="typo"?"Засчитано с опечаткой.":""}; }
  if(q.dir==="tp"){ const a0=pinyinKey(given,false), b0=pinyinKey(q.ans,false);
    const ok=tonesReq?pinyinKey(given,true)===pinyinKey(q.ans,true):a0===b0;
    return {ok, note:!ok&&a0&&a0===b0?"Слоги верные, но тоны другие.":""}; }
  if(q.dir==="dt"&&k==="en"){ const m=enMatch(given,q.ans); return {ok:!!m,note:m==="typo"?`Почти верно - правильно пишется: <b>${esc(q.ans)}</b>`:""}; }
  const m=answerMatches(given,q.ans); return {ok:!!m,note:m==="typo"?"Засчитано с опечаткой.":""};
}
export const qSummary=q=>`<b>${hz(q.card.t,q.card.kind)}</b>${q.card.p&&!["tp","wtp","tone"].includes(q.type)?` <span class="muted small">${pHtml(q.card)}</span>`:""}<br><span class="muted small">${esc(q.card.d)}</span><br><span class="muted small">${qName(q.type,q.card.kind)}</span>`;

/* ---------- Общий механизм вопросов: тест, ввод, аудирование, тоны, экзамен, бесконечный ---------- */
const callOr=(v,...a)=>typeof v==="function"?v(...a):v;   // настройка тренажёра - значение или функция (меняется шестерёнкой)
// шапка занятия: ссылка назад, звёздочка, счётчик (data-short - короткий вид для узкого экрана), ⚙, «Стоп»
function quizTopHtml(deck,cfg,q,i,right){
  const short=cfg.counterShort?cfg.counterShort(i,q):cfg.counter||cfg.total?"":`${i+1} · ✓${right}`;
  const count=cfg.counter?cfg.counter(i,q):cfg.total?`${i+1} / ${cfg.total}`:`№ ${i+1} · верно ${right}`;
  return `<div class="study-top">${topLink(deck)}<span class="row" style="gap:4px">${cfg.exam||deck.noStar||q.deck?"":starHtml(deck,q.card)}<span class="muted small" id="qcnt"${short?` data-short="${esc(short)}"`:""}>${count}</span>${cfg.settings?gearBtn():""}${cfg.endless?`<button class="btn small" id="stop">Стоп</button>`:""}</span></div>`;
}
function progressHtml(cfg,i){
  const share=cfg.progress?cfg.progress(i):cfg.total?i/cfg.total:null;
  return share==null?"":`<div class="progress"><i class="b" style="width:${share*100}%"></i></div>`;
}
// сам вопрос: слово, перевод, пиньинь или большая кнопка «прослушать»
function askHtml(q,hoverless){
  const hw=zhHan(q.card)&&!q.noHw, play=q.say==="listen"&&!q.ownAsk;
  return `<div class="panel question${hw?" has-hwb":""}" id="qp" data-qt="${q.type}" data-c="${esc(q.card.id)}">${q.say==="ask"?spkBtn({...q.card,lang:sayLang(q.card)}):""}<div class="muted small" style="margin-bottom:8px">${q.head}</div>
        ${play?`<button class="bigplay spk" data-say="${esc(q.card.t)}" data-lang="${esc(sayLang(q.card))}" aria-label="Прослушать">${PLAY_SVG}</button><div class="muted small">нажмите, чтобы прослушать ещё раз${hoverless?"":" (пробел)"}</div>`:q.askHtml}${hw?hwBtn():""}</div>`;
}
// место для ответа - по виду вопроса
const ANSWER_HTML={
  recall:()=>`<div class="row" style="margin-top:14px"><button class="btn primary" id="rshow" style="width:100%">Показать</button></div>`,
  tiles:(q,cfg)=>q.bodyHtml(cfg),
  build:(q,cfg)=>buildHtml(q,cfg),
  choice:q=>`<div class="opts${q.options.length>4&&q.options.every(o=>[...String(o)].length<=14)?" two":""}">${q.options.map((o,k)=>`<div class="optwrap"><button class="opt" data-k="${k}"><span class="k">${k+1}</span><span class="ot">${q.optHtml(o)}</span></button></div>`).join("")}</div>`,
  write:(q,cfg)=>`<form id="af" autocomplete="off">${q.inLabel?`<div class="inlab in-${q.field}" id="inlab">${esc(q.inLabel)}</div>`:""}<input type="text" class="answer-in${q.field?" in-"+q.field:""}" id="ans" placeholder="${esc(q.placeholder)}" autocomplete="off" ${q.field==="d"?'autocapitalize="sentences"':'autocapitalize="off" autocorrect="off" spellcheck="false"'} enterkeyhint="done"${q.numeric?' inputmode="numeric" maxlength="3"':""}>
          <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" id="chk"${cfg.exam?" data-nxt":""}>${cfg.exam?"Далее"+ARROW:"Ответить"}</button>${cfg.exam?"":`<button class="btn ghost" type="button" id="idk">Не знаю</button>`}</div></form>`
};
/* Тонкие иконки со скруглёнными концами, одни и те же на «Далее» и на вариантах ответа */
const ARROW=icon("M5 12h14M13 6l6 6-6 6"), TICK=icon("M5 13l4.5 4.5L19 7","верно"), CROSS=icon("M6 6l12 12M18 6L6 18","неверно");
const NEXT_BTN=`<button class="btn primary" id="nx">Далее${ARROW}</button>`;
/* Кнопки после ответа (#nxw) закреплены у нижнего края экрана (app.css). Их высота - в --nxh: на столько выше кончается страница
   (последние строки разбора не остаются под кнопкой) и стоят плашки (#toast, #upd, #errbar). */
const TAP_NEAR_PX=24, TAP_GUARD_MS=350;   // столько после ответа «Далее» и стрелка не срабатывают: защита от случайного двойного нажатия
const pinNext=()=>{ const w=$("#nxw"); if(w) document.documentElement.style.setProperty("--nxh",w.offsetHeight+"px"); };
// измерения (высота «Далее», место под стрелку) - после того, как ответ уже нарисован: отклик на нажатие от них не ждёт
const afterPaint=fn=>requestAnimationFrame(()=>setTimeout(fn,0));
export let quizKey=null;
export function runQuiz(deck,cfg){
  const live=alive();
  let i=0, q=null, answered=false, selK=null, right=0, done=false, guardT=0, tap=null, dbl=null;
  // второе из двух быстрых нажатий («Далее», стрелка, оценка) приходится на то же место уже нового вопроса: ответом его не считаем (если ответ уже введён - нажали намеренно)
  const onTap=e=>{ if(!(e.detail>0)){ tap=null; return; } const t=performance.now();
    if(dbl&&t-dbl.t<TAP_GUARD_MS&&Math.hypot(e.clientX-dbl.x,e.clientY-dbl.y)<TAP_NEAR_PX&&app.contains(e.target)&&!($("#ans")||{}).value){ e.preventDefault(); e.stopPropagation(); return; }
    tap={x:e.clientX,y:e.clientY,t}; };
  const wrong=[], log=[];
  // действие, которое не должно мешать ответу: ошибка - плашка (errors.js), занятие продолжается; fail - запасной вариант
  const safe=(where,fn,fail)=>{ try{ fn(); }catch(e){ reportErr(e,where); if(fail) try{ fail(); }catch(x){ console.error(x); } } };
  const safeStr=(fn,dflt)=>{ try{ const v=fn(); return v==null?dflt:v; }catch(e){ reportErr(e,"HTML ответа"); return dflt; } };
  // кнопка озвучки у слова в разборе ответа
  function show(){
    if(!live()||done) return;
    q=cfg.next(i,log); if(!q) return finish();
    answered=false; selK=null; recallShown=false; dbl=i&&tap&&performance.now()-tap.t<100?tap:null;   // вопрос открыт нажатием
    const hoverless=matchMedia("(hover:none)").matches;
    const bar=$(".progress>i"), was=bar?parseFloat(bar.style.width):NaN;
    app.innerHTML=`${quizTopHtml(deck,cfg,q,i,right)}
      ${progressHtml(cfg,i)}
      ${q.badge||""}
      ${callOr(cfg.showType)?`<div class="muted small" style="margin:4px 0 6px">${q.typeName||qName(q.type,q.card.kind)}</div>`:""}
      ${askHtml(q,hoverless)}
      <p class="muted small" style="margin:14px 0 0">${q.prompt}${q.kind==="choice"&&!hoverless?` · клавиши 1-${Math.min(9,q.options.length)}`:""}</p>
      ${ANSWER_HTML[q.kind](q,cfg)}
      <div id="fb" aria-live="polite"></div><div id="nxw"></div>`;
    // полоса прогресса - плавно от прежнего значения (вопрос рисуется заново)
    const now=$(".progress>i"), to=now?parseFloat(now.style.width):0; if(was>=0&&to&&was!==to) anim(now,[{scale:`${was/to} 1`},{scale:"1 1"}]);
    if(scrollY>0) window.scrollTo(0,0);   // новый вопрос - с начала
    try{ document.activeElement&&document.activeElement.blur(); }catch{ /* фокус - удобство, не обязателен */ }
    $("#qp").__q=q;   // для автотестов: текущий вопрос (правильный ответ - q.ans)
    setErrCtx({deck,q});   // для сообщения об ошибке: карточка, вид вопроса, прогресс
    fitTop(); fitOpts();
    if(!cfg.exam&&!q.deck) wireStar($(".study-top .starb"),deck,q.card);
    const stopBtn=$("#stop"); if(stopBtn) stopBtn.onclick=finish;
    const gr=$("#gear"); if(gr) gr.onclick=()=>openGear(deck,cfg.settings,()=>{ const inp=$("#ans"); if(inp&&!answered) try{ inp.focus({preventScroll:true}); }catch{ /* фокус - удобство */ } });
    WIRE[q.kind]();
    if(q.say==="listen") speak(q.card.t,sayLang(q.card)); else if(q.sayText) speak(q.sayText,sayLang(q.card)); else if(q.say==="ask") autoSay(q.card);
    if(q.wireAsk) q.wireAsk();
  }
  // форма ввода: «Ответить»/Enter и «Не знаю»; ready() - есть что проверять, value() - ответ
  function wireForm(ready,value,empty){
    $("#af").onsubmit=e=>{ e.preventDefault(); if(answered) return next(); if(cfg.exam||ready()) submit(value()); else if(empty) toast(empty); };
    const idk=$("#idk"); if(idk) idk.onclick=()=>{ if(!answered) submit(""); };
  }
  // нажатие пальцем или мышью (detail>0) сразу после ответа не считается; клавиши и VoiceOver работают без задержки
  const guard=fn=>e=>{ if(!(e&&e.detail>0&&performance.now()-guardT<TAP_GUARD_MS)) fn(); };
  /* Стрелка на нажатом варианте k - то же, что «Далее» (go). Вариант - кнопка, после ответа выключенная, поэтому стрелка - отдельная
     кнопка поверх него в обёртке .optwrap. Вариант под закреплённой кнопкой - прокрутить ровно настолько, чтобы он был виден. */
  function arrowOn(k,go){
    $$(".optwrap.on").forEach(w=>{ w.classList.remove("on"); $(".optnx",w).remove(); undoNx(w); });
    const w=$$(".optwrap")[k]; if(!w) return;
    w.parentNode.classList.add("answered");   // варианты больше не выезжают: положение нужно точное
    w.insertAdjacentHTML("beforeend",`<button class="optnx" type="button" aria-label="Далее"><i>${ARROW}</i></button>`);
    $(".optnx",w).onclick=guard(go); w.classList.add("on"); fitNx(w);
    const hid=w.getBoundingClientRect().bottom-$("#nxw").getBoundingClientRect().top;
    if(hid>0) window.scrollBy({top:Math.ceil(hid),behavior:calm()?"auto":"smooth"});
  }
  // обработчики места для ответа - по виду вопроса
  const WIRE={
    choice:()=>$$(".opt").forEach(b=>b.onclick=()=>choose(+b.dataset.k)),
    recall:()=>{ $("#rshow").onclick=showRecall; },
    tiles:()=>q.wire({submit,isAnswered:()=>answered,next}),   // свой вид ввода (плашки «Предложений»)
    build:()=>{ built=[]; drawBuilt();
      $$("[data-nk]").forEach(b=>b.onclick=()=>pressKey(b.dataset.nk));
      $("#nbs").onclick=()=>pressKey("back"); $("#nbc").onclick=()=>pressKey("clear");
      wireForm(()=>built.length,()=>built.join(""),"Сначала соберите число"); },
    write:()=>{ const inp=$("#ans");
      // фокус - сразу, в том же нажатии «Далее»/«Начать»: из setTimeout iPhone клавиатуру не открывает
      try{ inp.focus({preventScroll:true}); }catch{ inp.focus(); }
      wireForm(()=>inp.value.trim(),()=>inp.value); }
  };
  // «вспомни сам»: «Показать» открывает ответ и 4 оценки
  let recallShown=false;
  function showRecall(){
    if(answered||recallShown||q.kind!=="recall") return; recallShown=true; const c=q.card;
    $("#rshow").parentNode.remove();
    $("#fb").innerHTML=`<div class="fb"><div class="reveal-card"><span class="rv-t">${hz(c.t,c.kind)}</span>${c.p?` <span class="rv-p">${pHtml(c)}</span>`:""} - ${esc(c.d)}</div>${cfg.rich?decompHtml(c,deck,true):""}</div>`;
    $("#nxw").innerHTML=`<div class="grades">${RECALL_GRADES.map((l,g)=>`<button class="btn ${["dont","hard","know","easy"][g]}" data-rg="${g}">${l}</button>`).join("")}</div>`;
    $$("[data-rg]").forEach(b=>b.onclick=()=>submit(+b.dataset.rg)); pinNext();
    if(q.say!=="listen") autoSay(c);
  }
  // сборка числа: built - нажатые иероглифы
  let built=[];
  function drawBuilt(){ const h=$("#nbh"), py=$("#nbp"); if(!h) return;
    h.textContent=built.join("")||""; h.classList.toggle("muted",!built.length); if(!built.length) h.textContent="…";
    if(py) py.innerHTML=built.length&&q.py?toneHtml(joinPy(built.map(ch=>NUM_PY[ch]))):"&nbsp;"; }
  function pressKey(k){ if(answered||q.kind!=="build") return;
    if(k==="back") built.pop(); else if(k==="clear") built=[]; else if(built.length<6) built.push(k);
    drawBuilt(); }
  function choose(k){
    if(answered) return;
    if(cfg.exam){ guardT=performance.now(); selK=k; $$(".opt").forEach((b,j)=>b.classList.toggle("sel",j===k));
      if(!$("#nx")){ $("#nxw").innerHTML=NEXT_BTN; $("#nx").onclick=guard(()=>submit(q.options[selK])); }
      const at=i; afterPaint(()=>{ if(live()&&!done&&i===at&&selK===k) safe("закреплённая кнопка",()=>{ pinNext(); arrowOn(k,()=>submit(q.options[selK])); }); }); return; }
    submit(q.options[k]);
  }
  /* Ответ. answered ставится сразу (повторное нажатие не засчитается), поэтому всё, что может бросить исключение
     (проверка, статистика, расписание, прогресс, HTML ответа, звук, озвучка), - в safe(): ошибка показывается плашкой
     (errors.js), а результат и «Далее» появляются всегда. Звук и озвучка - после отрисовки ответа. */
  function submit(given){
    if(answered) return; answered=true; guardT=performance.now();
    let ok=false, note="";
    safe("проверка ответа",()=>{
      if(q.check) ok=!!q.check(given);
      else if(q.kind==="recall") ok=given>0;
      else if(q.kind==="choice"||q.kind==="build") ok=given===q.ans; else ({ok,note}=checkWrite(q,given,callOr(cfg.tonesReq)!==false));
    });
    const entry={q,ok,given}; log.push(entry);
    const dk=q.deck||deck;   // q.deck - своя «колода» вопроса (предложения в ежедневном тесте)
    let givenHtml="-";
    safe("ваш ответ",()=>{ givenHtml=q.givenHtml?q.givenHtml(given):q.kind==="recall"?esc(RECALL_GRADES[given]||""):given?(q.type==="tone"||q.dir==="tp"?pHtml(q.card,given):q.kind==="choice"?q.optHtml(given):q.kind==="build"?`${esc(given)} <span class="small">${toneHtml(joinPy([...given].map(ch=>NUM_PY[ch]||"")))}</span>`:esc(given)):"-"; },()=>{ givenHtml=esc(String(given??"-")); });
    const miss=ok?null:{card:q.card,type:q.type,ask:safeStr(()=>q.sumHtml||qSummary(q),esc(q.card.t)),ans:safeStr(()=>q.ansHtml,esc(String(q.ans??""))),given:givenHtml,q}; if(ok) right++; else wrong.push(miss);
    // что означает неверный ответ: ищется после показа разбора (колода бывает до 2000 карточек); в экзамене - только для таблицы ошибок
    const findOther=show=>{ if(miss) safe("что означает ответ",()=>{ miss.mix=findMix(q,given,dk,callOr(cfg.tonesReq)!==false,show); }); };
    // учёт ответа: статистика, тренажёр, оба расписания и отметки карточки (answers.js) - каждое отдельно
    safe("статистика",()=>recordAnswer(ok));
    if(cfg.onAnswer) safe("учёт ответа в тренажёре",()=>cfg.onAnswer(q,ok,entry));
    // сайт проверил сам: верно - «помню» (3), неверно - «не помню» (1); «вспомни сам» - оценка пользователя. Время ответа не учитывается
    if(dk.answer) safe("расписание",()=>dk.answer(q.card,q.kind==="recall"?given+1:ok?3:1,{guess:q.kind==="choice"?q.options.length:0,known:cfg.known?cfg.known(q,ok):undefined}));
    if(cfg.exam){ findOther(); i++; return show(); }
    const c=q.card;
    safe("подсветка ответа",()=>{
      $("#qp").classList.add(ok?"right":"wrong");
      if(q.kind==="choice") $$(".opt").forEach((b,j)=>{ b.disabled=true; const r=q.options[j]===q.ans; if(!r&&q.options[j]!==given) return;
        b.classList.add(r?"right":"wrong"); $(".k",b).innerHTML=r?TICK:CROSS; });
      else if(q.kind==="recall"){ /* «вспомни сам» - ответ размечает кнопка оценки */ }
      else if(q.kind==="tiles") q.lock(ok);
      else if(q.kind==="build"){ $("#nbd").classList.add(ok?"right":"wrong"); $$("#af .keypad button").forEach(b=>b.disabled=true); $("#chk").style.display="none"; const idk=$("#idk"); if(idk) idk.style.display="none"; }
      else { const inp=$("#ans"); inp.readOnly=true; inp.blur(); inp.classList.add(ok?"right":"wrong"); $("#chk").style.display="none"; const idk=$("#idk"); if(idk) idk.style.display="none"; }
    });
    safe("разбор ответа",()=>{
      if(q.fbHtml) $("#fb").innerHTML=q.fbHtml(ok,given); else $("#fb").innerHTML=`<div class="fb ${ok?"right":"wrong"}"><b>${ok?"Верно!":given?"Неверно":"Правильный ответ"}</b>${note?` <span class="small">${note}</span>`:""}
        <div class="reveal-card"><span class="rv-t">${hz(c.t,c.kind)}</span>${c.p?` <span class="rv-p">${pHtml(c)}</span>`:""} - ${esc(c.d)}${spkBtn(c,"inline")}</div>${cfg.rich&&!ok?safeStr(()=>decompHtml(c,deck,true),""):""}</div>`;
      if(q.afterFb) q.afterFb(ok);
    },()=>{ const fb=$("#fb"); if(fb) fb.innerHTML=`<div class="fb ${ok?"right":"wrong"}"><b>${ok?"Верно!":"Правильный ответ"}</b><div class="reveal-card">${esc(c.t)} - ${esc(c.d)}</div></div>`; });
    const at=i; findOther(cs=>{ const box=$("#fb>.fb"); if(box&&answered&&i===at) box.insertAdjacentHTML("beforeend",mixHtml(q,given,cs)); });
    const nxw=$("#nxw");
    if(nxw){ nxw.innerHTML=`${!ok&&given&&q.kind==="write"&&!q.numeric?`<button class="btn" id="ovr">Я ответил верно - засчитать</button>`:""}${NEXT_BTN}`;
      $("#nx").onclick=guard(next); afterPaint(()=>{ if(live()&&!done&&i===at) safe("закреплённая кнопка",()=>{ pinNext(); if(q.kind==="choice") arrowOn(q.options.indexOf(given),next); }); });
      try{ $("#nx").focus({preventScroll:true}); }catch{ /* фокус - удобство */ } }
    const ov=$("#ovr"); if(ov) ov.onclick=guard(()=>{ wrong.pop(); right++; entry.ok=true;
      safe("засчитать",()=>{ if(miss.mix) miss.mix.cancel(); recordAnswer(true,true); if(dk.recount) dk.recount(c); sfx(true); }); next(); });
    // звук и озвучка - после того, как ответ показан
    safe("звук",()=>sfx(ok));
    safe("озвучка",()=>{
      if(cfg.rich&&!ok&&q.say!=="listen") speak(c.t,langFor(c.t,c.lang));
      if(q.say!=="listen"&&q.say!=="none") autoSay(c);
      if(q.sayAns&&!settings.autoSpeak) speak(c.t,langFor(c.t,c.lang));   // сборка числа: «Озвучивать ответ автоматически»
    });
  }
  function next(){ if(!answered) return; i++; show(); }
  function finish(){ if(done) return; done=true; document.removeEventListener("click",onTap,true); setErrCtx(null); if(quizKey){ document.removeEventListener("keydown",quizKey); quizKey=null; } flushSaves(); cfg.onFinish({right,total:log.length,wrong,log}); }
  if(quizKey) document.removeEventListener("keydown",quizKey);
  quizKey=e=>{ tap=null;   // вопрос, открытый клавишей, от касаний не защищаем
    if(!q||done||sheetOpen()||e.target.matches("textarea,select")) return;
    if(e.target.matches("input")&&!(answered&&e.key==="Enter")) return;
    if(e.code==="Space"&&q.say==="listen"&&!answered){ e.preventDefault(); speak(q.card.t,sayLang(q.card),true); return; }
    if(q.kind==="choice"&&!answered&&/^[1-9]$/.test(e.key)&&+e.key<=q.options.length){ choose(+e.key-1); return; }
    if(q.kind==="recall"&&!answered){
      if(!recallShown&&(e.code==="Space"||e.key==="Enter")){ e.preventDefault(); return showRecall(); }
      if(recallShown&&/^[1-4]$/.test(e.key)){ e.preventDefault(); return submit(+e.key-1); } }
    if(q.kind==="tiles"&&!answered&&q.key&&q.key(e)) return;
    if(q.kind==="build"&&!answered){   // сборка с клавиатуры: цифры, T - 十, B - 百, Backspace, Esc
      const k=/^[0-9]$/.test(e.key)?NUM_KEYS_D[+e.key]:{t:"十",е:"十",b:"百",и:"百"}[e.key.toLowerCase()];
      if(k){ e.preventDefault(); return pressKey(k); }
      if(e.key==="Backspace"){ e.preventDefault(); return pressKey("back"); }
      if(e.key==="Escape"){ e.preventDefault(); return pressKey("clear"); }
      if(e.key==="Enter"){ e.preventDefault(); return $("#af").requestSubmit?$("#af").requestSubmit():$("#chk").click(); } }
    if(e.key==="Enter"){ if(answered){ e.preventDefault(); next(); } else if(cfg.exam&&selK!=null){ e.preventDefault(); submit(q.options[selK]); } }
  };
  document.addEventListener("keydown",quizKey); document.addEventListener("click",onTap,true);
  const prev=cleanup; setCleanup(()=>{ document.removeEventListener("click",onTap,true); if(quizKey){ document.removeEventListener("keydown",quizKey); quizKey=null; } done=true; prev&&prev(); });
  show();
}
/* Фиксированный список вопросов (тренажёры и экзамен) */
export function runList(deck,makers,act,o={}){
  runQuiz(deck,{total:makers.length,exam:o.exam,tonesReq:o.tonesReq,showType:o.showType,settings:o.settings,rich:o.rich,next:i=>i<makers.length?makers[i]():null,
    onFinish:o.onFinish||(res=>renderResult(deck,res,{...act,redo:res.wrong.length?()=>runList(deck,res.wrong.map(w=>()=>makeQ(w.type,w.card,deck)),act,o):null}))});
}
// таблица ошибок в итоге тренажёра (тест, экзамен, ежедневный тест); w.ask/w.ans/w.given - готовый HTML, w.mix - что означает ответ (mix.js)
const givenLine=w=>{ const cs=w.mix?w.mix.list():[]; return cs.length?mixLine(cs):w.given; };
export const wrongTable=(wrong,empty="")=>wrong.length?`<h2>Ошибки</h2><div class="panel" style="padding:4px 8px"><table>${wrong.map(w=>`<tr><td>${w.ask}</td><td><span style="color:var(--ok-text)">${w.ans}</span><br><span class="muted small">ваш ответ: ${givenLine(w)}</span></td></tr>`).join("")}</table></div>`:empty;
export function renderResult(deck,res,act){
  const {right,total,wrong}=res, pct=total?Math.round(right/total*100):0;
  app.innerHTML=`<p class="small"><a href="${deck.back}">← ${esc(deck.title)}</a></p>
    <div class="panel center" style="padding:26px 20px"><div class="muted">${act.title||"Результат"}</div>
    <div class="score" style="color:${pct>=80?"var(--ok)":pct>=50?"var(--accent)":"var(--bad)"}">${pct}%</div>
    <p>Правильно ${right} из ${total}</p>
    <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="ag">Повторить</button>
    ${act.redo?`<button class="btn" id="rw">${act.redoLabel||"Только ошибки"} (${wrong.length})</button>`:""}
    ${act.setup?`<button class="btn" id="stp">Настройки</button>`:""}${leechBtn(act.leeches)}<a class="btn ghost" href="${deck.back}">${backLabel(deck)}</a></div></div>
    ${wrongTable(wrong)}`;
  resultIn();
  wireLeech(deck,act.leeches);
  $("#ag").onclick=act.again;
  const rw=$("#rw"); if(rw) rw.onclick=act.redo;
  const stp=$("#stp"); if(stp) stp.onclick=act.setup;
}
/* Тренажёр с настройками: общий каркас */
export function trainer(deck,{title,key,defaults,form,types,intro,tonesReq}){
  const opt={n:"10",...defaults,...LS.get(key,{})};
  const setup=()=>{
    const N=pool().length; if(!N) return noTypes(deck,title);
    if(opt.n!=="all"&&+opt.n>=N) opt.n="all";
    app.innerHTML=modeHead(deck,title)+`<div class="panel">${intro?`<p class="muted small" style="margin-top:0">${intro}</p>`:""}${form(opt)}
      <label>Количество вопросов</label>${nSeg(opt,N)}${SB.hand(deck)}${SB.enVoice(deck)}${soundSeg()}
      <div style="margin-top:20px"><button class="btn primary" id="go">Начать</button></div></div>`;
    groupSettings($(".panel",app));
    bindSeg(opt,()=>{ LS.set(key,opt); setup(); });
    $("#go").onclick=start;
  };
  const pool=()=>deck.cards.filter(c=>types(opt).some(t=>QT[t].need(c)));
  const pickType=c=>{ const ts=types(opt), ok=ts.filter(t=>QT[t].need(c)); return (ok.length?ok:ts)[Math.floor(Math.random()*(ok.length||ts.length))]; };
  const settingsPanel=(root,redraw)=>{ root.innerHTML=form(opt)+SB.hand(deck)+SB.enVoice(deck)+soundSeg(); bindSeg(opt,()=>{ LS.set(key,opt); redraw(); },root); };
  const start=()=>{
    const src=pool(), n=opt.n==="all"?src.length:+opt.n;
    // научный режим: карточки по приоритету FSRS, ошибки возвращаются до верного ответа
    if(beta(deck)) return runBetaQuiz(deck,fsOrder(deck,src,true).slice(0,n),c=>makeQ(pickType(c),c,deck),
      {tonesReq:()=>typeof tonesReq==="function"?tonesReq(opt):tonesReq,settings:settingsPanel,act:{again:start,setup,title}});
    const cards=shuffle(src).slice(0,n);
    runList(deck,cards.map(c=>()=>makeQ(pickType(c),c,deck)),
      {again:start,setup,title},{tonesReq:()=>typeof tonesReq==="function"?tonesReq(opt):tonesReq,settings:settingsPanel});
  };
  setup();
}

export const PLAY_SVG=SPK_SVG.replace(' width="20" height="20"',"");   // тот же значок, размер задаёт CSS
// голос для аудирования и кнопки в вопросе: язык набора (и у наборов с выключенной озвучкой); «не язык» не озвучивается
export const sayLang = c => c.kind==="none"?"off":c.tts||langFor(c.t, c.lang==="off"?"auto":c.lang);
