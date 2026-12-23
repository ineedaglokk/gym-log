"use strict";
/* ================= views ================= */
function setView(v){
  if(v!=="log")flush();
  if(v!=="prog")flushProg();
  S.view=v;
  document.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.view===v)));
  ["log","prog","year"].forEach(n=>{$("#v-"+n).hidden=n!==v;});
  if(v==="log"&&S.progChanged&&!S.touched&&!S.timer){S.progChanged=false;renderLog();}
  if(v==="prog")renderProgEditor();
  if(v==="year")renderYear();
}
document.querySelectorAll(".tabs button").forEach(b=>b.addEventListener("click",()=>{haptic("tap");setView(b.dataset.view);window.scrollTo({top:0});}));
function refreshOthers(){if(S.view==="year")renderYear();else if(S.view==="log")renderCheckIn();}
/* ================= keyboard =================
   iOS keeps the keyboard open until another field or tab is tapped. A tap anywhere outside a field
   closes it (a scroll does not). */
(function(){
  const field=n=>n&&n.closest&&n.closest("input,textarea,select,[contenteditable]");
  const hide=()=>{const a=document.activeElement;if(a&&field(a))a.blur();try{if(tg&&tg.hideKeyboard)tg.hideKeyboard();}catch(e){}};
  let sx=0,sy=0,moved=false;
  document.addEventListener("touchstart",ev=>{const t=ev.touches[0];sx=t.clientX;sy=t.clientY;moved=false;},{passive:true});
  document.addEventListener("touchmove",ev=>{const t=ev.touches[0];if(Math.abs(t.clientX-sx)>10||Math.abs(t.clientY-sy)>10)moved=true;},{passive:true});
  document.addEventListener("touchend",ev=>{if(moved||field(ev.target))return;if(field(document.activeElement))hide();});
  document.addEventListener("mousedown",ev=>{if(!field(ev.target)&&field(document.activeElement))hide();});
})();

/* ================= boot ================= */
function applyTheme(){
  if(!tg)return;
  const dark=tg.colorScheme==="dark",bg=dark?"#101215":"#F1F2F0";
  document.documentElement.setAttribute("data-theme",dark?"dark":"light");
  try{if(tg.isVersionAtLeast("6.1")){tg.setHeaderColor(bg);tg.setBackgroundColor(bg);}}catch(e){}
  try{if(tg.isVersionAtLeast("7.10"))tg.setBottomBarColor(bg);}catch(e){}
}
/* people who trained with the old built-in program before it was ever saved keep it */
function keepOldDefault(){
  const ids=new Set(DEFAULT_EX.map(e=>e.id));
  const used=[...S.docs.values()].some(d=>d&&d.ex&&Object.keys(d.ex).some(id=>ids.has(id)&&hasSets(d.ex[id])));
  if(!used)return;
  setProg(cleanProg(defaultProg()));saveProg();
}
/* nothing can be typed until the journal is known: a blank page must never be saved over real records */
function setLoading(on,text){
  $("#loading").hidden=!on;$("#app").hidden=on;
  $("#loadText").textContent=text||"Загружаю журнал…";$("#loadRetry").hidden=!text;
}
function showApp(){
  S.skDate=null;setLoading(false);renderLog();
  if(S.view==="prog")renderProgEditor();else if(S.view==="year")renderYear();
}
let loadingCloud=false;
async function loadCloud(){
  if(loadingCloud)return;loadingCloud=true;
  if(S.mode==="pending")setLoading(true);
  try{
    const raw=await readCloud();
    flush();flushProg();   /* typed while an offline journal was being re-read: goes to PEND and is merged below */
    snapshot(raw);
    const m=mergePending(raw);
    S.docs=m.docs;S.gone=m.gone&&typeof m.gone==="object"?m.gone:{};
    if(m.program)setProg(cleanProg(m.program));
    const fresh=!m.remind||m.remind.v!==2;
    if(m.remind)Object.assign(S.remind,m.remind,{v:2});
    S.mode="cloud";
    mirror();lsWrite(LSG,S.gone);lsWrite(LS_OWNER,UID);
    if(m.program)lsWrite(LSP,packProg());else keepOldDefault();
    showApp();pushPending();bootRemind(fresh);
    if(MOVED){MOVED=false;saveProg();}   /* the program moved to the new catalog: keep it that way */
  }catch(e){
    console.warn("cloud read failed",e);
    if(S.mode==="pending")startOffline();
  }finally{loadingCloud=false;}
}
/* the cloud did not answer: work from this phone's mirror, if it belongs to the same person and has the program */
function startOffline(){
  const owner=lsRead(LS_OWNER),prog=lsRead(LSP);
  if(!prog||(owner!=null&&String(owner)!==UID)){setLoading(true,"Telegram не отдал журнал. Записи на месте — проверь интернет.");return;}
  const raw={[PKEY]:JSON.stringify(prog)},docs=lsRead(LS)||{},gone=lsRead(LSG);
  Object.keys(docs).forEach(d=>{raw[KEY(d)]=JSON.stringify(docs[d]);});
  if(gone)raw[GKEY]=JSON.stringify(gone);
  const m=mergePending(raw);
  S.docs=m.docs;S.gone=m.gone||{};setProg(cleanProg(m.program));S.mode="offline";
  showApp();setStatus("","Нет связи — записи сохраню на телефоне и отправлю позже");
}
$("#loadRetry").addEventListener("click",loadCloud);

const startView=(location.hash||"").slice(1);
setLoading(true);
if(["prog","year"].indexOf(startView)>=0){
  S.view=startView;
  document.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.view===startView)));
  ["log","prog","year"].forEach(n=>{$("#v-"+n).hidden=n!==startView;});
}
if(tg){
  try{tg.ready();tg.expand();}catch(e){}
  try{if(tg.isVersionAtLeast("7.7"))tg.disableVerticalSwipes();}catch(e){}
  applyTheme();
  try{tg.onEvent("themeChanged",applyTheme);}catch(e){}
}
if(tg&&tg.initData&&tg.isVersionAtLeast&&tg.isVersionAtLeast("6.9")&&tg.CloudStorage)loadCloud();
else{
  S.mode="local";
  const gone=lsRead(LSG),prog=lsRead(LSP);
  if(gone&&typeof gone==="object")S.gone=gone;
  if(prog)setProg(cleanProg(prog));
  S.docs=new Map(Object.entries(lsRead(LS)||{}));
  if(!prog)keepOldDefault();
  $("#storageNote").hidden=false;
  showApp();
}
