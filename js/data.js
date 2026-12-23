"use strict";
/* progress math lives in progress.js (loaded first) */
const {fmt,signed,isTime,isBody,wtText,setsOf,setScore,bestAll,cmpSets,setText,setChip,judge,deltaText,
  levelUp,topSet,rampTip,rampShort,periodTrend,dayGap,BREAK_DAYS,repRecords,hardSets,weekOf}=window.GymProgress;

/* ================= data: library and program ================= */
const UNITS=["кг","кг в руке","свой вес + кг","секунды","минуты"];
const norm1=t=>String(t||"").toLowerCase().replace(/ё/g,"е");
/* exercise catalog: names as on seto.fit (the user's own list), so the "i" search finds exactly these;
   group, equipment and photo are ours (photos: Free Exercise DB — origin and licence of its pictures unknown, see README) */
const CAT=window.CAT||{g:[],e:[],x:[]};
const GROUPS=CAT.g;
const hash36=t=>{let h=2166136261;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);};
const SID=name=>"s"+hash36(name);
function catDefaults(g,eq,u){
  if(u===2)return {sets:1,lo:10,hi:20,step:0,unit:"минуты"};
  if(u===1)return {sets:3,lo:20,hi:45,step:0,unit:"секунды"};
  const small=["Плечи","Бицепс","Трицепс","Пресс","Икры","Предплечья"].indexOf(g)>=0;
  const rep=g==="Икры"||g==="Предплечья"?[12,15]:(g==="Пресс"||g==="Бицепс"||g==="Трицепс"?[10,15]:(g==="Плечи"?[10,12]:(g==="Кардио"?[15,25]:[8,12])));
  const body=["Свой вес","Турник/брусья","TRX","Коврик","Скамья","Резинка","Инвентарь"].indexOf(eq)>=0;
  const hand=eq==="Гантели"||eq==="Гиря";
  const step=body?2.5:(hand?(small?1:2):(eq==="Штанга"?(small?2.5:5):(g==="Ноги"?5:2.5)));
  return {sets:3,lo:rep[0],hi:rep[1],step:step,unit:body?"свой вес + кг":(hand?"кг в руке":"кг")};
}
const LIB=[],LIBMAP={};
CAT.x.forEach(r=>{
  const g=GROUPS[r[1]]||"",eq=CAT.e[r[2]]||"";
  const x=Object.assign({id:SID(r[0]),name:r[0],group:g,equip:eq,ei:r[2],img:r[4]||null,slug:r[5]||null,sub:r[6]||""},catDefaults(g,eq,r[3]));
  x.sk=norm1(x.name+" "+eq+" "+g+" "+x.sub);
  LIBMAP[x.id]=x;LIB.push(x);
});
/* exercises of the earlier built-in library, so saved programs move to the new names */
const OLD2NEW={"Barbell_Squat":"Приседания со штангой на спине","Front_Barbell_Squat":"Фронтальные приседания со штангой","Goblet_Squat":"Гоблет-приседания с гирей","Leg_Press":"Жим ногами","Dumbbell_Lunges":"Выпады с гантелями у плеч","Dumbbell_Rear_Lunge":"Обратные выпады","Split_Squat_with_Dumbbells":"Болгарские сплит-приседания с гантелями","Dumbbell_Step_Ups":"Зашагивание на скамью с гантелями и подъёмом колена","Leg_Extensions":"Разгибания ног в тренажере","Standing_Calf_Raises":"Подъём на носки стоя","Seated_Calf_Raise":"Подъём на носки в тренажёре сидя","Thigh_Adductor":"Сведение ног в тренажере","Romanian_Deadlift":"Румынская тяга","Stiff-Legged_Dumbbell_Deadlift":"Румынская тяга с гантелями","Barbell_Deadlift":"Становая тяга","Barbell_Hip_Thrust":"Ягодичный мостик со штангой с опорой на скамью","Barbell_Glute_Bridge":"Ягодичный мостик со штангой","Single_Leg_Glute_Bridge":"Ягодичный мостик с поочерёдным выпрямлением ног","Lying_Leg_Curls":"Сгибания ног в тренажере лёжа","Seated_Leg_Curl":"Сгибания ног в тренажере лёжа","Glute_Kickback":"Мах ногой назад в упоре на четвереньках","Thigh_Abductor":"Отведение бедра в тренажёре","Pull_Through":"Протяжка в блоке между ног","Barbell_Bench_Press_-_Medium_Grip":"Жим штанги лёжа","Barbell_Incline_Bench_Press_-_Medium_Grip":"Жим штанги на наклонной скамье","Dumbbell_Bench_Press":"Жим гантелей лёжа","Incline_Dumbbell_Press":"Жим гантелей на наклонной скамье","Dumbbell_Flyes":"Разводка гантелей лёжа","Cable_Crossover":"Сведение на блоке сверху вниз","Leverage_Chest_Press":"Жим от груди в тренажере","Pushups":"Отжимания","Dips_-_Chest_Version":"Отжимания на брусьях (с наклоном)","Standing_Military_Press":"Жим штанги стоя","Dumbbell_Shoulder_Press":"Жим гантелей над головой","Machine_Shoulder_Military_Press":"Жим вверх сидя в тренажёре","Side_Lateral_Raise":"Подъём гантелей в стороны","Front_Dumbbell_Raise":"Подъём гантели перед собой","Seated_Bent-Over_Rear_Delt_Raise":"Разведение гантелей на задние дельты сидя","Triceps_Pushdown_-_Rope_Attachment":"Разгибания на трицепс с канатом","Triceps_Pushdown":"Разгибания на трицепс с прямой рукоятью","EZ-Bar_Skullcrusher":"Французский жим со штангой лёжа","Standing_Dumbbell_Triceps_Extension":"Разгибание рук с гантелью из-за головы","Bench_Dips":"Отжимания от скамьи","Pullups":"Подтягивания","Wide-Grip_Lat_Pulldown":"Тяга верхнего блока","Close-Grip_Front_Lat_Pulldown":"Вертикальная тяга узким хватом","Seated_Cable_Rows":"Горизонтальная тяга блока к поясу (узкий хват)","Bent_Over_Barbell_Row":"Тяга штанги в наклоне","One-Arm_Dumbbell_Row":"Тяга гантели одной рукой в наклоне","Straight-Arm_Pulldown":"Пуловер на верхнем блоке с прямыми руками","Dumbbell_Shrug":"Шраги с гантелями","Barbell_Curl":"Подъём штанги на бицепс стоя","Dumbbell_Bicep_Curl":"Подъём гантелей на бицепс стоя","Hammer_Curls":"Молотковые сгибания","Standing_Biceps_Cable_Curl":"Подъём на бицепс одной рукой на нижнем блоке","Plank":"Планка","Side_Bridge":"Боковая планка","Dead_Bug":"Мёртвый жук","Reverse_Crunch":"Обратные скручивания","Hanging_Leg_Raise":"Подъём ног в висе","Cable_Crunch":"Скручивания на блоке","Pallof_Press":"Жим Паллофа","Farmers_Walk":"Прогулка фермера","Ab_Roller":"Выкатывание ролика для пресса"};
const BYNAME={};LIB.forEach(x=>{BYNAME[norm1(x.name)]=x.id;});
/* names of the previous catalog (seto) → the current one (fitpush): saved programs move by themselves.
   Records are kept by the program's exercise id, so the history stays whatever the name. */
