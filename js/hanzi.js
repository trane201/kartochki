import { pHtml } from "./pinyin.js";
import { loadHandFont, saveSettings, settings } from "./settings.js";
import { $$, esc, setOn, toast } from "./util.js";

/* ---------- Отображение карточек ---------- */
export const termCls = t => [...t].length<=3 ? ' class="big"' : "";
export const hasHan = t => /[\u3400-\u9fff]/.test(t||"");
export const HW_MODES=[["both","印楷","Печатный + пропись"],["swap","楷印","Пропись + печатный"],["print","印","Только печатный"],["hand","楷","Только пропись"]];
export const hwMode=()=>HW_MODES.find(m=>m[0]===settings.hwMode)||HW_MODES[0];
export function hzInner(t){ const e=esc(t), m=settings.hwMode, P=`<span class="hzp">${e}</span>`, H=`<span class="hw" lang="zh-CN" title="Пропись">${e}</span>`;
  return m==="print"?P:m==="hand"?H:m==="swap"?H+`<span class="hzp">${e}</span>`:P+H; }
// иероглиф с прописью; data-hz - чтобы кнопка переключения перерисовала его на месте
let fontAsked=false;
// kind - тип набора: пропись и печатный вариант с переключателем - только у китайского
export const hz = (t,kind) => hasHan(t)&&(!kind||kind==="zh") ? (fontAsked||!settings.hand||(fontAsked=true,loadHandFont()),`<span class="hz hz-${hwMode()[0]}" data-hz="${esc(t)}">${hzInner(t)}</span>`) : esc(t);
// маленькая кнопка в углу: режимы по кругу; не переворачивает карточку и не считается ответом
export const hwBtn = () => `<button class="hwb" data-hwb title="${esc(hwMode()[2])} - нажмите, чтобы переключить" aria-label="${esc(hwMode()[1])} - пропись: ${esc(hwMode()[2])}">${hwMode()[1]}</button>`;
export function setHwMode(m){
  settings.hwMode=m; saveSettings();
  $$(".hz[data-hz]").forEach(el=>{ el.className=`hz hz-${m}`; el.innerHTML=hzInner(el.dataset.hz); });
  $$("[data-hwb]").forEach(b=>{ b.textContent=hwMode()[1]; b.title=`${hwMode()[2]} - нажмите, чтобы переключить`; b.setAttribute("aria-label",`${hwMode()[1]} - пропись: ${hwMode()[2]}`); });
  $$('[data-o="hwMode"]').forEach(b=>setOn(b,b.dataset.v===m));
  fitOpts();
}

/* ---------- Вариант ответа: иероглиф и пиньинь ----------
   Одинаково во всех вариантах: иероглиф (печатный и пропись - по настройке) в первой строке, пиньинь целиком во второй, без переноса.
   Не помещается - fitOpts() уменьшает шрифт (один размер на все варианты вопроса), а не переносит: иероглиф - до OPT_HZ_MIN,
   дальше пропись встаёт под печатный во всех вариантах сразу (.opts.stack) в обычном размере; пиньинь - до OPT_PY_MIN.
   Нет пиньиня у одного из вариантов - пустая строка того же размера (reserve), чтобы иероглифы стояли на одной высоте. */
