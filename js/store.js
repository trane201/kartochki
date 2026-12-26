import { capPatch, normProg, checkProg, dupIds, takeMiss } from "./progfix.js";
import { flushOtherTabs } from "./saver.js";
import { sizeProblem } from "./size.js";
import { store, user } from "./state.js";
import { ADMIN_EMAIL, FB_VERSION, LS, MIX_MAX, errText, hash, rid, sleep, toast, userErr } from "./util.js";

const PROFILE_EVERY_MS = 60 * 60 * 1000;   // профиль (последний вход) пишется не чаще раза в час с устройства
const SAVE_WAIT_MS = 5000;      // сколько ждать подтверждения записи набора при интернете (дальше - в фоне)
const LATEST_WAIT_MS = 4000;    // сколько ждать с сервера свежую версию набора перед сохранением правки
const SIGNOUT_WAIT_MS = 5000;    // сколько ждать отправки изменений перед выходом
/* Счётчик статистики для записи прибавлением (F - модуль Firestore): n, ok и, если есть, nw */
const incBy=(F,v)=>({n:F.increment(v.n),ok:F.increment(v.ok),...(v.nw?{nw:F.increment(v.nw)}:{})});
const STATS_PART_DAYS = 100;     // восстановление статистики - столько дней одной записью
const PREFS_KEY = "kartochki_demo_prefs", FB_KEY = "kartochki_demo_feedback";
const NOTES_KEY = "kartochki_demo_notes", byTitle = (a,b) => a.title.localeCompare(b.title,"ru");
const PREFS_SURE_MS = 8000;      // сколько ждать отметок профиля с сервера (приветствие не показываем, пока не уверены)
const FEEDBACK_WAIT_MS = 8000;   // сколько ждать отправки обратной связи (без сети - уйдёт позже)

/* ---------- Хранилища ---------- */
/* Набор из базы приводим к ожидаемому виду: созданный не через редактор (или старой версией) набор
   может не иметь карточек, а у карточек - быть пустые или нестроковые поля. Такие карточки отбрасываем. */
const str = v => v==null ? "" : String(v);
export function normalizeSet(s){
  if(!s||typeof s!=="object") return null;
  const cards=(Array.isArray(s.cards)?s.cards:[]).filter(c=>c&&str(c.t).trim()&&str(c.d).trim()).map(c=>{
    const x={...c,id:str(c.id)||hash(str(c.t)+"\u0001"+str(c.d)),t:str(c.t),d:str(c.d)};
    if(c.p!=null) x.p=str(c.p); if(c.n!=null) x.n=str(c.n); return x; });
  return {...s,title:str(s.title).trim()||"Без названия",description:str(s.description),folder:str(s.folder),cards};
}
/* Раздел «Правил» (notes/{id}, см. notes.js) - к ожидаемому виду: битые поля и правила без содержания не ломают страницу */
export function normalizeNote(n){
  if(!n||typeof n!=="object") return null;
  const byId=new Map(), items=(Array.isArray(n.items)?n.items:[]).filter(r=>r&&typeof r==="object"&&(str(r.title).trim()||str(r.text).trim())).map(r=>{ const v={...r,id:str(r.id)||hash(str(r.title)+str(r.text)),title:str(r.title).trim()||"Без названия",text:str(r.text),
    ex:(Array.isArray(r.ex)?r.ex:[]).filter(x=>x&&str(x.t).trim()).map(x=>({t:str(x.t),...(x.p?{p:str(x.p)}:{}),...(x.d?{d:str(x.d)}:{})}))}; rawOf.set(v,rawOf.get(r)||[r]); return v; });
  // одно правило изменили на двух устройствах без сети - в разделе обе версии: показываем последнюю; порядок - по времени создания
  for(const r of items){ const old=byId.get(r.id); if(old) rawOf.set(r,[...rawOf.get(old),...rawOf.get(r)]); byId.set(r.id,r); }
  return {...n,title:str(n.title).trim()||"Без названия",items:[...byId.values()].sort((a,b)=>(a.at||0)-(b.at||0))};
}
const rawOf=new WeakMap();   // правило -> как оно записано в базе (arrayRemove удаляет только точное совпадение)
/* Правка раздела: {id, title?, del?: правило, add?: [правила], create?: раздела ещё нет} или {id, drop:true} - удалить раздел. Меняется только
   названное: правила, добавленные или изменённые тем временем на другом устройстве, остаются - и без интернета. Здесь - правка копии на устройстве */
const editNote=(n,o,uid)=>{ const ids=new Set([o.del,...(o.add||[])].filter(Boolean).map(r=>r.id)), c=n||{items:[]};
  return {title:o.title||c.title||"Без названия",ownerId:uid,createdAt:c.createdAt||o.createdAt||Date.now(),updatedAt:Date.now(),items:[...c.items.filter(r=>!ids.has(r.id)),...(o.add||[])]}; };
// пустой прогресс (сброс): все поля, иначе в бета-режиме остались бы расписание FSRS и даты ошибок
// marks - отметки в дополнительных списках звёздочек (stars.js); пустого поля не пишем
export const emptyProgress = (starred=[],marks={}) => ({known:[],srs:{},fsrs:{},miss:{},missAt:{},starred,...(Object.keys(marks||{}).length?{marks}:{})});
// сетевая ошибка при загрузке набора - не «набор не найден», а «нет связи»
const netErr = e => Object.assign(new Error("Нет связи с сервером - набор не загружен. Попробуйте ещё раз, когда появится интернет"),{offline:true,cause:e});

// служебные записи прогресса (не наборы): "_phrases" - «Предложения»; в списках изучаемых наборов их нет
export const isSvcProg = id => id.startsWith("_");
export const PH_PROG = "_phrases";   // прогресс «Предложений» (js/phrases.js)
// данные занятий в браузере (без входа и в демо-режиме): не поместились - говорим сразу, а не теряем молча
let fullShown=0;
function keepLocal(k,v){ if(LS.set(k,v)) return; if(Date.now()-fullShown<60000) return; fullShown=Date.now();
  toast("Прогресс не сохраняется: в браузере закончилось место для данных сайта",6000); }
export const localProg = {
  K: "kartochki_progress_v1",
  all(){ return LS.get(this.K, {}); },
  get(id){ return normProg(this.all()[id] || { known: [] }, id); },   // битые записи по карточкам сбрасываются (progfix.js)
  set(id, p){ const a=this.all(); a[id]=applyPatch(a[id]||{known:[]},p); keepLocal(this.K,a); },
  reset(id, p){ const a=this.all(); a[id]=p; keepLocal(this.K,a); },
  list(){ return Object.entries(this.all()).filter(([id])=>!isSvcProg(id)).map(([id,v])=>({...normProg(v,id),id})); },
  remove(id){ const a=this.all(); delete a[id]; LS.set(this.K,a); }
};
export const localStats = { get(){ return LS.get("kartochki_stats_v1",{days:{}}); },
  addDaily(d,run){ const a=this.get(); a.daily=a.daily||{}; const x=a.daily[d]||{runs:[]}; x.runs=[...(x.runs||[]),run]; a.daily[d]=x; keepLocal("kartochki_stats_v1",a); },
  add({days={},cal={}}){ const a=this.get();
    for(const [to,from] of [[a.days||={},days],[a.cal||={},cal]]) for(const [k,v] of Object.entries(from)){ const c=to[k]||{n:0,ok:0}; to[k]={...c,n:c.n+v.n,ok:c.ok+v.ok,...(v.nw?{nw:(c.nw||0)+v.nw}:{})}; }
    keepLocal("kartochki_stats_v1",a); } };
