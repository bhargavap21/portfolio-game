const { chromium } = require("playwright");(async()=>{const mob=!!process.env.MOBILE;
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const p=await b.newPage({viewport:mob?{width:844,height:390}:{width:1200,height:760}});p.on("console",m=>/TEMP/.test(m.text())&&console.log(m.text()));
 await p.goto(`http://localhost:3100/?tod=14.5&weather=clear${mob?"&touch=1":""}`);await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});await p.waitForTimeout(500);
 for(const [x,z] of [[26,120],[-24,124],[120,100]]){await p.evaluate(([x,z])=>window.__store.getState().travel(x,z,1.2,0),[x,z]);
 console.log(x,z,JSON.stringify(await p.evaluate(()=>new Promise(r=>{const a=[];let l=performance.now();const e=l+7000;const f=()=>{const n=performance.now();a.push(Math.round(n-l));l=n;n<e?requestAnimationFrame(f):r({frames:a.length,over50:a.filter(v=>v>50)})};requestAnimationFrame(f)}))))}
 await b.close()})()
