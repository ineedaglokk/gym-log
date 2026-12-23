/* Sets ?v= of every local script and stylesheet in index.html to the first 8 characters of its sha1, so Telegram
   never runs a cached old file. Run after any edit: node tools/stamp.js (tests/stamp.test.js checks it). */
const fs=require("fs"),path=require("path"),crypto=require("crypto");
const root=path.join(__dirname,".."),page=path.join(root,"index.html");
const stamp=html=>html.replace(/((?:src|href)=")([\w./-]+\.(?:js|css))\?v=[\w]*/g,(m,a,f)=>a+f+"?v="+crypto.createHash("sha1").update(fs.readFileSync(path.join(root,f))).digest("hex").slice(0,8));
if(require.main===module){fs.writeFileSync(page,stamp(fs.readFileSync(page,"utf8")));console.log("stamped");}
module.exports={stamp,page};