/* Перепутанные пары (stats.js): pend - {ключ:{a,b,k,n,s,at,r,rd}}, n и s прибавляются, остальное заменяется. Верное различение (n и s - нули)
   пару не создаёт. mixOver - самые старые пары сверх MIX_MAX */
const mixOver=pairs=>Object.keys(pairs).sort((x,y)=>(pairs[y].at||0)-(pairs[x].at||0)).slice(MIX_MAX);
export const mixAdd=(to,pend)=>{ for(const [k,v] of Object.entries(pend)){ if(!to[k]&&!v.n) continue; const c=to[k]||{n:0,s:0}; to[k]={...c,...v,n:(c.n||0)+v.n,s:(c.s||0)+v.s}; if(to[k].n<=0) delete to[k]; } return to; };
export const localMix={ K:"kartochki_mix_v1", get(){ return LS.get(this.K,{}); },
  add(pend){ const a=mixAdd(this.get(),pend); mixOver(a).forEach(k=>delete a[k]); keepLocal(this.K,a); } };
/* Изменения прогресса передаются «разницей», а не целыми списками: так iPhone и компьютер не затирают отметки друг друга.
   patch: {knownAdd, knownDel, starAdd, starDel: [id карточек], markAdd, markDel: {список звёздочек:[id карточек]}, srs:{id:{...}}, miss:{id:n}, title?, opened?} */
export function applyPatch(p, patch){
  p={known:[],...p};
  const upd=(list,add,del)=>{ const out=new Set(list||[]); (add||[]).forEach(x=>out.add(x)); (del||[]).forEach(x=>out.delete(x)); return [...out]; };
  if(patch.knownAdd||patch.knownDel) p.known=upd(p.known,patch.knownAdd,patch.knownDel);
  if(patch.starAdd||patch.starDel) p.starred=upd(p.starred,patch.starAdd,patch.starDel);
  for(const l of new Set([...Object.keys(patch.markAdd||{}),...Object.keys(patch.markDel||{})])) p.marks={...p.marks,[l]:upd((p.marks||{})[l],(patch.markAdd||{})[l],(patch.markDel||{})[l])};
  if(patch.srs) p.srs={...(p.srs||{}),...patch.srs};
  if(patch.miss) p.miss={...(p.miss||{}),...patch.miss};
  if(patch.missAt) p.missAt={...(p.missAt||{}),...patch.missAt};
  if(patch.fsrs) p.fsrs={...(p.fsrs||{}),...patch.fsrs};
  if(patch.title!=null) p.title=patch.title;
  if(patch.opened!=null) p.opened=patch.opened;
  return p;
}

/* Правка набора с двух устройств или вкладок. saveSet пишет документ целиком, поэтому перед записью правки сравнивается updatedAt:
   opts.base - значение при открытии набора. Набор с тех пор изменён или удалён - исключение {conflict:true, theirs - свежая
   версия или null}; что делать, решает пользователь (conflict.js). Без opts.base запись идёт без сравнения. */
const stamp = v => v&&v.toMillis?v.toMillis():+v||0;
const checkBase = (latest, base) => { if(latest!==undefined&&(latest===null||stamp(latest.updatedAt)!==stamp(base)))
  throw userErr(latest?"набор изменён на другом устройстве или в другой вкладке":"набор удалён на другом устройстве или в другой вкладке",{conflict:true,theirs:latest}); };
// набор больше предела базы не отправляем: сервер отклонил бы его целиком
const checkSize = s => { const p=sizeProblem(s); if(p) throw userErr(p); };

/* Запись прогресса из колоды, загруженной пользователем uid (null - гость). Вошёл другой пользователь (например, в соседней
   вкладке) - ответы прежнего в чужой прогресс не попадают; ответы гостя остаются на устройстве и переносятся как обычно. */
export function saveProgressAs(uid, id, patch){
  if((user?user.uid:null)===uid) return store.saveProgress(id,patch);
  if(uid===null) localProg.set(id,capPatch(patch));
}

// списки звёздочек: {id:{name,pos}} дополнить, {id:null} - удалить
const patchLists=(cur,patch)=>{ const o={...cur}; Object.entries(patch).forEach(([l,v])=>{ if(v) o[l]={...o[l],...v}; else delete o[l]; }); return o; };

