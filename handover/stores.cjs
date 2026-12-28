// node stores.cjs OUT ids|all-every-N ; screenshots in front of shops, hidden player. env TOD DIST SIZE FROM N PICK(js predicate on store)
const { chromium } = require("playwright");const fs=require("fs");
(async()=>{
 const out=process.argv[2];fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const [w,h]=(process.env.SIZE||"800x560").split("x").map(Number);
 const p=await b.newPage({viewport:{width:w,height:h}});
 const errs=[];p.on("pageerror",e=>errs.push(String(e.stack||e)));p.on("console",m=>{if(m.type()==="error"||/THREE|WebGL/.test(m.text()))errs.push(m.text().slice(0,900))});
 await p.goto(`http://localhost:3100/?tod=${process.env.TOD||14.5}&weather=clear`);
 await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});await p.waitForTimeout(1500);
 const a=await p.evaluate(()=>window.__storeAudit());fs.writeFileSync(out+"/audit.json",JSON.stringify(a,null,1));
 console.log("stores",a.stores,"brands",a.brands,"matches",a.matches.length,JSON.stringify(a.chains),a.matches.slice(0,12).join("\n"));
 if(!process.env.HUD)await p.addStyleTag({content:"body *{visibility:hidden!important} canvas,.npc-bubble{visibility:visible!important} svg,svg *{visibility:hidden!important}"});const all=await p.evaluate(()=>[...window.__stores.values()].map(s=>({id:s.id,name:s.brand.name,trade:s.brand.trade,front:s.front,size:s.size,x:s.x,z:s.z,rot:s.rot,layout:s.layout})));
 const near=(s)=>0;let L=all.filter(s=>eval(process.env.PICK||"true"));const every=Math.max(1,Math.floor(L.length/Number(process.env.N||12)));
 L=L.filter((_,i)=>i%every===(Number(process.env.FROM||0)%every)).slice(0,Number(process.env.N||12));
 if(process.env.ONE){const seen={};L=all.filter(s=>!seen[s[process.env.ONE]]&&(seen[s[process.env.ONE]]=1))}const D=Number(process.env.DIST||4.2);let i=0;
 for(const s of L){
  await p.evaluate(([s,D])=>{const g=window.__store.getState();g.travel(s.x+Math.sin(s.rot)*D,s.z+Math.cos(s.rot)*D,1.2,s.rot)},[s,D]);
  await p.waitForTimeout(300);await p.evaluate(r=>{window.__camYaw(r,Number(0.02));if(window.__playerBody)window.__playerBody.visible=false},s.rot);
  await p.waitForTimeout(Number(process.env.WAIT||2500));
  await p.screenshot({path:`${out}/${String(i).padStart(2,"0")}.png`});console.log(i++,s.trade,s.name,s.front,s.size,s.id,"layout",s.layout);
 }
 console.log(errs.length?[...new Set(errs)].slice(0,8).join("\n---\n"):"no errors");await b.close();
})();
