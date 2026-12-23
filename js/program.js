"use strict";
/* ================= PROGRAM (constructor) ================= */
let progTimer=null;
const PW=()=>{if(!(S.pwi>=0&&S.pwi<PROG.workouts.length))S.pwi=0;return PROG.workouts[S.pwi];};
const workoutsWord=n=>n+" "+plural(n,"тренировка","тренировки","тренировок");
const exWord=n=>n+" "+plural(n,"упражнение","упражнения","упражнений");
function flushProg(){
  if(!progTimer)return;
  clearTimeout(progTimer);progTimer=null;
  const txt=JSON.stringify(packProg());
  try{localStorage.setItem(LSP,txt);}catch(e){}
  if(S.mode==="local")return;
  if(txt.length>MAX_VAL)toast("Программа слишком большая для облака Telegram — убери пару упражнений");
  cloudPut(PKEY,txt);
}
function saveProg(){
  PROG.saved=true;S.progChanged=true;
  PROG.workouts.forEach(w=>w.ex.forEach((e,i)=>{if(e.ln&&!linked(w,i))delete e.ln;}));   /* moved or removed: the superset ends */
  if(S.remind.on){queueRemindSync();renderRemind();}
  clearTimeout(progTimer);progTimer=setTimeout(flushProg,700);
}
function renderWkTabs(){
  const c=$("#wkTabs");c.textContent="";
  PROG.workouts.forEach((w,i)=>{
    const b=el("button",null,w.name);b.type="button";b.setAttribute("aria-pressed",String(i===S.pwi));
    b.addEventListener("click",()=>{if(i===S.pwi)return;S.pwi=i;haptic("tap");renderProgEditor();});
    c.append(b);
  });
  if(PROG.workouts.length<MAX_W){
    const add=el("button","addw","+ Тренировка");add.type="button";
    add.addEventListener("click",()=>{
      const n=PROG.workouts.length,letters="АБВГДЕЖ";
      let name="Тренировка "+letters[n];
      PROG.workouts.push({id:rid("w"),name:name,days:[],ex:[]});
      S.pwi=n;haptic("tap");renderProgEditor();saveProg();
      const ni=$("#wkName");ni.focus();try{ni.select();}catch(e){}
    });
    c.append(add);
  }
}
function renderDays(){
  const W=PW(),row=$("#daysRow");row.textContent="";
  DAY_S.forEach((d,i)=>{
    const own=W.days.indexOf(i)>=0;
    const other=PROG.workouts.find(o=>o!==W&&o.days.indexOf(i)>=0);
    const b=el("button",other&&!own?"other":null,d);b.type="button";b.setAttribute("aria-pressed",String(own));
    b.setAttribute("aria-label",d+(own?", эта тренировка":other?", сейчас «"+other.name+"»":", отдых"));
    b.addEventListener("click",()=>{
      if(own)W.days.splice(W.days.indexOf(i),1);
      else{
        PROG.workouts.forEach(o=>{const k=o.days.indexOf(i);if(k>=0)o.days.splice(k,1);});
        W.days.push(i);W.days.sort();
        if(other)toast(d.toUpperCase()+" теперь «"+W.name+"», а не «"+other.name+"»");
      }
      haptic("tap");renderDays();saveProg();
    });
    row.append(b);
  });
}
function pfield(label,ctrl){const f=el("label","pf");f.append(el("span",null,label),ctrl);return f;}
function pnum(val,mode,onset,label){
  const i=el("input");i.inputMode=mode;i.autocomplete="off";i.value=fmt(val);if(label)i.setAttribute("aria-label",label);
  i.addEventListener("change",()=>{onset(numv(i.value));renderProgEditor();saveProg();});
  return i;
}
function thumb(e){
  const x=e.lib&&LIBMAP[e.lib];
  return pic(x,"pc-media");
}
function renderProgEditor(){
  const W=PW(),EX=W.ex;
  {const intro=$("#progIntro");if(intro)intro.hidden=totalEx()>0;}
  renderWkTabs();
  if(document.activeElement!==$("#wkName"))$("#wkName").value=W.name;
  $("#wkDel").hidden=PROG.workouts.length<2;$("#wkDelConfirm").hidden=true;
  renderDays();
  const list=$("#peList");list.textContent="";
  $("#peCount").textContent=EX.length?exWord(EX.length):"Упражнения";
  const eb=$("#peEdit");eb.hidden=EX.length<1;eb.textContent=S.peEdit?"Готово":"Порядок и удаление";eb.classList.toggle("on",!!S.peEdit);
  list.classList.toggle("editing",!!S.peEdit&&EX.length>0);
  if(!EX.length)list.append(el("div","empty","В «"+W.name+"» пока нет упражнений. Нажми кнопку ниже и выбери их в библиотеке."));
  if(S.peEdit&&EX.length){renderEditList(W,list);finishProgEditor(EX);return;}
  EX.forEach((e,i)=>{
    const card=el("div","pc");
    const key=W.id+"/"+e.id,open=S.editKey===key;
    const row=el("button","pc-open");row.type="button";row.setAttribute("aria-haspopup","dialog");
    const main=el("div","pc-main");
    main.append(el("h3",null,e.name),el("p","target",e.sets+" × "+(e.lo===e.hi?e.hi:e.lo+"–"+e.hi)+(isTime(e)?tSuf(e):"")));
    {const t=thumb(e);if(t)row.append(t);else card.classList.add("nomedia");}
    row.append(main);
    row.addEventListener("click",()=>{S.editKey=key;renderProgEditor();openSheet("exSheet");$("#exSheet .body").scrollTop=0;});
    card.append(row);
    list.append(card);
    if(open){
      /* settings of one exercise live in a bottom sheet, so the grid never jumps around */
      $("#exSheetTitle").textContent=W.name;
      const box=$("#exEditBody");box.textContent="";
      const card=box;
      {const t=thumb(e);if(t)card.append(t);}
      const name=el("input","pe-name");name.value=e.name;name.maxLength=60;name.setAttribute("aria-label","Название");
      name.addEventListener("input",()=>{e.name=name.value.slice(0,60);saveProg();});
      name.addEventListener("change",()=>{if(!name.value.trim())e.name="Упражнение";renderProgEditor();});
      card.append(name);
      const f=el("div","pe-fields");
      if(!e.lib){
        const gs=el("select");gs.append(el("option",null,"— не выбрана —"));gs.options[0].value="-1";
        GROUPS.forEach((g,k)=>{const o=el("option",null,g);o.value=String(k);gs.append(o);});
        gs.value=String(e.g!=null?e.g:-1);
        gs.addEventListener("change",()=>{const v=Number(gs.value);if(v>=0){e.g=v;if(e.q==null)e.q=-1;}else{delete e.g;delete e.q;}renderProgEditor();saveProg();});
        f.append(pfield("Группа мышц",gs));
        const qs=el("select");qs.append(el("option",null,"— не выбран —"));qs.options[0].value="-1";
        CAT.e.forEach((q,k)=>{const o=el("option",null,q);o.value=String(k);qs.append(o);});
        qs.value=String(e.q!=null?e.q:-1);qs.disabled=e.g==null;
        qs.addEventListener("change",()=>{e.q=Number(qs.value);renderProgEditor();saveProg();});
        f.append(pfield("Снаряд",qs));
      }
      f.append(pfield("Подходы",pnum(e.sets,"numeric",v=>{e.sets=Math.round(clampNum(v,1,6,3));})));
      const pair=el("div","pair");
      const lo=pnum(e.lo,"numeric",v=>{e.lo=Math.round(clampNum(v,1,600,e.lo));if(e.hi<e.lo)e.hi=e.lo;},"От");
      const hi=pnum(e.hi,"numeric",v=>{e.hi=Math.max(e.lo,Math.round(clampNum(v,1,600,e.hi)));},"До");
      pair.append(lo,el("b",null,"–"),hi);
      const pl=el("div","pf");pl.append(el("span",null,isTime(e)?(e.unit==="минуты"?"Минуты":"Секунды"):"Повторы"),pair);f.append(pl);
      const sel=el("select");UNITS.forEach(u=>{const o=el("option",null,u);o.value=u;sel.append(o);});
      sel.value=e.unit;sel.addEventListener("change",()=>{e.unit=sel.value;renderProgEditor();saveProg();});
      f.append(pfield("Тип",sel));
      if(!isTime(e)){
        f.append(pfield("Шаг, кг",pnum(e.step,"decimal",v=>{e.step=clampNum(v,0,100,e.step);})));
        f.append(pfield(isBody(e)?"Старт, доп. кг":"Старт, кг",pnum(e.start,"decimal",v=>{e.start=clampNum(v,0,1000,e.start);})));
      }
      card.append(f);
      card.append(techBlock(W,e,i));
      const tools=el("div","pc-tools");
      const mv=(d,txt,lab)=>{const b=el("button","mini",txt);b.type="button";b.setAttribute("aria-label",lab);const j=i+d;b.disabled=j<0||j>=EX.length;
        b.addEventListener("click",()=>{const t=EX[i];EX[i]=EX[j];EX[j]=t;haptic("tap");renderProgEditor();saveProg();});return b;};
      const del=el("button","btn","Убрать");del.type="button";
      del.addEventListener("click",()=>{remember(e);EX.splice(i,1);S.editKey=null;closeSheet();haptic("tap");renderProgEditor();saveProg();toast("Упражнение убрано, записи по нему остались");});
      {const tb=el("button","btn","Техника");tb.type="button";tb.addEventListener("click",()=>openTech(e.lib,e.name));tools.append(tb);}
      tools.append(mv(-1,"↑","Выше"),mv(1,"↓","Ниже"),el("span","grow"),del);
      {const rb=el("button","btn wide replbtn","⇄ Заменить на другое упражнение");rb.type="button";
        rb.addEventListener("click",()=>openLib({wid:W.id,id:e.id}));card.append(rb);}
      card.append(tools);
    }
  });
  if(S.editKey&&!EX.some(e=>W.id+"/"+e.id===S.editKey)&&stack.indexOf("exSheet")>=0){S.editKey=null;closeSheet();}
  finishProgEditor(EX);
}
/* technique of one exercise: superset with the next one, drop sets after the last working set */
function techBlock(W,e,i){
  const box=el("div","tech");
  box.append(el("span","eyebrow","Суперсет и дроп-сет"));
  const next=W.ex[i+1],prevLinked=i>0&&linked(W,i-1);
  {const row=el("label","rm-row");
    const tx=el("div","rm-text");
    tx.append(el("b",null,"🔗 Суперсет со следующим"),el("p","target",next?"с «"+next.name+"»"+(prevLinked?" · уже в суперсете с «"+W.ex[i-1].name+"» — получится круг":""):
      (prevLinked?"в суперсете с «"+W.ex[i-1].name+"» (переключатель — у того упражнения)":"это последнее упражнение — суперсет включают у предыдущего")));
    const sw=el("span","switch");const cb=el("input");cb.type="checkbox";cb.checked=linked(W,i);cb.disabled=!next;
    cb.setAttribute("aria-label","Суперсет со следующим упражнением");
    cb.addEventListener("change",()=>{if(cb.checked&&next)e.ln=next.id;else delete e.ln;haptic("tap");saveProg();renderProgEditor();});
    sw.append(cb,el("span"));row.append(tx,sw);box.append(row);}
  if(!isTime(e)){
    const row=el("div","rm-row");
    const tx=el("div","rm-text");tx.append(el("b",null,"Дроп-сет после последнего подхода"),el("p","target","сколько раз снижать вес"));
    const seg=el("div","seg");
    ["нет","1","2","3"].forEach((t,k)=>{const b=el("button",null,t);b.type="button";b.setAttribute("aria-pressed",String((e.dr||0)===k));
      b.addEventListener("click",()=>{if(k)e.dr=k;else delete e.dr;haptic("tap");saveProg();renderProgEditor();});seg.append(b);});
    row.append(tx,seg);box.append(row);
  }
  box.append(el("p","techhelp","Суперсет — по подходу из каждого упражнения подряд, отдых после круга. Если раньше делал отдельно, повторов может стать чуть меньше — это не считается «просело». "+
    "Дроп-сет — сразу после последнего подхода снижаешь вес примерно на 25% и делаешь до отказа. По исследованиям мышцы растут так же, как от обычных подходов, только быстрее. В прогресс и «Прокачать» дропы не идут — считаются рабочие подходы."));
  return box;
}
function finishProgEditor(EX){
  const full=EX.length>=MAX_EX||totalEx()>=MAX_TOTAL;
  $("#peAdd").textContent=full?"Достигнут лимит упражнений":"+ Добавить упражнение";
  $("#peAdd").disabled=full;
  renderTemplates();
  renderRemind();
}
$("#peAdd").addEventListener("click",()=>openLib());
on("#introTpl","click",()=>{haptic("tap");showTemplates();});
on("#peEdit","click",()=>{S.peEdit=!S.peEdit;haptic("tap");renderProgEditor();});
/* editing mode: drag by the handle, or use the arrows; delete needs a second tap */
function moveEx(EX,from,to){
  if(to<0||to>=EX.length||from===to)return;
  const [x]=EX.splice(from,1);EX.splice(to,0,x);haptic("tap");renderProgEditor();saveProg();
}
function renderEditList(W,list){
  const EX=W.ex;
  EX.forEach((e,i)=>{
    const row=el("div","per");
    const h=el("button","drag","⠿");h.type="button";h.setAttribute("aria-label","Перетащить: "+e.name);
    h.addEventListener("pointerdown",ev=>dragRow(ev,row,i,EX,list));
    const main=el("div","per-main");
    main.append(el("h3",null,e.name),el("p","target",e.sets+" × "+(e.lo===e.hi?e.hi:e.lo+"–"+e.hi)+(isTime(e)?tSuf(e):"")));
    const up=el("button","mini","↑");up.type="button";up.disabled=i===0;up.setAttribute("aria-label","Выше");up.addEventListener("click",()=>moveEx(EX,i,i-1));
    const dn=el("button","mini","↓");dn.type="button";dn.disabled=i===EX.length-1;dn.setAttribute("aria-label","Ниже");dn.addEventListener("click",()=>moveEx(EX,i,i+1));
    const del=el("button","del","✕");del.type="button";del.setAttribute("aria-label","Убрать: "+e.name);
    let armT=null;
    del.addEventListener("click",()=>{
      if(!del.classList.contains("arm")){del.classList.add("arm");del.textContent="Убрать";armT=setTimeout(()=>{del.classList.remove("arm");del.textContent="✕";},3000);return;}
      clearTimeout(armT);remember(e);EX.splice(i,1);haptic("hit");renderProgEditor();saveProg();toast("«"+e.name+"» убрано, записи по нему остались");
    });
    {const t=thumb(e);row.append(h);if(t)row.append(t);row.append(main,up,dn,del);}
    list.append(row);
  });
}
function dragRow(ev,row,from,EX,list){
  if(ev.button>0)return;
  ev.preventDefault();
  const rows=[...list.children],r0=row.getBoundingClientRect(),gap=8,step=r0.height+gap;
  const mids=rows.map(r=>{const b=r.getBoundingClientRect();return b.top+b.height/2;});
  const y0=ev.clientY;let to=from;
  row.classList.add("dragging");
  try{ev.target.setPointerCapture(ev.pointerId);}catch(e){}
  const move=e=>{
    const dy=e.clientY-y0,c=mids[from]+dy;
    row.style.transform="translateY("+dy+"px)";
    to=from;
    mids.forEach((m,k)=>{if(k<from&&c<m)to=Math.min(to,k);if(k>from&&c>m)to=Math.max(to,k);});
    rows.forEach((r,k)=>{if(r===row)return;const s=(k>from&&k<=to)?-step:((k<from&&k>=to)?step:0);r.style.transform=s?"translateY("+s+"px)":"";});
  };
  const end=()=>{
    ev.target.removeEventListener("pointermove",move);ev.target.removeEventListener("pointerup",end);ev.target.removeEventListener("pointercancel",end);
    rows.forEach(r=>{r.style.transform="";});row.classList.remove("dragging");
    if(to!==from)moveEx(EX,from,to);
  };
  ev.target.addEventListener("pointermove",move);ev.target.addEventListener("pointerup",end);ev.target.addEventListener("pointercancel",end);
}
$("#wkName").addEventListener("input",ev=>{PW().name=ev.target.value.slice(0,30);renderWkTabs();saveProg();});
$("#wkName").addEventListener("change",ev=>{if(!ev.target.value.trim()){PW().name="Тренировка";ev.target.value=PW().name;renderWkTabs();saveProg();}});
$("#wkDel").addEventListener("click",()=>{$("#wkDelMsg").textContent="Удалить «"+PW().name+"»? Записи тренировок останутся.";$("#wkDel").hidden=true;$("#wkDelConfirm").hidden=false;});
$("#wkDelNo").addEventListener("click",()=>{$("#wkDelConfirm").hidden=true;$("#wkDel").hidden=false;});
$("#wkDelYes").addEventListener("click",()=>{
  if(PROG.workouts.length<2)return;
  const name=PW().name;PROG.workouts.splice(S.pwi,1);S.pwi=0;S.logW=null;
  renderProgEditor();saveProg();toast("«"+name+"» удалена");
});

