"use strict";
/* ================= storage =================
   Telegram CloudStorage is the home of the data; localStorage keeps a mirror.
   Every cloud write first goes to PEND (kept in localStorage, per Telegram user) and leaves it only when the
   cloud has confirmed it. What is left there is merged into the cloud copy on the next start, so a lost
   connection never costs a workout.
   S.mode: "pending" — loading; "cloud"; "offline" — inside Telegram, but the cloud could not be read: writes
   wait in PEND and are NOT pushed blindly over records we have not seen; "local" — opened outside Telegram. */
const tg=window.Telegram&&window.Telegram.WebApp?window.Telegram.WebApp:null;
const UID=tg&&tg.initDataUnsafe&&tg.initDataUnsafe.user?String(tg.initDataUnsafe.user.id):"";
const LS_OWNER="tg-gym-owner",LS_PEND="tg-gym-pending-"+UID,LS_SNAP="tg-gym-before-v2-"+UID;
const MAX_VAL=4000,CLOUD_WAIT=12000;
function lsRead(k){try{const t=localStorage.getItem(k);return t?JSON.parse(t):null;}catch(e){return null;}}
function lsWrite(k,obj){try{localStorage.setItem(k,JSON.stringify(obj));return true;}catch(e){return false;}}
function cs(method){
  const args=[].slice.call(arguments,1);
  return new Promise((res,rej)=>{
    const t=setTimeout(()=>rej(new Error("cloud timeout: "+method)),CLOUD_WAIT);
    const done=(err,val)=>{clearTimeout(t);err?rej(err):res(val);};
    try{tg.CloudStorage[method].apply(tg.CloudStorage,args.concat([done]));}catch(e){done(e);}
  });
}
function haptic(kind){try{if(!tg||!tg.HapticFeedback)return;if(kind==="tap")tg.HapticFeedback.selectionChanged();else tg.HapticFeedback.impactOccurred("light");}catch(e){}}

let statusT=null;
function setStatus(kind,text){
  const s=$("#saveStatus");s.className="status"+(kind?" "+kind:"");s.textContent=text;
  clearTimeout(statusT);if(kind==="ok")statusT=setTimeout(()=>{s.textContent="";},1600);
}
let toastT=null;
function toast(t){const e=$("#toast");e.textContent=t;e.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>{e.hidden=true;},Math.min(4500,Math.max(1900,t.length*50)));}   /* long ones stay long enough to read */

const PEND=lsRead(LS_PEND)||{};   /* {cloud key: text to store, or null to remove} */
const savePend=()=>lsWrite(LS_PEND,PEND);
let pushing=null,pushAgain=false,retryT=null;
function cloudPut(key,text){
  PEND[key]=text;savePend();
  return S.mode==="cloud"?pushPending():Promise.resolve(false);
}
/* sends everything that waits, one by one; resolves to true when nothing is left behind */
function pushPending(){
  if(S.mode!=="cloud")return Promise.resolve(false);
  if(pushing){pushAgain=true;return pushing;}
  if(!Object.keys(PEND).length)return Promise.resolve(true);
  pushing=(async()=>{
    await null;   /* `pushing` must be set before the end of this function clears it */
    let ok=true;
    do{
      pushAgain=false;ok=true;
      for(const key of Object.keys(PEND)){
        const v=PEND[key];
        if(v!=null&&v.length>MAX_VAL){ok=false;continue;}
        try{
          if(v==null)await cs("removeItem",key);else await cs("setItem",key,v);
          if(PEND[key]===v){delete PEND[key];savePend();}else pushAgain=true;   /* edited meanwhile */
        }catch(e){ok=false;}
      }
    }while(pushAgain);
    pushing=null;
    clearTimeout(retryT);
    if(!ok&&Object.values(PEND).some(v=>v==null||v.length<=MAX_VAL))retryT=setTimeout(pushPending,20000);
    return ok;
  })();
  return pushing;
}
const mirror=()=>lsWrite(LS,Object.fromEntries(S.docs));

function persist(date,body){
  if(S.mode==="pending")return;   /* the page is hidden until the journal is loaded (setLoading) */
  if(body)S.docs.set(date,body);else S.docs.delete(date);
  const kept=mirror();
  refreshOthers();
  if(S.mode==="local"){setStatus(kept?"ok":"err",kept?"Сохранено":"Не удалось сохранить в браузере");return;}
  if(date===today())queueReport();
  const text=body?JSON.stringify(body):null,big=!!text&&text.length>MAX_VAL;
  const sent=cloudPut(KEY(date),text);
  if(big){setStatus("err","День не влезает в облако Telegram — сократи заметки. Пока он только на этом телефоне");return;}
  if(S.mode==="offline"){setStatus("","Нет связи — сохранил на телефоне, отправлю позже");return;}
  setStatus("","Сохраняю…");
  sent.then(ok=>setStatus(ok?"ok":"",ok?"Сохранено в Telegram":"Нет связи — сохранил на телефоне, отправлю позже"));
}

/* reads everything; throws when the cloud did not give all of it, so a half-read journal is never used */
async function readCloud(){
  const all=await cs("getKeys"),raw={};
  const want=all.filter(k=>k.indexOf("w_")===0||[PKEY,GKEY,RKEY].indexOf(k)>=0);
  for(let i=0;i<want.length;i+=20){
    const part=want.slice(i,i+20);
    let vals=await cs("getItems",part);
    if(part.some(k=>!vals||!vals[k]))vals=Object.assign({},vals,await cs("getItems",part.filter(k=>!vals||!vals[k])));
    part.forEach(k=>{
      if(vals[k]){raw[k]=vals[k];return;}
      const own=String(lsRead(LS_OWNER))===UID&&k.indexOf("w_")===0&&(lsRead(LS)||{})[k.slice(2)];
      if(own)raw[k]=JSON.stringify(own);   /* this phone still has that day */
      else throw new Error("cloud gave no value for "+k);
    });
  }
  return raw;
}
/* one copy of the data exactly as it was before the first start of this version */
function snapshot(raw){
  try{if(!localStorage.getItem(LS_SNAP))localStorage.setItem(LS_SNAP,JSON.stringify({t:Date.now(),raw:raw}));}catch(e){}
}
const parseOr=(t,def)=>{try{const o=JSON.parse(t);return o==null?def:o;}catch(e){return def;}};
/* cloud copy + what never reached it. Returns {docs, program, gone, remind}; PEND keeps the merged values */
function mergePending(raw){
  const docs=new Map(),out={docs:docs};
  Object.keys(raw).forEach(k=>{if(k.indexOf("w_")===0){const o=parseOr(raw[k],null);if(o)docs.set(k.slice(2),o);}});
  Object.keys(PEND).forEach(k=>{
    if(k.indexOf("w_")!==0){if(PEND[k]!=null)raw[k]=PEND[k];return;}
    const d=k.slice(2);
    if(PEND[k]==null){docs.delete(d);return;}
    const body=GymJourney.mergeDay(docs.get(d),parseOr(PEND[k],null));
    if(body){docs.set(d,body);PEND[k]=JSON.stringify(body);}
  });
  savePend();
  out.program=raw[PKEY]?parseOr(raw[PKEY],null):null;
  out.gone=raw[GKEY]?parseOr(raw[GKEY],null):null;
  out.remind=raw[RKEY]?parseOr(raw[RKEY],null):null;
  return out;
}
window.addEventListener("online",()=>comeBack());
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")comeBack();});
function comeBack(){
  if(S.mode==="offline"&&!S.timer)loadCloud();
  else if(S.mode==="cloud"&&Object.keys(PEND).length)pushPending();
}
