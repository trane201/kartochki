import { NUM_CARDS, NUM_LEVELS, NUM_OPTS_KEY, makeNumQ, numHanzi, numOpt, numPool } from "../numbers.js";
import { renderResult, runList, runQuiz } from "../quiz.js";
import { viewCards } from "../trainers/cards.js";
import { canSpeak } from "../tts.js";
import { SB, bindSeg, groupSettings, seg, soundSeg, tipBtn } from "../ui.js";
import { $, $$, LS, app, esc, plural, shuffle, toast } from "../util.js";

export function numDeck(cards){ const known=new Set();
  // noBeta - тренажёр чисел в научном режиме не участвует: обычные «Знаю / Не знаю», без порядка FSRS и 4 оценок
  return {title:"Числа",back:"#/numbers",backLabel:"К числам",testHref:"#/numbers/choice",cards,idsStr:"numbers",q:"",noStar:true,noBeta:true,progs:{},
    isKnown:c=>known.has(c.id),setKnown(c,v){ v?known.add(c.id):known.delete(c.id); },isStar:()=>false,toggleStar:()=>false,
    miss(){},unmiss(){},srs:()=>null,setSrs(){},save(){},flushAll(){}}; }
export const NUM_MODES=[["cards","Карточки 0-10","Число ↔ иероглиф, пиньинь и озвучка"],["build","Сборка числа","Соберите число из иероглифов"],
  ["read","Обратный","Китайское число → цифрами"],["choice","Выбор из вариантов","Число ↔ по-китайски, 4 варианта"],["endless","Бесконечный","Выбранные режимы по кругу до «Стоп»"]];
export function numTypes(o,modes){
  const t=[];
  if(modes.includes("build")) t.push("nb");
  if(modes.includes("read")){ const sh=o.show.filter(x=>x!=="a"||canSpeak); (sh.length?sh:["h"]).forEach(x=>t.push({h:"nrh",p:"nrp",a:"nra"}[x])); }
  if(modes.includes("choice")) t.push(...(o.dir==="cz"?["ncz"]:o.dir==="zc"?["nzc"]:["ncz","nzc"]));
  return t;
}
const NUM_RETURNS=3;   // бесконечный: сколько раз возвращается одно ошибочное задание
// настройки режимов: показываются на экране «Начать» и в шестерёнке во время занятия; значения общие (kartochki_numbers_opts)
const NUM_N=[["10","10"],["20","20"],["30","30"]];
const mseg=(o,key,vals)=>`<span class="seg">${vals.map(([v,l])=>`<button type="button" data-nm="${key}" data-v="${v}" class="${o[key].includes(v)?"on":""}">${l}</button>`).join("")}</span>`;
const NUM_FIELDS={
  build:(o,py=true)=>`<label>Перемешивать кнопки-иероглифы</label>${seg(o,"shuffleKeys",[[false,"Нет"],[true,"Да"]])}
    ${canSpeak?`<label>Озвучивать ответ автоматически</label>${seg(o,"buildSay",[[false,"Нет"],[true,"Да"]])}`:""}
    ${py?`<label>${py===true?"Пиньинь на кнопках":py}</label>${seg(o,"py",[[true,"Показывать"],[false,"Скрыть"]])}`:""}`,
  read:o=>`<label>Как подавать число</label>${mseg(o,"show",[["h","Иероглифами"],["p","Пиньинем"],...(canSpeak?[["a","На слух"]]:[])])}`,
  choice:(o,py=true)=>`<label>Направление</label>${seg(o,"dir",[["cz","Число → китайский"],["zc","Китайский → число"],["mix","Вперемешку"]])}
    ${py?`<label>Пиньинь в вариантах</label>${seg(o,"py",[[true,"Показывать"],[false,"Скрыть"]])}`:""}`};