/* ready-made splits */
let pendingTpl=null;
function renderTemplates(){
  const box=$("#tplList");if(box.childElementCount)return;
  TEMPLATES.forEach(t=>{
    const b=el("button","tpl");b.type="button";
    b.append(el("b",null,t.name),el("small",null,t.note));
    b.addEventListener("click",()=>{pendingTpl=t;$("#tplMsg").textContent="Заменить программу на «"+t.name+"»? Записи тренировок останутся.";$("#tplConfirm").hidden=false;});
    box.append(b);
  });
}
$("#tplNo").addEventListener("click",()=>{pendingTpl=null;$("#tplConfirm").hidden=true;});
$("#tplYes").addEventListener("click",()=>{
  if(!pendingTpl)return;
  setProg(templateProg(pendingTpl));
  const n=pendingTpl.name;pendingTpl=null;$("#tplConfirm").hidden=true;
  renderProgEditor();saveProg();toast("Схема «"+n+"» загружена — поправь под себя");
  window.scrollTo({top:0});
});

let resetArm=null;
$("#peReset").addEventListener("click",ev=>{
  const b=ev.currentTarget;
  if(!resetArm){b.textContent="Точно очистить? Нажми ещё раз";resetArm=setTimeout(()=>{resetArm=null;b.textContent="Очистить программу и собрать заново";},3500);return;}
  clearTimeout(resetArm);resetArm=null;b.textContent="Очистить программу и собрать заново";
  setProg(emptyProg());renderProgEditor();saveProg();window.scrollTo({top:0});toast("Программа очищена — собирай заново. Записи тренировок остались");
});

