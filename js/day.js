"use strict";
/* ================= one day: which workout, skips, substitutes, extras, saving =================
   A day record: {date, wk, ex:{exerciseId:{w,r,wu,dr,nt}}, bw, sk, sb, xd, ss} plus, since v2 of the app:
   ad — exercises done on top of the plan that day (ids; their definitions are in xd when they are not in the
   program), ci — "был в зале" without sets written down. Fields this version does not know are kept. */
const wdOf=date=>(parse(date).getDay()+6)%7;
const wkById=id=>PROG.workouts.find(w=>w.id===id)||null;
function logWorkout(){
  if(S.logW&&wkById(S.logW))return wkById(S.logW);
  const own=wkById(GymJourney.workoutOf(PROG,S.docs.get(S.date)));
  return own||GymJourney.nextWorkout(PROG,S.docs,S.date)||PROG.workouts[0];
}
/* the day's skips, substitutes and extras are read from its record once, then kept while editing */
function readDay(doc){
  if(S.skDate===S.date)return;
  const obj=v=>Object.assign({},v&&typeof v==="object"?v:{});
  S.sk=new Set(doc&&Array.isArray(doc.sk)?doc.sk:[]);
  S.sb=obj(doc&&doc.sb);S.xd=obj(doc&&doc.xd);
  S.ad=doc&&Array.isArray(doc.ad)?doc.ad.slice():[];
  S.subGone=new Set();S.skDate=S.date;
}
/* superset groups of a workout: exercises linked to the next one, in a row. tag: {g:"A", k: place 1…n, n} */
const linked=(W,i)=>!!(W.ex[i+1]&&W.ex[i].ln===W.ex[i+1].id);
function ssTags(W){
  const out={};let letter=0;
  for(let i=0;i<W.ex.length;i++){
    let j=i;while(linked(W,j))j++;
    if(j>i){const g=String.fromCharCode(65+letter++);for(let k=i;k<=j;k++)out[W.ex[k].id]={g:g,k:k-i+1,n:j-i+1};i=j;}
  }
  return out;
}
const dayDef=id=>allEx().find(x=>x.id===id)||(Array.isArray(S.xd[id])?cleanEx(unpackEx(S.xd[id])):null);
/* today's substitute for a planned exercise (machine busy): a separate exercise with its own history;
   the planned one is skipped for the day and its progress is untouched */
