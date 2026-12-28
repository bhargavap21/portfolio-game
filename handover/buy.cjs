const { chromium } = require("playwright");const fs=require("fs");
(async()=>{const out=process.argv[2];fs.mkdirSync(out,{recursive:true});const mob=!!process.env.MOBILE;
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const p=await b.newPage({viewport:mob?{width:844,height:390}:{width:1200,height:760},hasTouch:mob});const errs=[];p.on("pageerror",e=>errs.push(String(e.stack||e)));p.on("console",m=>m.type()==="error"&&errs.push(m.text().slice(0,300)));
 await p.goto(`http://localhost:3100/?tod=${process.env.TOD||14.5}&weather=clear${mob?"&touch=1":""}`);await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});await p.waitForTimeout(1500);
 const s=await p.evaluate(()=>{const s=[...window.__stores.values()].filter(s=>s.brand.trade==="cafe"&&s.size===9)[1];return{x:s.x,z:s.z,rot:s.rot,door:s.door,size:s.size,name:s.brand.name}});
 const W=(lx,lz)=>[s.x+lx*Math.cos(s.rot)+lz*Math.sin(s.rot),s.z-lx*Math.sin(s.rot)+lz*Math.cos(s.rot)];
 const shot=async n=>p.screenshot({path:`${out}/${n}.png`});const pos=()=>p.evaluate(()=>window.__game.pos.toArray().map(v=>+v.toFixed(2)));
 const dx=s.door*s.size/3.15;let [x,z]=W(dx,2.5);
 await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[x,z,s.rot]);await p.waitForTimeout(600);await p.evaluate(y=>window.__camYaw(y,0.12),s.rot);await p.waitForTimeout(2500);
 console.log(s.name,"outside",await pos());await shot("0-outside");
 if(!mob){await p.keyboard.down("KeyW");await p.waitForTimeout(1900);await p.keyboard.up("KeyW");}else{const[a,c]=W(dx,-2);await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[a,c,s.rot])}
 await p.waitForTimeout(600);console.log("walked in",await pos(),"local z",await p.evaluate(s=>{const d=window.__game.pos;return ((d.x-s.x)*Math.sin(s.rot)+(d.z-s.z)*Math.cos(s.rot)).toFixed(2)},s));await shot("1-inside");
 const till=await p.evaluate(()=>window.__interactables.filter(i=>i.action==="shop").map(i=>[i.title,i.x,i.z]));console.log(JSON.stringify(till));
 const t=till.find(q=>q[0]===s.name&&Math.hypot(q[1]-s.x,q[2]-s.z)<10);
 await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[t[1],t[2],s.rot]);await p.waitForTimeout(1500);console.log("nearby",JSON.stringify(await p.evaluate(()=>window.__store.getState().nearby)));await shot("2-till");
 if(mob)await p.getByRole("button",{name:/buy/i}).tap();else await p.keyboard.press("KeyE");await p.waitForTimeout(900);await shot("3-menu");
 if(mob)await p.locator(".shop-item").first().tap();else await p.keyboard.press("Digit1");await p.waitForTimeout(900);console.log((await p.locator(".shop-foot").textContent()));await shot("4-bought");
 if(!mob){await p.keyboard.press("KeyE");await p.waitForTimeout(500);console.log("menu open after E:",await p.locator(".shop").count());
 const q=await p.evaluate(s=>window.__seats.seatsNear(s.x,s.z,10).map(q=>q.seat??q).filter(q=>q.id.startsWith("shop:")&&!window.__seats.occupied.has(q.id))[0],s);console.log("seat",JSON.stringify(q));
 if(q){await p.evaluate(([x,z,y])=>window.__store.getState().travel(x,z,1.2,y),[q.x+Math.sin(q.yaw)*.7,q.z+Math.cos(q.yaw)*.7,q.yaw+2.6]);await p.waitForTimeout(1200);await p.evaluate(y=>window.__camYaw(y,0.2),q.yaw+0.5);await p.keyboard.press("KeyE");await p.waitForTimeout(3500);console.log("sitting",JSON.stringify(await p.evaluate(()=>window.__seats.sitting)));await shot("5-sit")}
 }
 console.log(errs.length?[...new Set(errs)].join("\n"):"no errors");await b.close()})()
