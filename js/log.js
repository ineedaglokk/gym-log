"use strict";
/* ================= the workout screen =================
   One card per exercise: a table of sets, reps above and weight below, last time's result on top.
   What gets saved is read back from these fields by collect() in js/day.js. */
const calm=()=>window.matchMedia("(prefers-reduced-motion:reduce)").matches;

function renderWkRow(W){
  const box=$("#wkChips");box.textContent="";
  box.hidden=PROG.workouts.length<2;if(box.hidden)return;
  PROG.workouts.forEach(w=>{
    const b=el("button",null,w.name);b.type="button";b.setAttribute("aria-pressed",String(w===W));
    b.addEventListener("click",()=>{
      if(w===W)return;flush();S.logW=w.id;haptic("tap");renderLog();
      const doc=S.docs.get(S.date);   /* checked in without sets: the choice says which workout it was */
      if(doc&&doc.ci&&!GymJourney.trained(doc))persist(S.date,Object.assign({},doc,{wk:w.id}));
    });
    box.append(b);
  });
}
/* first visit: no program yet — everyone builds their own */
function welcomeCard(){
  const li=el("li","welcome");
  li.append(el("b",null,"👋 Сначала собери свою программу"),
    el("p",null,"Выбери дни тренировок и упражнения из библиотеки — и здесь появится план на каждый день с подходами и весами."));
  const go=el("button","btn primary","Собрать программу");go.type="button";
  go.addEventListener("click",()=>{haptic("tap");setView("prog");window.scrollTo({top:0});});
  const tp=el("button","btn","Взять готовую схему");tp.type="button";
  tp.addEventListener("click",()=>{haptic("tap");setView("prog");showTemplates();});
  const row=el("div","rowbtns");row.append(go,tp);li.append(row);
  return li;
}
function showTemplates(){
  const d=$("#v-prog details.more");if(d)d.open=true;
  renderTemplates();
  const t=$("#tplList");if(t)setTimeout(()=>t.scrollIntoView({behavior:"smooth",block:"center"}),50);
}
function renderLog(){
  S.touched=false;
  const W=logWorkout();S.curW=W;
  const d=parse(S.date),t=today();
  $("#dateTitle").textContent=d.getDate()+" "+MON_G[d.getMonth()];
  const rel=S.date===t?"Сегодня":(S.date===addDays(t,-1)?"Вчера":"");
  $("#dateEyebrow").textContent=(rel?rel+" · ":"")+WD[d.getDay()];
  $("#dateInput").value=S.date;$("#dateInput").max=t;
  $("#nextDay").disabled=S.date>=t;
  $("#toToday").hidden=S.date===t;

  const doc=S.docs.get(S.date)||null;
  readDay(doc);
  S.shown=[];
  $("#bwInput").value=doc&&doc.bw!=null?fmt(doc.bw):"";
  $("#delBtn").hidden=!doc;$("#delConfirm").hidden=true;

  renderWkRow(W);renderCheckIn();
  const list=$("#exList");list.textContent="";
  $("#addEx").hidden=!totalEx();
  if(!totalEx()){list.append(welcomeCard());return;}
  const tags=ssTags(W),more=extras(W);
  if(!W.ex.length&&!more.length)list.append(el("li","empty","В тренировке «"+W.name+"» пока нет упражнений. Собери её во вкладке «Программа»."));
  W.ex.forEach(slot=>{
    const tag=tags[slot.id]||null;
    if(tag&&tag.k===1)list.append(ssHead(tag));
    /* machine busy: today's substitute takes the slot, with its own history */
    const sub=S.sk.has(slot.id)?subFor(slot):null;
    if(S.sk.has(slot.id)&&!sub){list.append(skippedCard(slot,tag));return;}
    list.append(exCard(sub||slot,{slot:slot,sub:sub,tag:tag,doc:doc}));
  });
  more.forEach(e=>list.append(exCard(e,{slot:e,extra:true,doc:doc})));
}
/* one exercise of the day. o: {slot — its place in the plan, sub — today's substitute standing in that place,
   tag — superset place, extra — added for today only, doc — the day's record} */
