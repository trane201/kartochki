import { toneable } from "../pinyin.js";
import { trainer } from "../quiz.js";
import { canSpeak } from "../tts.js";
import { SB, hasCJK, modeHead, needTwo, optsSeg, seg } from "../ui.js";
import { app } from "../util.js";

/* ---------- Режим «Тест» ---------- */
export function viewTest(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const withPron=new Set(deck.cards.filter(c=>c.p).map(c=>c.p)).size>=2;
  trainer(deck,{title:"Тест",key:"kartochki_test_opts",defaults:{dir:"td"},
    types:o=>o.dir==="mix"?["td","dt",...(withPron?["tp","pt"]:[])]:[(o.dir==="tp"||o.dir==="pt")&&!withPron?"td":o.dir],
    form:o=>`<label>Что спрашивать</label>${seg(o,"dir",[["td","Иероглиф → перевод"],["dt","Перевод → иероглиф"],...(withPron?[["tp","Иероглиф → пиньинь"],["pt","Пиньинь → иероглиф"]]:[]),["mix","Вперемешку"]])}
      ${SB.showPron(deck)}${SB.sayAsk()}${optsSeg()}`});
}
/* ---------- Режим «Ввод ответа» ---------- */
export function viewWrite(deck){
  const hasP=deck.cards.some(c=>c.p);
  trainer(deck,{title:"Ввод ответа",key:"kartochki_write_opts2",defaults:{dir:hasP?"wtp":"wdt",tonesReq:true},tonesReq:o=>o.tonesReq,
    types:o=>[o.dir==="wtp"&&!hasP?"wdt":o.dir],
    form:o=>`<label>Что спрашивать</label>${seg(o,"dir",[...(hasP?[["wtp","Иероглиф → пиньинь"]]:[]),["wdt","Перевод → иероглиф"],["wtd","Иероглиф → перевод"]])}
      ${o.dir==="wtp"?SB.tonesReq(o):""}
      ${o.dir==="wtd"?SB.showPron(deck):""}`});
}
/* ---------- Режим «Аудирование» ---------- */
export function viewListen(deck){
  if(!canSpeak){ app.innerHTML=modeHead(deck,"Аудирование")+`<div class="panel">Этот браузер не умеет озвучивать текст. Попробуйте Safari на iPhone или Chrome на компьютере.</div>`; return; }
  if(deck.cards.length<2) return needTwo(deck);
  trainer(deck,{title:"Аудирование",key:"kartochki_listen_opts2",defaults:{ans:"lt"},types:o=>[o.ans],
    intro:"Сайт произносит слово, а вы выбираете, что прозвучало. Включите звук на телефоне.",
    form:o=>`<label>Что выбирать</label>${seg(o,"ans",[["lt",hasCJK(deck.cards)?"Иероглиф":"Слово"],["ld","Перевод"]])}${optsSeg()}`});
}
/* ---------- Тренажёр тонов ---------- */
export function viewTones(deck){
  if(!deck.cards.some(toneable)){ app.innerHTML=modeHead(deck,"Тоны")+`<div class="panel">В наборе нет карточек с пиньинем, где указаны тоны. Добавьте пиньинь в формате <code>dīng</code> или <code>ding1</code>.</div>`; return; }
  trainer(deck,{title:"Тоны",key:"kartochki_tones_opts",defaults:{},types:()=>["tone"],
    intro:"Показывается иероглиф и несколько вариантов пиньиня, которые отличаются только тонами. Выберите правильный.",
    form:()=>`${SB.toneSound()}${SB.toneColors()}${optsSeg()}
      <p class="muted small" style="margin:6px 0 0">У односложного слова бывает не больше 4 вариантов тонов.</p>`});
}
