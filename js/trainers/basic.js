import { isZhCard } from "../hanzi.js";
import { labels } from "../kinds.js";
import { toneable } from "../pinyin.js";
import { QT, hasP, trainer } from "../quiz.js";
import { canHear, canSpeak } from "../tts.js";
import { HZ_OFF_NOTE, SB, hasCJK, modeHead, needTwo, optsSeg, seg } from "../ui.js";
import { app } from "../util.js";

/* ---------- Режим «Тест» ---------- */
export function viewTest(deck){
  if(deck.cards.length<2) return needTwo(deck);
  const withPron=new Set(deck.cards.filter(hasP).map(c=>c.p)).size>=2, L=labels(deck.kind);
  trainer(deck,{title:"Тест",key:"kartochki_test_opts",defaults:{dir:"td"},
    types:o=>o.dir==="mix"?["td","dt",...(withPron?["tp","pt"]:[])]:[(o.dir==="tp"||o.dir==="pt")&&!withPron?"td":o.dir],
    form:o=>`<label>Что спрашивать</label>${seg(o,"dir",[["td",`${L.T} → ${L.d}`],["dt",`${L.D} → ${L.t}`],...(withPron?[["tp",`${L.T} → ${L.p}`],["pt",`${L.P} → ${L.t}`]]:[]),["mix","Вперемешку"]])}
      ${SB.showPron(deck)}${SB.sayAsk()}${optsSeg()}`});
}
/* ---------- Режим «Ввод ответа» ---------- */
export function viewWrite(deck){
  const withP=deck.cards.some(hasP), L=labels(deck.kind);
  // «ввод иероглифа» недоступен, если ни одной карточке он не подходит (китайские при выключенном вводе иероглифов)
  const off=t=>!deck.cards.some(QT[t].need), wdtOff=()=>off("wdt");
  // сохранённый вид не подходит набору - ближайший обычный
  const dir=o=>{ let d=o.dir; if(d==="w2td"&&off(d)) d="wtd"; if(d==="w2dt"&&off(d)||d==="wtp"&&!withP) d="wdt"; return d==="wdt"&&wdtOff()?(withP?"wtp":"wtd"):d; };
  trainer(deck,{title:"Ввод ответа",key:"kartochki_write_opts2",defaults:{dir:withP?"wtp":"wdt",tonesReq:true},tonesReq:o=>o.tonesReq,
    types:o=>[dir(o)],
    form:o=>`<label>Что спрашивать</label>${seg({dir:dir(o)},"dir",[...(withP?[["wtp",`${L.T} → ${L.p}`]]:[]),["wdt",`${L.D} → ${L.t}`,wdtOff()],["wtd",`${L.T} → ${L.d}`],
        ...(withP?[["w2td",`${L.T} → ${L.p} и ${L.d}`],["w2dt",`${L.D} → ${L.t} и ${L.p}`,off("w2dt")]]:[])])}
      ${wdtOff()||withP&&off("w2dt")?HZ_OFF_NOTE:""}
      ${["wtp","w2td","w2dt"].includes(dir(o))?SB.tonesReq(o,deck):""}
      ${dir(o)==="wtd"?SB.showPron(deck):""}${SB.hzInput(deck)}`});
}
/* ---------- Режим «Аудирование» ---------- */
export function viewListen(deck){
  if(!canSpeak){ app.innerHTML=modeHead(deck,"Аудирование")+`<div class="panel">Этот браузер не умеет озвучивать текст. Попробуйте Safari на iPhone или Chrome на компьютере.</div>`; return; }
  if(!deck.cards.some(canHear)){ app.innerHTML=modeHead(deck,"Аудирование")+`<div class="panel">${deck.kind==="none"?"Для наборов «Не язык» аудирования нет.":"Нет голоса для языка этого набора. Добавьте голос в настройках речи системы и перезапустите браузер."}</div>`; return; }
  if(deck.cards.length<2) return needTwo(deck);
  trainer(deck,{title:"Аудирование",key:"kartochki_listen_opts2",defaults:{ans:"lt"},types:o=>[o.ans],
    intro:"Сайт произносит слово, а вы выбираете, что прозвучало. Включите звук на телефоне.",
    form:o=>`<label>Что выбирать</label>${seg(o,"ans",[["lt",deck.kind==="zh"&&hasCJK(deck.cards)?"Иероглиф":"Слово"],["ld","Перевод"]])}${optsSeg()}`});
}
/* ---------- Тренажёр тонов ---------- */
export function viewTones(deck){
  if(!deck.cards.some(c=>isZhCard(c)&&toneable(c))){ app.innerHTML=modeHead(deck,"Тоны")+`<div class="panel">В наборе нет карточек с пиньинем, где указаны тоны. Добавьте пиньинь в формате <code>dīng</code> или <code>ding1</code>.</div>`; return; }
  trainer(deck,{title:"Тоны",key:"kartochki_tones_opts",defaults:{},types:()=>["tone"],
    intro:"Показывается иероглиф и несколько вариантов пиньиня, которые отличаются только тонами. Выберите правильный.",
    form:()=>`${SB.toneSound(deck)}${SB.toneColors(deck)}${optsSeg()}
      <p class="muted small" style="margin:6px 0 0">У односложного слова бывает не больше 4 вариантов тонов.</p>`});
}
