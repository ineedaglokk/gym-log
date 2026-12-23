"use strict";
/* ================= sheets: library + exercise card ================= */
const stack=[];
function openSheet(id){
  const s=document.getElementById(id);
  if(stack.indexOf(id)<0)stack.push(id);
  s.style.zIndex=String(30+stack.indexOf(id));   /* the sheet opened last is always on top */
  s.hidden=false;document.body.style.overflow="hidden";
  try{if(tg&&tg.BackButton){tg.BackButton.show();}}catch(e){}
}
function closeSheet(){
  const id=stack.pop();if(!id)return;
  document.getElementById(id).hidden=true;
  if(id==="exSheet"){S.editKey=null;$("#exEditBody").textContent="";}
  if(id==="libSheet"){S.repl=null;S.subFor=null;S.addDay=false;}
  if(id==="webSheet"){clearTimeout(webT);$("#webFrame").src="about:blank";}
  if(!stack.length){document.body.style.overflow="";try{if(tg&&tg.BackButton)tg.BackButton.hide();}catch(e){}}
}
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",closeSheet));
document.addEventListener("keydown",ev=>{if(ev.key==="Escape"&&stack.length)closeSheet();});
try{if(tg&&tg.BackButton)tg.BackButton.onClick(closeSheet);}catch(e){}

const inProg=libId=>PW().ex.some(e=>e.lib===libId);
function addFromLib(x){
  const W=PW();
  if(W.ex.length>=MAX_EX||totalEx()>=MAX_TOTAL){toast("Достигнут лимит упражнений в программе");return false;}
  if(inProg(x.id))return false;
  W.ex.push(fromLib(x,W));haptic("hit");saveProg();renderProgEditor();
  toast("«"+x.name+"» добавлено в «"+W.name+"»");return true;
}
function renderLibChips(){
  const c=$("#libChips");c.textContent="";
  ["Все"].concat(GROUPS).forEach(g=>{
    const b=el("button",null,g);b.type="button";
    b.setAttribute("aria-pressed",String(S.libGroup===g));
    b.addEventListener("click",()=>{S.libGroup=g;if(g!=="Все")CU.g=GROUPS.indexOf(g);haptic("tap");renderLibChips();renderLibList();renderCustom();});
    c.append(b);
  });
}
/* picture for a card: muscle group sets the colour, equipment sets the icon */
const SVGNS="http://www.w3.org/2000/svg";
function tile(x,cls){
  const t=el("span","tile "+(cls||"")+" g"+Math.max(0,GROUPS.indexOf(x.group)));
  const sv=document.createElementNS(SVGNS,"svg");sv.setAttribute("viewBox","0 0 48 48");sv.setAttribute("aria-hidden","true");
  const u=document.createElementNS(SVGNS,"use");u.setAttribute("href","#eq"+(x.ei!=null&&x.ei>=0?x.ei:2));sv.append(u);
  t.append(sv);return t;
}
/* built-in browser: seto.fit search for the exercise, shown inside the app.
   Nothing is collected from their site: we only open their own search page with the exercise name. */