const OPT_HZ_MIN=20, OPT_PY_MIN=9;
export const hzPy=(hzHtml,pyHtml,reserve=true)=>`<span class="ohp"><span class="ohz">${hzHtml}</span>${pyHtml||reserve?`<span class="opy">${pyHtml||"&nbsp;"}</span>`:""}</span>`;
let fitOptsBound=false;
export function fitOpts(root=document){
  if(!fitOptsBound){ fitOptsBound=true; addEventListener("resize",()=>fitOpts()); if(document.fonts) document.fonts.addEventListener("loadingdone",()=>fitOpts()); }
  const on=[...root.querySelectorAll(".optwrap.on")]; on.forEach(undoNx);   // место под стрелку считается заново, от обычного вида
  const groups=new Map();
  root.querySelectorAll(".ohp").forEach(o=>{ const g=o.closest(".opts")||o; (groups.get(g)||groups.set(g,[]).get(g)).push(o); });
  const over=e=>e.scrollWidth>e.clientWidth+1;
  // наименьший размер шрифта (не меньше min), при котором помещаются все элементы группы; true - поместились
  const fit=(els,target,min,step)=>{
    els.forEach(e=>target(e).style.fontSize="");
    if(!els.some(over)) return true;
    let f=Math.min(...els.map(e=>parseFloat(getComputedStyle(target(e)).fontSize)));
    while(els.some(over)&&f-step>=min){ f-=step; els.forEach(e=>target(e).style.fontSize=f+"px"); }
    return !els.some(over);
  };
  groups.forEach((os,g)=>{
    const zs=os.map(o=>o.querySelector(".ohz")).filter(Boolean), big=z=>z.querySelector(".big-opt")||z;
    g.classList.remove("stack"); zs.forEach(z=>z.classList.remove("wrap"));
    if(!fit(zs,big,OPT_HZ_MIN,1)){
      g.classList.add("stack");   // печатный и пропись - друг под другом, во всех вариантах одинаково
      if(!fit(zs,big,OPT_HZ_MIN,1)) zs.forEach(z=>{ if(over(z)) z.classList.add("wrap"); });   // очень длинное слово - перенос
    }
    fit(os.map(o=>o.querySelector(".opy")).filter(Boolean),p=>p,OPT_PY_MIN,0.5);
  });
  on.forEach(fitNx);
}
/* Вариант со стрелкой (quiz.js arrowOn): высота не меняется, текст кончается за NX_GAP до «пилюли». Не помещается - по очереди: шрифт
   меньше (не мельче NX_MIN), перенос пиньиня по слогам, пропись под печатным, перенос внутри слова, многоточие. */
const NX_GAP=8, NX_MIN=13, NX_PY_MIN=11, NX_CLS=["syl","low","cut","py2"];
const nxOld=new WeakMap();   // обёртка → прежние размеры шрифта [элемент, значение]
export function undoNx(w){
  const b=w.querySelector(".opt"), ot=w.querySelector(".ot"); w.classList.remove(...NX_CLS); ot.classList.remove(...NX_CLS);
  for(const e of [b,ot]) e.removeAttribute("style"); (nxOld.get(w)||[]).forEach(([e,v])=>{ e.style.fontSize=v; }); nxOld.delete(w); }
export function fitNx(w){
  const b=w.querySelector(".opt"), ot=w.querySelector(".ot"), pill=w.querySelector(".optnx i"); if(!pill) return;
  const nx=pill.parentNode, css=(e,p)=>parseFloat(getComputedStyle(e)[p]);
  // размеры вёрстки, а не getBoundingClientRect: «пилюля» в это время выезжает, а вариант ещё сжат нажатием
  const h=css(b,"height"), room=Math.floor(w.clientWidth-(nx.offsetWidth+pill.offsetWidth)/2-NX_GAP-b.offsetLeft-b.clientLeft-ot.offsetLeft), max=Math.max(ot.offsetHeight,h-10);
  b.style.height=h+"px"; b.style.paddingTop=b.style.paddingBottom="0"; ot.style.flex=`0 0 ${room}px`;
  const size=e=>css(e,"fontSize"), old=[]; nxOld.set(w,old);
  const keep=e=>{ old.push([e,e.style.fontSize]); return size(e); };
  // самый крупный размер от from до min, при котором ok(); размера нет - остаётся min
  const shrink=(e,from,min,ok)=>{ for(let f=from;;f=Math.max(min,f-.5)){ e.style.fontSize=f+"px"; if(ok()) return true; if(f<=min) return false; } };
  const ohp=ot.querySelector(".ohp"), rg=document.createRange();
  // точно, а не целыми пикселями (scrollWidth): у мелкого пиньиня обрезалась бы половина буквы
  const wide=e=>{ if(e.scrollWidth>e.clientWidth+1) return true; rg.selectNodeContents(e); return rg.getBoundingClientRect().right>e.getBoundingClientRect().right+.4; };
  if(ohp){   // иероглиф и пиньинь: каждый в свою строку
    const z=ot.querySelector(".ohz"), y=ot.querySelector(".opy"), big=z.querySelector(".big-opt")||z, f=keep(big), low=()=>ohp.offsetHeight<=max;
    const fits=()=>!wide(z)&&low();
    if(y){ const fy=keep(y); if(!shrink(y,fy,Math.min(fy,NX_PY_MIN),()=>!wide(y))) w.classList.add("py2"); }   // длинный пиньинь - в две строки, слог целиком
    if(shrink(big,f,Math.min(f,OPT_HZ_MIN),fits)) return;
    w.classList.add("low"); if(shrink(big,f,NX_MIN,fits)) return;   // пропись - под печатным
    w.classList.remove("low"); if(!shrink(big,f,NX_MIN,fits)) w.classList.add("cut");
    return;
  }
  const t=ot.querySelector(".big-opt,[style*='font-size']")||ot, f=keep(t), min=Math.min(f,NX_MIN), fits=()=>!wide(ot)&&ot.scrollHeight<=max+1;
  ot.style.wordBreak="normal"; ot.style.overflowWrap="normal";
  if(shrink(t,f,min,fits)) return;
  if(ot.querySelector("[class^='t']")){ ot.classList.add("syl"); if(shrink(t,f,min,fits)) return; ot.classList.remove("syl"); }   // пиньинь: слог целиком
  ot.style.overflowWrap="anywhere"; if(shrink(t,f,min,fits)) return;
  ot.style.webkitLineClamp=String(Math.max(1,Math.floor(max/css(t,"lineHeight")||1))); ot.classList.add("cut");
}
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("[data-hwb]"); if(!b) return;
  e.preventDefault(); e.stopPropagation();
  const i=HW_MODES.findIndex(m=>m[0]===settings.hwMode); setHwMode(HW_MODES[(i+1)%HW_MODES.length][0]); },true);
