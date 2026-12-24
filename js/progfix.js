/* ---------- Проверка и нормализация прогресса ----------
   users/{uid}/progress/{setId} пишут разные устройства и разные версии сайта. Битое значение (запись FSRS без state,
   дата последнего повторения «из будущего» с устройства со спешащими часами, NaN, строка вместо числа, null вместо объекта,
   список вместо объекта…) раньше роняло ответ в тренажёре. Поэтому прогресс нормализуется при чтении (store.js):
   битая запись по карточке сбрасывается (карточка - как новая для этого расписания), остальное сохраняется.
   checkProg(raw, cardIds) - то же с перечнем найденного (панель администратора «Проверить прогресс»): с cardIds убираются и
   записи по карточкам, которых в наборе больше нет. Модуль без зависимостей, кроме util.js. */
export const FS_STEPS_N=1;   // шагов изучения FSRS (FSRS_STEPS в srs.js)
/* Метка версии алгоритма в записях srs и fsrs: v = "версия:срок", к которому она относится. До версии 2 сайт завышал сроки: верный ответ, повторённый
   в тот же день, снова увеличивал интервал. Записи без действующей метки при чтении ограничиваются (capOld): стабильность и интервал -
   не больше OLD_MAX_DAYS дней, срок - не позже последнего ответа + OLD_MAX_DAYS. База не переписывается: исправленное сохранит следующий ответ.
   Старая версия сайта на другом телефоне пишет только свои поля, и в Firestore метка осталась бы от прежней записи - поэтому в ней срок: не совпал - метка
   не действует. Одно поле, а не два: у документа Firestore есть предел числа полей. */
export const ALG=2, OLD_MAX_DAYS=14;
export const mark=x=>({...x,v:`${ALG}:${x.due}`});
export const marked=x=>typeof x.v==="string"&&parseInt(x.v)>=ALG&&x.v.split(":")[1]===String(x.due);
const DAY=864e5, MIN_MS=0, MAX_MS=1e14, MAX_DAY=MAX_MS/DAY;   // даты FSRS - мс, SM-2 - номер дня (до 5138 г.)
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const num=v=>typeof v==="number"?v:typeof v==="string"&&v.trim()&&!isNaN(+v)?+v:NaN;
const fin=v=>Number.isFinite(num(v));
const cnt=v=>fin(v)&&num(v)>=0?Math.floor(num(v)):0;
// служебные поля: метка и день (ed или od)
const extra=(x,k)=>({...(typeof x.v==="string"?{v:x.v}:{}),...(fin(x[k])&&num(x[k])>=0?{[k]:num(x[k])}:{})});
const show=v=>{ try{ const s=JSON.stringify(v); return s===undefined?String(v):s.length>80?s.slice(0,80)+"…":s; }catch{ return String(v); } };

