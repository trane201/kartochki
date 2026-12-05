import { plainPron } from "./kinds.js";
import { settings } from "./settings.js";
import { nOpts } from "./ui.js";
import { esc, shuffle } from "./util.js";

/* ---------- Пиньинь: тоны, цвета, сравнение ---------- */
export const TONE_MAP={};
"āáǎà a|ēéěè e|īíǐì i|ōóǒò o|ūúǔù u|ǖǘǚǜ ü".split("|").forEach(g=>{ const [m,b]=g.split(" "); [...m].forEach((ch,i)=>TONE_MAP[ch]=[b,i+1]); });
export const VOW="aeiouüvāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ";
export const SYL_RE=new RegExp(`(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?[${VOW}]+(?:ng(?![${VOW}])|n(?![${VOW}])|r(?![${VOW}]))?[1-5]?`,"gi");
export const isPinyin = s => /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(s) || /[a-zü]+[1-5]\b/i.test(s);
export function sylTone(syl){ const d=syl.match(/[1-5]$/); if(d) return +d[0]%5; for(const ch of syl) if(TONE_MAP[ch.toLowerCase()]) return TONE_MAP[ch.toLowerCase()][1]; return 0; }
export function toneHtml(s){
  if(!settings.tones||!isPinyin(s)) return esc(s);
  let out="", last=0; s.replace(SYL_RE,(m,off)=>{ out+=esc(s.slice(last,off))+`<span class="t${sylTone(m)}">${esc(m)}</span>`; last=off+m.length; return m; });
  return out+esc(s.slice(last));
}
// транскрипция карточки по типу набора: пиньинь китайского - с цветами тонов, у английского - в [скобках]
export const pHtml=(c,v=c&&c.p)=>!v?"":(!c||!c.kind||c.kind==="zh")?toneHtml(v):plainPron(c.kind,v);
export function pinyinKey(s, withTones){
  let out=""; for(const syl of (s.toLowerCase().replace(/u:/g,"ü").match(SYL_RE)||[])){
    let base="", tone=0; for(const ch of syl){ if(TONE_MAP[ch]){ base+=TONE_MAP[ch][0]; tone=TONE_MAP[ch][1]; } else if(/[1-5]/.test(ch)) tone=+ch%5; else base+=ch; }
    out+=base.replace(/ü/g,"v")+(withTones&&tone?tone:"")+"|";
  } return out;
}
export const normAns = s => String(s).toLowerCase().replace(/ё/g,"е").replace(/\([^)]*\)/g," ").replace(/[.,;:!?«»"'’…\-–—]/g," ").replace(/\s+/g," ").trim();
export function lev(a,b){ if(Math.abs(a.length-b.length)>1) return 2; const d=[...Array(b.length+1).keys()];
  for(let i=1;i<=a.length;i++){ let p=d[0]; d[0]=i; for(let j=1;j<=b.length;j++){ const t=d[j]; d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]===b[j-1]?0:1)); p=t; } } return d[b.length]; }
export function answerMatches(given, correct){
  const g=normAns(given); if(!g) return false;
  const variants=[normAns(correct), ...String(correct).split(/[;,/]/).map(normAns)].filter(Boolean);
  if(variants.includes(g)) return true;
  return variants.some(v=>v.length>=5&&lev(g,v)<=1) ? "typo" : false;
}

/* ---------- Тоны пиньиня: разбор и варианты ---------- */
/* Английский ответ: регистр, лишние пробелы, артикли a/an/the и «to» перед глаголом не считаются ошибкой;
   опечатка в одну букву в слове длиннее 4 букв - "typo" («почти верно»). */
export const enNorm=s=>normAns(s).replace(/^to /,"").replace(/^(a|an|the) /,"").trim();
export function enMatch(given, correct){
  const g=enNorm(given); if(!g) return false;
  const variants=[enNorm(correct), ...String(correct).split(/[;,/]/).map(enNorm)].filter(Boolean);
  if(variants.includes(g)) return true;
  const gw=g.split(" ");
  return variants.some(v=>{ const vw=v.split(" "); if(vw.length!==gw.length) return false;
    const diff=vw.map((w,k)=>w===gw[k]?0:w.length>4&&lev(gw[k],w)<=1?1:2);
    return !diff.includes(2)&&diff.filter(Boolean).length===1; })?"typo":false;
}
export const MARKS={a:"āáǎà",e:"ēéěè",i:"īíǐì",o:"ōóǒò",u:"ūúǔù","ü":"ǖǘǚǜ"};
export function parsePinyin(p){
  const out=[], s=String(p).replace(/u:/gi,"ü"); let last=0;
  s.replace(SYL_RE,(m,off)=>{ if(off>last) out.push({text:s.slice(last,off)});
    let base="", tone=0; for(const ch of m){ const k=TONE_MAP[ch.toLowerCase()]; if(k){ base+=ch===ch.toLowerCase()?k[0]:k[0].toUpperCase(); tone=k[1]; } else if(/[1-5]/.test(ch)) tone=+ch%5; else base+=ch==="v"?"ü":ch==="V"?"Ü":ch; }
    out.push({syl:true,base,tone}); last=off+m.length; return m; });
  if(last<s.length) out.push({text:s.slice(last)});
  return out;
}
export function markSyl(base,tone){
  if(!tone) return base;
  const low=base.toLowerCase(); let i=low.indexOf("a"); if(i<0) i=low.indexOf("e"); if(i<0&&low.includes("ou")) i=low.indexOf("o");
  if(i<0) for(let k=low.length-1;k>=0;k--) if("iouü".includes(low[k])){ i=k; break; }
  if(i<0||!MARKS[low[i]]) return base;
  let mk=MARKS[low[i]][tone-1]; if(base[i]!==low[i]) mk=mk.toUpperCase();
  return base.slice(0,i)+mk+base.slice(i+1);
}
export const buildPinyin=(parts,tones)=>{ let k=0; return parts.map(x=>x.syl?markSyl(x.base,tones[k++]):x.text).join(""); };
export const toneable=c=>!!c.p&&isPinyin(c.p)&&parsePinyin(c.p).some(x=>x.syl&&x.tone);
export function toneOptions(p){
  const parts=parsePinyin(p), syl=parts.filter(x=>x.syl), orig=syl.map(x=>x.tone), correct=buildPinyin(parts,orig);
  const mutable=syl.map((x,i)=>x.tone?i:-1).filter(i=>i>=0);
  const set=new Set([correct]); let tries=0;
  while(set.size<nOpts()&&tries++<200){ const t=orig.slice();
    shuffle(mutable).slice(0,1+Math.floor(Math.random()*Math.min(2,mutable.length))).forEach(i=>{ let nt; do{ nt=1+Math.floor(Math.random()*4); }while(nt===orig[i]); t[i]=nt; });
    set.add(buildPinyin(parts,t)); }
  return {correct, options:shuffle([...set])};
}