export const pronHtml = c => c.p&&c.kind!=="none" ? `<div class="pron">${pHtml(c)}</div>` : "";
export const hasPron = cards => cards.some(c=>c.p&&c.kind!=="none");
export const isZhCard = c => !!c&&(!c.kind||c.kind==="zh");
export const zhHan = c => isZhCard(c)&&hasHan(c.t);   // китайский иероглиф: пропись, переключатель, разбор

/* ---------- Разбор иероглифов (данные Make Me a Hanzi, hanzi.json) ---------- */
export let HANZI=null, hanziP=null;
export function loadHanzi(quiet){
  if(HANZI) return Promise.resolve(HANZI);
  return hanziP ||= fetch("hanzi.json").then(r=>{ if(!r.ok) throw 0; return r.json(); }).then(d=>HANZI=d).catch(()=>{ hanziP=null; if(!quiet) toast("Не удалось загрузить данные для разбора"); return null; });
}
export const RAD_RU={"人":"человек","亻":"человек","入":"входить","八":"восемь","儿":"ноги","冂":"рамка","冖":"покров","冫":"лёд","几":"столик","凵":"яма","刀":"нож","刂":"нож","力":"сила","勹":"обёртывать","匕":"ложка","匚":"ящик","十":"десять","卜":"гадать","卩":"печать","厂":"обрыв","厶":"личный","又":"рука, снова","口":"рот","囗":"ограда","土":"земля","士":"учёный","夂":"идти медленно","夕":"вечер","大":"большой","女":"женщина","子":"ребёнок","宀":"крыша","寸":"вершок","小":"маленький","尸":"тело","山":"гора","巛":"река","川":"река","工":"работа","己":"сам","巾":"ткань","干":"щит","幺":"маленький","广":"навес","廴":"шагать","弓":"лук","彡":"узор","彳":"шаг","心":"сердце","忄":"сердце","戈":"алебарда","户":"дверь","手":"рука","扌":"рука","支":"ветвь","攵":"действие","文":"письмена","斗":"ковш","斤":"топор","方":"сторона","日":"солнце","曰":"говорить","月":"луна, плоть","木":"дерево","欠":"нехватка","止":"стоять","歹":"смерть","殳":"оружие","毛":"шерсть","气":"пар","水":"вода","氵":"вода","火":"огонь","灬":"огонь","爪":"когти","父":"отец","片":"пластина","牛":"бык","牜":"бык","犬":"собака","犭":"зверь","玉":"яшма","王":"царь, яшма","瓦":"черепица","甘":"сладкий","生":"жизнь","用":"использовать","田":"поле","疒":"болезнь","白":"белый","皮":"кожа","皿":"сосуд","目":"глаз","矛":"копьё","矢":"стрела","石":"камень","示":"алтарь","礻":"алтарь","禾":"злак","穴":"пещера","立":"стоять","竹":"бамбук","⺮":"бамбук","米":"рис","糸":"шёлк","纟":"шёлк","缶":"кувшин","网":"сеть","罒":"сеть","羊":"баран","羽":"перо","老":"старый","耳":"ухо","肉":"мясо","臣":"слуга","自":"сам","至":"достигать","舌":"язык","舟":"лодка","色":"цвет","艹":"трава","虍":"тигр","虫":"насекомое","血":"кровь","行":"идти","衣":"одежда","衤":"одежда","西":"запад","见":"видеть","見":"видеть","角":"рог","言":"речь","讠":"речь","谷":"долина","豆":"боб","豕":"свинья","贝":"раковина, деньги","貝":"раковина, деньги","赤":"красный","走":"идти","足":"нога","⻊":"нога","身":"тело","车":"повозка","車":"повозка","辛":"горький","辰":"время","辶":"движение","阝":"холм, город","酉":"сосуд","里":"деревня","金":"металл","钅":"металл","长":"длинный","门":"дверь","門":"дверь","隹":"птица","雨":"дождь","青":"синий","非":"не","面":"лицо","革":"кожа","音":"звук","页":"голова","頁":"голова","风":"ветер","飞":"летать","食":"еда","饣":"еда","首":"голова","香":"аромат","马":"лошадь","馬":"лошадь","骨":"кость","高":"высокий","鬼":"дух","鱼":"рыба","魚":"рыба","鸟":"птица","鳥":"птица","鹿":"олень","黄":"жёлтый","黑":"чёрный","鼻":"нос","齿":"зуб","龙":"дракон","一":"один","丨":"вертикальная черта","丶":"точка","丿":"откидная черта","乙":"изгиб","亅":"крюк","二":"два","亠":"крышка","中":"середина","也":"тоже"};
export function compsOf(ch){ const e=HANZI&&HANZI[ch]; if(e==null) return null; const [dec,rad]=e.split("|"); return {parts:[...dec.replace(/[⿰-⿿？]/g,"")], rad:rad||""}; }
// для колоды: все её иероглифы и указатель «часть -> знаки с этой частью» (строится один раз, не для каждой строки)
const partIndex=new WeakMap();
function deckParts(deck){
  let ix=partIndex.get(deck.cards); if(ix&&ix.ready===!!HANZI) return ix;
  const all=[...new Set(deck.cards.flatMap(x=>[...x.t]))].filter(x=>/[㐀-鿿]/.test(x)), byPart=new Map(), pos=new Map();
  all.forEach((x,i)=>{ pos.set(x,i); for(const p of compsOf(x)?.parts||[]){ if(!byPart.has(p)) byPart.set(p,[]); byPart.get(p).push(x); } });
  ix={byPart,pos,ready:!!HANZI}; partIndex.set(deck.cards,ix); return ix;
}
export function decompHtml(c, deck, force){
  if((!settings.decomp&&!force)||(c.kind&&c.kind!=="zh")) return "";
  const chars=[...c.t].filter(ch=>/[㐀-鿿]/.test(ch));
  if(!chars.length) return "";
  if(!HANZI) return `<div class="decomp muted">Загрузка разбора…</div>`;
  const ix=deck?deckParts(deck):null;
  const rows=[...new Set(chars)].map(ch=>{
    const d=compsOf(ch); if(!d) return `<div>${chars.length>1?`<b>${esc(ch)}</b>: `:""}<span class="muted">нет данных</span></div>`;
    const parts=d.parts.length?d.parts.map(p=>`<b>${esc(p)}</b>${RAD_RU[p]?` <span class="muted">${RAD_RU[p]}</span>`:""}`).join(" + "):`<span class="muted">простой знак, не делится</span>`;
    const rad=d.rad&&!d.parts.includes(d.rad)?` · ключ <b>${esc(d.rad)}</b>${RAD_RU[d.rad]?` <span class="muted">${RAD_RU[d.rad]}</span>`:""}`:d.rad?` · ключ ${esc(d.rad)}`:"";
    const rel=d.parts.length&&ix?[...new Set(d.parts.flatMap(p=>ix.byPart.get(p)||[]))].filter(x=>x!==ch).sort((a,b)=>ix.pos.get(a)-ix.pos.get(b)).slice(0,8):[];
    return `<div>${chars.length>1?`<b>${esc(ch)}</b> = `:""}${parts}${rad}${rel.length?`<br><span class="muted">те же части в ваших карточках: ${rel.map(esc).join(" ")}</span>`:""}</div>`;
  }).join("");
  return `<div class="decomp">${rows}</div>`;
}

