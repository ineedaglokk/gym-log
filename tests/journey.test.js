const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const J=require("../js/journey.js");
const f=JSON.parse(fs.readFileSync(path.join(__dirname,"fixtures/old-journal.json"),"utf8"));
const done=(wk,id)=>({wk:wk,ex:{[id||"a"]:{w:[10],r:[5]}}});
const prog={workouts:[{id:"A",ex:[{id:"a"}]},{id:"B",ex:[{id:"b"}]},{id:"C",ex:[]}]};

test("old records, with and without wk, are all visits",()=>{
  assert.ok(Object.values(f.docs).every(J.isVisit));
});
test("a check-in without sets is a visit but not a training",()=>{
  assert.ok(J.isVisit({ci:1,ex:{}}));assert.ok(!J.trained({ci:1,ex:{}}));assert.ok(!J.isVisit({ex:{},bw:80}));
});
test("whose turn: never done first, then the longest ago; empty workouts never",()=>{
  assert.equal(J.nextWorkout(prog,new Map(),"2026-12-24").id,"A");
  assert.equal(J.nextWorkout(prog,new Map([["2026-12-01",done("A")]]),"2026-12-24").id,"B");
  assert.equal(J.nextWorkout(prog,new Map([["2026-12-01",done("A")],["2026-12-20",done("B","b")]]),"2026-12-24").id,"A");
  assert.equal(J.nextWorkout(prog,new Map([["2026-11-01",{ex:done("A").ex}]]),"2026-12-24").id,"B");   /* no wk */
  assert.equal(J.nextWorkout(prog,new Map([["2026-12-01",{wk:"A",ex:{},ci:1}]]),"2026-12-24").id,"B");
});
test("merge of two copies of a day loses no sets",()=>{
  const m=J.mergeDay({ex:{a:{r:[5]},b:{r:[6]}},bw:80,sk:["c"]},{ex:{a:{r:[9]},c:{r:[1]}},sk:["c"],future:1});
  assert.deepEqual(m,{ex:{a:{r:[9]},b:{r:[6]},c:{r:[1]}},bw:80,future:1});
});