const subFor=slot=>S.sb[slot.id]?dayDef(S.sb[slot.id]):null;
/* extras of the day; the ones that are already in the chosen workout show up there */
const extras=W=>S.ad.filter(id=>!W.ex.some(e=>e.id===id)).map(dayDef).filter(Boolean);
/* a picked exercise as a definition: the program's own (same history) or a new one, remembered in xd */
function defOf(to,sets){
  const known=to.lib?allEx().find(e=>e.lib===to.lib):null;
  if(known){delete S.xd[known.id];return known;}
  const lx=to.lib?LIBMAP[to.lib]:null,d=lx||catDefaults(GROUPS[to.g],CAT.e[to.q],to.u||0);
  let id=to.lib?safeId(to.lib):"";   /* the id a catalog exercise gets in a program, so its history joins up later */
  if(!id||allEx().some(e=>e.id===id))id=rid("x");
  const def=cleanEx({id:id,lib:to.lib||null,name:to.name,g:to.g,q:to.q,sets:sets||d.sets,lo:d.lo,hi:d.hi,step:d.step,unit:d.unit,start:0});
  S.xd[def.id]=packEx(def);
  return def;
}
function pickSub(to){
  const W=S.curW,slot=W&&W.ex.find(e=>e.id===S.subFor);
  if(!slot){S.subFor=null;closeSheet();return;}
  if(to.lib&&W.ex.some(e=>e.lib===to.lib&&e.id!==slot.id)){toast("«"+to.name+"» уже есть в этой тренировке");return;}
  const def=defOf(to,slot.sets);
  S.sk.add(slot.id);S.sb[slot.id]=def.id;S.subGone.delete(def.id);S.subFor=null;
  closeSheet();haptic("hit");renderLog();onEdit();flush();
  toast("Сегодня «"+def.name+"» вместо «"+slot.name+"» — у него своя история");
}
function removeSub(slot){
  const id=S.sb[slot.id];if(!id)return;
  flush();delete S.sb[slot.id];delete S.xd[id];S.subGone.add(id);S.sk.delete(slot.id);
  haptic("tap");renderLog();onEdit();flush();
  toast("Замена убрана — «"+slot.name+"» снова в плане");
}
function pickExtra(to){
  const W=S.curW||logWorkout();
  if(to.lib&&W.ex.concat(extras(W)).some(e=>e.lib===to.lib)){toast("«"+to.name+"» уже есть сегодня");return;}
  const def=defOf(to);
  S.ad=S.ad.filter(id=>id!==def.id).concat(def.id);S.subGone.delete(def.id);S.addDay=false;
  closeSheet();haptic("hit");renderLog();
  const n=document.querySelector("#exList [data-id=\""+def.id+"\"]");if(n)n.scrollIntoView({block:"center",behavior:calm()?"auto":"smooth"});
}
function removeExtra(e){
  flush();S.ad=S.ad.filter(id=>id!==e.id);delete S.xd[e.id];S.subGone.add(e.id);
  haptic("tap");renderLog();onEdit();flush();
}
function setSkip(id,on){
  flush();
  if(on)S.sk.add(id);else S.sk.delete(id);
  haptic("tap");
  renderLog();   /* the skipped card has no fields, so its sets drop out of what is saved next */
  onEdit();flush();
  if(on)toast("Пропущено сегодня — в следующий раз будет как обычно");
}
const DAY_KEYS=["date","wk","ex","bw","sk","sb","xd","ss","ad"];
/* the day as it stands in the fields on the page; null when there is nothing worth keeping */
function collect(){
  const W=S.curW||logWorkout(),shown=S.shown,old=S.docs.get(S.date);
  const ex={};let any=false;
  const pairs=(a,b,n)=>{const ww=[],rr=[];for(let k=0;k<n;k++){const rn=$("#"+a+k);if(!rn)break;const rv=intv(rn.value);if(rv==null)continue;const wn=$("#"+b+k);rr.push(rv);ww.push(wn?numv(wn.value):null);}return rr.length?{w:ww,r:rr}:null;};
  shown.forEach(e=>{
    const r=seq(e.sets).map(k=>{const n=$("#r-"+e.id+"-"+k);return n?intv(n.value):null;});
    const w=seq(e.sets).map(k=>{const n=$("#w-"+e.id+"-"+k);return n?numv(n.value):null;});
    const wu=pairs("u-"+e.id+"-","v-"+e.id+"-",4),dr=pairs("dr-"+e.id+"-","dw-"+e.id+"-",3);
    const tn=$("#n-"+e.id),nt=tn?tn.value.trim().slice(0,NOTE_MAX):"";
    if(r.some(v=>v!=null)||wu||dr||nt){ex[e.id]={w:w,r:r};if(wu)ex[e.id].wu=wu;if(dr)ex[e.id].dr=dr;if(nt)ex[e.id].nt=nt;any=true;}
  });
  /* records of other workouts on this date stay; planned ones not shown (skipped) and substitutes taken away go */
  if(old&&old.ex)Object.keys(old.ex).forEach(id=>{
    if(!ex[id]&&!W.ex.some(e=>e.id===id)&&!shown.some(e=>e.id===id)&&!S.subGone.has(id)&&hasSets(old.ex[id])){ex[id]=old.ex[id];any=true;}
  });
  const bw=numv($("#bwInput").value);
  const sk=[...(S.sk||[])].filter(id=>!ex[id]);
  const rest={};if(old)Object.keys(old).forEach(k=>{if(DAY_KEYS.indexOf(k)<0)rest[k]=old[k];});
  if(!any&&bw==null&&!sk.length&&!Object.keys(rest).length)return null;
  const body=Object.assign(rest,{date:S.date,wk:W.id,ex:ex});if(bw!=null)body.bw=bw;if(sk.length)body.sk=sk;
  /* superset groups as done today (a substitute stands in its slot) — so a later comparison knows */
  const tags=ssTags(W),groups={};
  W.ex.forEach(e=>{const t=tags[e.id];if(!t)return;const id=S.sk.has(e.id)?S.sb[e.id]:e.id;if(id&&hasSets(ex[id]))(groups[t.g]=groups[t.g]||[]).push(id);});
  const ss=Object.values(groups).filter(g=>g.length>1);if(ss.length)body.ss=ss;
  const sb={},xd={};
  Object.keys(S.sb).forEach(k=>{if(!S.sk.has(k))return;const id=S.sb[k];sb[k]=id;if(Array.isArray(S.xd[id]))xd[id]=S.xd[id];});
  const ad=S.ad.filter(id=>ex[id]);
  ad.forEach(id=>{if(Array.isArray(S.xd[id]))xd[id]=S.xd[id];});
  /* definitions of records kept from elsewhere stay with them */
  if(old&&old.xd)Object.keys(old.xd).forEach(id=>{if(ex[id]&&!xd[id])xd[id]=old.xd[id];});
  if(ad.length)body.ad=ad;
  if(Object.keys(sb).length)body.sb=sb;if(Object.keys(xd).length)body.xd=xd;
  return body;
}
function flush(){
  if(!S.timer)return;
  clearTimeout(S.timer);S.timer=null;
  const body=collect();
  if(!body&&!S.docs.has(S.date)){setStatus("","");return;}
  persist(S.date,body);
}
function onEdit(){S.touched=true;setStatus("","Изменения…");clearTimeout(S.timer);S.timer=setTimeout(flush,900);}

/* «Был в зале» — one tap, no sets. The visit counts for the week and for whose turn is next */
function checkIn(date,wk){
  const old=S.docs.get(date);
  if(GymJourney.isVisit(old))return false;
  const W=wkById(wk)||GymJourney.nextWorkout(PROG,S.docs,date)||PROG.workouts[0];
  persist(date,Object.assign({date:date,ex:{}},old||{},{wk:W.id,ci:1}));
  if(date===S.date)S.skDate=null;
  return true;
}
function undoCheckIn(date){
  const old=S.docs.get(date);if(!old||!old.ci)return;
  const body=Object.assign({},old);delete body.ci;
  const empty=!GymJourney.trained(body)&&body.bw==null&&!Object.keys(body.ex||{}).length;
  persist(date,empty?null:body);
}
