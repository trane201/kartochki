import { store, user } from "./state.js";
import { ADMIN_EMAIL, FB_VERSION, LS, rid, sleep, toast } from "./util.js";

/* ---------- Хранилища ---------- */
export const localProg = {
  K: "kartochki_progress_v1",
  all(){ return LS.get(this.K, {}); },
  get(id){ return this.all()[id] || { known: [] }; },
  set(id, p){ const a=this.all(); a[id]=applyPatch(a[id]||{known:[]},p); LS.set(this.K,a); },
  reset(id, p){ const a=this.all(); a[id]=p; LS.set(this.K,a); },
  list(){ return Object.entries(this.all()).map(([id,v])=>({id,...v})); },
  remove(id){ const a=this.all(); delete a[id]; LS.set(this.K,a); }
};
export const localStats = { get(){ return LS.get("kartochki_stats_v1",{days:{}}); },
  addDaily(d,run){ const a=this.get(); a.daily=a.daily||{}; const x=a.daily[d]||{runs:[]}; x.runs=[...(x.runs||[]),run]; a.daily[d]=x; LS.set("kartochki_stats_v1",a); },
  add(pend){ const a=this.get(); for(const [d,v] of Object.entries(pend)){ const c=a.days[d]||{n:0,ok:0}; a.days[d]={n:c.n+v.n,ok:c.ok+v.ok}; } LS.set("kartochki_stats_v1",a); } };
/* Изменения прогресса передаются «разницей», а не целыми списками: так iPhone и компьютер не затирают отметки друг друга.
   patch: {knownAdd, knownDel, starAdd, starDel: [id карточек], srs:{id:{...}}, miss:{id:n}, title?, opened?} */
export function applyPatch(p, patch){
  p={known:[],...p};
  const upd=(list,add,del)=>{ const st=new Set(list||[]); (add||[]).forEach(x=>st.add(x)); (del||[]).forEach(x=>st.delete(x)); return [...st]; };
  if(patch.knownAdd||patch.knownDel) p.known=upd(p.known,patch.knownAdd,patch.knownDel);
  if(patch.starAdd||patch.starDel) p.starred=upd(p.starred,patch.starAdd,patch.starDel);
  if(patch.srs) p.srs={...(p.srs||{}),...patch.srs};
  if(patch.miss) p.miss={...(p.miss||{}),...patch.miss};
  if(patch.missAt) p.missAt={...(p.missAt||{}),...patch.missAt};
  if(patch.fsrs) p.fsrs={...(p.fsrs||{}),...patch.fsrs};
  if(patch.title!=null) p.title=patch.title;
  if(patch.opened!=null) p.opened=patch.opened;
  return p;
}

export function demoStore(){
  const K="kartochki_demo_sets_v1";
  const u={ uid:"demo", email:"демо-режим" };
  return {
    demo:true,
    onAuth(cb){ cb(u); },
    async signIn(){}, async signUp(){}, async signOut(){ toast("В демо-режиме выход не нужен"); }, async reset(){},
    async mySets(){ return Object.values(LS.get(K,{})).sort((a,b)=>b.updatedAt-a.updatedAt); },
    async getSet(id){ return LS.get(K,{})[id] || null; },
    async saveSet(s){ const all=LS.get(K,{}); const id=s.id||rid();
      all[id]={...s,id,ownerId:u.uid,createdAt:s.createdAt||Date.now(),updatedAt:Date.now()}; LS.set(K,all); return id; },
    async deleteSet(id){ const all=LS.get(K,{}); delete all[id]; LS.set(K,all); localProg.remove(id); },
    async getProgress(id){ return localProg.get(id); },
    saveProgress(id,p){ localProg.set(id,p); },
    async resetProgress(id,p){ localProg.reset(id,p); },
    async studying(){ return localProg.list(); },
    async sharedSets(){ return []; },
    async removeStudying(id){ localProg.remove(id); },
    async getStats(){ return localStats.get(); },
    saveStats(pend){ localStats.add(pend); },
    saveDaily(d,run){ localStats.addDaily(d,run); },
    async getPrefs(){ return {}; }, savePrefs(){}
  };
}

