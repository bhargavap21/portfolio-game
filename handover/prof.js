(async()=>{const {gl,scene}=window.__three;const T=ms=>new Promise(r=>setTimeout(r,ms));
gl.info.autoReset=false;
const fps=()=>new Promise(r=>{let n=0;gl.info.reset();const t=performance.now();const f=()=>{n++;performance.now()-t>1200?r([Math.round(n/(performance.now()-t)*1000),Math.round(gl.info.render.calls/n),Math.round(gl.info.render.triangles/n/1000)+"k"]):requestAnimationFrame(f)};f()});
const out={base:await fps()};
const groups={parts:[],windows:[],shells:[],instOther:[]};
scene.traverse(o=>{if(o.isInstancedMesh){if(o.geometry.getAttribute("aRect"))groups.windows.push(o);else if(o.instanceColor&&o.parent&&o.parent.children.every(c=>c.isInstancedMesh)&&o.frustumCulled===false)groups.parts.push(o);else groups.instOther.push(o)}});
const ab=async(n,l)=>{const v=l.map(o=>[o,o.castShadow]);v.forEach(([o])=>o.layers.disable(0));await T(200);out["no "+n]=await fps();v.forEach(([o])=>o.layers.enable(0));v.forEach(([o])=>o.castShadow=false);await T(200);out["noshadow "+n]=await fps();v.forEach(([o,s])=>o.castShadow=s)};
for(const k of ["parts","windows","instOther"])await ab(k+groups[k].length,groups[k]);
gl.shadowMap.autoUpdate=false;await T(200);out.shadowfrozen=await fps();gl.shadowMap.autoUpdate=true;
return out})()