// SM-2: {reps, int, ease, lapses, due - номер дня}; без даты - битая
function fixSm2(r,bad){
  if(!obj(r)) return bad("не объект: "+show(r));
  let due=num(r.due);
  if(!Number.isFinite(due)) return bad("нет даты повторения (due: "+show(r.due)+")");
  if(due>1e9){ due=Math.floor(due/DAY); }   // дата в мс вместо номера дня
  if(due<0||due>MAX_DAY) return bad("неверная дата повторения (due: "+show(r.due)+")");
  if(cnt(r.int)>36500) return bad("неверный интервал (int: "+show(r.int)+")");   // больше 100 лет: следующий ответ отложил бы карточку навсегда
  const ease=num(r.ease), out={reps:cnt(r.reps),int:cnt(r.int),ease:Number.isFinite(ease)&&ease>=1.3&&ease<=5?ease:2.5,lapses:cnt(r.lapses),due:Math.floor(due),...extra(r,"ed")};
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
  return {due,stab,diff:!Number.isFinite(diff)?0:state?Math.min(10,Math.max(1,diff)):diff,reps:cnt(x.reps),lapses:cnt(x.lapses),state,last,step,...extra(x,"od")};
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
  // отметки в дополнительных списках звёздочек: {список:[id карточек]}
  if("marks" in src){ if(!obj(src.marks)){ if(src.marks!=null) add("marks","","не объект: "+show(src.marks),"reset"); delete p.marks; }
    else p.marks=Object.fromEntries(Object.entries(src.marks).map(([l,v])=>[l,list(v,w=>add("marks","",w,"fix")).filter(id=>{ if(gone(id)) add("marks",id,"карточки нет в наборе","drop"); return !gone(id); })])); }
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
  return capOld(p);
}
const mapVals=(o,f)=>{ let same=true; const out=Object.fromEntries(Object.entries(o).map(([k,v])=>{ const y=f(v); if(y!==v) same=false; return [k,y]; })); return same?o:out; };
// завышенные сроки старых версий (записи без метки): ограничить; p уже нормализован
function capOld(p){
  if(p.srs) p.srs=mapVals(p.srs,x=>marked(x)||x.int<=OLD_MAX_DAYS?x:{...x,int:OLD_MAX_DAYS,due:x.due-x.int+OLD_MAX_DAYS});
  if(p.fsrs) p.fsrs=mapVals(p.fsrs,x=>{ if(marked(x)) return x;
    const max=x.last?x.last+OLD_MAX_DAYS*DAY:Date.now()+OLD_MAX_DAYS*DAY, due=x.due<=max?x.due:x.last?max:Date.now();   // дата ответа неизвестна, срок далеко - повторить сейчас
    return due===x.due&&x.stab<=OLD_MAX_DAYS?x:{...x,stab:Math.min(x.stab,OLD_MAX_DAYS),due}; });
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

const smDay=r=>r?r.due-r.int:-Infinity, fsAt=x=>x?x.last||0:-Infinity;   // день (SM-2) и время (FSRS) последнего ответа
/* Брать ли число ошибок из старого прогресса (копия, гость) вместо нынешнего: в нём ошибка позже, а при том же дне ошибки - если с тех
   пор на карточку не отвечали. Верные ответы ошибки снимают, и снятые не должны возвращаться. */
export function takeMiss(cur,old,id){
  const v=(p,f)=>(p[f]||{})[id], at=(v(old,"missAt")||0)-(v(cur,"missAt")||0);
  return (v(old,"miss")||0)>(v(cur,"miss")||0)&&(at>0||at===0&&fsAt(v(cur,"fsrs"))<=fsAt(v(old,"fsrs"))&&smDay(v(cur,"srs"))<=smDay(v(old,"srs")));
}
/* Прогресс из резервной копии (old) поверх нынешнего (cur): возвращает patch только с тем, чего нет или что свежее.
   Свежесть карточки: FSRS - по дате последнего повторения, SM-2 - по дню последнего ответа (due - int), ошибки - по missAt.
   «Знаю» дописывается, только если по карточке нет таких же или более новых данных; звёздочки - добавляются. */
export function mergeProg(cur,old){
  const c=normProg(cur), o=normProg(old), g=(p,f)=>p[f]||{};
  const patch={knownAdd:[],starAdd:[],srs:{},fsrs:{},miss:{},missAt:{}};
  for(const [k,v] of Object.entries(g(o,"srs"))) if(smDay(v)>smDay(g(c,"srs")[k])) patch.srs[k]=v;
  for(const [k,v] of Object.entries(g(o,"fsrs"))) if(fsAt(v)>fsAt(g(c,"fsrs")[k])) patch.fsrs[k]=v;
  for(const [k,v] of Object.entries(g(o,"miss"))) if(takeMiss(c,o,k)) patch.miss[k]=v;
  for(const [k,v] of Object.entries(g(o,"missAt"))) if(v>(g(c,"missAt")[k]||0)) patch.missAt[k]=v;
  const known=new Set(c.known), star=new Set(c.starred||[]), touched=k=>!!(g(c,"srs")[k]&&!patch.srs[k]||g(c,"fsrs")[k]&&!patch.fsrs[k]);
  patch.knownAdd=o.known.filter(k=>!known.has(k)&&!touched(k)); patch.starAdd=(o.starred||[]).filter(k=>!star.has(k));
  const marks=Object.entries(g(o,"marks")).map(([l,v])=>[l,v.filter(k=>!(g(c,"marks")[l]||[]).includes(k))]).filter(([,v])=>v.length); if(marks.length) patch.markAdd=Object.fromEntries(marks);
  return patch;
}
export const emptyPatch=p=>Object.values(p).every(v=>!(Array.isArray(v)?v.length:Object.keys(v).length));