const SETO2NEW={};(CAT.m||[]).forEach(p=>{const r=CAT.x[p[1]];if(r)SETO2NEW[SID(p[0])]=SID(r[0]);});
const libOf=id=>id?(LIBMAP[id]||LIBMAP[SETO2NEW[id]]||(OLD2NEW[id]?(LIBMAP[SID(OLD2NEW[id])]||LIBMAP[SETO2NEW[SID(OLD2NEW[id])]]):null)||null):null;
const DAY_S=["пн","вт","ср","чт","пт","сб","вс"];
const MAX_EX=20;

/* Vlad's first program. New users start empty and build their own; this stays only for people
   who already logged workouts with it before programs were saved (their ids must keep matching) */
const DEFAULT_EX=[
  {id:"legpress",lib:SID("Жим ногами"),name:"Жим ногами",sets:3,lo:10,hi:12,step:5,start:80,unit:"кг"},
  {id:"incline",lib:SID("Жим гантелей на наклонной скамье"),name:"Жим гантелей на наклонной",sets:3,lo:8,hi:12,step:2,start:14,unit:"кг в руке"},
  {id:"rdl",lib:SID("Румынская тяга с гантелями"),name:"Румынская тяга с гантелями",sets:3,lo:10,hi:10,step:2,start:16,unit:"кг в руке"},
  {id:"latpull",lib:SID("Тяга верхнего блока"),name:"Тяга верхнего блока",sets:3,lo:10,hi:12,step:5,start:40,unit:"кг"},
  {id:"hipthrust",lib:SID("Ягодичный мостик со штангой с опорой на скамью"),name:"Ягодичный мост со скамьи",sets:3,lo:10,hi:12,step:2,start:20,unit:"кг"},
  {id:"row",lib:SID("Горизонтальная тяга блока к поясу (узкий хват)"),name:"Тяга нижнего блока",sets:3,lo:10,hi:12,step:5,start:35,unit:"кг"},
  {id:"lateral",lib:SID("Подъём гантелей в стороны"),name:"Махи гантелями в стороны",sets:3,lo:12,hi:15,step:1,start:5,unit:"кг в руке"},
  {id:"biceps",lib:SID("Сгибание рук на бицепс с нижнего блока"),name:"Бицепс на блоке",sets:3,lo:10,hi:12,step:2.5,start:15,unit:"кг"},
  {id:"triceps",lib:SID("Разгибания на трицепс с канатом"),name:"Трицепс на блоке",sets:3,lo:10,hi:12,step:2.5,start:20,unit:"кг"}
];
const DEFAULT_LIB={},DEFAULT_NAME={};DEFAULT_EX.forEach(e=>{DEFAULT_LIB[e.id]=e.lib;DEFAULT_NAME[e.id]=e.name;});
const MAX_W=7,MAX_TOTAL=40;
const defaultProg=()=>({workouts:[{id:"full",name:"Фулбоди",days:[0,2,4],ex:DEFAULT_EX.map(e=>Object.assign({},e))}],saved:false});
const emptyProg=()=>({workouts:[{id:"w1",name:"Моя тренировка",days:[],ex:[]}],saved:false});
let PROG=emptyProg();
const allEx=()=>{const m={},out=[];PROG.workouts.forEach(w=>w.ex.forEach(e=>{if(!m[e.id]){m[e.id]=1;out.push(e);}}));return out;};
const totalEx=()=>PROG.workouts.reduce((n,w)=>n+w.ex.length,0);