export function demoStore(){
  const K="kartochki_demo_sets_v1";
  const u={ uid:"demo", email:"демо-режим" };
  return {
    demo:true,
    onAuth(cb){ cb(u); }, onChange(){ return ()=>{}; },
    async signIn(){}, async signUp(){}, async signOut(){ toast("В демо-режиме выход не нужен"); }, async reset(){},
    async mySets(){ return Object.values(LS.get(K,{})).map(normalizeSet).sort((a,b)=>b.updatedAt-a.updatedAt); },
    async getSet(id){ return normalizeSet(LS.get(K,{})[id]); },
    async latestSet(id){ return normalizeSet(LS.get(K,{})[id]); },
    async saveSet(s,opts={}){ checkSize(s); if(s.id&&"base" in opts) checkBase(await this.latestSet(s.id),opts.base);
      const all=LS.get(K,{}); const id=s.id||rid();
      all[id]={...s,id,ownerId:u.uid,createdAt:s.createdAt||Date.now(),updatedAt:Date.now()}; if(!LS.set(K,all)) throw userErr("в браузере закончилось место для данных сайта"); return id; },
    async deleteSet(id){ const all=LS.get(K,{}); delete all[id]; LS.set(K,all); localProg.remove(id); },
    async getProgress(id){ return localProg.get(id); },
    saveProgress(id,p){ localProg.set(id,capPatch(p)); },
    async resetProgress(id,p){ localProg.reset(id,capPatch(p)); },
    async studying(){ return localProg.list(); },
    async sharedSets(){ return []; },
    async removeStudying(id){ localProg.remove(id); },
    async getStats(){ return localStats.get(); },
    saveStats(pend){ localStats.add(pend); if(pend.mix&&Object.keys(pend.mix).length) localMix.add(pend.mix); },
    async getMix(){ return localMix.get(); }, async getLessons(){ return {}; },   // «Подготовки к уроку» в демо-режиме нет
    saveDaily(d,run){ localStats.addDaily(d,run); },
    // «Правила» - как в базе: {own, granted, err}
    async getNotes(){ return {own:Object.values(LS.get(NOTES_KEY,{})).map(normalizeNote).filter(Boolean).sort(byTitle),granted:[],err:null}; },
    async latestNote(id){ return normalizeNote(LS.get(NOTES_KEY,{})[id]); },
    newNoteId:rid,
    async writeNotes(ops){ const a=LS.get(NOTES_KEY,{});
      for(const o of ops){ if(o.drop) delete a[o.id]; else a[o.id]={...editNote(a[o.id],o,u.uid),id:o.id}; }
      if(!LS.set(NOTES_KEY,a)) throw userErr("в браузере закончилось место для данных сайта"); },
    async addStats(days,daily,cal){ localStats.add({days,cal}); for(const [d,runs] of Object.entries(daily)) runs.forEach(r=>localStats.addDaily(d,r)); },
    // настройки профиля и отметки (приветствие, просмотренная версия) - в браузере
    async getPrefs(){ return LS.get(PREFS_KEY,{}); }, savePrefs(pr){ LS.set(PREFS_KEY,{...LS.get(PREFS_KEY,{}),...pr}); },
    saveStarLists(patch){ const pr=LS.get(PREFS_KEY,{}); LS.set(PREFS_KEY,{...pr,starLists:patchLists(pr.starLists,patch)});
      const a=localProg.all(), del=Object.keys(patch).filter(l=>!patch[l]); if(del.length){ Object.values(a).forEach(p=>del.forEach(l=>{ if(p.marks) delete p.marks[l]; })); keepLocal(localProg.K,a); } },
    async prefsSure(){ return LS.get(PREFS_KEY,{}); },
    // обратная связь в демо-режиме никуда не отправляется - хранится в браузере
    async sendFeedback(d){ const l=LS.get(FB_KEY,[]); l.unshift({...d,id:rid(),uid:u.uid,email:"",status:"new",createdAt:Date.now()}); LS.set(FB_KEY,l); },
    async listFeedback(){ return LS.get(FB_KEY,[]); },
    async setFeedbackStatus(id,st){ LS.set(FB_KEY,LS.get(FB_KEY,[]).map(x=>x.id===id?{...x,status:st}:x)); },
    async deleteFeedback(id){ LS.set(FB_KEY,LS.get(FB_KEY,[]).filter(x=>x.id!==id)); }
  };
}