const SETO_URL=name=>"https://seto.fit/ru/exercises/?q="+encodeURIComponent(String(name||"").replace(/\((ж|м)\)/gi,"").replace(/["«»]/g,"").replace(/\s+/g," ").trim());
/* «i» and a tap on a card open the exercise's page on fitpush.ru in Telegram's browser (the site
   does not allow being shown inside other apps). Exercises not from the catalog: seto's search by name. */
const FP_URL=slug=>"https://fitpush.ru/exercises/"+slug+"/";
function openUrl(url){
  haptic("tap");
  try{if(tg&&tg.openLink){tg.openLink(url);return;}}catch(e){}
  window.open(url,"_blank","noopener");
}
function openTech(libId,name){
  const x=LIBMAP[libId]||null;
  openUrl(x&&x.slug?FP_URL(x.slug):SETO_URL(name||(x&&x.name)||""));
}
/* card picture: a real photo of this very exercise (Free Exercise DB; licence of its pictures unknown), matched by
   meaning, or nothing at all — no look-alike exercises, icons or banners. A photo that fails to load
   is removed and the card stays text-only. */
function pic(x,cls){
  if(!x||!x.img)return null;
  const w=el("span",cls+" photo");const im=el("img");im.alt="";im.loading="lazy";im.decoding="async";
  im.addEventListener("error",()=>{const c=w.closest(".lc,.pc,.per");w.remove();if(c)c.classList.add("nomedia");},{once:true});
  im.src=imgSrc(x.img,0);
  w.append(im);return w;
}
function libCard(x){
  const c=el("div","lc g"+Math.max(0,GROUPS.indexOf(x.group)));
  const op=el("button","lc-open");op.type="button";
  op.setAttribute("aria-label","Открыть: "+x.name);
  const tx=el("span","lc-text");tx.append(el("span","lc-name",x.name),el("span","lc-eq",x.equip||""));
  const ph=pic(x,"lc-media");
  if(ph)op.append(ph);else c.classList.add("nomedia");
  op.append(tx);
  op.addEventListener("click",()=>openTech(x.id));
  if(S.addDay){
    const W=S.curW,busy=!!W&&W.ex.concat(extras(W)).some(e=>e.lib===x.id),b=el("button","lc-add"+(busy?" done":""),busy?"✓":"+");b.type="button";
    b.setAttribute("aria-label",busy?"Уже есть сегодня":"Добавить на сегодня: "+x.name);b.disabled=busy;
    b.addEventListener("click",()=>pickExtra({lib:x.id,name:x.name}));
    c.append(op,b);return c;
  }
  if(S.repl||S.subFor){
    const cur=S.repl?replTarget():null,now=!!cur&&cur.lib===x.id;
    const busy=!now&&(S.repl?replBusy().has(x.id):!!S.curW&&S.curW.ex.some(e=>e.lib===x.id));
    const b=el("button","lc-add"+(now||busy?" done":" swap"),now||busy?"✓":"⇄");b.type="button";
    b.setAttribute("aria-label",now?"Это упражнение сейчас в программе":(busy?"Уже есть в тренировке":(S.repl?"Заменить на: ":"Сделать вместо: ")+x.name));
    if(now||busy){b.disabled=true;if(busy)c.classList.add("busy");}
    else b.addEventListener("click",()=>{const to={lib:x.id,name:x.name};if(S.repl)askReplace(to);else pickSub(to);});
    c.append(op,b);return c;
  }
  const on=inProg(x.id);
  const add=el("button","lc-add"+(on?" done":""),on?"✓":"+");add.type="button";
  add.setAttribute("aria-label",on?"Уже в программе":"Добавить в программу: "+x.name);
  add.addEventListener("click",()=>{if(addFromLib(x)){add.className="lc-add done";add.textContent="✓";add.setAttribute("aria-label","Уже в программе");}});
  c.append(op,add);return c;
}
function renderLibList(){
  const box=$("#libList");box.textContent="";
  const words=norm1(S.libQuery).trim().split(/\s+/).filter(Boolean);
  const fits=x=>words.every(w=>x.sk.indexOf(w)>=0);
  let hits=LIB.filter(x=>(S.libGroup==="Все"||x.group===S.libGroup)&&fits(x)),wide=false;
  /* nothing in the chosen group — show what the search finds in the others instead of an empty list */
  if(!hits.length&&words.length&&S.libGroup!=="Все"){hits=LIB.filter(fits);wide=hits.length>0;}
  if(!hits.length){box.append(el("p","target","Ничего не нашлось. Можно добавить своё упражнение ниже."));return;}
  if(wide)box.append(el("p","target","В группе «"+S.libGroup+"» такого нет — нашлось в других:"));
  GROUPS.forEach(g=>{
    const hs=hits.filter(x=>x.group===g);if(!hs.length)return;
    hs.sort((a,b)=>(a.img?0:1)-(b.img?0:1));   /* with a photo first (stable: alphabetical inside) */
    if(S.libGroup==="Все"||words.length)box.append(el("h4","libgroup",g+" · "+hs.length));
    const grid=el("div","libgrid");hs.forEach(x=>grid.append(libCard(x)));box.append(grid);
  });
}
/* «Заменить» in the program asks what the history should do (askReplace):
   - another exercise (default): the slot gets the new exercise's own id and history; the old records stay
     under the old id, shown as a hint for the first time ("раньше здесь было") and in old months' progress;
   - the same movement (renamed, the same machine in another gym): the slot keeps its id, so every past
     record, note and the progress line stay with it.
   Either way it changes in every workout that shares this slot. */
function replTarget(){const r=S.repl;if(!r)return null;const W=PROG.workouts.find(w=>w.id===r.wid);return (W&&W.ex.find(e=>e.id===r.id))||null;}
function replBusy(){   /* catalog ids already present next to this exercise — replacing with them would make a duplicate */
  const r=S.repl,out=new Set();if(!r)return out;
  PROG.workouts.forEach(w=>{if(w.ex.some(e=>e.id===r.id))w.ex.forEach(e=>{if(e.id!==r.id&&e.lib)out.add(e.lib);});});return out;
}
function askReplace(to){
  const e=replTarget();if(!e){S.repl=null;closeSheet();return;}
  if(to.lib&&replBusy().has(to.lib)){toast("«"+to.name+"» уже есть в этой тренировке");return;}
  const box=$("#replBody");box.textContent="";
  box.append(el("p","replwhat","«"+e.name+"» → «"+to.name+"»"));
  const opt=(title,text,cls,keep)=>{const b=el("button","replopt"+(cls?" "+cls:""));b.type="button";
    b.append(el("b",null,title),el("span",null,text));b.addEventListener("click",()=>replaceEx(to,keep));box.append(b);};
  opt("Другое упражнение","Своя история с нуля. Записи «"+e.name+"» сохранятся — в первый раз покажем их как подсказку для веса.","primary",false);
  opt("То же движение","Переименовал или тот же тренажёр в другом зале: прошлые записи, «прошлый раз» и прогресс перейдут к новому.","",true);
  box.append(el("p","target","Разные упражнения нельзя честно сравнивать по весу: 16 кг гантелями и 50 кг в тренажёре — не прогресс и не спад."));
  openSheet("replSheet");
}
function replaceEx(to,keep){
  const e=replTarget();if(!e){S.repl=null;closeSheet();return;}
  const lx=to.lib?LIBMAP[to.lib]:null;
  const d=lx||catDefaults(GROUPS[to.g],CAT.e[to.q],to.u||0);
  const kind=u=>u==="секунды"?1:(u==="минуты"?2:0);
  const was=e.name,id=e.id,reset=kind(e.unit)!==kind(d.unit),pv=packEx(e).slice(0,11);   /* without its own options and its own "before" */
  /* a fresh history: the id this exercise has elsewhere in the program (shared history), else the catalog's */
  let nid=id;
  if(!keep){
    const other=to.lib?allEx().find(x=>x.lib===to.lib):null;
    nid=other?other.id:(to.lib?safeId(to.lib):"");
    if(!other&&(!nid||allEx().some(x=>x.id===nid)))nid=rid("x");
  }
  let n=0;
  PROG.workouts.forEach(w=>w.ex.forEach(x=>{
    if(x.ln===id)x.ln=nid;   /* the superset before it still points at this slot */
    if(x.id!==id)return;n++;
    x.lib=to.lib||null;x.name=String(to.name).slice(0,60);
    if(x.lib){delete x.g;delete x.q;}else{x.g=to.g;x.q=to.q;}
    if(keep){
      /* weights and reps carry over; only a switch between reps and time makes the old numbers meaningless */
      if(reset){x.sets=d.sets;x.lo=d.lo;x.hi=d.hi;x.step=d.step;x.unit=d.unit;x.start=0;delete x.dr;}
    }else{
      /* another exercise: its own range, step and unit; the number of sets and the technique stay */
      if(n===1)remember(cleanEx(unpackEx(pv)));   /* as it was, before the fields above changed */
      x.id=nid;x.lo=d.lo;x.hi=d.hi;x.step=d.step;x.unit=d.unit;x.start=0;x.pv=pv;
      if(isTime(x))delete x.dr;
    }
  }));
  const wid=S.repl.wid;S.repl=null;haptic("hit");saveProg();
  while(stack.length&&(stack[stack.length-1]==="replSheet"||stack[stack.length-1]==="libSheet"))closeSheet();
  if(S.editKey)S.editKey=wid+"/"+nid;   /* the settings sheet stays on the slot */
  renderProgEditor();
  toast("«"+was+"» → «"+to.name+"»"+(keep?(reset?". Считается по-другому — проверь подходы":". История и прогресс на месте"):". Своя история, записи «"+was+"» сохранены")+(n>1?" (в "+n+" тренировках)":""));
}
/* repl: {wid,id} — replace in the program; {sub: planned id} — something else instead, only today;
   {day: true} — one more exercise, only today */
function openLib(repl){
  S.libQuery="";$("#libSearch").value="";
  S.repl=repl&&repl.wid?repl:null;S.subFor=repl&&repl.sub?repl.sub:null;
  const cur=S.repl?replTarget():(S.subFor&&S.curW?S.curW.ex.find(e=>e.id===S.subFor):null);
  if(!cur){S.repl=null;S.subFor=null;}
  S.addDay=!!(repl&&repl.day);
  if(cur){
    const lx=cur.lib&&LIBMAP[cur.lib],g=lx?lx.group:(cur.g!=null?GROUPS[cur.g]:null);
    if(g)S.libGroup=g;
    $("#libTitle").textContent=(S.repl?"Заменить «":"Сегодня вместо «")+cur.name+"»";
    $("#libRepl").textContent=S.repl?"Нажми «⇄» у упражнения, на которое меняешь в программе — дальше спросим, что делать с историей."
      :"Нажми «⇄» у упражнения, которое сделаешь сегодня. У него будет своя история, а прогресс «"+cur.name+"» не пострадает.";
  }else $("#libTitle").textContent=S.addDay?"Добавить на сегодня":"Библиотека → «"+PW().name+"»";
  $("#libRepl").hidden=!cur;
  $("#customAdd").textContent=S.repl?"Заменить на своё упражнение":(S.subFor||S.addDay?"Сделать своё упражнение":"Добавить своё упражнение");
  renderLibChips();renderLibList();renderCustom();openSheet("libSheet");
  {const pc=$("#libChips [aria-pressed=true]");if(pc&&pc.scrollIntoView)pc.scrollIntoView({block:"nearest",inline:"center"});}
  $("#libSheet .body").scrollTop=0;
}
$("#libSearch").addEventListener("input",ev=>{S.libQuery=ev.target.value;renderLibList();});
/* one's own exercise: name, muscle group, equipment and how it is counted; the rest like a catalog one */
const EQ_BODY=Math.max(0,CAT.e.indexOf("Свой вес"));
const CU={g:null,q:null,u:0};
function renderCustom(){
  const more=$("#customMore");if(!more)return;
  more.hidden=!$("#customName").value.trim();
  const chips=(box,list,cur,set)=>{box.textContent="";list.forEach((t,k)=>{const b=el("button",null,t);b.type="button";b.setAttribute("aria-pressed",String(cur===k));
    b.addEventListener("click",()=>{set(k);haptic("tap");renderCustom();});box.append(b);});};
  chips($("#customGroup"),GROUPS,CU.g,k=>{CU.g=k;});
  chips($("#customEq"),CAT.e,CU.q,k=>{CU.q=k;});
  chips($("#customUnit"),["Повторы","Секунды","Минуты"],CU.u,k=>{CU.u=k;});
}
on("#customName","input",renderCustom);
$("#customAdd").addEventListener("click",()=>{
  const n=$("#customName").value.trim();
  if(!n){$("#customName").focus();return;}
  if(CU.g==null){renderCustom();toast("Выбери группу мышц");$("#customGroup").scrollIntoView({block:"center",behavior:"smooth"});return;}
  if(CU.q==null){toast("Выбери снаряд");$("#customEq").scrollIntoView({block:"center",behavior:"smooth"});return;}
  if(S.repl||S.subFor||S.addDay){const to={lib:null,name:n.slice(0,60),g:CU.g,q:CU.q,u:CU.u};$("#customName").value="";CU.g=null;CU.q=null;CU.u=0;renderCustom();if(S.repl)askReplace(to);else if(S.addDay)pickExtra(to);else pickSub(to);return;}
  const W=PW();
  if(W.ex.length>=MAX_EX||totalEx()>=MAX_TOTAL){toast("Достигнут лимит упражнений в программе");return;}
  const id=rid("x");
  W.ex.push(Object.assign({id:id,lib:null,name:n.slice(0,60),g:CU.g,q:CU.q,start:0},catDefaults(GROUPS[CU.g],CAT.e[CU.q],CU.u)));
  $("#customName").value="";CU.g=null;CU.q=null;CU.u=0;renderCustom();
  saveProg();closeSheet();S.editKey=W.id+"/"+id;renderProgEditor();openSheet("exSheet");toast("Добавлено — проверь подходы и вес");
});
