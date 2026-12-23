import { dailyTile } from "../daily.js";
import { progDue } from "../deck.js";
import { backupAll, restoreBackup } from "../backup.js";
import { setKind, setLabel } from "../kinds.js";
import { pHtml, pinyinKey } from "../pinyin.js";
import { alive, hs, route, setHs } from "../router.js";
import { settings } from "../settings.js";
import { isAdmin, store, user } from "../state.js";
import { openFeedback } from "../router.js";
import { statsReady } from "../stats.js";
import { PH_PROG, getSetC, localProg, mySetsC, sharedSetsC } from "../store.js";
import { ALL_MODES, STAR_MODES, betaToggle, demoNote, loading, tipBtn } from "../ui.js";
import { $, $$, SEARCH_MAX, app, errText, esc, plural, toast, today } from "../util.js";

/* ---------- Главная ---------- */
export let homeSel=null, homeGm=null, homeGs=false;   // homeSel: null - обычный режим, Set - выбор наборов; homeGm - режим, homeGs - «только ★»
export const saveHomeState=()=>setHs({selMode:!!homeSel,sel:homeSel?[...homeSel]:[],gm:homeGm,gs:homeGs});
export async function viewHome(fromRoute){
  if(fromRoute){ const hst=hs(); homeSel=hst.selMode?new Set(hst.sel||[]):null; homeGm=hst.gm||null; homeGs=!!hst.gs; }   // при «назад» - как было
  const keepY=fromRoute?0:scrollY;   // перерисовка при выборе наборов не прыгает наверх
  const localSt=localProg.list();
  if(!user){
    app.innerHTML=`<div class="panel center" style="padding:32px 20px">
      <h1>Учите с карточками и тестами</h1>
      <p class="muted">Слова любого языка, термины, определения: вставьте список «слово - перевод», учите на телефоне и компьютере, делитесь ссылкой.</p>
      <div class="row" style="justify-content:center;margin-top:16px"><a class="btn primary" href="#/login">Войти или зарегистрироваться</a><a class="btn" href="#/help">Как пользоваться</a></div>
    </div>${localSt.length?`<h2>Открытые по ссылке</h2><div class="grid">${localSt.map(studyCard).join("")}</div>`:""}`;
    bindRemove(); return;
  }
  loading(); const lv=alive();
  const [mine,studying,sh,,php]=await Promise.all([mySetsC(),store.studying(),user&&!store.demo?sharedSetsC():[],statsReady,store.getProgress(PH_PROG)]);
  const ids=new Set(mine.map(s=>s.id));
  const shared=sh.filter(s=>!ids.has(s.id)).sort((a,b)=>(a.folder||"").localeCompare(b.folder||"","ru")||a.title.localeCompare(b.title,"ru"));
  const shIds=new Set(shared.map(s=>s.id));
  const other=studying.filter(s=>!ids.has(s.id)&&!shIds.has(s.id)&&s.title).sort((a,b)=>(b.opened||0)-(a.opened||0));
  // наборы, открытые по ссылке: загружаем, чтобы не считать удалённые наборы и карточки; недоступные помечаем
  const otherSets=(await Promise.all(other.map(s=>getSetC(s.id,true)))); other.forEach((s,k)=>{ s.gone=otherSets[k]===null; });
  if(!lv()) return;
  const avail=otherSets.filter(Boolean);
  if(isAdmin()) mine.filter(s=>s.shared!==true).forEach(s=>store.saveSet(s).catch(e=>console.warn("набор администратора",s.id,e)));   // старые наборы администратора делаем общими
  // к повторению сегодня: по прогрессу всех наборов
  const t=today(), stMap=Object.fromEntries(studying.map(x=>[x.id,x]));
  let due=0;
  [...mine,...shared,...avail].forEach(s=>{ const pr=stMap[s.id]||{}; s.cards.forEach(c=>{ if(progDue(pr,c.id,t)) due++; }); });
  const anySrs=studying.some(x=>(x.srs&&Object.keys(x.srs).length)||(settings.beta&&x.fsrs&&Object.keys(x.fsrs).length));
  let stars=0;
  [...mine,...shared,...avail].forEach(s=>{ const sr=new Set(stMap[s.id]?.starred||[]); s.cards.forEach(c=>{ if(sr.has(c.id)) stars++; }); });
  // китайские подсказки и «Числа по-китайски» - только если у пользователя есть китайские наборы (свои, открытые или изучаемые общие)
  const hasZh=[...mine,...avail,...shared.filter(x=>stMap[x.id])].some(x=>setKind(x)==="zh"), anyZh=hasZh||shared.some(x=>setKind(x)==="zh");
  const sel=homeSel;
  const allIds=[...shared,...mine,...other.filter(s=>!s.gone)].map(s=>s.id);   // для «Выбрать все»
  // папки
  const groupsAll={};
  const groupHtml=(list,pref)=>{ const groups={}; list.forEach(s=>{ const f=(s.folder||"").trim(); (groups[f]=groups[f]||[]).push(s); });
    const names=Object.keys(groups).filter(Boolean).sort((a,b)=>a.localeCompare(b,"ru")); if(groups[""]) names.push("");
    names.forEach(f=>groupsAll[pref+":"+f]=groups[f]);
    const useFolders=names.length>1||(names.length===1&&names[0]!=="");
    return useFolders?names.map(f=>`<div class="folder-h"><h3 style="margin:18px 0 8px">${f?esc(f):"Без папки"}</h3>${sel?`<a href="#" class="small" data-selfolder="${esc(pref+":"+f)}">выбрать всю папку</a>`:""}</div>
      <div class="grid">${groups[f].map(setTile).join("")}</div>`).join(""):`<div class="grid">${list.map(setTile).join("")}</div>`; };
  const setTile=s=>{ const pr=stMap[s.id]||{}; const d=s.cards.filter(c=>progDue(pr,c.id,t)).length;
    return `<a class="panel setcard ${sel&&sel.has(s.id)?"sel":""}" href="#/set/${s.id}" data-id="${s.id}">${sel?`<span class="chk"></span>`:""}
      <b>${esc(s.title)}</b><span class="muted small">${plural(s.cards.length,"карточка","карточки","карточек")}</span>
      <span class="badge kind">${setLabel(s)}</span>${s.shared?` <span class="badge">общий</span>`:s.public?` <span class="badge">по ссылке</span>`:""}${d?` <span class="badge warn">повторить ${d}</span>`:""}</a>`; };
  app.innerHTML=`${demoNote()}
    <div class="row" style="justify-content:space-between"><h1>${shared.length?"Наборы":"Мои наборы"}</h1>
      <div class="row">${mine.length+other.length+shared.length>1?`<button class="btn" id="selmode">${sel?"Отменить выбор":"Выбрать несколько"}</button>`:""}<a class="btn" href="#/import" id="impbtn">Импорт наборов</a><a class="btn primary" href="#/new">+ Новый набор</a></div></div>
    ${betaToggle()}
    ${due?`<a class="panel row" href="#/study/all/review" style="justify-content:space-between;margin-bottom:14px;color:var(--text)"><span><b>Повторение на сегодня</b><br><span class="muted small">${plural(due,"карточка ждёт","карточки ждут","карточек ждут")} повторения во всех наборах</span></span><span class="btn primary">Начать</span></a>`
      :anySrs?`<div class="note">На сегодня всё повторено. Новые карточки можно добавить в повторение на странице набора.</div>`:""}
    ${dailyTile()}${hasZh?numbersTile()+phrasesTile(phDueN(php,t)):""}
    ${stars?`<div class="panel row" style="justify-content:space-between;margin-bottom:14px"><span>★ Отмеченные карточки: <b>${stars}</b>${tipBtn("star")}</span><span class="row" style="gap:6px">${STAR_MODES.map(([m,l])=>`<a class="btn small" href="#/study/all/${m}/star">${l}</a>`).join("")}</span></div>`:""}
    ${mine.length+other.length+shared.length?`<input type="search" id="q" placeholder="Поиск по всем карточкам" style="margin-bottom:6px"><div id="sr"></div>`:""}
    <div id="sets">${shared.length?`<h2>Общие наборы</h2>${groupHtml(shared,"s")}<h2 style="margin-top:30px">Мои наборы</h2>`:""}
      ${mine.length?groupHtml(mine,"m")
      :`<div class="panel muted">${shared.length?"Здесь появятся ваши собственные наборы. Общие наборы выше можно учить и без них.":"Пока нет наборов. Нажмите «Новый набор» и вставьте список слов."}</div>`}
    ${other.length?`<h2>Открытые по ссылке</h2><div class="grid">${other.map(studyCard).join("")}</div>`:""}</div>
    ${footLinks()}
    ${mine.length?`<div class="row" style="margin-top:14px"><span class="muted small">Резервная копия всех наборов и прогресса:</span><button class="btn small" id="bk">Скачать</button><button class="btn small" id="rsb">Восстановить из файла</button><input type="file" id="rsf" accept=".json,application/json" hidden></div>`:""}
    ${sel?`<div class="selbar"><span class="small muted">Выбрано: ${sel.size}</span><button class="btn small" id="selall">${allIds.every(id=>sel.has(id))?"Снять все":"Выбрать все"}</button><select id="gm" style="width:auto;padding:8px 10px">${ALL_MODES.filter(([m])=>m!=="tones"||anyZh).map(([m,l])=>`<option value="${m}" ${m===homeGm?"selected":""}>${l}</option>`).join("")}</select>
      <label class="small" style="display:inline-flex;gap:6px;align-items:center;margin:0;font-weight:400"><input type="checkbox" id="gs" ${homeGs?"checked":""}> только ★</label>
      <button class="btn small primary" id="gogo" ${sel.size?"":"disabled"}>Начать</button></div>`:""}`;
  bindRemove();
  const sm=$("#selmode"); if(sm) sm.onclick=()=>{ homeSel=homeSel?null:new Set(); saveHomeState(); viewHome(); };
  if(sel){
    $$(".setcard").forEach(a=>a.onclick=e=>{ e.preventDefault(); const id=a.dataset.id; sel.has(id)?sel.delete(id):sel.add(id); saveHomeState(); viewHome(); });
    const sa=$("#selall"); if(sa) sa.onclick=()=>{ if(allIds.every(id=>sel.has(id))) sel.clear(); else allIds.forEach(id=>sel.add(id)); saveHomeState(); viewHome(); };
    $$("[data-selfolder]").forEach(a=>a.onclick=e=>{ e.preventDefault(); (groupsAll[a.dataset.selfolder]||[]).forEach(s=>sel.add(s.id)); saveHomeState(); viewHome(); });
    const gm=$("#gm"), gs=$("#gs");
    if(gm){ if(!homeGm) homeGm=gm.value; gm.onchange=()=>{ homeGm=gm.value; saveHomeState(); }; }
    if(gs) gs.onchange=()=>{ homeGs=gs.checked; saveHomeState(); };
    const gg=$("#gogo"); if(gg) gg.onclick=()=>{ const ids=[...sel].join(","); homeGm=gm.value; homeGs=gs.checked; saveHomeState(); setHs({scroll:Math.round(scrollY)});
      location.hash=`#/study/${ids}/${homeGm}${homeGs?"/star":""}`; };
  }
  if(keepY) window.scrollTo(0,keepY);
  bindFootLinks();
  // приветствие (один раз) или «Что нового» - только на главной, когда она показана
  if(fromRoute&&!sel) import("../onboard.js").then(m=>{ if(lv()) m.maybeOnboard({hasSets:mine.length>0,hasShared:shared.length>0}); }).catch(e=>console.warn("приветствие",e));
  const q=$("#q"); if(q){ let tm; q.oninput=()=>{ clearTimeout(tm); tm=setTimeout(()=>search(q.value,[...mine,...shared],other),150); }; }
  const bk=$("#bk"); if(bk) bk.onclick=()=>backupAll().catch(e=>toast(`Не удалось сделать копию: ${errText(e)}`));
  const rsb=$("#rsb"); if(rsb){ rsb.onclick=()=>$("#rsf").click(); $("#rsf").onchange=e=>{ const f=e.target.files[0]; if(f) restoreBackup(f).catch(x=>toast(`Не удалось восстановить: ${errText(x)}`)); }; }
}
// ссылки внизу главной и статистики: помощь, обратная связь, у администратора - сообщения
export const footLinks=()=>`<div class="row footlinks" style="margin-top:30px"><a class="btn small ghost" href="#/help">Как пользоваться</a><button class="btn small ghost" type="button" id="fbopen">Сообщить об ошибке / предложить идею</button>${isAdmin()?`<a class="btn small ghost" href="#/admin" id="fbadmin">Администрирование</a>`:""}</div>`;
export const bindFootLinks=()=>{ const b=$("#fbopen"); if(b) b.onclick=openFeedback; };
export const numbersTile=()=>`<a class="panel row numtile" href="#/numbers"><span class="numglyph">一二三</span><span style="flex:1"><b>Числа по-китайски</b>${tipBtn("numbers")}<br><span class="muted small">0-100: карточки, сборка, на слух, выбор</span></span><span class="btn">Открыть</span></a>`;
// «Предложения»: на плитке - сколько предложений ждёт повторения (в общий счётчик «Повторение на сегодня» не входят)
const phDueN=(p,t)=>{ if(!p) return 0; const ids=new Set([...Object.keys(p.srs||{}),...Object.keys(p.fsrs||{})]); let n=0; ids.forEach(id=>{ if(progDue(p,id,t)) n++; }); return n; };
export const phrasesTile=due=>`<a class="panel row numtile" href="#/phrases" id="phtile"><span class="numglyph">我是</span><span style="flex:1"><b>Предложения</b>${tipBtn("phrases")}<br><span class="muted small">${due?`<span class="badge warn">к повторению: ${due}</span>`:"Сборка, перевод, на слух, ответ на реплику"}</span></span><span class="btn">Открыть</span></a>`;
export const studyCard=s=>`<a class="panel setcard ${homeSel&&homeSel.has(s.id)?"sel":""}" href="#/set/${s.id}" data-id="${s.id}">${homeSel?`<span class="chk"></span>`:`<button class="x" data-rm="${s.id}" title="Убрать из списка">×</button>`}
  <b>${esc(s.title||"Набор")}</b><span class="muted small">${s.gone?`<span class="badge warn">недоступен</span> автор удалил набор или закрыл ссылку`:`выучено ${(s.known||[]).length}`}</span></a>`;
