/* ---------- Проверка и нормализация прогресса ----------
   users/{uid}/progress/{setId} пишут разные устройства и разные версии сайта. Битое значение (запись FSRS без state,
   дата последнего повторения «из будущего» с устройства со спешащими часами, NaN, строка вместо числа, null вместо объекта,
   список вместо объекта…) раньше роняло ответ в тренажёре. Поэтому прогресс нормализуется при чтении (store.js):
   битая запись по карточке сбрасывается (карточка - как новая для этого расписания), остальное сохраняется.
   checkProg(raw, cardIds) - то же с перечнем найденного (панель администратора «Проверить прогресс»): с cardIds убираются и
   записи по карточкам, которых в наборе больше нет. Модуль без зависимостей, кроме util.js. */
export const FS_STEPS_N=1;   // шагов изучения FSRS (FSRS_STEPS в srs.js)
const DAY=864e5, MIN_MS=0, MAX_MS=1e14, MAX_DAY=MAX_MS/DAY;   // даты FSRS - мс, SM-2 - номер дня (до 5138 г.)
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const num=v=>typeof v==="number"?v:typeof v==="string"&&v.trim()&&!isNaN(+v)?+v:NaN;
const fin=v=>Number.isFinite(num(v));
const cnt=v=>fin(v)&&num(v)>=0?Math.floor(num(v)):0;
const show=v=>{ try{ const s=JSON.stringify(v); return s===undefined?String(v):s.length>80?s.slice(0,80)+"…":s; }catch{ return String(v); } };

// SM-2: {reps, int, ease, lapses, due - номер дня}; без даты - битая
function fixSm2(r,bad){
  if(!obj(r)) return bad("не объект: "+show(r));
  let due=num(r.due);
  if(!Number.isFinite(due)) return bad("нет даты повторения (due: "+show(r.due)+")");
  if(due>1e9){ due=Math.floor(due/DAY); }   // дата в мс вместо номера дня
  if(due<0||due>MAX_DAY) return bad("неверная дата повторения (due: "+show(r.due)+")");
  if(cnt(r.int)>36500) return bad("неверный интервал (int: "+show(r.int)+")");   // больше 100 лет: следующий ответ отложил бы карточку навсегда
  const ease=num(r.ease), out={reps:cnt(r.reps),int:cnt(r.int),ease:Number.isFinite(ease)&&ease>=1.3&&ease<=5?ease:2.5,lapses:cnt(r.lapses),due:Math.floor(due)};
  return out;
}
// FSRS: {due, stab, diff, reps, lapses, state, last, step}; без состояния, даты или стабильности - битая
function fixFs(x,bad,now){
  if(!obj(x)) return bad("не объект: "+show(x));
  const state=num(x.state);
  if(![0,1,2,3].includes(state)) return bad("нет состояния (state: "+show(x.state)+")");
  const due=num(x.due);
  if(!Number.isFinite(due)||due<MIN_MS||due>MAX_MS) return bad("неверная дата повторения (due: "+show(x.due)+")");
  const stab=num(x.stab), diff=num(x.diff);
  if(!Number.isFinite(stab)||stab<0||state&&stab<=0) return bad("неверная стабильность (stab: "+show(x.stab)+")");
  if(!Number.isFinite(diff)&&state) return bad("неверная сложность (diff: "+show(x.diff)+")");
  let last=x.last==null?null:num(x.last);
  if(last!=null&&(!Number.isFinite(last)||last<MIN_MS||last>MAX_MS)) last=null;
  if(last!=null&&last>now) last=now;   // часы другого устройства спешили - иначе FSRS отказывается считать («Invalid delta_t»)
  const step=state===1||state===3?Math.min(cnt(x.step),FS_STEPS_N-1):0;
  return {due,stab,diff:!Number.isFinite(diff)?0:state?Math.min(10,Math.max(1,diff)):diff,reps:cnt(x.reps),lapses:cnt(x.lapses),state,last,step};
}
// что поправлено без сброса записи (для отчёта): сравнение исходной и исправленной записи
// без step запись в изучении/переучивании (state 1, 3) не исправна: ts-fsrs требует шаг («Invalid step value»)
const sameFs=(a,b)=>["due","stab","diff","reps","lapses","state","last","step"].every(k=>(a[k]??null)===(b[k]??null)||(k==="step"&&!a[k]&&!b[k]&&(a[k]===0||b.state===0||b.state===2)));
const sameSm=(a,b)=>["reps","int","ease","lapses","due"].every(k=>a[k]===b[k]);
const list=(v,bad)=>{ if(Array.isArray(v)) return v.filter(x=>typeof x==="string"&&x||typeof x==="number").map(String);
  if(v==null) return []; if(obj(v)){ bad("объект вместо списка"); return Object.keys(v).filter(k=>v[k]); } if(typeof v==="string"){ bad("строка вместо списка"); return [v]; }
  bad("не список: "+show(v)); return []; };

/* raw - прогресс набора как в базе; cardIds - id карточек набора (необязательно).
   Возвращает {p - исправленный прогресс, issues:[{field, card, what, fixed:"reset"|"fix"|"drop"}]}. */
