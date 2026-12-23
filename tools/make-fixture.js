/* Writes tests/fixtures/old-journal.json: a journal as the app before v2 stored it, with every record shape
   ever used (one weight per exercise, no `wk`, warm-ups, drops, notes, supersets, skips, substitutes).
   Dates are fixed, gaps are irregular on purpose. Run: node tools/make-fixture.js */
const fs=require("fs"),path=require("path");
global.window=global;require("../cat.js");
const hash36=t=>{let h=2166136261;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);};
const sid=n=>{if(!window.CAT.x.some(r=>r[0]===n))throw new Error("not in the catalog: "+n);return "s"+hash36(n);};
const U={kg:0,db:1,body:2,sec:3};
const def=(n,sets,lo,hi,step,start,u,opt)=>{const id=sid(n);const a=[id,n,sets,lo,hi,step,start,U[u],id];if(opt){while(a.length<11)a.push(-1);a.push(opt);}return a;};
const up=[def("Жим штанги лёжа",3,8,12,2.5,50,"kg"),def("Тяга верхнего блока широким хватом",3,8,12,5,40,"kg"),def("Жим гантелей сидя",3,10,12,2,12,"db"),
  def("Подъем гантелей на бицепс стоя",3,10,15,1,10,"db",{l:sid("Разгибание рук на блоке с канатной рукоятью")}),def("Разгибание рук на блоке с канатной рукоятью",3,10,15,2.5,20,"kg",{d:1})];
const low=[def("Приседания со штангой на спине",3,8,12,5,60,"kg"),def("Румынская тяга",3,8,12,5,50,"kg"),def("Жим ногами",3,10,12,5,100,"kg"),def("Подъём на носки стоя",3,12,15,5,40,"kg"),def("Планка",3,30,60,0,0,"sec")];
const program={v:2,w:[["w1","Верх",[0,3],up],["w2","Низ",[1,4],low]]};
const days=["2026-08-03","2026-08-06","2026-08-11","2026-08-14","2026-08-24","2026-08-27","2026-09-02","2026-09-04","2026-09-09","2026-09-15","2026-09-18","2026-09-29","2026-10-02","2026-10-06","2026-10-12","2026-10-20","2026-10-23","2026-11-03","2026-11-05","2026-11-12","2026-11-17","2026-11-20","2026-12-01","2026-12-04","2026-12-08","2026-12-15","2026-12-21"];
const docs={};
days.forEach((d,i)=>{
  const isUp=i%2===0,W=isUp?up:low,k=Math.floor(i/2),ex={};
  W.forEach((e,j)=>{
    if(i>6&&(i+j)%6===5)return;                       /* not everything gets done */
    const w=e[7]===U.sec?null:e[6]+Math.floor(k/3)*(e[5]||0),base=e[3]+(k%3)*Math.max(1,Math.floor((e[4]-e[3])/2));
    const r=[0,1,2].map(s=>Math.min(e[4],Math.max(1,base-(s===2?1:0))));
    ex[e[0]]=i<4?{w:w,r:r}:{w:[w,w,w],r:r};           /* the first records: one weight per exercise */
    if(i>8&&j===0)ex[e[0]].wu={w:[Math.round(w/2),Math.round(w*0.75)],r:[10,6]};
    if(i>18&&isUp&&j===4)ex[e[0]].dr={w:[w-5],r:[9]};
  });
  const doc={date:d,ex:ex};if(i>=4)doc.wk=isUp?"w1":"w2";
  if(i%3===0)doc.bw=Math.round((82-i*0.12)*10)/10;
  if(i>18&&isUp&&ex[up[3][0]]&&ex[up[4][0]])doc.ss=[[up[3][0],up[4][0]]];
  docs[d]=doc;
});
{ /* a machine was busy: a substitute that is not in the program */
  const s=def("Приседания с гантелей/гирей",3,10,12,2,16,"db"),d=docs["2026-12-04"],slot=low[2][0];
  delete d.ex[slot];d.sk=[slot];d.sb={[slot]:s[0]};d.xd={[s[0]]:s};d.ex[s[0]]={w:[16,16,16],r:[12,12,11]};
  docs["2026-12-21"].ex[up[0][0]].nt="Сиденье на 4, локти ближе";
}
const gone={};{const g=def("Жим гантелей лежа на наклонной скамье",3,8,12,2,14,"db");gone[g[0]]=g;["2026-08-03","2026-08-11","2026-08-24"].forEach((d,i)=>{docs[d].ex[g[0]]={w:[14+i*2,14+i*2,14+i*2],r:[12,11,10]};});}
fs.mkdirSync(path.join(__dirname,"../tests/fixtures"),{recursive:true});
fs.writeFileSync(path.join(__dirname,"../tests/fixtures/old-journal.json"),JSON.stringify({docs,program,gone,remind:{on:true,fun:true,hour:8,v:2}}));
console.log(Object.keys(docs).length+" days");