export function bindRemove(){ $$("[data-rm]").forEach(b=>b.onclick=async e=>{ e.preventDefault(); e.stopPropagation(); await store.removeStudying(b.dataset.rm); route(); }); }

/* ---------- Поиск по всем карточкам ---------- */
export async function search(qs, mine, other){
  const box=$("#sr"), sets=$("#sets"); if(!box) return;
  const q=qs.trim().toLowerCase();
  if(!q){ box.innerHTML=""; sets.style.display=""; return; }
  sets.style.display="none";
  const all=[...mine, ...(await Promise.all(other.map(s=>getSetC(s.id,true)))).filter(Boolean)];
  const qp=pinyinKey(q,false).replace(/\|/g,""), res=[];
  for(const s of all) for(const c of s.cards){
    const hit=c.t.toLowerCase().includes(q)||c.d.toLowerCase().includes(q)||(c.p&&(c.p.toLowerCase().includes(q)||(qp.length>=2&&pinyinKey(c.p,false).replace(/\|/g,"").includes(qp))));
    if(hit){ res.push({s,c}); if(res.length>=SEARCH_MAX) break; }
  }
  if($("#q")?.value.trim().toLowerCase()!==q) return;
  box.innerHTML=res.length?`<div class="panel" style="padding:4px">${res.map(({s,c})=>`<a class="sres" href="#/set/${s.id}"><b>${esc(c.t)}</b>${c.p&&setKind(s)!=="none"?` <span class="pron" style="font-size:14px">${pHtml({...c,kind:setKind(s)})}</span>`:""} - ${esc(c.d)}<br><span class="muted small">${esc(s.title)}</span></a>`).join("")}</div>`
    :`<div class="panel muted">Ничего не найдено</div>`;
}