export async function firebaseStore(cfg){
  const base=`https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [A0,A,F]=await Promise.all([import(base+"firebase-app.js"),import(base+"firebase-auth.js"),import(base+"firebase-firestore.js")]);
  const fapp=A0.initializeApp(cfg), auth=A.getAuth(fapp);
  auth.languageCode="ru";   // письма (сброс пароля) - на русском
  let db;
  // локальный кэш базы: наборы и прогресс доступны без интернета, изменения уходят на сервер при появлении связи
  try{ db=F.initializeFirestore(fapp,{localCache:F.persistentLocalCache({tabManager:F.persistentMultipleTabManager()})}); }
  catch{ db=F.getFirestore(fapp); }
  let me=null;
  const progDoc=id=>F.doc(db,"users",me.uid,"progress",id);
  const bg=p=>{ p.catch(e=>{ console.error(e); if(e.code==="permission-denied") toast("Нет прав на сохранение"); }); };
  const get=async ref=>{ try{ return await F.getDoc(ref); }catch(e){ if(e.code==="permission-denied") throw e; return await F.getDocFromCache(ref); } };
  return {
    demo:false,
    onAuth(cb){ A.onAuthStateChanged(auth,u=>{ me=u; cb(u); }); },
    signIn:(e,p)=>A.signInWithEmailAndPassword(auth,e,p),
    signUp:(e,p)=>A.createUserWithEmailAndPassword(auth,e,p),
    signOut:()=>A.signOut(auth),
    reset:e=>A.sendPasswordResetEmail(auth,e),
    async mySets(){
      const snap=await F.getDocs(F.query(F.collection(db,"sets"),F.where("ownerId","==",me.uid)));
      return snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>b.updatedAt-a.updatedAt);
    },
    async getSet(id){
      try{ const s=await get(F.doc(db,"sets",id)); return s.exists()?{id:s.id,...s.data()}:null; }
      catch(e){ return null; }
    },
    async saveSet(s){
      const adm=(me.email||"").toLowerCase()===ADMIN_EMAIL;   // наборы администратора - общие для всех
      const data={title:s.title,description:s.description||"",folder:s.folder||"",lang:s.lang||"auto",cards:s.cards,public:adm||!!s.public,shared:adm,
        ownerId:me.uid,createdAt:s.createdAt||Date.now(),updatedAt:Date.now()};
      const ref=s.id?F.doc(db,"sets",s.id):F.doc(F.collection(db,"sets"));
      const p=F.setDoc(ref,data); bg(p);
      if(navigator.onLine) await Promise.race([p,sleep(5000)]);   // без интернета не ждём - сохранится позже
      return ref.id;
    },
    async deleteSet(id){ bg(F.deleteDoc(F.doc(db,"sets",id))); bg(F.deleteDoc(progDoc(id))); },
    async getProgress(id){
      if(!me) return localProg.get(id);
      try{ const s=await get(progDoc(id)); return s.exists()?{known:[],...s.data()}:{known:[]}; }catch{ return {known:[]}; }
    },
    saveProgress(id,patch){
      if(!me) return localProg.set(id,patch);
      // добавления и удаления в одном поле нельзя записать одной операцией - поэтому две записи в одном пакете
      const a={}, b={}, has=o=>o&&Object.keys(o).length;
      if(patch.knownAdd?.length) a.known=F.arrayUnion(...patch.knownAdd);
      if(patch.starAdd?.length) a.starred=F.arrayUnion(...patch.starAdd);
      if(patch.knownDel?.length) b.known=F.arrayRemove(...patch.knownDel);
      if(patch.starDel?.length) b.starred=F.arrayRemove(...patch.starDel);
      if(has(patch.srs)) a.srs=patch.srs;
      if(has(patch.miss)) a.miss=patch.miss;
      if(has(patch.missAt)) a.missAt=patch.missAt;
      if(has(patch.fsrs)) a.fsrs=patch.fsrs;
      if(patch.title!=null) a.title=patch.title;
      if(patch.opened!=null) a.opened=patch.opened;
      const w=F.writeBatch(db); w.set(progDoc(id),a,{merge:true}); if(has(b)) w.set(progDoc(id),b,{merge:true}); bg(w.commit());
    },
    async resetProgress(id,p){ if(!me) return localProg.reset(id,p); bg(F.setDoc(progDoc(id),p)); },
    async sharedSets(){
      const snap=await F.getDocs(F.query(F.collection(db,"sets"),F.where("shared","==",true),F.where("public","==",true)));
      return snap.docs.map(d=>({id:d.id,...d.data()}));
    },
    async studying(){
      if(!me) return localProg.list();
      const snap=await F.getDocs(F.collection(db,"users",me.uid,"progress"));
      return snap.docs.map(d=>({id:d.id,...d.data()}));
    },
    async removeStudying(id){ if(!me) return localProg.remove(id); bg(F.deleteDoc(progDoc(id))); },
    async getStats(){ if(!me) return localStats.get(); try{ const s=await get(F.doc(db,"users",me.uid,"meta","stats")); return s.exists()?{days:{},...s.data()}:{days:{}}; }catch{ return {days:{}}; } },
    async getPrefs(){ if(!me) return {}; try{ const s=await get(F.doc(db,"users",me.uid,"meta","prefs")); return s.exists()?s.data():{}; }catch{ return {}; } },
    savePrefs(pr){ if(!me) return; bg(F.setDoc(F.doc(db,"users",me.uid,"meta","prefs"),pr,{merge:true})); },
    saveDaily(d,run){ if(!me) return localStats.addDaily(d,run);   // попытки дня копятся списком
      bg(F.setDoc(F.doc(db,"users",me.uid,"meta","stats"),{daily:{[d]:{runs:F.arrayUnion(run)}}},{merge:true})); },
    saveStats(pend){ if(!me) return localStats.add(pend);
      const days={}; for(const [d,v] of Object.entries(pend)) days[d]={n:F.increment(v.n),ok:F.increment(v.ok)};   // прибавляем, а не перезаписываем
      bg(F.setDoc(F.doc(db,"users",me.uid,"meta","stats"),{days},{merge:true})); }
  };
}

/* Кэш наборов на время сессии */
export const setCache=new Map();
export async function getSetC(id){ if(setCache.has(id)) return setCache.get(id); const s=await store.getSet(id); if(s) setCache.set(id,s); return s; }
export async function sharedSetsC(){ try{ const l=await store.sharedSets(); l.forEach(s=>setCache.set(s.id,s)); return l; }catch(e){ console.error(e); return []; } }
export async function mySetsC(){ if(!user) return []; const l=await store.mySets(); l.forEach(s=>setCache.set(s.id,s)); return l; }

/* Прогресс, накопленный без входа (наборы по ссылке), переносим в аккаунт */
export async function moveGuestProgress(){
  const list=localProg.list(); if(!list.length) return;
  for(const lp of list){
    try{
      const sp=await store.getProgress(lp.id), ssrs=sp.srs||{}, smiss=sp.miss||{}, sk=new Set(sp.known||[]), ss=new Set(sp.starred||[]);
      const patch={knownAdd:(lp.known||[]).filter(x=>!sk.has(x)), starAdd:(lp.starred||[]).filter(x=>!ss.has(x)), srs:{}, miss:{}};
      for(const [k,v] of Object.entries(lp.srs||{})) if(!ssrs[k]||(v.reps||0)>(ssrs[k].reps||0)) patch.srs[k]=v;
      for(const [k,v] of Object.entries(lp.miss||{})) if(v>(smiss[k]||0)) patch.miss[k]=v;
      if(lp.title) patch.title=lp.title; patch.opened=lp.opened||Date.now();
      store.saveProgress(lp.id,patch); localProg.remove(lp.id);
    }catch(e){ console.error(e); }
  }
  toast("Прогресс по открытым наборам перенесён в ваш аккаунт");
}

