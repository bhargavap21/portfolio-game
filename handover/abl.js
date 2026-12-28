(async()=>{const {gl,scene}=window.__three;const T=ms=>new Promise(r=>setTimeout(r,ms));gl.info.autoReset=false;await T(6000);
const fps=()=>new Promise(r=>{let n=0;gl.info.reset();const t=performance.now();const f=()=>{n++;performance.now()-t>1500?r([Math.round(n/(performance.now()-t)*1000),Math.round(gl.info.render.calls/n),Math.round(gl.info.render.triangles/n/1000)+"k"]):requestAnimationFrame(f)};f()});
const out={base:await fps()};
const G={shopbits:[],people:[],inst:[],transp:[]};scene.traverse(o=>{if(!o.isMesh)return;const m=o.material;if(o.isSkinnedMesh)G.people.push(o);else if(o.isInstancedMesh)G.inst.push(o);else if(m&&m.vertexColors)G.shopbits.push(o);if(m&&m.transparent)G.transp.push(o)});
for(const k in G){G[k]=G[k].filter(o=>o.visible);G[k].forEach(o=>o.layers.disable(0));const sh=G[k].map(o=>o.castShadow);G[k].forEach(o=>o.castShadow=false);await T(300);out["no "+k+G[k].length]=await fps();G[k].forEach((o,i)=>{o.layers.enable(0);o.castShadow=sh[i]});await T(200)}
out.base2=await fps();return out})()