/* share a program as a code */
const b64e=t=>btoa(unescape(encodeURIComponent(t))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const b64d=t=>{t=t.replace(/-/g,"+").replace(/_/g,"/");while(t.length%4)t+="=";return decodeURIComponent(escape(atob(t)));};
const progCode=()=>"GYM2:"+b64e(JSON.stringify(packProg()));
function parseCode(t){
  const m=String(t||"").match(/GYM[12]:([A-Za-z0-9_-]+)/);if(!m)return null;
  try{const p=cleanProg(JSON.parse(b64d(m[1])));return p.workouts.some(w=>w.ex.length)?p:null;}catch(e){return null;}
}
function showCode(){const ta=$("#shareOut");ta.value=progCode();ta.hidden=false;return ta;}
$("#shareCopy").addEventListener("click",()=>{
  const ta=showCode();
  const sel=()=>{ta.focus();ta.select();toast("Выдели код и скопируй");};
  try{navigator.clipboard.writeText(ta.value).then(()=>toast("Код скопирован"),sel);}catch(e){sel();}
});
$("#shareSend").addEventListener("click",()=>{
  const code=showCode().value;
  const text="Моя программа тренировок. Открой журнал → «Программа» → «Загрузить программу друга» и вставь этот код.";
  const url="https://t.me/share/url?url="+encodeURIComponent(code)+"&text="+encodeURIComponent(text);
  try{if(tg&&tg.openTelegramLink){tg.openTelegramLink(url);return;}}catch(e){}
  toast("Открой журнал в Telegram или скопируй код");
});
let pendingProg=null;
$("#importBtn").addEventListener("click",()=>{
  const p=parseCode($("#importIn").value);
  if(!p){toast("Код не распознан — скопируй его целиком");return;}
  pendingProg=p;
  const nEx=p.workouts.reduce((n,w)=>n+w.ex.length,0);
  $("#importMsg").textContent="В программе "+workoutsWord(p.workouts.length)+" и "+exWord(nEx)+". Заменить твою? Записи тренировок останутся.";
  $("#importConfirm").hidden=false;
});
$("#importNo").addEventListener("click",()=>{pendingProg=null;$("#importConfirm").hidden=true;});
$("#importYes").addEventListener("click",()=>{
  if(!pendingProg)return;
  setProg(pendingProg);pendingProg=null;
  $("#importConfirm").hidden=true;$("#importIn").value="";
  renderProgEditor();saveProg();toast("Программа загружена");
});