const clampNum=(v,lo,hi,def)=>{v=Number(v);return isFinite(v)?Math.min(hi,Math.max(lo,v)):def;};
const safeId=t=>String(t||"").replace(/[^A-Za-z0-9_]/g,"").slice(0,32);
const rid=p=>p+Date.now().toString(36).slice(-4)+Math.random().toString(36).slice(2,5);
let MOVED=false;   /* set when a loaded program had exercises of the previous catalog */
function cleanEx(e){
  const id=safeId(e.id)||rid("x");
  /* exercises typed by hand get linked when the name matches the catalog */
  const lx=libOf(e.lib)||LIBMAP[BYNAME[norm1(e.name)]]||libOf(DEFAULT_LIB[id])||null;
  const lib=lx?lx.id:null;
  let name=String(e.name||"").trim().slice(0,60)||"Упражнение";
  /* moved to the new catalog: the old catalog's name (or the old built-in one) becomes the new name;
     a name the user typed stays */
  if(lx&&e.lib!==lx.id){MOVED=true;if((e.lib&&SID(name)===e.lib)||DEFAULT_NAME[id]===name)name=lx.name;}
  else if(e.lib&&!lx)MOVED=true;
  const lo=Math.round(clampNum(e.lo,1,600,10)),hi=Math.max(lo,Math.round(clampNum(e.hi,1,600,12)));
  const own={};
  if(!lib){   /* one's own exercise: muscle group and equipment chosen when it was added */
    const g=Number(e.g),q=Number(e.q);
    if(Number.isInteger(g)&&g>=0&&g<GROUPS.length){own.g=g;own.q=Number.isInteger(q)&&q>=0&&q<CAT.e.length?q:-1;}
  }
  const out=Object.assign(own,{id:id,lib:lib,name:name,
    sets:Math.round(clampNum(e.sets,1,6,3)),lo:lo,hi:hi,step:clampNum(e.step,0,100,2.5),
    start:clampNum(e.start,0,1000,0),unit:UNITS.indexOf(e.unit)>=0?e.unit:"кг"});
  /* technique: ln — in a superset with the next exercise (its id; void once they are no longer next to each
     other), dr — drop sets after the last working set (0–3), pv — the exercise this slot had before
     «Заменить» with a fresh history (packed, for the "раньше здесь было" hint and old progress) */
  const ln=safeId(e.ln);if(ln&&ln!==id)out.ln=ln;
  const dr=Math.round(clampNum(e.dr,0,3,0));if(dr&&!isTime(out))out.dr=dr;
  if(Array.isArray(e.pv)&&safeId(e.pv[0])&&safeId(e.pv[0])!==id)out.pv=e.pv.slice(0,11);
  return out;
}
/* one exercise in the compact form: [id,name,sets,lo,hi,step,start,unit,lib,(g,q),(options)] */
function packEx(e){
  const a=[e.id,e.name,e.sets,e.lo,e.hi,e.step,e.start,UNITS.indexOf(e.unit),e.lib||0];
  if(!e.lib&&e.g!=null)a.push(e.g,e.q!=null?e.q:-1);
  const o={};if(e.ln)o.l=e.ln;if(e.dr)o.d=e.dr;if(e.pv)o.p=e.pv;
  if(Object.keys(o).length){while(a.length<11)a.push(-1);a.push(o);}
  return a;
}
const unpackEx=b=>{const o=b[11]&&typeof b[11]==="object"?b[11]:{};
  return {id:b[0],name:b[1],sets:b[2],lo:b[3],hi:b[4],step:b[5],start:b[6],unit:UNITS[b[7]]||"кг",lib:b[8]||null,g:b[9],q:b[10],ln:o.l,dr:o.d,pv:o.p};};
