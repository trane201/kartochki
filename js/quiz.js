import { beta, fsOrder, leechBtn, runBetaQuiz, wireLeech } from "./beta.js";
import { kindCards } from "./deck.js";
import { decompHtml, fitNx, fitOpts, hwBtn, hz, hzPy, isZhCard, pronHtml, termCls, undoNx, zhHan } from "./hanzi.js";
import { inLang, labels } from "./kinds.js";
import { findMix, mixHtml, mixLine } from "./mix.js";
import { pairGood, rivalsOf } from "./pairs.js";
import { sameWord, twins, wrongCards } from "./same.js";
import { pinMatcher, senseMatcher } from "./senses.js";
import { NUM_KEYS_D, NUM_PY, buildHtml, joinPy, makeNumQ } from "./numbers.js";
import { answerMatches, enMatch, isPinyin, pHtml, toneHtml, toneOptions, toneable } from "./pinyin.js";
import { flushSaves } from "./saver.js";
import { settings, nOpts } from "./settings.js";
import { sfx } from "./sfx.js";
import { simScore } from "./similar.js";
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
  // два ответа на один вопрос: two - какие поля (виды одиночного ввода)
  w2td:{two:["wtp","wtd"],name:"Ввод: пиньинь и перевод",need:c=>hasP(c)},
  w2dt:{two:["wdt","wtp"],name:"Ввод: иероглиф и пиньинь",need:c=>hasP(c)&&QT.wdt.need(c)},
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
const QN={td:"Тест: {t} → {d}",dt:"Тест: {d} → {t}",tp:"Тест: {t} → {p}",pt:"Тест: {p} → {t}",wtp:"Ввод: {p}",wdt:"Ввод: {t}",wtd:"Ввод: {d}",w2td:"Ввод: {p} и {d}",w2dt:"Ввод: {t} и {p}",
  ld:"Аудирование: {d} на слух",rct:"Вспомни: {t} → {d}",rcd:"Вспомни: {d} → {t}"};
export function qName(t,kind){
  if(!QN[t]||!kind||kind==="zh") return QT[t].name;
  const L=labels(kind); return (QN[t]+(t==="rct"&&L.p?" и {p}":"")).replace(/\{(\w)\}/g,(_,k)=>L[k]);
}
export const RECALL_TYPES=["rct","rcd","rcl"];
export const RECALL_GRADES=["Не вспомнил","Трудно","Вспомнил","Легко"];
/* k неправильных вариантов из pool. first - карточки, с которыми c уже путали (pairs.js): они в вариантах всегда, остальные - случайные
   или (deck.similar) похожие */
export function pickWrong(pool,c,field,deck,k,first=[]){
  if(!k) return [];
  const must=[...new Set(first.map(x=>x[field]))].filter(v=>pool.includes(v)).slice(0,k);
  if(must.length) return [...must,...pickWrong(pool.filter(v=>!must.includes(v)),c,field,deck,k-must.length)];
  if(!deck.similar) return shuffle(pool).slice(0,k);
  const want=new Set(pool), byVal=new Map(); kindCards(deck,c).forEach(x=>{ const v=x[field]; if(want.has(v)&&!byVal.has(v)) byVal.set(v,x); });
  return [...byVal.entries()].map(([v,x])=>[v,simScore(c,x)+Math.random()*0.9]).sort((a,b)=>b[1]-a[1]).slice(0,k).map(a=>a[0]);
}
export const Q_FIELD={td:"d",dt:"t",tp:"p",lt:"t",ld:"d",pt:"p"};
export const enoughOpts=(deck,t)=>!Q_FIELD[t]||new Set(deck.cards.map(c=>c[Q_FIELD[t]]).filter(Boolean)).size>=2;
/* Неправильные варианты вопроса type: значения поля field у карточек, чей ответ точно неверный (same.js), и среди них - с которыми c путают.
   Возвращает {wrong - варианты, rivals - карточки пар, cards - откуда варианты, far - они же, если из других наборов} */
