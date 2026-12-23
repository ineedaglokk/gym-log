"use strict";
/* ================= records ================= */
/* Old records kept one weight per exercise; newer ones keep a weight per set. */
/* Warm-up sets live in x.wu = {w:[…], r:[…]}; x.w / x.r are the working sets; drop sets after the last
   working set — x.dr, same shape as warm-ups. A day may also keep: ss — superset groups done that day
   ([[id,id],…]), sb — today's substitutes {planned id: substitute id}, xd — packed substitutes that are
   not in the program, so their history can still be shown. */
function norm(x,n){
  if(!x)return null;
  const r=Array.isArray(x.r)?x.r:[];
  const len=Math.max(n||0,r.length,Array.isArray(x.w)?x.w.length:0,1);
  const w=Array.isArray(x.w)?x.w:seq(len).map(()=>x.w);
  return {w:seq(len).map(i=>w[i]==null?null:w[i]),r:seq(len).map(i=>r[i]==null?null:r[i]),wu:normWu(x.wu),dr:normWu(x.dr)};
}
function normWu(u){
  if(!u||!Array.isArray(u.r))return null;
  const w=Array.isArray(u.w)?u.w:[];
  const out={w:[],r:[]};
  u.r.forEach((r,i)=>{if(r!=null){out.r.push(r);out.w.push(w[i]==null?null:w[i]);}});
  return out.r.length?out:null;
}
/* A note is written for next time (x.nt). Only the note of the most recent earlier session of this
   exercise shows up — notes never pile up. They stay in Telegram's storage and never go to the bot. */
const NOTE_MAX=200;
function lastNote(id,date){
  let bd="",note=null;
  for(const [d,doc] of S.docs){
    if(d>=date||d<=bd)continue;
    const x=doc.ex&&doc.ex[id];
    if(x&&(hasSets(x)||x.nt)){bd=d;note=x.nt||null;}
  }
  return note?{d:bd,t:note}:null;
}
/* was this exercise done in a superset that day */
const inSS=(doc,id)=>!!(doc&&Array.isArray(doc.ss)&&doc.ss.some(g=>Array.isArray(g)&&g.indexOf(id)>=0));
/* one exercise of a day, normalised, with the day's conditions the comparisons need */
const recOf=(doc,id,n)=>Object.assign(norm(doc.ex[id],n),{ss:inSS(doc,id)});
function prevEntry(id,date,n){
  let best=null;
  for(const [d,doc] of S.docs){
    if(d>=date)continue;
    const x=doc.ex&&doc.ex[id];
    if(hasSets(x)&&(!best||d>best.d))best=Object.assign({d:d},recOf(doc,id,n));
  }
  return best;
}
/* the body weight logged on or before that day — for bodyweight moves */
function bwOn(date){let v=null,bd="";for(const [d,doc] of S.docs){if(d<=date&&doc&&doc.bw!=null&&d>bd){bd=d;v=doc.bw;}}return v;}
/* The weight never goes up on its own: next time starts from last time's weights, set by set.
   Going heavier is the lifter's call, offered as one tap (see levelUp). */
function suggestSets(e,prev){
  if(!prev)return seq(e.sets).map(()=>({w:e.start}));
  const base=prev.w.find(v=>v!=null);
  let lastW=base!=null?base:e.start;
  return seq(e.sets).map(i=>{const w=prev.w[i]!=null?prev.w[i]:lastW;lastW=w;return {w:w};});
}
function setsText(x,e){
  const u=e?e.unit:"кг";
  return x.r.map((r,i)=>{
    if(r==null)return null;
    if(u==="секунды")return r+" с";
    if(u==="минуты")return r+" мин";
    const w=x.w[i];
    if(u==="свой вес + кг")return w?("+"+fmt(w)+"×"+r):String(r);
    return (w==null?"—":fmt(w))+"×"+r;
  }).filter(Boolean).join(" · ");
}