/* compact form, used both for storage and for share codes */
function packProg(){
  /* [9] muscle group and [10] equipment — only for one's own exercises (catalog ones take them from the catalog) */
  return {v:2,w:PROG.workouts.map(w=>[w.id,w.name,w.days,w.ex.map(packEx)])};
}
function unpackProg(o){
  if(!o)return null;
  if(o.v===2&&Array.isArray(o.w))return {workouts:o.w.map(a=>({id:a[0],name:a[1],days:a[2],ex:(a[3]||[]).map(unpackEx)}))};
  if(Array.isArray(o.e))return {workouts:[{id:"full",name:"Тренировка",days:o.d,ex:o.e.map(unpackEx)}]};   /* first share-code format */
  return o;
}
function cleanProg(p){
  p=unpackProg(p);
  let ws=[];
  if(p&&Array.isArray(p.workouts))ws=p.workouts;
  else if(p&&Array.isArray(p.ex))ws=[{id:"full",name:"Фулбоди",days:p.days,ex:p.ex}];   /* single-workout programs saved earlier */
  const out={workouts:[],saved:true},wseen={},taken={};let total=0;
  ws.slice(0,MAX_W).forEach((w,wi)=>{
    if(!w)return;
    let wid=safeId(w.id)||("w"+wi);while(wseen[wid])wid+="2";wseen[wid]=1;
    const days=(Array.isArray(w.days)?w.days:[]).filter(d=>Number.isInteger(d)&&d>=0&&d<7&&!taken[d]&&(taken[d]=1)).sort();
    const exs=[],seen={};
    (Array.isArray(w.ex)?w.ex:[]).forEach(e=>{
      if(!e||exs.length>=MAX_EX||total>=MAX_TOTAL)return;
      const c=cleanEx(e);if(seen[c.id])return;seen[c.id]=1;exs.push(c);total++;
    });
    out.workouts.push({id:wid,name:String(w.name||"").trim().slice(0,30)||("Тренировка "+(wi+1)),days:days,ex:exs});
  });
  if(!out.workouts.length)out.workouts.push({id:"w1",name:"Тренировка А",days:[],ex:[]});
  return out;
}
/* same exercise in two workouts shares one id, so its history is shared too */
function fromLib(x,W){
  const other=allEx().find(e=>e.lib===x.id);
  let id=other?other.id:(safeId(x.id)||rid("x"));
  if(!other)while(allEx().some(e=>e.id===id))id+="2";
  return {id:id,lib:x.id,name:x.name,sets:x.sets||3,lo:x.lo||10,hi:Math.max(x.lo||10,x.hi||12),
    step:x.step!=null?x.step:2.5,start:other?other.start:0,unit:UNITS.indexOf(x.unit)>=0?x.unit:"кг"};
}
function setProg(p){
  const keep=new Set();p.workouts.forEach(w=>w.ex.forEach(e=>keep.add(e.id)));
  allEx().forEach(e=>{if(!keep.has(e.id))remember(e);});   /* a template or a shared program replaced them */
  PROG=p;S.pwi=0;S.logW=null;S.editKey=null;S.peEdit=false;
}