export function checkProg(raw,cardIds,now=Date.now()){
  const issues=[], add=(field,card,what,fixed)=>issues.push({field,card,what,fixed});
  const src=obj(raw)?raw:{}; if(raw!=null&&!obj(raw)) add("","","прогресс - не объект","reset");
  const p={...src};
  const has=cardIds?new Set(cardIds):null, gone=id=>has&&!has.has(id);
  ["known","starred"].forEach(f=>{ if(!(f in src)&&f==="starred") return;
    p[f]=list(src[f],w=>add(f,"",w,"fix"));
    if(has){ const keep=p[f].filter(id=>!gone(id)); if(keep.length<p[f].length) p[f].filter(gone).forEach(id=>add(f,id,"карточки нет в наборе","drop")); p[f]=keep; } });
  const map=(f,fix)=>{ if(!(f in src)) return;
    const v=src[f]; if(v==null){ p[f]={}; return; }
    if(!obj(v)){ add(f,"","не объект: "+show(v),"reset"); p[f]={}; return; }
    const out={};
    Object.entries(v).forEach(([id,x])=>{
      if(gone(id)){ add(f,id,"карточки нет в наборе","drop"); return; }
      let why=null; const y=fix(x,w=>{ why=w; return null; },id);
      if(y==null){ if(why) add(f,id,why,"reset"); return; }
      out[id]=y; });
    p[f]=out; };
  // исправная запись остаётся как есть (тот же объект и набор полей), поправленная - заменяется
  map("srs",(x,bad,id)=>{ const y=fixSm2(x,bad); if(!y) return y; if(sameSm(x,y)) return x; add("srs",id,"неверные поля "+show(x),"fix"); return y; });
  map("fsrs",(x,bad,id)=>{ const y=fixFs(x,bad,now); if(!y) return y; if(sameFs(x,y)) return x;
    add("fsrs",id,(fin(x.last)&&num(x.last)>now?"дата последнего повторения в будущем":"неверные поля")+" "+show(x),"fix"); return y; });
  map("miss",(x,bad)=>{ const n=num(x); if(!Number.isFinite(n)||n<0) return bad("не число: "+show(x)); return Math.floor(n); });
  map("missAt",(x,bad)=>{ const n=num(x); if(!Number.isFinite(n)||n<0) return bad("не номер дня: "+show(x));
    const d=Math.floor(n>1e9?n/DAY:n); return d>MAX_DAY?bad("не номер дня: "+show(x)):d; });
  return {p,issues};
}
// нормализация при чтении: без отчёта; найденное запоминается по набору (для снимка в сообщении об ошибке)
export const PROG_ISSUES=new Map();
export function normProg(raw,id){
  const {p,issues}=checkProg(raw);
  if(id!=null){ if(issues.length) PROG_ISSUES.set(id,issues); else PROG_ISSUES.delete(id); }
  return p;
}
/* Запись прогресса (store.saveProgress, оба хранилища): дата последнего повторения FSRS не позже текущего момента,
   дата ошибки missAt (номер дня) не позже сегодняшнего. Меняет и возвращает patch. */
export function capPatch(patch,now=Date.now()){
  if(!obj(patch)) return patch;
  if(obj(patch.fsrs)) for(const [id,x] of Object.entries(patch.fsrs)) if(obj(x)&&fin(x.last)&&num(x.last)>now) patch.fsrs[id]={...x,last:now};
  if(obj(patch.missAt)){ const d=Math.floor((now-new Date(now).getTimezoneOffset()*6e4)/DAY);
    for(const [id,v] of Object.entries(patch.missAt)) if(fin(v)&&num(v)>d) patch.missAt[id]=d; }
  return patch;
}
// одинаковые id карточек в наборе (у таких карточек общий прогресс)
export function dupIds(cards){
  const seen=new Map(), out=[];
  (cards||[]).forEach(c=>{ if(!c) return; const o=seen.get(c.id); if(o) out.push({id:c.id,a:o.t,b:c.t}); else seen.set(c.id,c); });
  return out;
}

/* Прогресс из резервной копии (old) поверх нынешнего (cur): возвращает patch только с тем, чего нет или что свежее.
   Свежесть карточки: FSRS - по дате последнего повторения, SM-2 - по дню последнего ответа (due - int), ошибки - по missAt.
   «Знаю» дописывается, только если по карточке нет таких же или более новых данных; звёздочки - добавляются. */
export function mergeProg(cur,old){
  const c=normProg(cur), o=normProg(old), g=(p,f)=>p[f]||{}, smDay=r=>r?r.due-r.int:-Infinity, fsAt=x=>x?x.last||0:-Infinity;
  const patch={knownAdd:[],starAdd:[],srs:{},fsrs:{},miss:{},missAt:{}};
  for(const [k,v] of Object.entries(g(o,"srs"))) if(smDay(v)>smDay(g(c,"srs")[k])) patch.srs[k]=v;
  for(const [k,v] of Object.entries(g(o,"fsrs"))) if(fsAt(v)>fsAt(g(c,"fsrs")[k])) patch.fsrs[k]=v;
  for(const [k,v] of Object.entries(g(o,"miss"))) if(v>(g(c,"miss")[k]||0)&&(g(o,"missAt")[k]||0)>=(g(c,"missAt")[k]||0)) patch.miss[k]=v;
  for(const [k,v] of Object.entries(g(o,"missAt"))) if(v>(g(c,"missAt")[k]||0)) patch.missAt[k]=v;
  const known=new Set(c.known), star=new Set(c.starred||[]), touched=k=>!!(g(c,"srs")[k]&&!patch.srs[k]||g(c,"fsrs")[k]&&!patch.fsrs[k]);
  patch.knownAdd=o.known.filter(k=>!known.has(k)&&!touched(k)); patch.starAdd=(o.starred||[]).filter(k=>!star.has(k));
  return patch;
}
export const emptyPatch=p=>Object.values(p).every(v=>!(Array.isArray(v)?v.length:Object.keys(v).length));
