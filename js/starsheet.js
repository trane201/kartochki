/* ---------- Окна со списками звёздочек (загружаются при первом открытии) ----------
   openStarSheet - в какие списки входит карточка (удержание звёздочки, правая кнопка мыши, «Другой список» в плашке);
   openLists - все списки: создать, переименовать, порядок, удалить (кнопка «Списки» на главной и странице набора). Данные - stars.js. */
import { softRefresh } from "./router.js";
import { flushSaves } from "./saver.js";
import { LIST_NAME_MAX, MAIN, MAX_LISTS, addList, dropList, extraLists, listName, moveList, renameList, starLists } from "./stars.js";
import { openSheet } from "./ui.js";
import { $, $$, esc, icon, plural, toast } from "./util.js";

const CHECK=icon("M5 13l4.5 4.5L19 7"), CROSS=icon("M6 6l12 12M18 6L6 18"), PEN=icon("M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z"), UP=icon("M12 19V5M6 11l6-6 6 6"), DOWN=icon("M12 5v14M6 13l6 6 6-6");
const form=(value,ok)=>`<form class="slform" autocomplete="off"><input type="text" maxlength="${LIST_NAME_MAX}" placeholder="Название списка" aria-label="Название списка" value="${esc(value)}"><button class="btn primary">${ok}</button></form><p class="slerr small" role="alert"></p>`;
// форма названия: сохранено - save() вернула "", иначе - текст ошибки под полем; Esc - отмена
function wireForm(root,save,cancel){
  const f=$(".slform",root); if(!f) return; const i=$("input",f); i.focus(); i.select();
  f.onsubmit=e=>{ e.preventDefault(); const err=save(i.value); if(err){ $(".slerr",root).textContent=err; i.focus(); } };
  f.onkeydown=e=>{ if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation(); cancel(); } };
}
const newBtn=()=>extraLists().length<MAX_LISTS?`<button class="btn slnew" id="slnew">+ Новый список</button>`:`<p class="muted small">Списков может быть не больше ${MAX_LISTS}.</p>`;

/* paint - перерисовать звёздочку, из которой открыли панель */
export function openStarSheet(deck,c,paint){
  let adding=!extraLists().length;   // дополнительных списков ещё нет - сразу предлагаем создать
  openSheet((root,redraw)=>{
    root.innerHTML=`<div class="sllist">${starLists().map(l=>{ const on=deck.isStar(c,l.id);
      return `<button class="slrow" role="checkbox" aria-checked="${on}" data-l="${l.id}"><span class="slck">${on?CHECK:""}</span><span class="sln">${esc(l.name)}</span></button>`; }).join("")}</div>
      ${adding?`<p class="muted small slhint">Новый список - например, «Глаголы» или «К экзамену»</p>${form("","Создать")}`:newBtn()}`;
    $$("[data-l]",root).forEach(b=>{ b.onclick=()=>{ const on=deck.toggleStar(c,b.dataset.l); b.setAttribute("aria-checked",String(on)); $(".slck",b).innerHTML=on?CHECK:""; paint(); }; });
    const n=$("#slnew",root); if(n) n.onclick=()=>{ adding=true; redraw(); };
    wireForm(root,v=>{ const r=addList(v); if(r.err) return r.err;
      deck.toggleStar(c,r.id); adding=false; paint(); redraw(); toast(`Добавлено в «${listName(r.id)}»`); return ""; },()=>{ adding=false; redraw(); });
  },paint,{title:"В каких списках",note:`Карточка «${esc(c.t)}»`});
}

/* counts - сколько карточек в каждом списке (stars.js starCounter) */
export function openLists(counts){
  let edit=null, changed=false;   // edit: id списка или "new"
  openSheet((root,redraw)=>{
    const go=f=>{ f(); changed=true; redraw(); }, ls=extraLists(), n=id=>`<span class="muted small sln2">${plural(counts[id]||0,"карточка","карточки","карточек")}</span>`;
    const row=(l,k)=>`<div class="slrow" data-l="${l.id}"><span class="sln">${esc(l.name)}${n(l.id)}</span><span class="slacts">
        <button class="iconb" data-up aria-label="Выше: ${esc(l.name)}" title="Выше"${k?"":" disabled"}>${UP}</button><button class="iconb" data-down aria-label="Ниже: ${esc(l.name)}" title="Ниже"${k<ls.length-1?"":" disabled"}>${DOWN}</button>
        <button class="iconb" data-pen aria-label="Переименовать: ${esc(l.name)}" title="Переименовать">${PEN}</button><button class="iconb" data-drop aria-label="Удалить: ${esc(l.name)}" title="Удалить">${CROSS}</button></span></div>`;
    root.innerHTML=`<div class="sllist"><div class="slrow"><span class="sln">${esc(listName(MAIN))}${n(MAIN)}</span><span class="badge">основной</span></div>
      ${ls.map((l,k)=>edit===l.id?`<div class="sledit">${form(l.name,"Сохранить")}</div>`:row(l,k)).join("")}</div>
      ${edit==="new"?form("","Создать"):newBtn()}`;
    $$(".slrow[data-l]",root).forEach(r=>{ const id=r.dataset.l, l=ls.find(x=>x.id===id), on=(q,f)=>{ $(q,r).onclick=f; };
      const shift=(d,q)=>go(()=>{ moveList(id,d); requestAnimationFrame(()=>{ const b=$(`.slrow[data-l="${id}"] ${q}`); if(b&&!b.disabled) b.focus({preventScroll:true}); }); });
      on("[data-up]",()=>shift(-1,"[data-up]")); on("[data-down]",()=>shift(1,"[data-down]"));
      on("[data-pen]",()=>{ edit=id; redraw(); });
      on("[data-drop]",()=>{ if(confirm(`Удалить список «${l.name}»?\n\nСами карточки останутся в наборах - пропадут только отметки этого списка.`)) go(()=>{ flushSaves(); dropList(id); }); }); });
    const b=$("#slnew",root); if(b) b.onclick=()=>{ edit="new"; redraw(); };
    if(edit) wireForm(root,v=>{ const err=edit==="new"?addList(v).err:renameList(edit,v); if(err) return err; go(()=>{ edit=null; }); return ""; },()=>{ edit=null; redraw(); });
  },()=>{ if(changed) softRefresh(); },{title:"Списки звёздочек",note:"Карточка может быть сразу в нескольких списках. Удерживайте ☆ у карточки, чтобы их выбрать."});
}