/* ready-made splits for friends */
const TEMPLATES=[
  {key:"full",name:"Фулбоди, 3 дня",note:"Одна тренировка на всё тело: пн, ср, пт",
   w:[["Фулбоди",[0,2,4],["Жим ногами","Жим гантелей лежа на наклонной скамье","Румынская тяга с гантелями","Тяга верхнего блока широким хватом","Ягодичный мостик со штангой со скамьи","Тяга горизонтального блока узкой рукояткой","Отведения рук с гантелями в стороны стоя","Подъем гантелей на бицепс стоя","Разгибание рук на блоке с канатной рукоятью"]]]},
  {key:"ul",name:"Верх / низ, 4 дня",note:"Верх: пн, чт · Низ: вт, пт",
   w:[["Верх",[0,3],["Жим штанги лёжа","Тяга верхнего блока широким хватом","Жим гантелей сидя","Тяга горизонтального блока узкой рукояткой","Отведения рук с гантелями в стороны стоя","Подъем гантелей на бицепс стоя","Разгибание рук на блоке с канатной рукоятью"]],
      ["Низ",[1,4],["Приседания со штангой на спине","Румынская тяга","Жим ногами","Сгибание ног в тренажере лежа","Ягодичный мостик со штангой со скамьи","Подъём на носки стоя","Планка"]]]},
  {key:"ppl",name:"Толкай / тяни / ноги, 3 дня",note:"Толкай: пн · Тяни: ср · Ноги: пт",
   w:[["Толкай",[0],["Жим штанги лёжа","Жим гантелей лежа на наклонной скамье","Жим гантелей сидя","Отведения рук с гантелями в стороны стоя","Разгибание рук на блоке с канатной рукоятью","Французский жим лежа"]],
      ["Тяни",[2],["Подтягивания широким хватом","Тяга штанги в наклоне","Тяга верхнего блока узким (параллельным) хватом","Отведение рук назад в кроссовере сверху на задние дельты","Сгибание рук со штангой на бицепс прямым хватом","Сгибания рук с гантелями хватом молот стоя"]],
      ["Ноги",[4],["Приседания со штангой на спине","Румынская тяга","Жим ногами","Сгибание ног в тренажере лежа","Подъем на носки сидя в тренажере","Подъем ног в висе на перекладине"]]]}
];
function templateProg(t){
  if(t.make)return {workouts:t.make(),saved:true};
  const p={workouts:[],saved:true};
  t.w.forEach((a,i)=>{
    const W={id:"w"+(i+1),name:a[0],days:a[1].slice(),ex:[]};
    p.workouts.push(W);
    const prev=PROG;PROG=p;
    a[2].forEach(nm=>{const x=LIBMAP[SID(nm)];if(x&&!W.ex.some(e=>e.lib===x.id))W.ex.push(fromLib(x,W));});
    PROG=prev;
  });
  return p;
}