export async function firebaseStore(cfg){
  const base=`https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [A0,A,F]=await Promise.all([import(base+"firebase-app.js"),import(base+"firebase-auth.js"),import(base+"firebase-firestore.js")]);
  const fapp=A0.initializeApp(cfg), auth=A.getAuth(fapp);
  auth.languageCode="ru";   // письма (сброс пароля) - на русском
  let db;
  // локальный кэш базы: наборы и прогресс доступны без интернета, изменения уходят на сервер при появлении связи
  // ignoreUndefinedProperties: случайное поле undefined не отклоняет всю запись
  try{ db=F.initializeFirestore(fapp,{ignoreUndefinedProperties:true,localCache:F.persistentLocalCache({tabManager:F.persistentMultipleTabManager()})}); }
  catch{ db=F.getFirestore(fapp); }
  let me=null;
  const progDoc=id=>F.doc(db,"users",me.uid,"progress",id);
  // запись в фоне: без интернета Firestore копит изменения и отправит позже; ошибка (нет прав, лимит) - сообщение
  let bgToast=0;
  const bg=p=>{ p.catch(e=>{ console.error(e); if(Date.now()-bgToast<5000) return; bgToast=Date.now();
    toast(e.code==="permission-denied"?"Нет прав на сохранение":`Изменения не сохранились: ${errText(e)}`,4000); }); };
  const get=async ref=>{ try{ return await F.getDoc(ref); }catch(e){ if(e.code==="permission-denied") throw e; return await F.getDocFromCache(ref); } };
  const toSet=d=>normalizeSet({...d.data(),id:d.id});   // id документа главнее поля id в данных: по нему пишется прогресс
  const ms=v=>v&&v.toMillis?v.toMillis():typeof v==="number"?v:null;
  const writeMany=async ops=>{ for(let k=0;k<ops.length;k+=400){ const w=F.writeBatch(db); ops.slice(k,k+400).forEach(f=>f(w)); await w.commit(); } };
  /* Живые данные пользователя: подписки onSnapshot держат копию в памяти. Первый снимок - из кэша на устройстве
     (мгновенно, без сети), затем Firestore сам присылает изменения с сервера. Повторные переходы не ходят в сеть.
     ready - первый снимок получен; после него изменения не своего устройства (не hasPendingWrites) вызывают onChange. */
  let L=null; const subs=new Set();
  const emit=kind=>subs.forEach(f=>{ try{ f(kind); }catch(e){ console.error(e); } });
  function live(ref,kind,conv,empty){
    const x={data:empty,ok:false}; let done; x.ready=new Promise(r=>done=r);
    x.stop=F.onSnapshot(ref,snap=>{ x.data=conv(snap); const first=!x.ok; x.ok=true; done();
      if(!first&&!snap.metadata.hasPendingWrites) emit(kind); },
      e=>{ console.error(e); x.err=e; done(); });
    return x;
  }
  /* Общие наборы обычного пользователя: запись доступа access/{uid} {sets, revoked} и подписка на каждый выданный набор по id
     (запрос «все общие наборы» правила базы ему не разрешают). ids - выданные, revoked - забранные (прогресс по ним остаётся, набор скрыт). */
  function liveGranted(uid){
    const x={data:[],ok:false,ids:new Set(),revoked:new Set(),notes:[]}, subsets=new Map(), got=new Map(); let done, accOk=false; x.ready=new Promise(r=>done=r);
    const sig=()=>JSON.stringify(x.data.map(s=>[s.id,s.updatedAt]));
    const update=()=>{ if(!accOk||[...subsets.keys()].some(id=>!got.has(id))) return;
      const before=x.ok?sig():null;
      x.data=[...x.ids].map(id=>got.get(id)).filter(s=>s&&s.shared); const first=!x.ok; x.ok=true; done();
      if(!first&&sig()!==before) emit("sets"); };
    const acc=F.onSnapshot(F.doc(db,"access",uid),snap=>{
      const a=snap.exists()?snap.data():{}, ids=new Set(a.sets||[]); x.notes=Array.isArray(a.notes)?a.notes:[]; x.accReady=true; if(x.onNotes) x.onNotes();   // выданные разделы «Правил»
      const was=x.ids, wasRev=[...x.revoked].join();
      x.ids=ids; x.revoked=new Set((a.revoked||[]).filter(id=>!ids.has(id))); accOk=true;
      for(const [id,stop] of subsets) if(!ids.has(id)){ stop(); subsets.delete(id); got.delete(id); setCache.delete(id); }
      for(const id of ids) if(!subsets.has(id)) subsets.set(id,F.onSnapshot(F.doc(db,"sets",id),d=>{ got.set(id,d.exists()?toSet(d):null); update(); },
        e=>{ console.error(e); got.set(id,null); update(); }));
      if(x.ok&&([...was].join()!==[...ids].join()||wasRev!==[...x.revoked].join())) emit("sets");
      update(); },
      e=>{ console.error(e); x.err=e; accOk=true; x.accReady=true; if(x.onNotes) x.onNotes(); update(); done(); });
    x.stop=()=>{ acc(); subsets.forEach(f=>f()); };
    return x;
  }
  /* «Правила»: подписки на свои разделы и на каждый выданный (по id - списком правила базы их не отдают). Начинаются при первом входе в раздел
     или в фоне после главной (router.js prefetchLater): запуск сайта они не задерживают. Ошибка (правила базы ещё не опубликованы) - err. */
  const toNote=d=>normalizeNote({...d.data(),id:d.id});
  function liveNotes(){
    if(L.notes&&!(L.notes.own.err&&!L.notes.own.ok)) return L.notes;
    if(L.notes) L.notes.stop();
    const sh=L.shared, got=new Map(), stops=new Map(); let done;
    const x={own:live(F.query(F.collection(db,"notes"),F.where("ownerId","==",L.uid)),"notes",q=>q.docs.map(toNote).filter(Boolean),[]),got,ready:new Promise(r=>done=r)};
    const check=()=>{ if(sh.accReady&&[...stops.keys()].every(id=>got.has(id))) done(); };
    const sync=()=>{ const ids=new Set(sh.notes); let gone=false;
      for(const [id,stop] of stops) if(!ids.has(id)){ stop(); stops.delete(id); gone=got.delete(id)||gone; }
      for(const id of ids) if(!stops.has(id)) stops.set(id,F.onSnapshot(F.doc(db,"notes",id),d=>{ const was=got.has(id); got.set(id,d.exists()?toNote(d):null); check(); if(was||x.shown) emit("notes"); },
        e=>{ console.warn("выданный раздел правил",id,e.code); got.set(id,null); check(); }));   // раздел удалён или забран - просто не показываем
      check(); if(gone) emit("notes"); };
    if(isAdm()) done(); else { sh.onNotes=sync; sync(); }
    x.stop=()=>{ x.own.stop(); stops.forEach(f=>f()); sh.onNotes=null; };
    return L.notes=x;
  }
  const putNote=(id,n)=>{ const o=L&&L.notes&&L.notes.own; if(o) o.data=[...o.data.filter(x=>x.id!==id),...(n?[normalizeNote({...n,id})]:[])]; };   // своя правка видна сразу
  /* Перепутанные пары, meta/mix: подписка начинается при первой надобности (занятие, «Что я путаю», запись), запуск сайта её не ждёт.
     Пока пары не прочитаны, лишние не удаляются. */
  const metaDoc=id=>F.doc(db,"users",me.uid,"meta",id);
  function lazyLive(kind,conv){ const x=L&&L[kind]; if(!L||x&&!(x.err&&!x.ok)) return x; if(x) x.stop(); return L[kind]=live(metaDoc(kind),kind,d=>conv(d.exists()?d.data():{}),{}); }
  const liveMix=()=>lazyLive("mix",d=>d.pairs||{});
  const liveLessons=()=>lazyLive("lesson",d=>d.items||{});   // «Подготовка к уроку»: тоже после показа главной
  function mixPatch(pend){
    const out={}, x=liveMix(), cur=x&&x.ok?{...x.data}:null;
    for(const [k,{a,b,k:kind,n,s,...v}] of Object.entries(pend)){
      if(n||s) out[k]={a,b,k:kind,n:F.increment(n),s:F.increment(s),...v}; else if(!cur||cur[k]) out[k]=v; }   // верно различили: только счёт дней
    if(cur){ mixAdd(cur,pend); mixOver(cur).forEach(k=>{ delete cur[k]; out[k]=F.deleteField(); }); x.data=cur; }
    return out; }
  const has=o=>!!o&&Object.keys(o).length>0;
  const isAdm=()=>!!me&&(me.email||"").toLowerCase()===ADMIN_EMAIL;
  function startLive(){
    stopLive(); const uid=me.uid;
    L={uid,
      mine:live(F.query(F.collection(db,"sets"),F.where("ownerId","==",uid)),"sets",q=>q.docs.map(toSet).sort((a,b)=>b.updatedAt-a.updatedAt),[]),
      shared:isAdm()?live(F.query(F.collection(db,"sets"),F.where("shared","==",true),F.where("public","==",true)),"sets",q=>q.docs.map(toSet),[]):liveGranted(uid),
      prog:live(F.collection(db,"users",uid,"progress"),"progress",q=>new Map(q.docs.map(d=>[d.id,normProg(d.data(),d.id)])),new Map()),   // нормализация - progfix.js
      stats:live(F.doc(db,"users",uid,"meta","stats"),"stats",d=>d.exists()?d.data():{},{}),
      prefs:live(F.doc(db,"users",uid,"meta","prefs"),"prefs",d=>d.exists()?d.data():{},{})};
  }
  function stopLive(){ if(!L) return; for(const k of ["notes","mix","lesson","mine","shared","prog","stats","prefs"]) try{ if(L[k]) L[k].stop(); }catch(e){ console.warn(e); } L=null; }
  // ошибка подписки (нет прав, нет сети без кэша) - как раньше: исключение у списков наборов, пустые данные у остального
  const val=async(k,strict)=>{ const x=L&&L[k]; if(!x) return undefined; await x.ready; if(strict&&x.err&&!x.ok) throw x.err; return x.data; };
  // свой ответ виден сразу, не дожидаясь снимка подписки: счётчики на главной верны и в первую секунду после занятия, и без сети
  const setProgLive=(id,p)=>{ if(L&&L.prog.ok){ const m=new Map(L.prog.data); m.set(id,normProg(p,id)); L.prog.data=m; } };
  const findLive=id=>L&&(L.mine.data.find(s=>s.id===id)||L.shared.data.find(s=>s.id===id));
  const fresh=new Set();   // наборы по ссылке, уже обновлённые с сервера за этот сеанс
  /* Профиль users/{uid}: e-mail, дата регистрации (из аккаунта), последний вход - только эти поля (firestore.rules).
     Пишется при входе и открытии сайта, не чаще раза в PROFILE_EVERY_MS с одного устройства. */
  function touchProfile(u){
    const k="kartochki_profile_"+u.uid, last=+(localStorage.getItem(k)||0); if(Date.now()-last<PROFILE_EVERY_MS) return;
    try{ localStorage.setItem(k,String(Date.now())); }catch{ /* хранилище недоступно - профиль запишется ещё раз */ }
    const created=Date.parse(u.metadata&&u.metadata.creationTime)||Date.now();
    F.setDoc(F.doc(db,"users",u.uid),{email:u.email||"",created,lastLogin:F.serverTimestamp()}).catch(e=>console.warn("профиль",e));
  }
  // выданный ли общий набор (обычный пользователь); у администратора и для своих наборов - всегда да
  const allowed=async s=>{ if(!s||!s.shared||isAdm()||s.ownerId===me?.uid) return true; if(!L) return false; await L.shared.ready; return L.shared.ids.has(s.id); };
  return {
    demo:false,
    onAuth(cb){ A.onAuthStateChanged(auth,u=>{ me=u; fresh.clear(); if(u){ startLive(); touchProfile(u); } else stopLive(); cb(u); }); },
    onChange(f){ subs.add(f); return ()=>subs.delete(f); },
    // набор уже в памяти (свои и общие наборы приходят подписками) - без ожидания
    peekSet:id=>findLive(id)||null,
    signIn:(e,p)=>A.signInWithEmailAndPassword(auth,e,p),
    signUp:(e,p)=>A.createUserWithEmailAndPassword(auth,e,p),
    // выход: ждём отправки изменений; затем очищаем офлайн-кэш базы на устройстве (чтобы следующий человек
    // не открыл без сети чужие наборы) и перезагружаем страницу - в памяти ничего не остаётся
    async signOut(){
      await flushOtherTabs();   // занятие в соседней вкладке дописывает ответы, пока вход ещё действует
      const sent=await Promise.race([F.waitForPendingWrites(db).then(()=>true,()=>true),sleep(SIGNOUT_WAIT_MS).then(()=>false)]);
      if(!sent&&!confirm("Часть изменений ещё не отправлена на сервер (нет интернета). Если выйти сейчас, они пропадут. Выйти?")) return false;
      const uid=me&&me.uid; stopLive(); await A.signOut(auth); localStorage.removeItem("kartochki_rule_drafts"); localStorage.removeItem("kartochki_home_"+uid);   // черновики правил (notes.js), числа главной
      try{ await F.terminate(db); await F.clearIndexedDbPersistence(db); }catch(e){ console.warn(e); }   // другая открытая вкладка мешает очистке - не страшно
      location.hash="#/"; location.reload(); return true;
    },
    reset:e=>A.sendPasswordResetEmail(auth,e),
    async mySets(){ const l=await val("mine",true); return l?l.slice():[]; },
    /* Набор: из памяти; иначе сначала из кэша устройства (мгновенно) с тихим обновлением с сервера, иначе - с сервера */
    async getSet(id){
      const m=findLive(id); if(m) return m;
      const s=await this.getSetRaw(id); return me&&!(await allowed(s))?null:s;   // правила базы и так не отдадут невыданный набор
    },
    async getSetRaw(id){
      const ref=F.doc(db,"sets",id);
      if(!fresh.has(id)){
        try{ const c=await F.getDocFromCache(ref);
          if(c.exists()){ fresh.add(id);
            F.getDoc(ref).then(s=>{ const n=s.exists()?toSet(s):null, o=toSet(c);
              if(JSON.stringify(n)!==JSON.stringify(o)){ if(n) setCache.set(id,n); else setCache.delete(id); emit("sets"); } },()=>{ /* нет связи - остаётся копия с устройства */ });
            return toSet(c); } }catch{ /* в кэше устройства набора нет - берём с сервера */ }
      }
      try{ const s=await get(ref); fresh.add(id); return s.exists()?toSet(s):null; }
      catch(e){ if(e.code==="permission-denied") return null; console.error(e); throw netErr(e); }   // закрыт или удалён - «не найден»; иначе - нет связи
    },
    /* Свежая версия набора перед записью правки: с сервера (не дольше LATEST_WAIT_MS), без связи - известная на устройстве.
       null - набора больше нет, undefined - узнать не удалось (тогда сохраняем, как без интернета). */
    async latestSet(id){
      const known=()=>findLive(id)||undefined;
      if(!navigator.onLine) return known();
      try{ const d=await Promise.race([F.getDocFromServer(F.doc(db,"sets",id)),sleep(LATEST_WAIT_MS)]); return d?d.exists()?toSet(d):null:known(); }
      catch(e){ if(e.code==="permission-denied") return null;   // удалённый набор правила базы не отдают
        console.warn("свежая версия набора",e); return known(); }
    },
    async saveSet(s,opts={}){
      checkSize(s); if(s.id&&"base" in opts) checkBase(await this.latestSet(s.id),opts.base);
      const adm=(me.email||"").toLowerCase()===ADMIN_EMAIL;   // наборы администратора - общие для всех
      const data={title:s.title,description:s.description||"",folder:s.folder||"",lang:s.lang||"auto",...(s.voice===false?{voice:false}:{}),...(s.phrases?{phrases:true}:{}),cards:s.cards,public:adm||!!s.public,shared:adm,
        ownerId:me.uid,createdAt:s.createdAt||Date.now(),updatedAt:Date.now()};
      const ref=s.id?F.doc(db,"sets",s.id):F.doc(F.collection(db,"sets"));
      const p=F.setDoc(ref,data); bg(p);
      if(navigator.onLine) await Promise.race([p,sleep(SAVE_WAIT_MS)]);   // без интернета не ждём - сохранится позже
      return ref.id;
    },
    async deleteSet(id){ bg(F.deleteDoc(F.doc(db,"sets",id))); bg(F.deleteDoc(progDoc(id))); },
    /* ---------- «Правила» (notes.js) ---------- */
    async getNotes(){ if(!me||!L) return {own:[],granted:[],err:null}; const x=liveNotes(); await Promise.all([x.own.ready,x.ready]); x.shown=true;
      return {own:x.own.data.slice().sort(byTitle),granted:[...x.got.values()].filter(Boolean).sort(byTitle),err:x.own.ok?null:x.own.err||null}; },
    warmNotes(){ if(me&&L) liveNotes(); },
    async latestNote(id){ const known=()=>L&&L.notes&&L.notes.own.data.find(n=>n.id===id)||undefined; if(!navigator.onLine) return known();   // как latestSet
      try{ const d=await Promise.race([F.getDocFromServer(F.doc(db,"notes",id)),sleep(LATEST_WAIT_MS)]); return d?d.exists()?toNote(d):null:known(); }
      catch(e){ if(e.code==="permission-denied") return null; console.warn("свежая версия раздела",e); return known(); } },
    newNoteId:()=>F.doc(F.collection(db,"notes")).id,
    /* Правки (см. editNote) - одной записью. В запись уходит только изменённое. title есть и у добавления: если раздел тем временем удалили,
       он создаётся заново и правило не теряется */
    async writeNotes(ops){
      const w=F.writeBatch(db), merge={merge:true}, extra=isAdm()?{shared:true}:{};   // shared - раздел можно выдавать (ставит только администратор)
      for(const o of ops){ const ref=F.doc(db,"notes",o.id);
        const cur=L&&L.notes&&L.notes.own.data.find(n=>n.id===o.id);
        if(o.drop){ w.delete(ref); putNote(o.id,null); continue; }
        const next=editNote(cur,o,me.uid), head={...(o.title?{title:o.title}:{}),...(o.add?{ownerId:me.uid,createdAt:next.createdAt}:{}),...extra,updatedAt:next.updatedAt}; putNote(o.id,next);
        if(o.create){ w.set(ref,{...next,...extra}); continue; }
        if(o.del) w.set(ref,{...head,items:F.arrayRemove(...(rawOf.get(o.del)||[o.del]))},merge);
        if(o.add&&o.add.length) w.set(ref,{...head,items:F.arrayUnion(...o.add)},merge);
        if(!o.del&&!(o.add&&o.add.length)) w.set(ref,head,merge); }
      const p=w.commit(); bg(p); if(navigator.onLine) await Promise.race([p,sleep(SAVE_WAIT_MS)]); },
    async getProgress(id){
      if(!me) return localProg.get(id);
      const m=await val("prog"); const p=m&&m.get(id);
      return p?{known:[],...structuredClone(p)}:{known:[]};   // копия: колода меняет свои объекты до записи
    },
    saveProgress(id,patch){
      capPatch(patch);   // даты «из будущего» не записываются (progfix.js)
      if(!me) return localProg.set(id,patch);
      // добавления и удаления в одном поле нельзя записать одной операцией - поэтому две записи в одном пакете
      const a={}, b={};
      if(patch.knownAdd?.length) a.known=F.arrayUnion(...patch.knownAdd);
      if(patch.starAdd?.length) a.starred=F.arrayUnion(...patch.starAdd);
      if(patch.knownDel?.length) b.known=F.arrayRemove(...patch.knownDel);
      if(patch.starDel?.length) b.starred=F.arrayRemove(...patch.starDel);
      const lists=(o,f)=>Object.fromEntries(Object.entries(o||{}).filter(([,v])=>v.length).map(([l,v])=>[l,f(...v)])), ma=lists(patch.markAdd,F.arrayUnion), md=lists(patch.markDel,F.arrayRemove);
      if(has(ma)) a.marks=ma; if(has(md)) b.marks=md;   // пустой объект при merge стёр бы все списки
      if(has(patch.srs)) a.srs=patch.srs;
      if(has(patch.miss)) a.miss=patch.miss;
      if(has(patch.missAt)) a.missAt=patch.missAt;
      if(has(patch.fsrs)) a.fsrs=patch.fsrs;
      if(patch.title!=null) a.title=patch.title;
      if(patch.opened!=null) a.opened=patch.opened;
      const w=F.writeBatch(db); w.set(progDoc(id),a,{merge:true}); if(has(b)) w.set(progDoc(id),b,{merge:true}); bg(w.commit());
      setProgLive(id,applyPatch(structuredClone(L&&L.prog.data.get(id)||{known:[]}),patch));
    },
    async resetProgress(id,p){ capPatch(p); if(!me) return localProg.reset(id,p); bg(F.setDoc(progDoc(id),p)); setProgLive(id,structuredClone(p)); },
    async sharedSets(){ const l=await val("shared",true); return l?l.slice():[]; },
    async studying(){
      if(!me) return localProg.list();
      const m=await val("prog",true); if(!m) return [];
      if(!isAdm()&&L) await L.shared.ready;
      const rev=L&&L.shared.revoked||new Set();
      return [...m].filter(([id])=>!rev.has(id)&&!isSvcProg(id)).map(([id,v])=>({...v,id}));
    },
    async removeStudying(id){ if(!me) return localProg.remove(id); bg(F.deleteDoc(progDoc(id))); },
    async getStats(){ if(!me) return localStats.get(); const s=await val("stats"); return {days:{},...structuredClone(s||{})}; },
    async getPrefs(){ if(!me) return {}; return {...(await val("prefs")||{})}; },
    savePrefs(pr){ if(!me) return; bg(F.setDoc(F.doc(db,"users",me.uid,"meta","prefs"),pr,{merge:true})); },
    // списки звёздочек: {id:{name,pos}} или {id:null} - удалить список и его отметки во всех наборах
    saveStarLists(patch){ if(!me) return; if(L&&L.prefs.data) L.prefs.data={...L.prefs.data,starLists:patchLists(L.prefs.data.starLists,patch)};
      bg(F.setDoc(F.doc(db,"users",me.uid,"meta","prefs"),{starLists:Object.fromEntries(Object.entries(patch).map(([l,v])=>[l,v||F.deleteField()]))},{merge:true}));
      const del=Object.keys(patch).filter(l=>!patch[l]), docs=del.length&&L?[...L.prog.data].map(([id,p])=>[id,del.filter(l=>p.marks&&l in p.marks),p]).filter(([,l])=>l.length):[]; if(!docs.length) return;
      bg(writeMany(docs.map(([id,ls])=>w=>w.set(progDoc(id),{marks:Object.fromEntries(ls.map(l=>[l,F.deleteField()]))},{merge:true}))));
      docs.forEach(([id,ls,p])=>{ const marks={...p.marks}; ls.forEach(l=>delete marks[l]); setProgLive(id,{...p,marks}); }); },
    // отметки профиля, подтверждённые сервером (на новом устройстве кэш может быть пуст); не удалось - null
    async prefsSure(){ if(!me) return null; const ref=F.doc(db,"users",me.uid,"meta","prefs");
      try{ const d=await Promise.race([F.getDocFromServer(ref),sleep(PREFS_SURE_MS).then(()=>null)]); return d?(d.exists()?d.data():{}):null; }catch{ return null; } },
    // обратная связь: feedback/{id}; читает, меняет статус и удаляет только администратор (firestore.rules)
    async sendFeedback(d){ if(!me) throw new Error("нужно войти");
      const p=F.addDoc(F.collection(db,"feedback"),{...d,uid:me.uid,email:me.email||"",status:"new",createdAt:F.serverTimestamp()});
      p.catch(e=>console.error(e));
      const r=await Promise.race([p.then(()=>"sent"),sleep(FEEDBACK_WAIT_MS).then(()=>"later")]); return r; },
    async listFeedback(){ const q=await F.getDocs(F.query(F.collection(db,"feedback"),F.orderBy("createdAt","desc")));
      return q.docs.map(x=>{ const v=x.data(); return {...v,id:x.id,createdAt:ms(v.createdAt)||Date.now()}; }); },
    async setFeedbackStatus(id,st){ await F.updateDoc(F.doc(db,"feedback",id),{status:st}); },
    async deleteFeedback(id){ await F.deleteDoc(F.doc(db,"feedback",id)); },
    /* ---------- Панель администратора (только чтение по запросу; права проверяют правила базы) ---------- */
    // все пользователи: профили users/*, записи доступа access/* и uid из meta (статистика); свои наборы и отзывы - подсчётом
    async adminUsers(){
      const [pr,ac,meta]=await Promise.all([F.getDocs(F.collection(db,"users")),F.getDocs(F.collection(db,"access")),F.getDocs(F.collectionGroup(db,"meta"))]);
      const by=new Map(), u=uid=>by.get(uid)||by.set(uid,{uid,profile:false}).get(uid);
      pr.docs.forEach(d=>{ const v=d.data(); Object.assign(u(d.id),{profile:true,email:v.email||"",created:ms(v.created),lastLogin:ms(v.lastLogin)}); });
      ac.docs.forEach(d=>{ u(d.id).access=d.data().sets||[]; });
      meta.docs.forEach(d=>{ const a=d.ref.path.split("/"); if(a[0]!=="users") return; const x=u(a[1]); if(d.id==="stats") x.stats=d.data(); });
      by.delete(me.uid); const list=[...by.values()];   // себя в списке не показываем
      await Promise.all(list.map(async x=>{
        const [o,f]=await Promise.all([F.getCountFromServer(F.query(F.collection(db,"sets"),F.where("ownerId","==",x.uid))).catch(()=>null),
          F.getCountFromServer(F.query(F.collection(db,"feedback"),F.where("uid","==",x.uid))).catch(()=>null)]);
        Object.assign(x,{ownSets:o?o.data().count:null,feedback:f?f.data().count:null}); }));
      return list;
    },
    // карточка пользователя: прогресс (название, когда открывал, выучено), свои наборы (название и число карточек), доступ
    async adminUser(uid){
      const [pr,own,ac]=await Promise.all([F.getDocs(F.collection(db,"users",uid,"progress")),F.getDocs(F.query(F.collection(db,"sets"),F.where("ownerId","==",uid))),F.getDoc(F.doc(db,"access",uid))]);
      return {progress:pr.docs.filter(d=>!isSvcProg(d.id)).map(d=>{ const v=d.data(); return {id:d.id,title:v.title||"",opened:v.opened||0,known:(v.known||[]).length}; }),
        own:own.docs.map(d=>{ const v=d.data(); return {id:d.id,title:v.title||"",n:(v.cards||[]).length}; }),
        access:ac.exists()?ac.data():{}};
    },
    // разделы «Правил» пользователя (только чтение) и выдача своих разделов: access/{uid}.notes
    async adminNotes(uid){ const q=await F.getDocs(F.query(F.collection(db,"notes"),F.where("ownerId","==",uid))); return q.docs.map(toNote).filter(Boolean).sort(byTitle); },
    async setNoteAccess(uid,add,del){ const ref=F.doc(db,"access",uid);
      if(add.length) await F.setDoc(ref,{notes:F.arrayUnion(...add)},{merge:true}); if(del.length) await F.setDoc(ref,{notes:F.arrayRemove(...del)},{merge:true}); },
    // «Проверить прогресс»: исходные записи прогресса пользователя (до нормализации) против карточек наборов
    async adminCheckProg(uid){
      const pr=await F.getDocs(F.collection(db,"users",uid,"progress"));
      return Promise.all(pr.docs.map(async d=>{
        const raw=d.data(), svc=isSvcProg(d.id);
        let set=null; if(!svc){ const s=await F.getDoc(F.doc(db,"sets",d.id)); if(s.exists()) set=toSet(s); }   // нет связи - ошибка всей проверки, а не «набора нет»
        const {p,issues}=checkProg(raw,set?set.cards.map(c=>c.id):null);
        return {id:d.id,title:set?set.title:raw.title||"",svc,missing:!svc&&!set,cards:set?set.cards:[],dups:set?dupIds(set.cards):[],issues,p};
      }));
    },
    // «Исправить»: исправленный документ целиком (ключи в map иначе не удалить); правило - update администратором
    async adminFixProg(uid,id,p){ await F.setDoc(F.doc(db,"users",uid,"progress",id),p); },
    async adminSets(){ const q=await F.getDocs(F.query(F.collection(db,"sets"),F.where("ownerId","==",me.uid)));
      return q.docs.map(toSet).filter(s=>s.shared).sort((a,b)=>a.title.localeCompare(b.title,"ru")); },
    // кому выдан каждый набор и у кого есть прогресс по нему
    async adminUsage(){
      const [ac,pr,us]=await Promise.all([F.getDocs(F.collection(db,"access")),F.getDocs(F.collectionGroup(db,"progress")),F.getDocs(F.collection(db,"users"))]);
      const granted={}, notes={}, using={}, all=new Set(us.docs.map(d=>d.id));
      ac.docs.forEach(d=>{ all.add(d.id); (d.data().sets||[]).forEach(id=>granted[id]=(granted[id]||0)+1); (d.data().notes||[]).forEach(id=>notes[id]=(notes[id]||0)+1); });
      pr.docs.forEach(d=>{ const a=d.ref.path.split("/"); if(a[0]==="users"&&a[1]!==me.uid&&!isSvcProg(d.id)) using[d.id]=(using[d.id]||0)+1; });
      all.delete(me.uid); return {granted,notes,using,users:all.size};
    },
    // выдать (add) и забрать (del) наборы: sets - выданные, revoked - забранные; arrayUnion/arrayRemove не затирают чужие изменения
    async setAccess(uid,add,del){
      const ref=F.doc(db,"access",uid);
      if(add.length) await F.setDoc(ref,{sets:F.arrayUnion(...add),revoked:F.arrayRemove(...add)},{merge:true});
      if(del.length) await F.setDoc(ref,{sets:F.arrayRemove(...del),revoked:F.arrayUnion(...del)},{merge:true});
    },
    // удалённый раздел убирается и из выданных
    async forgetNote(id){ const ac=await F.getDocs(F.collection(db,"access"));
      await writeMany(ac.docs.filter(d=>(d.data().notes||[]).includes(id)).map(d=>w=>w.set(F.doc(db,"access",d.id),{notes:F.arrayRemove(id)},{merge:true}))); },
    // выдать набор (или раздел «Правил», note) всем известным пользователям (профили и записи доступа)
    async grantAll(setId,note=false){
      const [us,ac]=await Promise.all([F.getDocs(F.collection(db,"users")),F.getDocs(F.collection(db,"access"))]);
      const uids=new Set([...us.docs,...ac.docs].map(d=>d.id)); uids.delete(me.uid);
      await writeMany([...uids].map(uid=>w=>w.set(F.doc(db,"access",uid),note?{notes:F.arrayUnion(setId)}:{sets:F.arrayUnion(setId),revoked:F.arrayRemove(setId)},{merge:true})));
      return uids.size;
    },
    /* Перенос (один раз): всем, у кого есть прогресс или статистика (запросы по группам progress и meta, uid - из пути документа),
       выдаются текущие общие наборы. arrayUnion - уже выданное не перезаписывается, повторный запуск безопасен. */
    async migrateAccess(setIds){
      const [pr,meta]=await Promise.all([F.getDocs(F.collectionGroup(db,"progress")),F.getDocs(F.collectionGroup(db,"meta"))]);
      const uids=new Set(); [...pr.docs,...meta.docs].forEach(d=>{ const a=d.ref.path.split("/"); if(a[0]==="users"&&a[1]) uids.add(a[1]); });
      uids.delete(me.uid);
      await writeMany([...uids].map(uid=>w=>w.set(F.doc(db,"access",uid),{sets:F.arrayUnion(...setIds)},{merge:true})));
      return {users:uids.size,sets:setIds.length};
    },
    saveDaily(d,run){ if(!me) return localStats.addDaily(d,run);   // попытки дня копятся списком
      bg(F.setDoc(F.doc(db,"users",me.uid,"meta","stats"),{daily:{[d]:{runs:F.arrayUnion(run)}}},{merge:true})); },
    /* Статистика из резервной копии: days - сколько прибавить по дням, daily - недостающие результаты тестов.
       Частями по STATS_PART_DAYS дней: в одной записи Firestore допускает до 500 операций increment/arrayUnion. */
    async addStats(days,daily,cal={}){
      if(Object.keys(cal).length) this.saveStats({days:{},cal});
      const all=[...new Set([...Object.keys(days),...Object.keys(daily)])].sort();
      for(let k=0;k<all.length;k+=STATS_PART_DAYS){ const part=all.slice(k,k+STATS_PART_DAYS), dd=part.filter(d=>days[d]), rr=part.filter(d=>daily[d]);
        // только непустые поля: пустой объект при merge стёр бы в базе всё поле days или daily
        const a={...(dd.length?{days:Object.fromEntries(dd.map(d=>[d,incBy(F,days[d])]))}:{}),
          ...(rr.length?{daily:Object.fromEntries(rr.map(d=>[d,{runs:F.arrayUnion(...daily[d])}]))}:{})};
        bg(F.setDoc(F.doc(db,"users",me.uid,"meta","stats"),a,{merge:true})); } },
    async getMix(){ if(!me) return localMix.get(); const x=liveMix(); if(x) await x.ready; return structuredClone(x&&x.data||{}); },
    peekMix(){ return L&&L.mix&&L.mix.ok?L.mix.data:null; },   // уже загруженные пары; новый снимок - новый объект
    async dropMix(key){ if(!me) return; const x=liveMix(); if(x&&x.ok){ x.data={...x.data}; delete x.data[key]; }
      bg(F.setDoc(metaDoc("mix"),{pairs:{[key]:F.deleteField()}},{merge:true})); },
    async getLessons(){ if(!me) return {}; const x=liveLessons(); if(x) await x.ready; if(x&&x.err&&!x.ok) throw x.err; return structuredClone(x&&x.data||{}); },
    // уроки и прогресс наборов ids - свежие с сервера (в копию данных в памяти); false - нет связи
    async syncLessons(ids){ if(!me||!navigator.onLine) return false; const uid=me.uid, x=liveLessons();
      try{ const [les,...pr]=await Promise.all([metaDoc("lesson"),...ids.map(progDoc)].map(r=>F.getDocFromServer(r))); if(!me||me.uid!==uid||!x) return false;
        x.data=les.exists()?les.data().items||{}:{}; pr.forEach((d,k)=>{ if(d.exists()) setProgLive(ids[k],d.data()); }); return true; }catch(e){ console.warn("свежие данные урока",e); return false; } },
    // patch: {id: изменившиеся поля или null - удалить}; своё изменение видно сразу
    async saveLessons(patch){ if(!me||!has(patch)) return; const x=liveLessons();
      if(x&&x.ok){ const d={...x.data}; for(const [id,v] of Object.entries(patch)) if(v) d[id]={...d[id],...v}; else delete d[id]; x.data=d; }
      bg(F.setDoc(metaDoc("lesson"),{items:Object.fromEntries(Object.entries(patch).map(([id,v])=>[id,v||F.deleteField()]))},{merge:true})); },
    saveStats(pend){ if(!me){ localStats.add(pend); if(has(pend.mix)) localMix.add(pend.mix); return; }
      const a={}; for(const f of ["days","cal"]){ const x=Object.entries(pend[f]||{}); if(x.length) a[f]=Object.fromEntries(x.map(([k,v])=>[k,incBy(F,v)])); }   // прибавляем, а не перезаписываем
      const w=F.writeBatch(db); if(has(a)) w.set(F.doc(db,"users",me.uid,"meta","stats"),a,{merge:true});
      const mix=has(pend.mix)?mixPatch(pend.mix):null; if(has(mix)) w.set(metaDoc("mix"),{pairs:mix},{merge:true});   // пустой объект при merge стёр бы все пары
      bg(w.commit()); }
  };
}

/* Кэш наборов на время сессии */
export const setCache=new Map();
// soft: для списков - при ошибке сети undefined (набор пропускается), а не исключение; null - набора нет или он закрыт
export async function getSetC(id,soft=false){
  const m=store.peekSet&&store.peekSet(id); if(m){ setCache.set(id,m); return m; }   // свои и общие наборы - всегда свежие из подписки
  if(setCache.has(id)) return setCache.get(id);
  let s; try{ s=await store.getSet(id); }catch(e){ if(soft) return undefined; throw e; }
  if(s) setCache.set(id,s); return s; }
let sharedErrShown=false;
export async function sharedSetsC(){ try{ const l=await store.sharedSets(); l.forEach(s=>setCache.set(s.id,s)); return l; }
  catch(e){ console.error(e); if(!sharedErrShown){ sharedErrShown=true; toast(`Общие наборы не загрузились: ${errText(e)}`,4000); } return []; } }
export async function mySetsC(){ if(!user) return []; const l=await store.mySets(); l.forEach(s=>setCache.set(s.id,s)); return l; }

/* Прогресс, накопленный без входа (наборы по ссылке), переносим в аккаунт */
export async function moveGuestProgress(){
  const list=localProg.list(); if(!list.length) return;
  for(const lp of list){
    try{
      const sp=await store.getProgress(lp.id), ssrs=sp.srs||{}, sk=new Set(sp.known||[]), ss=new Set(sp.starred||[]);
      const patch={knownAdd:(lp.known||[]).filter(x=>!sk.has(x)), starAdd:(lp.starred||[]).filter(x=>!ss.has(x)), srs:{}, miss:{}, fsrs:{}, missAt:{}};
      const sfs=sp.fsrs||{}, sat=sp.missAt||{};
      const smDay=r=>r.due-r.int;   // день последнего ответа: переносится более свежее расписание
      for(const [k,v] of Object.entries(lp.srs||{})) if(!ssrs[k]||smDay(v)>smDay(ssrs[k])||smDay(v)===smDay(ssrs[k])&&(v.reps||0)>(ssrs[k].reps||0)) patch.srs[k]=v;
      for(const [k,v] of Object.entries(lp.miss||{})) if(takeMiss(sp,lp,k)) patch.miss[k]=v;
      for(const [k,v] of Object.entries(lp.fsrs||{})) if(!sfs[k]||(v.last||0)>(sfs[k].last||0)) patch.fsrs[k]=v;
      for(const [k,v] of Object.entries(lp.missAt||{})) if(v>(sat[k]||0)) patch.missAt[k]=v;
      if(lp.title) patch.title=lp.title; patch.opened=lp.opened||Date.now();
      store.saveProgress(lp.id,patch); localProg.remove(lp.id);
    }catch(e){ console.error(e); }
  }
  toast("Прогресс по открытым наборам перенесён в ваш аккаунт");
}

