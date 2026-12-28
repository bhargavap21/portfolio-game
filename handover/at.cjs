// node at.cjs OUT id:lx,lz,dyaw,pitch ... in shop frame
const { chromium } = require("playwright");const fs=require("fs");
(async()=>{const [,,out,...v]=process.argv;fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const [w,h]=(process.env.SIZE||"1000x640").split("x").map(Number);const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:Number(process.env.DPR||1)});
 await p.goto(`http://localhost:3100/?tod=${process.env.TOD||14.5}&weather=clear`);await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});await p.waitForTimeout(1500);
 if(!process.env.HUD)await p.addStyleTag({content:"body *{visibility:hidden!important} canvas,.npc-bubble{visibility:visible!important} svg,svg *{visibility:hidden!important}"});
 let i=0;for(const q of v){const [id,r]=q.split(":");const [lx,lz,dy,pi]=r.split(",").map(Number);
  const s=await p.evaluate(id=>{const s=window.__stores.get(id);return{x:s.x,z:s.z,rot:s.rot}},id);const c=Math.cos(s.rot),n=Math.sin(s.rot);
  await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[s.x+lx*c+lz*n,s.z-lx*n+lz*c,s.rot+dy]);await p.waitForTimeout(600);await p.evaluate(([y,q])=>window.__camYaw(y,q),[s.rot+dy,pi]);await p.waitForTimeout(Number(process.env.WAIT||3000));
  await p.screenshot({path:`${out}/${String(i++).padStart(2,"0")}.png`});if(process.env.EVAL)console.log(JSON.stringify(await p.evaluate(process.env.EVAL)))}
 await b.close()})()
