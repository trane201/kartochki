import { NUM_CARDS, NUM_LEVELS, NUM_OPTS_KEY, makeNumQ, numHanzi, numOpt, numPool } from "../numbers.js";
import { renderResult, runList, runQuiz } from "../quiz.js";
import { viewCards } from "../trainers/cards.js";
import { canSpeak } from "../tts.js";
import { SB, bindSeg, groupSettings, seg, soundSeg, tipBtn } from "../ui.js";
import { $, $$, LS, app, esc, plural, shuffle, toast } from "../util.js";

export function numDeck(cards){ const known=new Set();
  return {title:"Числа",back:"#/numbers",backLabel:"К числам",testHref:"#/numbers/choice",cards,idsStr:"numbers",q:"",noStar:true,progs:{},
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
export function viewNumbers(mode){
  const o=numOpt(), save=()=>LS.set(NUM_OPTS_KEY,o);
  const pool=numPool(o), title=mode&&(NUM_MODES.find(m=>m[0]===mode)||[])[1];
  if(mode==="cards") return viewCards(numDeck(NUM_CARDS.slice(0,11)));
  if(mode&&title&&pool.length){
    const deck=numDeck(pool);
    const pickTypes=()=>numTypes(o,mode==="endless"?o.modes:[mode]);
    const setup=()=>{ location.hash="#/numbers"; };
    if(mode==="endless"){
      const types=pickTypes(); let recent=[], pending=[], seen=0;
      return runQuiz(deck,{endless:true,showType:types.length>1,
        next:(i,log)=>{
          if(log.length>seen){ const last=log[log.length-1]; seen=log.length; if(!last.ok) pending.push({c:last.q.card,t:last.q.type,at:i+2+Math.floor(Math.random()*3)}); }
          const d=pending.findIndex(x=>x.at<=i); if(d>=0){ const x=pending.splice(d,1)[0]; return makeNumQ(x.t,x.c); }
          const fresh=pool.filter(c=>!recent.includes(c)), c=(fresh.length?fresh:pool)[Math.floor(Math.random()*(fresh.length||pool.length))];
          recent.push(c); if(recent.length>Math.min(5,pool.length-1)) recent.shift();
          return makeNumQ(types[Math.floor(Math.random()*types.length)],c); },
        onFinish:res=>renderResult(deck,res,{title:"Числа: бесконечный - итог",again:()=>viewNumbers("endless"),setup,redo:null})});
    }
    const start=()=>{ const types=pickTypes(), n=+o.n||10, list=[];
      while(list.length<n){ const sh=shuffle(pool); for(const c of sh){ if(list.length>=n) break; if(list[list.length-1]!==c) list.push(c); } }
      runList(deck,list.map(c=>()=>makeNumQ(types[Math.floor(Math.random()*types.length)],c)),{again:start,setup,title:"Числа: "+title.toLowerCase()},{showType:types.length>1}); };
    return start();
  }
  // страница раздела: настройки и режимы
  const mseg=(key,vals)=>`<span class="seg">${vals.map(([v,l])=>`<button type="button" data-nm="${key}" data-v="${v}" class="${o[key].includes(v)?"on":""}">${l}</button>`).join("")}</span>`;
  app.innerHTML=`<p class="small"><a href="#/">← Все наборы</a></p><h1>Числа по-китайски</h1>
    <div class="panel">
      <p class="muted small" style="margin-top:0">Числа от 0 до 100: ${esc(numHanzi(0))} ${esc(numHanzi(3))} ${esc(numHanzi(10))} ${esc(numHanzi(13))} ${esc(numHanzi(30))} ${esc(numHanzi(35))} ${esc(numHanzi(100))}. Задания составляются автоматически.</p>
      <label>Уровни (можно несколько)</label>${mseg("lv",NUM_LEVELS.map(([k,l])=>[k,l]))}
      <p class="muted small" style="margin:6px 0 0">В занятии ${plural(pool.length,"число","числа","чисел")}.</p>
      <label>Пиньинь на кнопках и в вариантах</label>${seg(o,"py",[[true,"Показывать"],[false,"Скрыть"]])}
      <label>Обратный режим: как подавать число</label>${mseg("show",[["h","Иероглифами"],["p","Пиньинем"],...(canSpeak?[["a","На слух"]]:[])])}
      <label>Выбор из вариантов</label>${seg(o,"dir",[["cz","Число → китайский"],["zc","Китайский → число"],["mix","Вперемешку"]])}
      <label>Количество заданий</label>${seg(o,"n",[["10","10"],["20","20"],["30","30"]])}
      ${SB.hand()}
      <label>Бесконечный: какие режимы</label>${mseg("modes",[["build","Сборка"],["read","Обратный"],["choice","Выбор"]])}
      ${soundSeg()}
    </div>
    <div class="modes" id="nummodes">${NUM_MODES.map(([m,l,d])=>`<a class="panel mode" href="#/numbers/${m}"><b>${l}${tipBtn("num-"+m)}</b><span class="muted small">${d}</span></a>`).join("")}</div>`;
  groupSettings($(".panel",app));
  $$("[data-nm]").forEach(b=>b.onclick=()=>{ const k=b.dataset.nm, v=b.dataset.v;
    if(o[k].includes(v)){ if(o[k].length>1) o[k]=o[k].filter(x=>x!==v); else return toast("Нужен хотя бы один вариант"); } else o[k]=[...o[k],v];
    save(); viewNumbers(); });
  bindSeg(o,()=>{ save(); viewNumbers(); });
}