const NUM_GROUPS=[["build","Сборка"],["read","Обратный"],["choice","Выбор из вариантов"]];
// form - настройки режима; withN - с «Количеством заданий» (на экране «Начать»)
function numForm(o,mode,withN){
  if(mode==="endless") return `<label>Режимы (можно несколько)</label>${mseg(o,"modes",NUM_GROUPS.map(([k,l])=>[k,k==="choice"?"Выбор":l]))}
    ${NUM_GROUPS.filter(([k])=>o.modes.includes(k)).map(([k,l])=>`<div class="etype"><div class="small"><b>${l}</b></div>${NUM_FIELDS[k](o,k==="build"&&o.modes.includes("choice")?"Пиньинь на кнопках и в вариантах":k!=="choice"||!o.modes.includes("build"))}</div>`).join("")}
    <h3 style="margin:0">Общие</h3>${SB.hand()}${soundSeg()}`;
  return (withN?`<label>Количество заданий</label>${seg(o,"n",NUM_N)}`:"")+NUM_FIELDS[mode](o)+SB.hand()+soundSeg();
}
function bindNumForm(o,root,redraw){
  const save=()=>LS.set(NUM_OPTS_KEY,o);
  $$("[data-nm]",root).forEach(b=>b.onclick=()=>{ const k=b.dataset.nm, v=b.dataset.v;
    if(o[k].includes(v)){ if(o[k].length>1) o[k]=o[k].filter(x=>x!==v); else return toast("Нужен хотя бы один вариант"); } else o[k]=[...o[k],v];
    save(); redraw(); });
  bindSeg(o,()=>{ save(); redraw(); },root);
}
export function viewNumbers(mode){
  const o=numOpt();
  const pool=numPool(o), title=mode&&(NUM_MODES.find(m=>m[0]===mode)||[])[1];
  if(mode==="cards") return viewCards(numDeck(NUM_CARDS.slice(0,11)));
  if(mode&&title&&pool.length){
    const deck=numDeck(pool), name="Числа: "+title.toLowerCase();
    // виды заданий считаются при каждом вопросе: изменения в шестерёнке действуют со следующего
    const pickType=()=>{ const t=numTypes(numOpt(),mode==="endless"?numOpt().modes:[mode]); return t[Math.floor(Math.random()*t.length)]; };
    const settings=(root,redraw)=>{ const cur=numOpt(); root.innerHTML=numForm(cur,mode,false); groupSettings(root); bindNumForm(cur,root,redraw); };
    const setup=()=>{
      const cur=numOpt();
      app.innerHTML=`<p class="small"><a href="#/numbers">← Числа</a></p><h1>${esc(name)}</h1>
        <div class="panel"><p class="muted small" style="margin-top:0">${esc(NUM_MODES.find(m=>m[0]===mode)[2])}. В занятии ${plural(pool.length,"число","числа","чисел")} (уровни - на странице «Числа»).</p>
        <div id="nform">${numForm(cur,mode,mode!=="endless")}</div>
        <div style="margin-top:20px"><button class="btn primary" id="go">Начать</button></div></div>`;
      groupSettings($("#nform")); bindNumForm(cur,$("#nform"),setup);
      $("#go").onclick=start;
    };
    const start=()=>{
      if(mode==="endless"){
        let recent=[], pending=[], seen=0;
        return runQuiz(deck,{endless:true,showType:()=>numTypes(numOpt(),numOpt().modes).length>1,settings,
          next:(i,log)=>{
            // ошибка возвращается через 2-4 задания, не больше NUM_RETURNS раз; вид задания выключили в шестерёнке - возврат другим видом
            if(log.length>seen){ const last=log[log.length-1], r=last.q.retN||0; seen=log.length;
              if(!last.ok&&r<NUM_RETURNS) pending.push({c:last.q.card,t:last.q.type,retN:r+1,at:i+2+Math.floor(Math.random()*3)}); }
            const d=pending.findIndex(x=>x.at<=i);
            if(d>=0){ const x=pending.splice(d,1)[0], q=makeNumQ(numTypes(numOpt(),numOpt().modes).includes(x.t)?x.t:pickType(),x.c); q.retN=x.retN; return q; }
            const fresh=pool.filter(c=>!recent.includes(c)), c=(fresh.length?fresh:pool)[Math.floor(Math.random()*(fresh.length||pool.length))];
            recent.push(c); if(recent.length>Math.min(5,pool.length-1)) recent.shift();
            return makeNumQ(pickType(),c); },
          onFinish:res=>renderResult(deck,res,{title:"Числа: бесконечный - итог",again:start,setup,redo:null})});
      }
      const n=+numOpt().n||10, list=[];
      while(list.length<n){ const sh=shuffle(pool); for(const c of sh){ if(list.length>=n) break; if(list[list.length-1]!==c) list.push(c); } }
      runList(deck,list.map(c=>()=>makeNumQ(pickType(),c)),{again:start,setup,title:name},{showType:()=>numTypes(numOpt(),[mode]).length>1,settings});
    };
    return setup();
  }
  // страница раздела: описание, уровни и плитки режимов (настройки режимов - внутри каждого режима)
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Числа по-китайски</h1>
    <div class="panel">
      <p class="muted small" style="margin-top:0">Числа от 0 до 100: ${esc(numHanzi(0))} ${esc(numHanzi(3))} ${esc(numHanzi(10))} ${esc(numHanzi(13))} ${esc(numHanzi(30))} ${esc(numHanzi(35))} ${esc(numHanzi(100))}. Задания составляются автоматически. Настройки каждого режима - перед началом и под шестерёнкой во время занятия.</p>
      <label>Уровни (можно несколько)</label>${mseg(o,"lv",NUM_LEVELS.map(([k,l])=>[k,l]))}
      <p class="muted small" style="margin:6px 0 0">В занятии ${plural(pool.length,"число","числа","чисел")}.</p>
    </div>
    <div class="modes" id="nummodes">${NUM_MODES.map(([m,l,d])=>`<a class="panel mode" href="#/numbers/${m}"><b>${l}${tipBtn("num-"+m)}</b><span class="muted small">${d}</span></a>`).join("")}</div>`;
  groupSettings($(".panel",app));
  bindNumForm(o,$(".panel",app),()=>viewNumbers());
}
