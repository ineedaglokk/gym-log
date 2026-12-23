"use strict";
/* ================= Шлёпа, the bot =================
   The app tells him when to write and what is next; he keeps quiet otherwise (rules in bot/worker.js).
   mode: "rare" — only when there was no workout for a few days; "days" — on the program's days; on:false — never. */
const remindReady=()=>!!(BOT_API&&tg&&tg.initData);
function remindDays(){const d={};PROG.workouts.forEach(w=>w.days.forEach(x=>{d[x]=w.name;}));return d;}
const remindMode=()=>!S.remind.on?"off":S.remind.mode==="days"?"days":"rare";
function renderRemind(){
  const card=$("#remindCard");card.hidden=!remindReady();if(card.hidden)return;
  const sel=$("#remindHour"),mode=remindMode();
  if(!sel.options.length)for(let h=5;h<=22;h++){const o=el("option",null,pad(h)+":00");o.value=String(h);sel.append(o);}
  sel.value=String(S.remind.hour);
  document.querySelectorAll("#remindMode button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.m===mode)));
  $("#remindTimeWrap").hidden=mode==="off";
  const days=Object.keys(remindDays()).map(Number).sort();
  $("#remindNote").textContent=mode==="off"?"Шлёпа молчит."
    :mode==="days"?(days.length?"Напишет в "+days.map(d=>DAY_S[d]).join(", ")+", если ещё не был. В воскресенье — итог недели.":"Отметь дни тренировок выше.")
    :"Напишет, если тебя нет в зале 3 дня. В воскресенье — итог недели.";
}
/* what is next in turn and what to beat there: "Жим ногами", "100×12 → 105 кг" */
function nextUp(){
  const date=isVisit(S.docs.get(today()))?addDays(today(),1):today();
  const W=GymJourney.nextWorkout(PROG,S.docs,date);if(!W)return null;
  /* whose turn it is after that one: a visit marked in the chat moves the queue before the app is opened */
  const T=GymJourney.nextWorkout({workouts:PROG.workouts.filter(w=>w!==W)},S.docs,date),then=T?T.name:W.name;
  for(const e of W.ex){
    const p=prevEntry(e.id,date,e.sets);if(!p)continue;
    const b=bestAll(e,p,null),lv=dayGap(p.d,date)>BREAK_DAYS?null:levelUp(e,p);if(!b)continue;
    return {w:W.name,then:then,ex:e.name,was:setChip(e,b),up:lv?wtText(e,lv.to):""};
  }
  return {w:W.name,then:then};
}
let remindT=null;
function queueRemindSync(){clearTimeout(remindT);remindT=setTimeout(syncRemind,1500);}
/* returns the bot's answer, or null when it did not answer. The answer brings the visits marked in the chat
   («Уже был сегодня»): they become checked-in days here, and `got` tells the bot they have arrived */
async function syncRemind(extra){
  if(!remindReady())return null;
  const p=Object.assign({initData:tg.initData,on:!!S.remind.on,mode:S.remind.mode==="days"?"days":"rare",hour:S.remind.hour,
    tz:new Date().getTimezoneOffset(),days:remindDays(),next:nextUp()},extra||{});
  try{
    const r=await fetch(BOT_API+"/sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(p)});
    if(!r.ok)return null;
    const j=await r.json();
    if(Array.isArray(j.visits)&&j.visits.length&&!(extra&&extra.got)&&S.mode==="cloud"){takeVisits(j.visits);syncRemind({got:j.visits});}
    return j;
  }catch(e){return null;}
}
function takeVisits(dates){
  let n=0;dates.forEach(d=>{if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=today()&&checkIn(d))n++;});
  if(n&&S.view==="log"&&!S.touched&&!S.timer)renderLog();
}
function askWrite(cb){
  if(tg&&tg.requestWriteAccess&&tg.isVersionAtLeast&&tg.isVersionAtLeast("6.9")){
    try{tg.requestWriteAccess(ok=>cb(!!ok));return;}catch(e){}
  }
  cb(true);
}
async function saveRemind(extra){
  renderRemind();
  if(S.mode!=="local")cloudPut(RKEY,JSON.stringify(S.remind));
  if(!(await syncRemind(extra)))toast("Шлёпа не ответил — проверь интернет и переключи ещё раз");
}
/* on start: settings are on by default (older saved "off" from before v2 counts as never set);
   asks for permission to write only if the bot has none */
async function bootRemind(fresh){
  if(!remindReady())return;
  if(fresh){S.remind.on=true;S.remind.v=2;cloudPut(RKEY,JSON.stringify(S.remind));}
  renderRemind();
  const j=await syncRemind();
  if(j&&S.remind.on&&j.started===false&&!lsRead("tg-gym-wa-asked")){
    lsWrite("tg-gym-wa-asked",1);
    askWrite(ok=>{if(ok)syncRemind({wa:1});});
  }
}
document.querySelectorAll("#remindMode button").forEach(b=>b.addEventListener("click",()=>{
  const m=b.dataset.m,was=remindMode();if(m===was)return;
  const apply=extra=>{S.remind.on=m!=="off";if(m!=="off")S.remind.mode=m;S.remind.v=2;haptic("tap");saveRemind(extra);};
  if(m==="off"||was!=="off"){apply();return;}
  askWrite(ok=>{if(ok)apply({wa:1});else toast("Без разрешения Шлёпа не сможет написать");});
}));
$("#remindHour").addEventListener("change",ev=>{S.remind.hour=Number(ev.target.value)||18;saveRemind();});

/* the day for the bot: for each exercise, the best set against the previous time it was done. It goes into
   Sunday's summary; at most every 2 minutes while the table is being filled in, and when the app is closed. */
function workoutReport(date){
  const doc=S.docs.get(date);
  if(!isWorkout(doc))return {date:date,n:0,ci:isVisit(doc)};
  const up=[],bw=bwOn(date);let n=0;
  Object.keys(doc.ex).forEach(id=>{
    const raw=doc.ex[id];if(!hasSets(raw))return;
    const e=exById(id);if(!e)return;
    n++;
    const cur=recOf(doc,id),prev=prevEntry(id,date);if(!prev)return;
    const j=judge(e,prev,cur,bw,{gap:dayGap(prev.d,date)});
    /* the weight went up and the heavier set still made the range: a level-up, even if it took a few reps off */
    const pt=topSet(e,prev),ct=topSet(e,cur);
    const lv=pt&&ct&&ct.w>pt.w&&ct.r>=e.lo;
    if(!lv&&!(j&&j.v>0))return;
    const it=lv?{n:e.name,d:short(prev.d),now:setText(e,ct),was:setText(e,pt),l:true}:{n:e.name,d:short(prev.d),now:j.now,was:j.was};
    if(j&&j.v>0){
      /* a record: stronger than every earlier workout, and there were a few of them */
      const past=[...S.docs.keys()].filter(d=>d<date).map(d=>{const x=S.docs.get(d).ex;return x&&hasSets(x[id])?bestAll(e,norm(x[id]),bw):null;}).filter(Boolean);
      it.r=j.why==="best"&&past.length>=2&&past.every(p=>cmpSets(e,p,j.b)>0);
    }
    up.push(it);
  });
  return {date:date,n:n,up:up};
}
let repT=null,repLast=0;
function queueReport(){
  if(!remindReady()||!S.remind.on)return;
  clearTimeout(repT);
  repT=setTimeout(()=>sendReport(false),repLast?Math.max(3000,120000-(Date.now()-repLast)):2000);
}
function sendReport(closing){
  clearTimeout(repT);repT=null;
  if(!remindReady()||!S.remind.on)return;
  const rep=workoutReport(today());
  if(!rep.n&&!rep.ci&&!repLast)return;
  repLast=Date.now();
  /* text/plain keeps it a simple request, so it can still go out while the app is closing */
  try{fetch(BOT_API+"/workout",{method:"POST",keepalive:!!closing,headers:{"content-type":"text/plain"},
    body:JSON.stringify(Object.assign({initData:tg.initData,tz:new Date().getTimezoneOffset(),next:nextUp()},rep))}).catch(()=>{});}catch(e){}
}
