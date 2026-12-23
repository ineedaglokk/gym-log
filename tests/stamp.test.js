const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs");
const {stamp,page}=require("../tools/stamp.js");
test("index.html has fresh ?v= (run: node tools/stamp.js)",()=>{const h=fs.readFileSync(page,"utf8");assert.equal(h,stamp(h));});
