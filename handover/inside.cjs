const { chromium } = require("playwright");const fs=require("fs");
(async()=>{const out=process.argv[2];fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const p=await b.newPage({viewport:{width:1000,height:640}});const errs=[];p.on("pageerror",e=>errs.push(String(e.stack||e)));
 await p.goto(`http://localhost:3100/?tod=${process.env.TOD||14.5}&weather=clear`);await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});await p.waitForTimeout(1500);
 await p.addStyleTag({content:"body *{visibility:hidden!important} canvas,.npc-bubble{visibility:visible!important} svg,svg *{visibility:hidden!important}"});
 const all=await p.evaluate(()=>[...window.__stores.values()].map(s=>({id:s.id,name:s.brand.name,trade:s.brand.trade,size:s.size,door:s.door,x:s.x,z:s.z,rot:s.rot,layout:s.layout})));
 const seen={};let k=Number(process.env.SKIP||0),i=0;
 for(const s of all){const n=seen[s.trade]=(seen[s.trade]||0)+1;if(n!==k+1)continue;
  const dx=(s.door*s.size)/3.15,c=Math.cos(s.rot),sn=Math.sin(s.rot),lx=dx,lz=-1.6;const x=s.x+lx*c+lz*sn,z=s.z-lx*sn+lz*c;
  const yaw=s.rot+(s.door*0.55);
  await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[x,z,yaw]);await p.waitForTimeout(600);await p.evaluate(y=>window.__camYaw(y,0.12),yaw);await p.waitForTimeout(3000);
  await p.screenshot({path:`${out}/${String(i).padStart(2,"0")}.png`});console.log(i++,s.trade,s.name,s.size,s.id,"layout",s.layout,JSON.stringify(await p.evaluate(()=>window.__game.pos.toArray().map(v=>+v.toFixed(1)))));}
 console.log(errs.length?errs.slice(0,4).join("\n"):"no errors");await b.close()})()
