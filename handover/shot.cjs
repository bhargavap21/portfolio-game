// node shot.cjs URLBASE OUTDIR name:x,z,yaw,pitch[,y] ... ; opts via env Q, TOD, SIZE, EVAL
const { chromium } = require("playwright");
(async()=>{
 const [,, base, out, ...views]=process.argv; require("fs").mkdirSync(out,{recursive:true});
 const mobile=!!process.env.MOBILE;
 const b=await chromium.launch(process.env.CHROME==="1"?{channel:"chrome",headless:true,args:["--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist"]}:{headless:true,args:["--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
 const [w,h]=(process.env.SIZE||"1600x1000").split("x").map(Number);
 const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:Number(process.env.DPR||1)});
 const errs=[];p.on("pageerror",e=>errs.push(String(e.stack||e)));p.on("console",m=>{if(m.type()==="error")errs.push(m.text().slice(0,1500))});
 let bytes=0;p.on("response",async r=>{try{bytes+=Number((await r.allHeaders())["content-length"]||0)}catch{}});
 const q=new URLSearchParams({tod:process.env.TOD||"14.5",weather:process.env.WEATHER||"clear"});if(process.env.Q)q.set("q",process.env.Q);if(mobile)q.set("touch","1");if(process.env.SKY)q.set("sky",process.env.SKY);
 await p.goto(`${base}/?${q}`);
 await p.getByText("Explore the city").click({timeout:60000});
 await p.waitForFunction(()=>!document.querySelector(".loading"),null,{timeout:240000});
 await p.waitForTimeout(1500);
 console.log("GPU",await p.evaluate(()=>{const g=document.createElement("canvas").getContext("webgl2");const d=g.getExtension("WEBGL_debug_renderer_info");return g.getParameter(d.UNMASKED_RENDERER_WEBGL)}),"MB",(bytes/1e6).toFixed(1));
 for(const v of views){
  const [name,rest]=v.split(":");const [x,z,yaw,pitch,y]=rest.split(",").map(Number);
  await p.evaluate(([x,z,yaw,y])=>{const s=window.__store.getState();s.setOverlay(null);s.travel(x,z,y||1.2,yaw)},[x,z,yaw,y]);
  await p.waitForTimeout(400);await p.evaluate(([y,p])=>window.__camYaw(y,p),[yaw,pitch||0.1]);
  await p.waitForTimeout(Number(process.env.WAIT||2500));
  if(process.env.EVAL)console.log(name,JSON.stringify(await p.evaluate(process.env.EVAL)));
  const fps=await p.evaluate(()=>new Promise(r=>{let n=0;const t=performance.now();const f=()=>{n++;performance.now()-t>1500?r((n/(performance.now()-t)*1000).toFixed(0)):requestAnimationFrame(f)};f()}));
  const inf=await p.evaluate(()=>window.__info?window.__info():null);
  console.log(name,"fps",fps,JSON.stringify(await p.evaluate(()=>window.__game.pos.toArray().map(v=>+v.toFixed(2)))),inf?JSON.stringify(inf):"");
  await p.screenshot({path:`${out}/${name}.png`});
 }
 console.log(errs.length?[...new Set(errs)].slice(0,8).join("\n---\n"):"no errors");
 await b.close();
})();
