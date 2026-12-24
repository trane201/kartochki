import { hz, hzPy } from "./hanzi.js";
import { pHtml, toneHtml } from "./pinyin.js";
import { LS, esc, shuffle } from "./util.js";

/* ---------- Раздел «Числа»: китайские числительные 0-100, задания генерируются ---------- */
export const NUM_D=["零","一","二","三","四","五","六","七","八","九"];
export const NUM_KEYS_D=NUM_D;   // клавиша «0» - 零, «1» - 一 ...
export const NUM_PY={零:"líng",一:"yī",二:"èr",三:"sān",四:"sì",五:"wǔ",六:"liù",七:"qī",八:"bā",九:"jiǔ",十:"shí",百:"bǎi"};
// слоги одного слова пишутся слитно, перед слогом на a/o/e - апостроф (shí'èr): иначе «shíèr» читается как один слог
export const joinPy=sy=>sy.reduce((out,x)=>out+(out&&/^[aoeāáǎàōóǒòēéěè]/.test(x)?"'":"")+x,"");
export function numHanzi(n){
  if(n===100) return "一百";
  if(n<10) return NUM_D[n];
  if(n===10) return "十";
  if(n<20) return "十"+NUM_D[n-10];            // 十一 … 十九 - без 一 в начале
  const t=Math.floor(n/10), u=n%10;
  return NUM_D[t]+"十"+(u?NUM_D[u]:"");        // 二十, 二十一 …
}
export const numPinyin=n=>joinPy([...numHanzi(n)].map(ch=>NUM_PY[ch]));
export const NUM_CARDS=[...Array(101)].map((_,n)=>({id:"n"+n,num:n,t:numHanzi(n),p:numPinyin(n),d:String(n),lang:"zh-CN",kind:"zh",tts:"zh-CN",voice:true,sid:"numbers"}));
window.kartochkiNumbers={hanzi:numHanzi,pinyin:numPinyin};   // для автотеста
export const NUM_LEVELS=[["1","0-10",n=>n<=10],["2","11-19",n=>n>=11&&n<=19],["3","Десятки 20-90",n=>n>=20&&n<=90&&n%10===0],["4","Любые 0-99",n=>n<=99],["5","100",n=>n===100]];
export const NUM_OPTS_KEY="kartochki_numbers_opts";
// shuffleKeys - перемешивать кнопки сборки в каждом вопросе, buildSay - озвучивать ответ сборки сразу после проверки
export const numOpt=()=>({lv:["1","2"],py:true,show:["h","p","a"],dir:"mix",n:"10",modes:["build","read","choice"],shuffleKeys:false,buildSay:false,...LS.get(NUM_OPTS_KEY,{})});
export const numPool=o=>NUM_CARDS.filter(c=>NUM_LEVELS.some(([k,,f])=>o.lv.includes(k)&&f(c.num)));
// неправильные варианты - похожие: переставленные десятки и единицы, 十三/三十, соседние числа
export function numDistractors(n){
  const t=Math.floor(n/10), u=n%10, c=[];
  if(n>=21&&n<=99&&u&&t!==u) c.push(u*10+t);                        // 二十三 ↔ 三十二
  if(n>=11&&n<=19) c.push(u*10, 20+u);                               // 十三 ↔ 三十, 二十三
  if(n>=20&&n<=90&&!u) c.push(t, 10+t, t*10+t);                       // 二十 ↔ 二, 十二, 二十二
  if(n<10) c.push(n*10||10, 10+n);                                   // 三 ↔ 三十, 十三
  if(n===10) c.push(100, 1, 11);
  if(n===100) c.push(10, 99, 90);
  c.push(n+1, n-1, n+10, n-10, n+2, n-2);
  const out=[...new Set(c)].filter(x=>x>=0&&x<=100&&x!==n);
  return [...shuffle(out.slice(0,4)), ...out.slice(4)].slice(0,3);
}
export const numBig=c=>`<div class="numbig">${esc(c.d)}</div>`;
export const numZh=(c,py)=>`<div class="big">${hz(c.t,c.kind)}</div>${py?`<div class="pron">${pHtml(c)}</div>`:""}`;
export function makeNumQ(type,c){
  const o=numOpt(), py=o.py!==false;
  // что означает неверный ответ: то же число в другой записи (40 - 四十)
  const other=g=>NUM_CARDS.filter(x=>x.t===g||x.d===String(g).replace(/\s+/g,"").replace(/^0+(?=\d)/,""));
  const base={type,card:c,say:"after",other,ansHtml:`${hz(c.t,c.kind)} ${pHtml(c)} - ${esc(c.d)}`};
  if(type==="nb") return {...base,kind:"build",py,shuffleKeys:!!o.shuffleKeys,sayAns:!!o.buildSay,head:"Число",prompt:"Соберите число по-китайски и нажмите «Проверить»",askHtml:numBig(c),ans:c.t};
  if(type==="ncz") return {...base,kind:"choice",head:"Число",prompt:"Как это по-китайски?",askHtml:numBig(c),ans:c.t,
    options:shuffle([c.t,...numDistractors(c.num).map(numHanzi)]),optHtml:v=>py?hzPy(`<span class="big-opt">${hz(v)}</span>`,toneHtml(joinPy([...v].map(ch=>NUM_PY[ch])))):`<span class="big-opt">${hz(v)}</span>`};
  if(type==="nzc") return {...base,kind:"choice",head:"По-китайски",prompt:"Какое это число?",askHtml:numZh(c,py),ans:c.d,
    options:shuffle([c.d,...numDistractors(c.num).map(String)]),optHtml:v=>`<b style="font-size:22px">${esc(v)}</b>`};
  const w={...base,kind:"write",numeric:true,prompt:"Напишите число цифрами",ans:c.d,placeholder:"например 23"};
  if(type==="nra") return {...w,head:"Прослушайте",say:"listen",askHtml:""};
  if(type==="nrp") return {...w,head:"Пиньинь",askHtml:`<div class="numpy">${pHtml(c)}</div>`};
  return {...w,head:"Иероглифы",askHtml:`<div class="big">${hz(c.t,c.kind)}</div>`};
}
export const NUM_BUILD_KEYS=["一","二","三","四","五","六","七","八","九","零","十","百"];
export function buildHtml(q,cfg){
  // перемешанные кнопки - новый порядок в каждом вопросе; клавиатура компьютера работает по смыслу кнопки (data-nk), а не по месту
  const keys=q.shuffleKeys?shuffle(NUM_BUILD_KEYS):NUM_BUILD_KEYS;
  return `<form id="af" autocomplete="off"><div class="nbuild" id="nbd"><div class="h" id="nbh"></div><div class="p" id="nbp"></div></div>
    <div class="keypad">${keys.map(k=>`<button type="button" class="btn" data-nk="${k}"><b>${k}</b>${q.py?`<small>${toneHtml(NUM_PY[k])}</small>`:""}</button>`).join("")}
      <button type="button" class="btn" id="nbs" title="Стереть последний" aria-label="Стереть последний"><b>⌫</b><small>стереть</small></button><button type="button" class="btn wide" id="nbc">Очистить</button></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" id="chk">${cfg.exam?"Далее":"Проверить"}</button>${cfg.exam?"":`<button class="btn ghost" type="button" id="idk">Не знаю</button>`}</div></form>`;
}
// «колода» раздела: без звёздочек и личного прогресса, ответы идут только в общую статистику