/* ================= helpers ================= */
const MON=["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"];
const MON_G=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
const MON_IN=["январе","феврале","марте","апреле","мае","июне","июле","августе","сентябре","октябре","ноябре","декабре"];
const MON_S=["янв","фев","мар","апр","мая","июн","июл","авг","сен","окт","ноя","дек"];
const WD=["воскресенье","понедельник","вторник","среда","четверг","пятница","суббота"];
const LS="tg-gym-log-v1",LSP="tg-gym-prog-v1",LSG="tg-gym-gone-v1",PKEY="program",RKEY="remind",GKEY="gone",KEY=d=>"w_"+d;
/* the bot (Cloudflare Worker) that sends reminders and the after-workout report; empty to switch it off */
const BOT_API="https://shlepa-bot.iwbbtbtb.workers.dev";

const $=s=>document.querySelector(s);
/* safe binding: an element missing from an older cached page must not break the whole app */
const on=(sel,ev,fn)=>{const n=document.querySelector(sel);if(n)n.addEventListener(ev,fn);};
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e;};
const pad=n=>String(n).padStart(2,"0");
const iso=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const parse=s=>{const a=s.split("-").map(Number);return new Date(a[0],a[1]-1,a[2]);};
const today=()=>iso(new Date());
const addDays=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return iso(d);};
const short=s=>{const d=parse(s);return d.getDate()+" "+MON_S[d.getMonth()];};
const numv=t=>{t=String(t==null?"":t).trim().replace(",",".");if(t==="")return null;const v=parseFloat(t);return isFinite(v)&&v>=0?Math.round(v*100)/100:null;};
/* 7.5 and 7,5 are the same number; once the field is left it is shown the app's way (7,5) */
const normNum=i=>{const v=numv(i.value);if(v!=null&&i.value!==fmt(v))i.value=fmt(v);};
const intv=t=>{t=String(t==null?"":t).trim();if(t==="")return null;const v=parseInt(t,10);return isFinite(v)&&v>=0&&v<1000?v:null;};
const plural=(n,a,b,c)=>{const m10=n%10,m100=n%100;return m10===1&&m100!==11?a:(m10>=2&&m10<=4&&(m100<10||m100>=20)?b:c);};
const workouts=n=>n+" "+plural(n,"тренировка","тренировки","тренировок");
const seq=n=>Array.from({length:n},(_,i)=>i);
const {hasSets,trained:isWorkout,isVisit}=GymJourney;
const tSuf=e=>e.unit==="минуты"?" мин":" с";
const imgSrc=(id,k)=>"img/"+id+"_"+(k||0)+".jpg";

const S={docs:new Map(),mode:"pending",date:today(),view:"log",yearPane:"prog",remind:{on:true,mode:"rare",hour:18,v:2},pm:null,gone:{},
  year:new Date().getFullYear(),touched:false,timer:null,
  libGroup:"Все",libQuery:"",editKey:null,repl:null,pwi:0,logW:null,curW:null,wuN:{},drN:{},noteOpen:{},lvl:{},
  sk:new Set(),skDate:null,sb:{},xd:{},ad:[],subGone:new Set(),subFor:null,addDay:false,shown:[]};
