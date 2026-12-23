import { closeSheet, openSheet } from "./ui.js";
import { esc, plural } from "./util.js";

/* ---------- Набор изменён на другом устройстве ----------
   Вопрос перед сохранением правки. theirs - свежая версия набора (null - набор удалён), mine - описание своей правки, saveLabel и
   openLabel - подписи кнопок. Возвращает "mine", "theirs" или null (закрыли - остаёмся в правке, ничего не потеряно). */
export function askConflict({theirs, mine="", saveLabel="Сохранить мою версию", openLabel="Открыть новую версию"}){
  return new Promise(done=>{
    const answer=v=>{ closeSheet(); done(v); };
    openSheet(root=>{
      root.innerHTML=(theirs?`<p>Пока вы правили, набор «${esc(theirs.title)}» изменили на другом устройстве или в другой вкладке. Ваша правка ещё не сохранена.</p>
        <p class="small">Сейчас в наборе: ${plural(theirs.cards.length,"карточка","карточки","карточек")}${theirs.updatedAt?`, изменён ${new Date(theirs.updatedAt).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}`:""}.${mine?" "+mine:""}</p>`
        :`<p>Этот набор удалили на другом устройстве или в другой вкладке. Ваша правка ещё не сохранена.</p>`)
        +`<div class="row" style="margin-top:14px"><button class="btn primary" type="button" id="cfm">${theirs?saveLabel:"Всё равно сохранить"}</button>
          <button class="btn" type="button" id="cft">${theirs?openLabel:"Не сохранять"}</button></div>`;
      root.querySelector("#cfm").onclick=()=>answer("mine"); root.querySelector("#cft").onclick=()=>answer("theirs");
    },()=>done(null),{title:theirs?"Набор изменился":"Набор удалён",note:"",x:true});
  });
}
