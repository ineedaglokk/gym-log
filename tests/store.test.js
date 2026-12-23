/* js/store.js in a small fake browser: nothing typed may be lost, whatever the cloud does */
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),vm=require("vm");
const src=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
function phone(cloud,ls,ctl){
  const cb=(f,...a)=>setImmediate(()=>f(...a));
  const CloudStorage={
    getKeys:f=>ctl.down?cb(f,"ERR"):cb(f,null,Object.keys(cloud)),
    getItems:(ks,f)=>ctl.down?cb(f,"ERR"):cb(f,null,Object.fromEntries(ks.map(k=>[k,cloud[k]||""]))),
    setItem:(k,v,f)=>{if(ctl.down)return cb(f,"ERR");cloud[k]=v;cb(f,null,true);},
    removeItem:(k,f)=>{if(ctl.down)return cb(f,"ERR");delete cloud[k];cb(f,null,true);}
  };
  const node={textContent:"",className:""};
  const w={Telegram:{WebApp:{initDataUnsafe:{user:{id:7}},CloudStorage}},addEventListener(){}};
  const ctx=vm.createContext({window:w,document:{addEventListener(){},querySelector:()=>node},console,setTimeout:(f,t)=>{const x=setTimeout(f,t);x.unref();return x;},clearTimeout,
    localStorage:{getItem:k=>k in ls?ls[k]:null,setItem:(k,v)=>{ls[k]=v;}}});
  vm.runInContext(src("js/journey.js"),ctx);ctx.GymJourney=w.GymJourney;
  vm.runInContext('const LS="log",PKEY="program",GKEY="gone",RKEY="remind",KEY=d=>"w_"+d,S={mode:"cloud",docs:new Map()},$=()=>document.querySelector(),today=()=>"x";function refreshOthers(){}function queueReport(){}',ctx);
  vm.runInContext(src("js/store.js"),ctx);
  return {run:c=>vm.runInContext(c,ctx),settle:()=>new Promise(r=>setTimeout(r,60))};
}
const day=r=>({ex:{a:{w:[50],r:[r]}}});

test("a write reaches the cloud even after an empty push at start",async()=>{
  const cloud={},p=phone(cloud,{},{});
  p.run("pushPending()");await p.settle();
  p.run(`persist("2026-12-01",${JSON.stringify(day(5))})`);await p.settle();
  assert.deepEqual(JSON.parse(cloud["w_2026-12-01"]),day(5));
  p.run('persist("2026-12-01",null)');await p.settle();
  assert.equal(cloud["w_2026-12-01"],undefined);
  assert.equal(p.run("Object.keys(PEND).length"),0);
});
test("a failed write survives a restart and is merged, not overwritten",async()=>{
  const cloud={"w_2026-12-01":JSON.stringify({ex:{b:{r:[3]}}})},ls={},ctl={down:true};
  const p=phone(cloud,ls,ctl);
  p.run(`persist("2026-12-01",${JSON.stringify(day(7))})`);await p.settle();
  assert.deepEqual(JSON.parse(cloud["w_2026-12-01"]),{ex:{b:{r:[3]}}});
  ctl.down=false;
  const q=phone(cloud,ls,ctl);
  await q.run("readCloud().then(r=>{globalThis.m=mergePending(r);return pushPending();})");
  assert.deepEqual(JSON.parse(cloud["w_2026-12-01"]).ex,{b:{r:[3]},a:{w:[50],r:[7]}});
});
test("a half-read journal is refused",async()=>{
  const p=phone({"w_2026-12-01":""},{},{});
  await assert.rejects(p.run("readCloud()"));
});
