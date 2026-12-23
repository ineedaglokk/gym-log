/* Visits, whose turn it is, and the merge of two copies of a day. Pure functions — no page, no storage — tested with `node --test` (tests/journey.test.js).

   Built for people who train irregularly:
   - the next workout is the one not done for the longest time, never "you missed Tuesday";
   - a visit counts even without sets written down (doc.ci — "checked in"). */
(function(root){
"use strict";

const hasSets=x=>!!(x&&Array.isArray(x.r)&&x.r.some(v=>v!=null));
const trained=doc=>!!(doc&&doc.ex&&Object.values(doc.ex).some(hasSets));
const isVisit=doc=>trained(doc)||!!(doc&&doc.ci);

/* which workout of the program a day belongs to; records from before splits have no `wk` */
function workoutOf(prog,doc){
  if(!doc)return null;
  if(doc.wk)return doc.wk;
  let best=null,score=0;
  prog.workouts.forEach(w=>{const n=w.ex.filter(e=>doc.ex&&hasSets(doc.ex[e.id])).length;if(n>score){score=n;best=w.id;}});
  return best;
}
/* last visit of every workout before `date`: {workoutId: date} */
function lastDone(prog,docs,date){
  const out={};
  for(const [d,doc] of docs){
    if(d>=date||!isVisit(doc))continue;
    const id=workoutOf(prog,doc);if(id&&(!out[id]||d>out[id]))out[id]=d;
  }
  return out;
}
/* whose turn it is: never done first (in the program's order), then the one done longest ago */
function nextWorkout(prog,docs,date){
  const last=lastDone(prog,docs,date);
  let best=null;
  prog.workouts.forEach(w=>{if(!w.ex.length)return;const l=last[w.id]||"";if(!best||l<best.l)best={w:w,l:l};});
  return best?best.w:null;
}

/* two copies of one day (cloud and a write that never reached it): the local one wins field by field, an
   exercise that only one side has stays. A lost set is worse than an extra one. */
function mergeDay(cloud,local){
  if(!cloud)return local;if(!local)return cloud;
  const out=Object.assign({},cloud,local);
  out.ex=Object.assign({},cloud.ex||{},local.ex||{});
  const xd=Object.assign({},cloud.xd||{},local.xd||{});if(Object.keys(xd).length)out.xd=xd;
  if(Array.isArray(cloud.ad)||Array.isArray(local.ad))out.ad=[...new Set((cloud.ad||[]).concat(local.ad||[]))].filter(id=>out.ex[id]);
  if(Array.isArray(out.sk)){out.sk=out.sk.filter(id=>!hasSets(out.ex[id]));if(!out.sk.length)delete out.sk;}
  return out;
}

const api={hasSets,trained,isVisit,workoutOf,lastDone,nextWorkout,mergeDay};
root.GymJourney=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