function exCard(e,o){
  /* the program asks for fewer sets now than were done that day: every recorded set keeps its cell, otherwise
     saving the day again would cut them off */
  const doc=o.doc,slot=o.slot,sub=o.sub||null,tag=o.tag||null;
  const raw=doc&&doc.ex&&doc.ex[e.id],had=hasSets(raw)?raw.r.reduce((n,v,i)=>v!=null?i+1:n,0):0;
  if(had>e.sets)e=Object.assign({},e,{sets:had});
  S.shown.push(e);
  const prev=prevEntry(e.id,S.date,e.sets);
  const sg=suggestSets(e,prev);
  const cur=doc&&doc.ex&&doc.ex[e.id]?norm(doc.ex[e.id],e.sets):null;
  const li=el("li","ex"+(sub?" sub":"")+ssCls(tag));li.dataset.id=e.id;

  const head=el("div","exhead");
  {const h3=el("h3");if(tag)h3.append(el("span","sstag",tag.g+tag.k));
    const nm=el("button","exname",e.name);nm.type="button";nm.setAttribute("aria-label","История и рекорды: "+e.name);
    nm.addEventListener("click",()=>{flush();openCard(e.id);});h3.append(nm);head.append(h3);}
  const pn=lastNote(e.id,S.date),myNote=doc&&doc.ex&&doc.ex[e.id]&&doc.ex[e.id].nt||"";
  const btns=el("div","exbtns");
  const nb=el("button","nbtn"+(pn?" has":"")+(myNote?" mine":""));nb.type="button";
  nb.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  nb.setAttribute("aria-label",(pn?"Заметка с прошлого раза: ":"Заметка: ")+e.name);
  const open=!!S.noteOpen[e.id];nb.setAttribute("aria-expanded",String(open));
  btns.append(nb);
  {const ib=el("button","ibtn","i");ib.type="button";ib.setAttribute("aria-label","Техника: "+e.name);ib.addEventListener("click",()=>openTech(e.lib,e.name));btns.append(ib);}
  {/* ✕ — skip this exercise today (machine taken, no time…); on a substitute — take the substitute away.
      Sets already typed need a second tap */
    const xb=el("button","skipbtn","✕");xb.type="button";
    xb.setAttribute("aria-label",(sub?"Убрать замену: ":o.extra?"Убрать: ":"Пропустить сегодня: ")+e.name);
    let armT=null;
    xb.addEventListener("click",()=>{
      const typed=[...li.querySelectorAll("input.num")].some(n=>/^(r|u|dr)-/.test(n.id)&&n.value.trim()!=="");
      if(typed&&!xb.classList.contains("armed")){
        xb.classList.add("armed");xb.textContent=sub||o.extra?"Убрать?":"Пропустить?";haptic("tap");
        toast("Нажми ещё раз — подходы за сегодня по этому упражнению удалятся");
        armT=setTimeout(()=>{xb.classList.remove("armed");xb.textContent="✕";},3500);return;
      }
      clearTimeout(armT);
      if(sub)removeSub(slot);else if(o.extra)removeExtra(e);else setSkip(e.id,true);
    });
    btns.append(xb);}
  head.append(btns);
  li.append(head);
  const nbox=el("div","notebox");nbox.hidden=!open;
  if(pn){const pv=el("div","nprev");pv.append(el("small",null,"С прошлого раза · "+short(pn.d)),el("p",null,pn.t));nbox.append(pv);}
  const ta=el("textarea");ta.id="n-"+e.id;ta.maxLength=NOTE_MAX;ta.rows=2;ta.value=myNote;
  ta.placeholder=pn?"Новая заметка на следующий раз":"Заметка на следующий раз — например, «сиденье на 4» или «добавить 2,5 кг»";
  ta.setAttribute("aria-label","Заметка на следующий раз: "+e.name);
  ta.addEventListener("input",()=>{nb.classList.toggle("mine",!!ta.value.trim());});
  nbox.append(ta);
  nb.addEventListener("click",()=>{const o=nbox.hidden;nbox.hidden=!o;S.noteOpen[e.id]=o;nb.setAttribute("aria-expanded",String(o));haptic("tap");if(o&&!pn)ta.focus();});
  li.append(nbox);
  const goal=(e.lo===e.hi?e.hi:e.lo+"–"+e.hi)+(isTime(e)?tSuf(e):"");
  const prevWuText=prev&&prev.wu?"разминка "+setsText(prev.wu,e).replace(/ · /g,", ")+" → ":"";
  /* after a break of 2+ weeks nothing invites going heavier: first get back to where it was */
  const back=!!prev&&dayGap(prev.d,S.date)>BREAK_DAYS;
  const lv=back?null:levelUp(e,prev),lkey=S.date+"|"+e.id;
  /* weight raised by hand last time (40/45/50): just a reminder, the weights stay as they were */
  const startText=lv&&lv.kind==="start"?" — можно сразу начать с "+wtText(e,lv.to):"";
  const prevDrText=prev&&prev.dr?" → дроп "+setsText(prev.dr,e).replace(/ · /g,", "):"";
  if(sub)li.append(el("p","meta subnote","вместо «"+slot.name+"» · только сегодня"));
  let first="цель "+goal+(isTime(e)?"":" повт.");
  if(!prev&&e.pv){   /* replaced with a fresh history: what this slot had, to pick a first weight */
    const pe=cleanEx(unpackEx(e.pv)),op=prevEntry(pe.id,S.date,pe.sets);
    if(op)first="раньше здесь было «"+pe.name+"»: "+setsText(op,pe)+" — подбери вес для первого раза";
  }
  li.append(el("p","meta",prev?"прошлый раз "+prevWuText+setsText(prev,e)+prevDrText+startText:first));
  /* people, not machines: say why today may differ from last time (the progress does not call it a drop) */
  if(prev){
    const gap=dayGap(prev.d,S.date),now=!!tag;
    if(back)li.append(el("p","hint","Последний раз "+gap+" "+plural(gap,"день","дня","дней")+" назад — после перерыва начни чуть легче, за 1–2 тренировки вернёшься к прежнему"));
    else if(now!==!!prev.ss)li.append(el("p","hint",now?"Прошлый раз — без суперсета: сегодня повторов может быть чуть меньше, это нормально":"Прошлый раз был суперсет — сегодня отдельно, повторов может быть больше"));
  }
  /* «Прокачать» — the only button: every set last time at one weight and at the top of the range,
     and today's sets of this exercise not started yet */
  const up=lv&&lv.kind==="up"?lv:null;
  const ptop=prev?topSet(e,prev):null;   /* the weight to beat: the heaviest set last time */
  let applied=false;
  if(up){
    if(S.lvl[lkey]!=null)applied=S.lvl[lkey];
    else if(cur){const ws=cur.w.slice(0,e.sets).filter(v=>v!=null);applied=ws.length>0&&ws.every(v=>v===up.to);}
  }
  const plan=k=>applied?up.to:sg[k].w;

  /* warm-ups: as many as last time (or as saved today), weights taken from last time */
  const wkey=S.date+"|"+e.id,canWu=!isTime(e);
  const curWu=cur&&cur.wu,prevWu=prev&&prev.wu;
  const nWu=!canWu?0:(S.wuN[wkey]!=null?S.wuN[wkey]:Math.max(curWu?curWu.r.length:0,prevWu?prevWu.r.length:0));
  const curDr=cur&&cur.dr,prevDr=prev&&prev.dr;
  const nDr=!canWu?0:(S.drN[wkey]!=null?S.drN[wkey]:Math.max(curDr?curDr.r.length:0,prevDr?prevDr.r.length:0,e.dr||0));
  const cols=Math.max(e.sets,nWu,nDr);
  const grid=el("div","sets");grid.style.gridTemplateColumns="auto repeat("+cols+",minmax(0,1fr))";
  const pad0=n=>{for(let k=n;k<cols;k++)grid.append(el("span"));};
  if(nWu){
    const firstW=cur&&cur.w[0]!=null?cur.w[0]:plan(0);
    const guess=k=>{if(!firstW)return null;const v=firstW*[0.5,0.7,0.85,0.9][k];return Math.round(v/(v>=20?2.5:1))*(v>=20?2.5:1);};
    grid.append(el("span","lab wu","разм."));
    for(let k=0;k<nWu;k++){
      const r=el("input","num wu");r.id="u-"+e.id+"-"+k;r.inputMode="numeric";r.autocomplete="off";
      r.setAttribute("aria-label",e.name+": разминка "+(k+1)+", повторы");
      const v=curWu&&curWu.r[k]!=null?curWu.r[k]:null;r.value=v==null?"":String(v);
      r.placeholder=prevWu&&prevWu.r[k]!=null?String(prevWu.r[k]):"";
      grid.append(r);
    }
    pad0(nWu);
    grid.append(el("span","lab wu",isBody(e)?"+кг":"кг"));
    for(let k=0;k<nWu;k++){
      const w=el("input","num wt wu");w.id="v-"+e.id+"-"+k;w.inputMode="decimal";w.autocomplete="off";
      w.setAttribute("aria-label",e.name+": разминка "+(k+1)+", вес");
      const v=curWu&&curWu.r[k]!=null?curWu.w[k]:(prevWu&&prevWu.w[k]!=null?prevWu.w[k]:guess(k));
      w.value=v==null?"":fmt(v);w.addEventListener("change",()=>normNum(w));
      grid.append(w);
    }
    pad0(nWu);
    grid.append(el("span","wusep"));
  }
  grid.append(el("span","lab",isTime(e)?(e.unit==="минуты"?"мин":"сек"):"повт."));
  const rins=[],wins=[];
  const lvlNote=el("p","lvlnote");lvlNote.hidden=true;
  let lb=null;
  /* colours, always against the program's range: green — in it, dark green — its top, red — short
     of it. No red when the weight was put up by hand: fewer reps on a heavier weight is fine. */
  const paint=(k,typed)=>{
    const r=rins[k],w=wins[k],cw=w?numv(w.value):null,pw=sg[k].w;   /* heavier than last time — by hand or by «Прокачать» */
    const x=intv(r.value),was=r.classList.contains("top");
    const heavier=cw!=null&&pw!=null&&cw>pw;
    if(w)w.classList.toggle("bump",heavier);
    r.classList.remove("ok","top","miss");
    const c=x==null?"":x>=e.hi?"top":x>=e.lo?"ok":heavier?"":"miss";
    if(c)r.classList.add(c);
    if(typed&&!was&&c==="top")haptic("hit");
  };
  /* every set at one weight at the top of the range today → next time it can be levelled up */
  const updLvl=()=>{
    const today=levelUp(e,{w:wins.map(x=>numv(x.value)),r:rins.map(x=>intv(x.value))});
    lvlNote.hidden=!(today&&today.kind==="up");
    if(!lvlNote.hidden)lvlNote.textContent="🔓 Все подходы по верху цели — в следующий раз можно прокачать до "+wtText(e,today.to);
    if(!lb)return;
    /* «Прокачано» follows the weights: heavier than the heaviest set last time — by the button or by hand */
    const done=rins.some(x=>intv(x.value)!=null);
    let ct=null;wins.forEach(x=>{let v=numv(x.value);if(v==null&&isBody(e))v=0;if(v!=null&&(ct==null||v>ct))ct=v;});
    if(ct!=null&&ct>ptop.w+1e-9){
      lb.hidden=false;lb.classList.add("on");lb.dataset.mode=done?"":"back";lb.disabled=done;
      lb.textContent="✓ Прокачано до "+wtText(e,ct)+(done?" · было "+wtText(e,ptop.w):" · вернуть "+wtText(e,ptop.w));
    }else if(up&&!done){
      lb.hidden=false;lb.classList.remove("on");lb.dataset.mode="up";lb.disabled=false;lb.textContent="⬆ Прокачать до "+wtText(e,up.to);
    }else{lb.hidden=true;lb.dataset.mode="";}
  };
  const paintAll=()=>{for(let k=0;k<e.sets;k++)paint(k);updLvl();};
  for(let k=0;k<e.sets;k++){
    const r=el("input","num");r.id="r-"+e.id+"-"+k;r.inputMode="numeric";r.autocomplete="off";
    r.placeholder=String(e.hi);r.setAttribute("aria-label",e.name+": "+(isTime(e)?e.unit:"повторы")+", подход "+(k+1));
    const v=cur?cur.r[k]:null;r.value=v==null?"":String(v);
    r.addEventListener("input",()=>{paint(k,true);updLvl();});
    rins.push(r);grid.append(r);
  }
  pad0(e.sets);
  if(!isTime(e)){
    grid.append(el("span","lab",isBody(e)?"+кг":"кг"));
    for(let k=0;k<e.sets;k++){
      const w=el("input","num wt");w.id="w-"+e.id+"-"+k;w.inputMode="decimal";w.autocomplete="off";
      w.setAttribute("aria-label",e.name+": вес, подход "+(k+1));
      const saved=cur?cur.w[k]:null;
      w.value=fmt(saved!=null?saved:plan(k));
      if(saved!=null||cur)w.dataset.edited="1";
      w.addEventListener("input",()=>{
        w.dataset.edited="1";
        for(let j=k+1;j<e.sets;j++){if(!wins[j].dataset.edited)wins[j].value=w.value;}
        paintAll();
      });
      w.addEventListener("change",()=>{wins.forEach(normNum);});
      wins.push(w);grid.append(w);
    }
    pad0(e.sets);
  }
  if(nDr){
    /* drop sets: right after the last working set, ~25% lighter each, to failure. They never count in the
       progress, «Прокачать» or "all sets at the top" — the working sets are judged as they are */
    grid.append(el("span","wusep"));
    const lastW=()=>{for(let k=wins.length-1;k>=0;k--){const v=numv(wins[k].value);if(v!=null)return v;}return null;};
    const st=e.step>0?e.step:(e.unit==="кг"?2.5:1);
    const guess=k=>{const w0=lastW();if(!w0)return null;return Math.max(0,Math.round(w0*Math.pow(0.75,k+1)/st)*st);};
    grid.append(el("span","lab dr","дроп"));
    for(let k=0;k<nDr;k++){
      const r=el("input","num dr");r.id="dr-"+e.id+"-"+k;r.inputMode="numeric";r.autocomplete="off";
      r.setAttribute("aria-label",e.name+": дроп "+(k+1)+", повторы");
      const v=curDr&&curDr.r[k]!=null?curDr.r[k]:null;r.value=v==null?"":String(v);
      r.placeholder=prevDr&&prevDr.r[k]!=null?String(prevDr.r[k]):"";
      grid.append(r);
    }
    pad0(nDr);
    grid.append(el("span","lab dr",isBody(e)?"+кг":"кг"));
    for(let k=0;k<nDr;k++){
      const w=el("input","num wt dr");w.id="dw-"+e.id+"-"+k;w.inputMode="decimal";w.autocomplete="off";
      w.setAttribute("aria-label",e.name+": дроп "+(k+1)+", вес");
      const v=curDr&&curDr.r[k]!=null?curDr.w[k]:(prevDr&&prevDr.w[k]!=null?prevDr.w[k]:guess(k));
      w.value=v==null?"":fmt(v);w.addEventListener("change",()=>normNum(w));
      grid.append(w);
    }
    pad0(nDr);
  }
  if(ptop&&wins.length){
    /* the lifter decides: «Прокачать» moves every set not done yet to the new weight; once heavier than
       last time (by the button or typed by hand) it reads «Прокачано до …», and «вернуть» undoes it */
    lb=el("button","lvlbtn");lb.type="button";lb.hidden=true;
    lb.addEventListener("click",()=>{
      const m=lb.dataset.mode;if(!m)return;
      applied=m==="up";S.lvl[lkey]=applied;haptic(applied?"hit":"tap");
      for(let k=0;k<e.sets;k++){
        if(intv(rins[k].value)!=null)continue;   /* sets already done keep their weight */
        wins[k].value=fmt(applied?up.to:sg[k].w);delete wins[k].dataset.edited;   /* typing set 1 afterwards still carries on */
      }
      paintAll();
      if(S.docs.has(S.date))onEdit();
    });
    li.append(lb);
  }
  li.append(grid,lvlNote);
  paintAll();
  if(canWu){
    const row=el("div","wurow");
    const btn=(txt,cls,lab,dis,fn)=>{const b=el("button","wubtn"+(cls?" "+cls:""),txt);b.type="button";b.disabled=!!dis;b.setAttribute("aria-label",lab+": "+e.name);
      b.addEventListener("click",()=>{flush();fn();haptic("tap");renderLog();});row.append(b);return b;};
    btn("+ разминка","","Добавить разминочный подход",nWu>=4,()=>{S.wuN[wkey]=Math.min(4,nWu+1);setTimeout(()=>{const n=$("#u-"+e.id+"-"+nWu);if(n)n.focus();});});
    if(nWu)btn("− разминка","quiet","Убрать последний разминочный подход",false,()=>{S.wuN[wkey]=nWu-1;setTimeout(onEdit);});
    btn("+ дроп","","Добавить дроп-сет после последнего подхода",nDr>=3,()=>{S.drN[wkey]=Math.min(3,nDr+1);setTimeout(()=>{const n=$("#dr-"+e.id+"-"+nDr);if(n)n.focus();});});
    if(nDr)btn("− дроп","quiet","Убрать последний дроп",false,()=>{S.drN[wkey]=nDr-1;setTimeout(onEdit);});
    li.append(row);
  }
  return li;
}
function skippedCard(e,tag){
  const li=el("li","ex skipped"+ssCls(tag));li.dataset.id=e.id;
  const txt=el("div","sk-text");
  {const h3=el("h3");if(tag)h3.append(el("span","sstag",tag.g+tag.k));h3.append(e.name);txt.append(h3,el("p","meta","Пропущено сегодня"));}
  const bx=el("div","sk-btns");
  const sw=el("button","btn small","⇄ Другое");sw.type="button";sw.setAttribute("aria-label","Сделать другое упражнение вместо: "+e.name);
  sw.addEventListener("click",()=>{flush();openLib({sub:e.id});});
  const b=el("button","btn small","Вернуть");b.type="button";b.setAttribute("aria-label","Вернуть упражнение: "+e.name);
  b.addEventListener("click",()=>setSkip(e.id,false));
  bx.append(sw,b);li.append(txt,bx);
  return li;
}
const ssCls=tag=>tag?" ss"+(tag.k===1?" ss-first":"")+(tag.k===tag.n?" ss-last":""):"";
function ssHead(tag){
  const li=el("li","sshead");
  li.append(el("b",null,(tag.n>2?"Круг ":"Суперсет ")+tag.g),el("span",null,"по подходу из каждого, отдых после круга"));
  return li;
}
/* been to the gym, no wish to type: one tap keeps the calendar and the turn right */
function renderCheckIn(){
  const day=S.docs.get(S.date)||null,b=$("#checkIn");
  b.hidden=!totalEx()||GymJourney.trained(day);
  b.textContent=day&&day.ci?"Отмечено без записи · отменить":"Был в зале, записывать не буду";
}
$("#checkIn").addEventListener("click",()=>{
  flush();haptic("hit");
  const day=S.docs.get(S.date);
  if(day&&day.ci)undoCheckIn(S.date);else checkIn(S.date,S.curW&&S.curW.id);
  S.skDate=null;renderLog();
});
$("#exList").addEventListener("input",onEdit);
$("#bwInput").addEventListener("input",onEdit);
$("#bwInput").addEventListener("change",ev=>normNum(ev.target));
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"){flush();flushProg();if(repT)sendReport(true);}});

function goDay(d){flush();S.date=d>today()?today():d;S.logW=null;setView("log");renderLog();window.scrollTo({top:0});}
$("#prevDay").addEventListener("click",()=>goDay(addDays(S.date,-1)));
$("#nextDay").addEventListener("click",()=>goDay(addDays(S.date,1)));
$("#toToday").addEventListener("click",()=>goDay(today()));
$("#dateInput").addEventListener("change",ev=>{if(ev.target.value)goDay(ev.target.value);});
$("#addEx").addEventListener("click",()=>{flush();openLib({day:true});});
$("#delBtn").addEventListener("click",()=>{$("#delBtn").hidden=true;$("#delConfirm").hidden=false;});
$("#delNo").addEventListener("click",()=>{$("#delConfirm").hidden=true;$("#delBtn").hidden=false;});
$("#delYes").addEventListener("click",()=>{clearTimeout(S.timer);S.timer=null;persist(S.date,null);S.skDate=null;renderLog();toast("Запись удалена");});