function wrongOpts(type,c,field,deck){
  const {cards,fit,far}=wrongCards(deck,c,type,field), rivals=rivalsOf(deck,c,type).filter(fit), from=far?{cards}:deck;
  return {rivals,cards,far:far&&cards,wrong:pickWrong([...new Set(cards.map(x=>x[field]))],c,field,from,nOpts()-1,rivals)}; }
// c - карточка (тип набора): пиньинь раскрашивается только у китайского, крупно - короткие иероглифы
export const fieldHtml=(f,v,c)=>f==="p"?pHtml(c||{},v):f==="t"?`<span class="${[...v].length<=3&&isZhCard(c)?"big-opt":""}">${hz(v,c&&c.kind)}</span>`:esc(v);
/* Вопрос по карточке c. Вид вопроса (ключ QT) → своя функция; x - общее для всех видов: подписи полей, настройки, «экзамен» */
export function makeQ(type,c,deck,o={}){
  if(QT[type]&&QT[type].num) return makeNumQ(type,c);
  const ex=!!o.exam, x={ex,showPron:ex?false:settings.showPron,sayAsk:ex?true:settings.sayAsk,L:labels(c.kind),zh:isZhCard(c)};
  if(type==="tone") return toneQ(type,c,x);
  if(QT[type]&&QT[type].kind==="recall") return recallQ(type,c,x);
  const choice=t=>(t==="pt"?pinyinToTermQ:choiceQ)(t,c,deck,x);
  if(Q_FIELD[type]){ const q=choice(type); if(q.options.length>1) return q;
    // все остальные варианты тоже верны (набор из синонимов) - другой вид вопроса, а если и он не подходит - ввод
    for(const t of Object.keys(Q_FIELD)) if(t!==type&&QT[t].need(c)){ const y=choice(t); if(y.options.length>1) return y; }
    return writeQ("wtd",c,x); }
  return QT[type]&&QT[type].two?twoQ(type,c,x):writeQ(type,c,x);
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
  const {rivals,wrong,far}=wrongOpts(type,c,"t",deck);   // без слов, которые читаются так же
  return {type,kind:"choice",card:c,rivals,far,head:L.P,prompt:"Выберите "+L.t,askHtml:`<div class="pybig">${pHtml(c)}</div>`,
    ans:c.t,options:shuffle([c.t,...wrong]),optHtml:v=>zh?hzPy(fieldHtml("t",v,c),"",false):fieldHtml("t",v,c),say:ex?"none":"after",ansHtml:fieldHtml("t",c.t,c)};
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
  const ans=c[field], {rivals,wrong,cards,far}=wrongOpts(type,c,field,deck);
  // иероглиф в варианте - в одну строку (hzPy), пиньинь под ним - только в «перевод → иероглиф» с «показывать пиньинь»
  const optHtml=v=>{ if(field!=="t"||!zh) return fieldHtml(field,v,c);
    if(type==="dt"&&showPron){ const pc=v===c.t?c:cards.find(x=>x.t===v&&x.p); return hzPy(fieldHtml("t",v,c),pc&&pc.p?pHtml(pc):""); }
    return hzPy(fieldHtml("t",v,c),"",false); };
  return {type,kind:"choice",card:c,rivals,far,head:listen?"Прослушайте":type==="dt"?L.D:L.T,
    prompt:listen?(type==="lt"?"Что прозвучало?":"Что означает услышанное слово?"):"Выберите "+{td:L.d,dt:L.t,tp:L.pa}[type],
    askHtml:listen?"":type==="dt"?esc(c.d):termHtml(c,type==="td"&&showPron),ans,options:shuffle([ans,...wrong]),optHtml,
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
/* Два ответа: parts - вопросы одиночного ввода по полям, каждый проверяет checkWrite. Пиньинь не показываем и слово до ответа не озвучиваем
   при любых настройках: это подсказка */
function twoQ(type,c,x){
  const parts=QT[type].two.map(t=>writeQ(t,c,x)), dt=type==="w2dt", both=k=>parts.map(p=>p[k]).join(" · ");
  return {type,kind:"write",card:c,parts,head:dt?x.L.D:x.L.T,askHtml:dt?esc(c.d):termHtml(c),ans:both("ans"),ansHtml:both("ansHtml"),say:x.ex?"none":"after"};
}
const lower=s=>s.charAt(0).toLowerCase()+s.slice(1);
/* Проверка двух полей: верно - только если верны оба. vals - введённое по порядку parts; res - результат каждого поля, note - замечания с названием
   поля, title - заголовок разбора: в чём ошибка («Неверно» - в обоих, «Правильный ответ» - ничего не введено) */
export function checkTwo(q,vals,tonesReq){
  const L=labels(q.card.kind), res=q.parts.map((p,k)=>checkWrite(p,vals[k],tonesReq)), bad=q.parts.filter((p,k)=>!res[k].ok);
  return {res,ok:!bad.length,note:q.parts.map((p,k)=>res[k].note?`${L[p.field.toUpperCase()]}: ${lower(res[k].note)}`:"").filter(Boolean).join("<br>"),
    title:!bad.length?"Верно!":!vals.some(v=>v.trim())?"Правильный ответ":bad.length>1?"Неверно":`Ошибка в ${L[bad[0].field+"l"]}`};
}
export function checkWrite(q,given,tonesReq){
  if(!String(given).trim()) return {ok:false,note:""};
  if(q.numeric){ const g=String(given).replace(/\s+/g,""); return {ok:/^\d{1,3}$/.test(g)&&+g===+q.ans,note:/^\d+$/.test(g)?"":"Введите число цифрами."}; }
  const k=q.card&&q.card.kind;
  if(q.dir==="tp"&&(!isZhCard(q.card)||!isPinyin(q.ans))){   // транскрипция вроде [ˈæpəl] - сравниваем как текст, без скобок и знаков ударения
    const clean=v=>String(v).replace(/[[\]/ˈˌ]/g," ");
    const m=answerMatches(clean(given),clean(q.ans)); return {ok:!!m,note:m==="typo"?"Засчитано с опечаткой.":""}; }
  if(q.dir==="tp"){ const c={p:q.ans,t:q.card.t}, ok=pinMatcher(given,!!tonesReq)(c);   // чтений бывает несколько
    return {ok, note:!ok&&tonesReq&&pinMatcher(given,false)(c)?"Слоги верные, но тоны другие.":""}; }
  if(q.dir==="dt"&&k==="en"){ const m=enMatch(given,q.ans); return {ok:!!m,note:m==="typo"?`Почти верно - правильно пишется: <b>${esc(q.ans)}</b>`:""}; }
  const m=q.dir==="dt"?answerMatches(given,q.ans):senseMatcher(given,k)([{d:q.ans,kind:k}]); return {ok:!!m,note:m==="typo"?"Засчитано с опечаткой.":""};
}
/* Проверка ввода в занятии: given - строка или (два ответа) список. Ответ не подошёл к карточке, но верен для другой - засчитывается:
   перевод - по всем карточкам того же слова, слово - по карточкам с точно таким же переводом. У двух ответов оба поля должны подходить к одной и той же
   карточке. other - что писать в разборе */
const OTHER={mean:"Засчитано: другое значение этого слова.",word:"Засчитано: другое слово с тем же переводом.",pron:"Засчитано: другое чтение этого слова."};
export function checkInput(q,given,tonesReq,deck){
  const one=!q.parts, vals=one?[given]:given, r=one?checkWrite(q,given,tonesReq):checkTwo(q,vals,tonesReq); if(r.ok||q.numeric||vals.some(v=>!String(v).trim())) return r;
  const parts=q.parts||[q], at=parts.findIndex(p=>p.dir==="td"), c=q.card, fits=(x,k)=>checkWrite({...parts[k],card:x,ans:x[parts[k].field]||""},vals[k],tonesReq).ok; let why="";
  if(at>=0){ const xs=sameWord(deck,c).filter(x=>parts.every((p,k)=>k===at||x[p.field]&&fits(x,k))); if(xs.length&&senseMatcher(vals[at],c.kind)(xs)) why="mean"; }
  else if(parts[0].dir==="dt"){ const x=twins(deck,c).find(y=>parts.every((p,k)=>y[p.field]&&fits(y,k))); if(x) why=String(x.t).trim()===String(c.t).trim()?"pron":"word"; }
  return why?{ok:true,note:OTHER[why],other:true,title:"Верно!",res:parts.map(()=>({ok:true,note:""}))}:r;
}
export const qSummary=q=>`<b>${hz(q.card.t,q.card.kind)}</b>${q.card.p&&!["tp","wtp","tone","w2td","w2dt"].includes(q.type)?` <span class="muted small">${pHtml(q.card)}</span>`:""}<br><span class="muted small">${esc(q.card.d)}</span><br><span class="muted small">${qName(q.type,q.card.kind)}</span>`;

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
const inputHtml=(q,id,enter)=>`<input type="text" class="answer-in${q.field?" in-"+q.field:""}" id="${id}" placeholder="${esc(q.placeholder)}" autocomplete="off" ${q.field==="d"?'autocapitalize="sentences"':'autocapitalize="off" autocorrect="off" spellcheck="false"'} enterkeyhint="${enter}"${q.numeric?' inputmode="numeric" maxlength="3"':""}>`;
// место для ответа - по виду вопроса
const ANSWER_HTML={
  recall:()=>`<div class="row" style="margin-top:14px"><button class="btn primary" id="rshow" style="width:100%">Показать</button></div>`,
  tiles:(q,cfg)=>q.bodyHtml(cfg),
  build:(q,cfg)=>buildHtml(q,cfg),
  choice:q=>`<div class="opts${q.options.length>4&&q.options.every(o=>[...String(o)].length<=14)?" two":""}">${q.options.map((o,k)=>`<div class="optwrap"><button class="opt" data-k="${k}"><span class="k">${k+1}</span><span class="ot">${q.optHtml(o)}</span></button></div>`).join("")}</div>`,
  write:(q,cfg)=>`<form id="af" autocomplete="off"${q.parts?` class="two"`:""}>${q.parts?q.parts.map((p,k)=>{ const id=k?"ans2":"ans";
      return `<label class="inlab in-${p.field}" for="${id}">${esc(p.inLabel)}</label>${inputHtml(p,id,k<q.parts.length-1?"next":"done")}`; }).join("")
    :`${q.inLabel?`<div class="inlab in-${q.field}" id="inlab">${esc(q.inLabel)}</div>`:""}${inputHtml(q,"ans","done")}`}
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
    if(dbl&&t-dbl.t<TAP_GUARD_MS&&Math.hypot(e.clientX-dbl.x,e.clientY-dbl.y)<TAP_NEAR_PX&&app.contains(e.target)&&!inputs().some(x=>x.value)){ e.preventDefault(); e.stopPropagation(); return; }
    tap={x:e.clientX,y:e.clientY,t}; };
  const wrong=[], log=[];
  const inputs=()=>$$("#af .answer-in");   // поля ввода: одно или два
  let lastIn=null;                         // поле, в котором писали, - туда возвращается фокус после шестерёнки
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
      ${q.parts?"":`<p class="muted small" style="margin:14px 0 0">${q.prompt}${q.kind==="choice"&&!hoverless?` · клавиши 1-${Math.min(9,q.options.length)}`:""}</p>`}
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
    const gr=$("#gear"); if(gr) gr.onclick=()=>openGear(deck,cfg.settings,()=>{ const inp=lastIn&&lastIn.isConnected?lastIn:$("#ans"); if(inp&&!answered) try{ inp.focus({preventScroll:true}); }catch{ /* фокус - удобство */ } });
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
    write:()=>{ const all=inputs(), inp=all[0];
      // фокус - сразу, в том же нажатии «Далее»/«Начать»: из setTimeout iPhone клавиатуру не открывает
      try{ inp.focus({preventScroll:true}); }catch{ inp.focus(); }
      lastIn=inp; if(!q.parts) return wireForm(()=>inp.value.trim(),()=>inp.value);
      all.forEach(x=>{ x.onfocus=()=>{ lastIn=x; }; });
      wireForm(()=>all.some(x=>x.value.trim()),()=>all.map(x=>x.value),"Напишите хотя бы один ответ");
      /* Enter в первом поле - ко второму, сразу в обработчике клавиши: из setTimeout iPhone закрывает клавиатуру. Enter, которым подтверждают выбор
         иероглифа (Safari сообщает о нём уже после compositionend, кодом 229), не переводит и не отправляет. Клавишу держат (repeat) - тоже:
         иначе неоконченный ответ засчитался бы ошибкой */
      let ime=false; const send=$("#af").onsubmit; $("#af").onsubmit=e=>{ if(ime) e.preventDefault(); else send(e); };
      all.forEach((x,k)=>{ x.onkeydown=e=>{ if(answered) return;
        if(e.isComposing||e.keyCode===229){ ime=true; setTimeout(()=>{ ime=false; },0); return; }
        if(e.key==="Enter"&&(e.repeat||k<all.length-1)){ e.preventDefault(); if(!e.repeat) all[k+1].focus(); } }; }); }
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
    let ok=false, note="", two=null, other=false; const dk=q.deck||deck;   // two - проверка двух полей; other - подошло к другой карточке
    const vals=q.parts?q.parts.map((p,k)=>Array.isArray(given)?String(given[k]??""):""):null, any=vals?vals.some(v=>v.trim()):!!given;   // any - введено хоть что-то, а не «Не знаю»
    safe("проверка ответа",()=>{
      if(vals){ two=checkInput(q,vals,callOr(cfg.tonesReq)!==false,dk); ({ok,note,other}=two); }
      else if(q.check) ok=!!q.check(given);
      else if(q.kind==="recall") ok=given>0;
      else if(q.kind==="choice"||q.kind==="build") ok=given===q.ans; else ({ok,note,other}=checkInput(q,given,callOr(cfg.tonesReq)!==false,dk));
    });
    const entry={q,ok,given}; log.push(entry);
    let givenHtml="-";
    safe("ваш ответ",()=>{ givenHtml=vals?any?vals.map((v,k)=>!v.trim()?"-":q.parts[k].dir==="tp"?pHtml(q.card,v):esc(v)).join(" · "):"-":q.givenHtml?q.givenHtml(given):q.kind==="recall"?esc(RECALL_GRADES[given]||""):given?(q.type==="tone"||q.dir==="tp"?pHtml(q.card,given):q.kind==="choice"?q.optHtml(given):q.kind==="build"?`${esc(given)} <span class="small">${toneHtml(joinPy([...given].map(ch=>NUM_PY[ch]||"")))}</span>`:esc(given)):"-"; },()=>{ givenHtml=esc(vals?vals.join(" · "):String(given??"-")); });
    const miss=ok?null:{card:q.card,type:q.type,ask:safeStr(()=>q.sumHtml||qSummary(q),esc(q.card.t)),ans:safeStr(()=>q.ansHtml,esc(String(q.ans??""))),given:givenHtml,q}; if(ok) right++; else wrong.push(miss);
    // что означает неверный ответ: ищется после показа разбора (колода бывает до 2000 карточек); в экзамене - только для таблицы ошибок
    const asked=vals?q.parts.map((p,k)=>[p,vals[k]]).filter(([,v],k)=>v.trim()&&!(two&&two.res[k].ok)):undefined;   // неверные непустые поля
    const findOther=show=>{ if(miss) safe("что означает ответ",()=>{ miss.mix=findMix(q,given,dk,callOr(cfg.tonesReq)!==false,show,asked); }); };
    // учёт ответа: статистика, тренажёр, оба расписания и отметки карточки (answers.js) - каждое отдельно
    safe("статистика",()=>recordAnswer(ok));
    if(ok&&q.rivals&&q.rivals.length) safe("что с чем перепутано",()=>pairGood(q.card,q.rivals.filter(x=>q.options.includes(x[CHOICE_FIELD[q.type]||"t"]))));   // различили верно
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
      else { inputs().forEach((inp,k)=>{ inp.readOnly=true; inp.blur(); inp.classList.add((two?two.res[k].ok:ok)?"right":"wrong"); }); $("#chk").style.display="none"; const idk=$("#idk"); if(idk) idk.style.display="none"; }
    });
    safe("разбор ответа",()=>{
      if(q.fbHtml) $("#fb").innerHTML=q.fbHtml(ok,given); else $("#fb").innerHTML=`<div class="fb ${ok?"right":"wrong"}"><b>${two?two.title:ok?"Верно!":given?"Неверно":"Правильный ответ"}</b>${!note?"":two||other?`<div class="small">${note}</div>`:` <span class="small">${note}</span>`}
        <div class="reveal-card"><span class="rv-t">${hz(c.t,c.kind)}</span>${c.p?` <span class="rv-p">${pHtml(c)}</span>`:""} - ${esc(c.d)}${spkBtn(c,"inline")}</div>${cfg.rich&&!ok?safeStr(()=>decompHtml(c,deck,true),""):""}</div>`;
      if(q.afterFb) q.afterFb(ok);
    },()=>{ const fb=$("#fb"); if(fb) fb.innerHTML=`<div class="fb ${ok?"right":"wrong"}"><b>${ok?"Верно!":"Правильный ответ"}</b><div class="reveal-card">${esc(c.t)} - ${esc(c.d)}</div></div>`; });
    const at=i, quiet=q.noMix; findOther(cs=>{ if(quiet) return; const box=$("#fb>.fb"); if(box&&answered&&i===at) box.insertAdjacentHTML("beforeend",mixHtml(q,asked?asked.map(x=>x[1]).join(" · "):given,cs)); });
    const nxw=$("#nxw");
    if(nxw){ nxw.innerHTML=`${!ok&&(vals?vals.every(v=>v.trim()):given)&&q.kind==="write"&&!q.numeric?`<button class="btn" id="ovr">Я ответил верно - засчитать</button>`:""}${NEXT_BTN}`;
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
/* Два ответа уже не подходят карточке (вид сменили шестерёнкой, а у карточки нет пиньиня; выключили ввод иероглифов) - ближайший обычный ввод */
const nearType=(t,c)=>!QT[t].two||QT[t].need(c)?t:t==="w2dt"&&QT.wdt.need(c)?"wdt":hasP(c)?"wtp":"wtd";
export function runList(deck,makers,act,o={}){
  runQuiz(deck,{total:makers.length,exam:o.exam,tonesReq:o.tonesReq,showType:o.showType,settings:o.settings,rich:o.rich,next:i=>i<makers.length?makers[i]():null,
    onFinish:o.onFinish||(res=>renderResult(deck,res,{...act,redo:res.wrong.length?()=>runList(deck,res.wrong.map(w=>()=>makeQ(nearType(w.type,w.card),w.card,deck)),act,o):null}))});
}
// таблица ошибок в итоге тренажёра (тест, экзамен, ежедневный тест); w.ask/w.ans/w.given - готовый HTML, w.mix - что означает ответ (mix.js); у двух ответов - оба введённых значения
const givenLine=w=>{ const cs=w.mix&&!w.q.parts?w.mix.list():[]; return cs.length?mixLine(cs):w.given; };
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
  const pickType=c=>{ const ts=types(opt), ok=ts.filter(t=>QT[t].need(c)); return nearType((ok.length?ok:ts)[Math.floor(Math.random()*(ok.length||ts.length))],c); };
  const settingsPanel=(root,redraw)=>{ root.innerHTML=form(opt)+SB.hand(deck)+SB.enVoice(deck)+soundSeg(); bindSeg(opt,()=>{ LS.set(key,opt); redraw(); },root); };
  const start=()=>{
    const src=pool(), n=opt.n==="all"?src.length:+opt.n;
    // научный режим: карточки по приоритету FSRS, ошибки возвращаются до верного ответа
    if(beta(deck)) return runBetaQuiz(deck,fsOrder(deck,src,true).slice(0,n),(c,meta)=>makeQ(meta.type&&QT[meta.type].need(c)?meta.type:pickType(c),c,deck),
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
