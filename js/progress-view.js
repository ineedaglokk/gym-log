"use strict";
/* ================= YEAR: calendar + progress ================= */
function renderStats(){
  const now=new Date(),ym=now.getFullYear()+"-"+pad(now.getMonth()+1);
  const ws=[...S.docs.entries()].filter(([,doc])=>isVisit(doc)).map(([d])=>d).sort();
  $("#stMonth").textContent=ws.filter(d=>d.startsWith(ym)).length;
  $("#stMonthK").textContent="в "+MON_IN[now.getMonth()];
  $("#stTotal").textContent=ws.length;
  $("#stLast").textContent=ws.length?short(ws[ws.length-1]):"—";
}
function renderYear(){
  renderStats();
  document.querySelectorAll("#yearSeg button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.y===S.yearPane)));
  $("#calPane").hidden=S.yearPane!=="cal";$("#progPane").hidden=S.yearPane!=="prog";
  if(S.yearPane==="prog"){renderProgress();return;}
  const y=S.year,t=today(),now=new Date();
  $("#yearTitle").textContent=y;
  $("#nextYear").disabled=y>=now.getFullYear();
  const done=new Set([...S.docs.entries()].filter(([,doc])=>isVisit(doc)).map(([d])=>d));
  $("#yearCount").textContent=workouts([...done].filter(d=>d.startsWith(y+"-")).length)+" за год";
  const planDays=new Set();PROG.workouts.forEach(w=>w.days.forEach(d=>planDays.add(d)));
  const host=$("#months");host.textContent="";
  for(let m=0;m<12;m++){
    const box=el("div","month"+(y===now.getFullYear()&&m===now.getMonth()?" cur":""));
    const prefix=y+"-"+pad(m+1)+"-";
    const cnt=[...done].filter(d=>d.startsWith(prefix)).length;
    const hd=el("div","mhead");const ct=el("span","mcount");
    if(cnt){ct.append(el("b",null,String(cnt))," трен.");}else ct.textContent="—";
    hd.append(el("span","mname",MON[m]),ct);box.append(hd);
    const grid=el("div","days");
    DAY_S.forEach((w,i)=>grid.append(el("span","wd"+(planDays.has(i)?" plan":""),w)));
    const firstDow=(new Date(y,m,1).getDay()+6)%7;
    for(let k=0;k<firstDow;k++)grid.append(el("span"));
    const dim=new Date(y,m+1,0).getDate();
    for(let d=1;d<=dim;d++){
      const ds=prefix+pad(d);
      const b=el("button","day",String(d));b.type="button";
      if(done.has(ds))b.classList.add("done");
      if(ds===t)b.classList.add("today");
      if(ds>t){b.classList.add("future");b.disabled=true;}
      b.setAttribute("aria-label",d+" "+MON_G[m]+(done.has(ds)?", была тренировка":""));
      b.addEventListener("click",()=>{goDay(ds);});
      grid.append(b);
    }
    box.append(grid);host.append(box);
  }
}
document.querySelectorAll("#yearSeg button").forEach(b=>b.addEventListener("click",()=>{S.yearPane=b.dataset.y;haptic("tap");renderYear();}));
$("#prevYear").addEventListener("click",()=>{S.year--;renderYear();});
$("#nextYear").addEventListener("click",()=>{S.year++;renderYear();});

/* progress: a summary of the month — where the weight went up since the first workout of the month,
   and where it dropped compared with the previous workout. Unchanged exercises are not shown. */
const curYM=()=>today().slice(0,7);
function shiftYM(ym,n){const a=ym.split("-").map(Number);const d=new Date(a[0],a[1]-1+n,1);return d.getFullYear()+"-"+pad(d.getMonth()+1);}
/* an exercise by id: the program, the one a slot had before «Заменить», the old built-in one, or a day's substitute */
function exById(id){
  const e=allEx().find(x=>x.id===id);if(e)return e;
  const pv=allEx().find(x=>x.pv&&x.pv[0]===id);if(pv)return cleanEx(unpackEx(pv.pv));
  const d=DEFAULT_EX.find(x=>x.id===id);if(d)return d;
  if(Array.isArray(S.gone[id]))return cleanEx(unpackEx(S.gone[id]));
  let bd="",def=null;
  for(const [d,doc] of S.docs){if(d>bd&&doc&&doc.xd&&Array.isArray(doc.xd[id])){bd=d;def=doc.xd[id];}}
  if(def)return cleanEx(unpackEx(def));
  const lx=LIBMAP[id];   /* a catalog exercise removed before the archive existed: its id is the catalog's */
  return lx?cleanEx({id:id,lib:lx.id,name:lx.name,sets:lx.sets,lo:lx.lo,hi:lx.hi,step:lx.step,unit:lx.unit,start:0}):null;
}
/* Exercises that left the program (removed, replaced, a template) are remembered here, so their card and
   history stay reachable from «Все упражнения». Own key in Telegram's storage, newest kept within 3800 chars. */
let goneT=null;
function remember(e){
  if(!e||!e.id)return;
  delete S.gone[e.id];S.gone[e.id]=packEx(e).slice(0,11);
  let txt=JSON.stringify(S.gone);
  while(txt.length>3800){const k=Object.keys(S.gone)[0];if(!k)break;delete S.gone[k];txt=JSON.stringify(S.gone);}
  clearTimeout(goneT);goneT=setTimeout(()=>{
    lsWrite(LSG,S.gone);
    if(S.mode!=="local")cloudPut(GKEY,JSON.stringify(S.gone));
  },800);
}
const groupOf=e=>{if(!e)return "";const lx=e.lib&&libOf(e.lib);return lx?lx.group:(e.g!=null&&e.g>=0?GROUPS[e.g]||"":"");};
function sessionsOf(id,days){
  return days.map(d=>{const doc=S.docs.get(d),raw=doc&&doc.ex&&doc.ex[id];return hasSets(raw)?{d:d,x:recOf(doc,id)}:null;}).filter(Boolean);
}
/* the month, per exercise: its last workouts against the start — the end of the previous month (if within
   BASE_DAYS) or the month's first workout. Rules in periodTrend (progress.js). */
const BASE_DAYS=42;
function monthSummary(ym){
  const all=[...S.docs.keys()].sort(),from=ym+"-01",baseFrom=addDays(from,-BASE_DAYS);
  const days=all.filter(d=>d.slice(0,7)===ym),before=all.filter(d=>d<from&&d>=baseFrom);
  const ids=new Set();
  days.forEach(d=>{const doc=S.docs.get(d);if(doc.ex)Object.keys(doc.ex).forEach(id=>{if(hasSets(doc.ex[id]))ids.add(id);});});
  const items=[];
  ids.forEach(id=>{
    const e=exById(id);if(!e)return;
    const ss=sessionsOf(id,days);if(!ss.length)return;
    const bw=bwOn(ss[ss.length-1].d);
    const withBest=list=>list.map(s=>({d:s.d,x:s.x,best:bestAll(e,s.x,bw)})).filter(p=>p.best);
    const pts=withBest(ss),base=withBest(sessionsOf(id,before)).slice(-2);
    const t=pts.length?periodTrend(e,pts,base,bw):null;
    if(!t||!t.kind)return;
    items.push({id:id,e:e,bw:bw,pts:base.slice(-1).concat(pts),kind:t.kind,j:t.j,start:t.start,end:t.end,dip:t.dip,last:t.last,tip:rampTip(e,t.last.x,bw)});
  });
  const bw=days.map(d=>({d:d,v:S.docs.get(d).bw})).filter(p=>p.v!=null);
  return {days:days,nW:days.filter(d=>isVisit(S.docs.get(d))).length,base:before.some(d=>isWorkout(S.docs.get(d))),items:items,bw:bw};
}
function progItem(it){
  const box=el("div","pi "+it.kind);
  const head=el("button","pi-head");head.type="button";head.setAttribute("aria-haspopup","dialog");
  head.append(el("span","pi-name",it.e.name),el("span","pi-delta",deltaText(it.e,it.j)));
  head.addEventListener("click",()=>openCard(it.id));
  box.append(head);
  const path=el("div","pi-path");
  it.pts.forEach((p,i)=>{
    if(i)path.append(el("span",null,"→"));
    const b=el("button",p.d===it.end.d?"now":null);b.type="button";   /* the workout the month is judged by */
    b.append(short(p.d)+" · ",el("b",null,setChip(it.e,p.best)));b.setAttribute("aria-label","Открыть тренировку "+short(p.d));
    b.addEventListener("click",()=>goDay(p.d));path.append(b);
  });
  box.append(path);
  const since=" с "+short(it.start.d);
  if(it.kind==="down")box.append(el("p","pi-note","Две тренировки подряд слабее, чем "+short(it.start.d)+": было "+it.j.was+", лучшее из последних — "+it.j.now+". Верни прежний результат — и дальше вверх."));
  else if(it.j.why==="work"&&!it.j.one)box.append(el("p","pi-note","Лучший подход не слабее, а сделано больше: "+it.j.was+" → "+it.j.now+since+"."));
  else box.append(el("p","pi-note",it.j.was+" → "+it.j.now+since+". Так держать."));
  if(it.dip)box.append(el("p","pi-note","Последняя тренировка ("+short(it.last.d)+") слабее прошлой — так бывает (сон, отдых между подходами), на итог месяца это не влияет."));
  if(it.tip)box.append(el("p","pi-note tip","💡 "+it.tip+"."));
  return box;
}
const gain=it=>{const a=setScore(it.e,it.j.a),b=setScore(it.e,it.j.b);return a?b/a-1:0;};
function renderProgress(){
  const ym=S.pm||(S.pm=curYM());
  const a=ym.split("-").map(Number);
  $("#pmTitle").textContent=MON[a[1]-1]+(a[0]!==new Date().getFullYear()?" "+a[0]:"");
  $("#pmNext").disabled=ym>=curYM();
  const sm=monthSummary(ym);
  $("#pmCount").textContent=workouts(sm.nW)+" за месяц";
  const body=$("#progBody");body.textContent="";
  const up=sm.items.filter(i=>i.kind==="up"),down=sm.items.filter(i=>i.kind==="down");
  if(!sm.nW)body.append(el("div","empty","В "+MON_IN[a[1]-1]+" тренировок пока нет. После двух тренировок здесь появится сводка: где ты стал сильнее, а где просел."));
  else if(!sm.items.length)body.append(el("div","empty",sm.nW<2&&!sm.base?"Сводка появится после второй тренировки: здесь будет видно, где ты стал сильнее, а где просел.":"Пока без заметных изменений с начала месяца. Где добил верх диапазона — бери больше, подсказка на вкладке «Тренировка»."));
  else{
    const sum=el("div","psum");
    if(up.length)sum.append(el("span","pchip","↑ "+up.length+" "+plural(up.length,"стало лучше","стали лучше","стали лучше")));
    if(down.length)sum.append(el("span","pchip down","↓ "+down.length+" "+plural(down.length,"просело","просели","просели")));
    body.append(sum);
    if(down.length){body.append(el("h4","ptitle","Просело — давай вернём"));down.forEach(it=>body.append(progItem(it)));}
    if(up.length){body.append(el("h4","ptitle","Стало лучше"));up.sort((x,y)=>gain(y)-gain(x)).forEach(it=>body.append(progItem(it)));}
  }
  if(sm.bw.length>=2){
    const f=sm.bw[0],l=sm.bw[sm.bw.length-1];
    const box=el("div","pi neutral");const head=el("div","pi-head");
    head.append(el("span","pi-name","Вес тела"),el("span","pi-delta",signed(l.v-f.v)+" кг"));
    box.append(head,el("p","pi-note",fmt(f.v)+" кг ("+short(f.d)+") → "+fmt(l.v)+" кг ("+short(l.d)+")"));
    body.append(box);
  }
  renderWeek();renderAllEx();
}
/* ================= exercise card: the whole history of one exercise =================
   Opens from the exercise name in the log, from a progress item and from «Все упражнения». History is kept
   by id, so an exercise removed from the program or replaced keeps its card (see remember). */
function chartPts(e,ss,bw){
  const reps=isBody(e)&&!ss.some(s=>setsOf(e,s.x,null).some(q=>q.w));
  const num=q=>isTime(e)||reps?q.r:q.w;
  const pts=ss.map(s=>{const b=bestAll(e,s.x,bw);return b?{d:s.d,v:num(b),all:setsOf(e,s.x,bw).map(num),lab:setChip(e,b)}:null;}).filter(Boolean);
  const lab=isTime(e)?"время по подходам":reps?"повторы по подходам":isBody(e)?"доп. вес по подходам, кг":e.unit==="кг в руке"?"вес гантели по подходам, кг":"вес по подходам, кг";
  return {pts:pts,lab:lab};
}
const recText=(e,a)=>isTime(e)?a.r+tSuf(e):(isBody(e)?(a.w?"+"+fmt(a.w)+" кг":"свой вес"):fmt(a.w)+" кг");
function openCard(id,all){
  const e=exById(id);if(!e){toast("Записей по этому упражнению нет");return;}
  const ss=sessionsOf(id,[...S.docs.keys()].sort()),bw=ss.length?bwOn(ss[ss.length-1].d):null;
  $("#cardTitle").textContent=e.name;
  const box=$("#cardBody");box.textContent="";
  const lx=e.lib?libOf(e.lib):null;
  {const ph=pic(lx,"card-media");if(ph)box.append(ph);}
  const info=[groupOf(e),lx&&lx.equip].filter(Boolean).join(" · ");
  box.append(el("p","target",(info?info+" · ":"")+(ss.length?workouts(ss.length)+", с "+short(ss[0].d):"записей пока нет")+(allEx().some(x=>x.id===id)?"":" · сейчас не в программе")));
  if(ss.length){
    const recs=repRecords(e,ss,bw);
    const rb=el("div","card recs");rb.append(el("span","eyebrow",isTime(e)?"Рекорд":"Рекорды по повторам"));
    recs.forEach(a=>{
      const row=el("button","recrow");row.type="button";row.setAttribute("aria-label","Открыть тренировку "+short(a.d));
      row.append(el("span","rr-r",isTime(e)?"лучшее":a.r+" "+plural(a.r,"повтор","повтора","повторов")),el("b",null,recText(e,a)),el("span","rr-d",short(a.d)));
      row.addEventListener("click",()=>{closeSheet();goDay(a.d);});rb.append(row);
    });
    if(!isTime(e)&&recs.length>1)rb.append(el("p","chart-note","Лучший вес на столько повторов: строка ниже — меньше вес, но больше повторов."));
    box.append(rb);
    const c=chartPts(e,ss,bw);
    if(c.pts.length>1){
      const ch=el("div","chart");
      box.append(el("span","eyebrow","График · "+c.lab),ch,el("p","chart-note","Линия — лучший подход тренировки, точки — все рабочие подходы."));
      requestAnimationFrame(()=>drawChart(ch,c.pts));   /* once the sheet is on the page and has a width */
    }
    const hb=el("div","hist");hb.append(el("span","eyebrow","История"));
    const list=ss.slice().reverse();
    (all?list:list.slice(0,10)).forEach(p=>{
      const parts=[setsText(p.x,e)];
      if(p.x.wu)parts.unshift("разм. "+setsText(p.x.wu,e).replace(/ · /g,", "));
      if(p.x.dr)parts.push("дроп "+setsText(p.x.dr,e).replace(/ · /g,", "));
      const row=el("button","histrow");row.type="button";
      row.append(el("span","hr-d",short(p.d)),el("span","hr-s",parts.join(" → ")+(p.x.ss?" · суперсет":"")));
      row.addEventListener("click",()=>{closeSheet();goDay(p.d);});hb.append(row);
    });
    if(!all&&list.length>10){const more=el("button","linkbtn","Показать все "+list.length);more.type="button";more.addEventListener("click",()=>openCard(id,true));hb.append(more);}
    box.append(hb);
  }
  const tb=el("button","btn","Техника ↗");tb.type="button";tb.addEventListener("click",()=>openTech(e.lib,e.name));box.append(tb);
  openSheet("cardSheet");$("#cardSheet .body").scrollTop=0;
}
/* hard sets per muscle group, this week and last week — the main volume measure for muscle growth.
   Main muscle of each exercise only (catalog group); cardio is left out */
function weekSets(){
  const wk=weekOf(today()),pw=addDays(wk,-7),out={};
  for(const [d,doc] of S.docs){
    const w=weekOf(d);if((w!==wk&&w!==pw)||!doc||!doc.ex)continue;
    Object.keys(doc.ex).forEach(id=>{
      if(!hasSets(doc.ex[id]))return;
      const e=exById(id),g=groupOf(e);if(!g||g==="Кардио")return;
      const o=out[g]||(out[g]={now:0,was:0});o[w===wk?"now":"was"]+=hardSets(e,recOf(doc,id));
    });
  }
  return {wk:wk,out:out};
}
function renderWeek(){
  const box=$("#weekSets");if(!box)return;box.textContent="";
  const ws=weekSets(),gs=GROUPS.filter(g=>ws.out[g]&&(ws.out[g].now||ws.out[g].was));
  box.hidden=!gs.length;if(!gs.length)return;
  const head=el("div","wk-head");head.append(el("b",null,"Подходы за неделю"),el("span",null,short(ws.wk)+" – "+short(addDays(ws.wk,6))));
  box.append(head);
  gs.forEach(g=>{
    const o=ws.out[g],row=el("div","wk-row"),bar=el("span","wk-bar"),fill=el("i");
    fill.style.width=Math.min(100,o.now/25*100)+"%";if(o.now>=10)fill.className="ok";bar.append(fill);
    row.append(el("span","wk-g",g),bar,el("b","wk-n",fmt(o.now)),el("span","wk-was",o.was?"было "+fmt(o.was):""));box.append(row);
  });
  box.append(el("p","chart-note","Рабочие подходы на основную мышцу упражнения, дроп — пол-подхода. Ориентир для роста — 10–20 в неделю на мышцу (светлая зона). «Было» — прошлая неделя."));
}
/* every exercise that has records, newest first — removed and replaced ones too */
function renderAllEx(){
  const box=$("#allEx");if(!box)return;box.textContent="";
  const last={},cnt={};
  for(const [d,doc] of S.docs){if(!doc||!doc.ex)continue;Object.keys(doc.ex).forEach(id=>{if(!hasSets(doc.ex[id]))return;cnt[id]=(cnt[id]||0)+1;if(!last[id]||d>last[id])last[id]=d;});}
  const inP=new Set(allEx().map(e=>e.id));
  const ids=Object.keys(last).filter(id=>exById(id)).sort((a,b)=>last[a]<last[b]?1:last[a]>last[b]?-1:0);
  box.hidden=!ids.length;if(!ids.length)return;
  box.append(el("h4","ptitle","Все упражнения · "+ids.length));
  ids.forEach(id=>{
    const e=exById(id),row=el("button","exrow");row.type="button";row.setAttribute("aria-haspopup","dialog");
    const tx=el("span","exr-t");tx.append(el("b",null,e.name),el("small",null,workouts(cnt[id])+" · последний раз "+short(last[id])+(inP.has(id)?"":" · не в программе")));
    row.append(tx,el("span","exr-go","›"));row.addEventListener("click",()=>openCard(id));box.append(row);
  });
}
on("#pmPrev","click",()=>{S.pm=shiftYM(S.pm||curYM(),-1);haptic("tap");renderProgress();});
on("#pmNext","click",()=>{const n=shiftYM(S.pm||curYM(),1);if(n<=curYM()){S.pm=n;haptic("tap");renderProgress();}});
function niceTicks(lo,hi,n){
  const raw=(hi-lo)/n,mag=Math.pow(10,Math.floor(Math.log10(raw)));
  const st=[1,2,2.5,5,10].map(m=>m*mag).find(s=>s>=raw)||10*mag;
  const a=Math.floor(lo/st)*st,b=Math.ceil(hi/st)*st,out=[];
  for(let v=a;v<=b+1e-9;v+=st)out.push(Math.round(v*1000)/1000);
  return out;
}
function drawChart(host,pts){
  const W=Math.max(260,Math.floor(host.clientWidth||300)),H=210,L=44,R=20,T=24,B=28;
  const xs=pts.map(p=>parse(p.d).getTime()),vs=pts.reduce((a,p)=>a.concat([p.v],p.all||[]),[]);
  let x0=Math.min.apply(null,xs),x1=Math.max.apply(null,xs);if(x0===x1){x0-=3*864e5;x1+=3*864e5;}
  let lo=Math.min.apply(null,vs),hi=Math.max.apply(null,vs);if(lo===hi){lo-=2;hi+=2;}
  const ticks=niceTicks(lo,hi,4);lo=ticks[0];hi=ticks[ticks.length-1];
  const X=t=>L+(t-x0)/(x1-x0)*(W-L-R),Y=v=>T+(hi-v)/(hi-lo)*(H-T-B);
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("width",W);svg.setAttribute("height",H);svg.setAttribute("viewBox","0 0 "+W+" "+H);
  svg.setAttribute("role","img");svg.setAttribute("aria-label","График: от "+fmt(pts[0].v)+" до "+fmt(pts[pts.length-1].v));
  const mk=(tag,attrs,cls)=>{const n=document.createElementNS(ns,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);if(cls)n.setAttribute("class",cls);svg.append(n);return n;};
  ticks.forEach(v=>{mk("line",{x1:L,x2:W-R,y1:Y(v),y2:Y(v)},"grid");mk("text",{x:L-8,y:Y(v)+4,"text-anchor":"end"},"axis").textContent=fmt(v);});
  const P=pts.map((p,i)=>[X(xs[i]),Y(p.v)]);
  if(P.length>1){
    mk("path",{d:"M"+P[0][0]+","+Y(lo)+" L"+P.map(q=>q[0]+","+q[1]).join(" L")+" L"+P[P.length-1][0]+","+Y(lo)+" Z"},"area");
    mk("path",{d:"M"+P.map(q=>q[0]+","+q[1]).join(" L")},"lineP");
  }
  pts.forEach((p,i)=>(p.all||[]).forEach(v=>{if(v!==p.v)mk("circle",{cx:P[i][0],cy:Y(v),r:3},"ptSet");}));
  P.forEach((q,i)=>{if(i<P.length-1&&P.length<=40)mk("circle",{cx:q[0],cy:q[1],r:3.5},"pt");});
  const lp=P[P.length-1];mk("circle",{cx:lp[0],cy:lp[1],r:5.5},"ptLast");
  let ly=lp[1]-11;if(ly<T-6)ly=lp[1]+20;
  const anchor=lp[0]>W-R-24?"end":(lp[0]<L+24?"start":"middle");
  mk("text",{x:lp[0]+(anchor==="end"?4:0),y:ly,"text-anchor":anchor},"endLab").textContent=pts[pts.length-1].lab||fmt(pts[pts.length-1].v);
  mk("text",{x:pts.length>1?L:X(xs[0]),y:H-8,"text-anchor":pts.length>1?"start":"middle"},"axis").textContent=short(pts[0].d);
  if(pts.length>1)mk("text",{x:W-R,y:H-8,"text-anchor":"end"},"axis").textContent=short(pts[pts.length-1].d);
  host.textContent="";host.append(svg);
}
let rzT=null;
window.addEventListener("resize",()=>{clearTimeout(rzT);rzT=setTimeout(()=>{if(S.view==="year"&&S.yearPane==="prog")renderProgress();},200);});
