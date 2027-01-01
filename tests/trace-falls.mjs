// Record the production WebGL renderer and its real scene/assets, then run its
// exact draw stream natively with replay-render.py. No mock scene or raytracer.
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {execFileSync} from 'node:child_process';
const root=path.resolve(process.argv[2]||'dist'),out=process.argv[3]||'/tmp/fpv-native';const width=+(process.env.WIDTH||1280),height=+(process.env.HEIGHT||720),low=process.env.LOW==='1';const keys='ACTIVE_UNIFORMS 8B86 ARRAY_BUFFER 8892 CLAMP_TO_EDGE 812F COLOR_ATTACHMENT0 8CE0 COLOR_BUFFER_BIT 4000 COMPILE_STATUS 8B81 DEPTH_ATTACHMENT 8D00 DEPTH_BUFFER_BIT 0100 DEPTH_COMPONENT24 81A6 DEPTH_TEST 0B71 DYNAMIC_DRAW 88E8 ELEMENT_ARRAY_BUFFER 8893 FLOAT 1406 FRAGMENT_SHADER 8B30 FRAMEBUFFER 8D40 FRAMEBUFFER_COMPLETE 8CD5 LINEAR 2601 LINEAR_MIPMAP_LINEAR 2703 LINK_STATUS 8B82 MAX_TEXTURE_SIZE 0D33 RENDERBUFFER 8D41 REPEAT 2901 MIRRORED_REPEAT 8370 RGBA 1908 RGBA8 8058 RG 8227 RG8 822B RED 1903 R8 8229 TEXTURE0 84C0 TEXTURE_2D 0DE1 TEXTURE_2D_ARRAY 8C1A TEXTURE_WRAP_S 2802 TEXTURE_WRAP_T 2803 TEXTURE_MIN_FILTER 2801 TEXTURE_MAG_FILTER 2800 TEXTURE_COMPARE_MODE 884C COMPARE_REF_TO_TEXTURE 884E TEXTURE_COMPARE_FUNC 884D LEQUAL 0203 LESS 0201 STATIC_DRAW 88E4 TRIANGLES 0004 POINTS 0000 UNSIGNED_BYTE 1401 UNSIGNED_SHORT 1403 UNSIGNED_INT 1405 VERTEX_SHADER 8B31 CULL_FACE 0B44 NONE 0000 BLEND 0BE2 SRC_ALPHA 0302 ONE_MINUS_SRC_ALPHA 0303'.split(' ');const consts={canvas:{width,height}};for(let i=0;i<keys.length;i+=2)consts[keys[i]]=parseInt(keys[i+1],16);
const commands=[],fd=fs.openSync(out+'.bin','w');let written=0,id=0;const raw=x=>{let b=ArrayBuffer.isView(x)?Buffer.from(x.buffer,x.byteOffset,x.byteLength):Buffer.from(x);const o=written;written+=b.length;fs.writeSync(fd,b);return {b:o,n:b.length}};const rec=(name,a)=>commands.push([name,...a]);const wrappers={};
const gl=new Proxy(consts,{get(t,k){if(k in t)return t[k];if(k in wrappers)return wrappers[k];if(/^[A-Z0-9_]+$/.test(k))throw Error('Unknown GL enum '+k);return wrappers[k]=(...a)=>{
 if(k==='getExtension')return null;if(k==='getShaderParameter')return true;if(k==='getProgramParameter')return a[1]===consts.ACTIVE_UNIFORMS?a[0].names.length:true;if(k==='getActiveUniform')return {name:a[0].names[a[1]]};if(k==='getUniformLocation')return {loc:a[0].i,s:a[1]};if(k==='checkFramebufferStatus')return consts.FRAMEBUFFER_COMPLETE;
 if(k.startsWith('create')){const h={i:++id};rec(k,[h.i,...a]);return h;}if(k==='shaderSource')a[0].src=a[1];if(k==='attachShader')(a[0].sh??=[]).push(a[1]);if(k==='linkProgram'){const u=new Set();for(const sh of a[0].sh)for(const m of sh.src.matchAll(/\buniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+([\w\s,]+);/g))for(let n of m[1].split(','))u.add(n.trim());a[0].names=[...u]}
 if(k==='bufferData'&&typeof a[1]!=='number')a[1]=raw(a[1]);if(k==='bufferSubData')a[2]=raw(a[2]);
 if(k==='texSubImage3D'&&a[10]?.file){const file=path.join(root,'media',a[10].file);const data=execFileSync(process.env.FPV_PYTHON||'python3',['-c','from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").tobytes())',file],{maxBuffer:8*1024*1024});a[10]=raw(data);}
 if(['texSubImage2D','texImage2D','texSubImage3D'].includes(k)&&ArrayBuffer.isView(a.at(-1)))a[a.length-1]=raw(a.at(-1));if(k==='texImage2D'&&a.length===6)a[5]={image:a[5].file};
 if(k==='uniformMatrix3fv')a[2]=Array.from(a[2]);if(k==='uniform3fv')a[1]=Array.from(a[1]);rec(k,a.map(x=>x?.i?{i:x.i}:x??null));
 }}});
global.fetch=async file=>new Response(fs.readFileSync(path.join(root,file)));global.Image=class{set src(v){this.file=path.basename(v)}decode(){fs.accessSync(path.join(root,'media',this.file));return Promise.resolve()}};
const world=await import(pathToFileURL(path.join(root,'world.js'))),{webRenderer}=await import(pathToFileURL(path.join(root,'render.js'))),{settings}=await import(pathToFileURL(path.join(root,'settings.js')));await world.loadWorld(()=>{});const render=webRenderer(gl,low);
const opt=settings({hour:8.25,blur:0,tilt:0,quality:process.env.QUALITY||(low?'Performance':'Adaptive')}),scale=+(process.env.SCALE||1),specs=[['summit',world.sites[0]],['ridge',world.sites[2]],['cliff',world.sites[3]],['bay',world.sites[4]],['forest-low',{x:27950,z:8800,agl:24,yaw:6,pitch:-12,bank:0,speed:12}],['ground-skim',{x:26685,z:9090,agl:5,yaw:24,pitch:-17,bank:0,speed:12}]];
// Additional matched shoreline poses exercise the actual low-altitude user view.
for(const [name,z,offset,agl,yaw,pitch] of [['shore-low',7550,9,2.1,180,-2],['shore-aerial',7660,30,44,158,-24],['swell-face',7900,28,5.9,205,-5]]){
 let lo=24000,hi=32764;for(let j=0;j<25;j++){const x=(lo+hi)*.5;if(world.ground(x,z)<0)hi=x;else lo=x;}
 specs.push([name,{x:hi+offset,z,agl,yaw,pitch,bank:0,speed:0}]);
}
// Matched near and distant waterfall views from the actual authored falls.
const {falls}=await import(pathToFileURL(path.join(root,'shaders.js')));
for(let i=0;i<falls.length;i++){
 const [x,z,dx,dz,run,w]=falls[i];
 const center=[x+dx*run*.38,z+dz*run*.38];
 const yaw=Math.atan2(dx,-dz)*180/Math.PI;
 specs.push(['fall'+i+'-flow',{x:center[0]-dx*4+dz*2,z:center[1]-dz*4-dx*2,agl:3.0,yaw,pitch:-28,bank:0,speed:0}]);
 const pool=[x+dx*(run+15)+dz*w*.44,z+dz*(run+15)-dx*w*.44];
 specs.push(['fall'+i+'-pool',{x:pool[0],z:pool[1],agl:5.0,yaw:yaw+180,pitch:12,bank:0,speed:0}]);
 specs.push(['fall'+i+'-aerial',{x:x+dx*run*.44+dz*85,z:z+dz*run*.44-dx*85,agl:85,yaw:Math.atan2(-dz,-dx)*180/Math.PI,pitch:-25,bank:0,speed:0}]);
 // Search visible oblique cameras using the real heightfield to avoid
 // the side of a neighbouring mountain occluding the whole waterfall.
 const cx=x+dx*run*.5,cz=z+dz*run*.5,cy=world.ground(cx,cz),points=[];
 for(let k=0;k<=32;k++){
   const s=run*k/32,drift=Math.sin(s*.127+i)*1.3+Math.sin(s*.067-.9)*1.5;
   const px=x+dx*s-dz*drift,pz=z+dz*s+dx*drift;
   points.push([px,world.ground(px,pz)+1.6,pz]);
 }
 let best=null;
 for(const theta of [-75,-55,-35,-15,0,15,35,55,75].map(v=>v*Math.PI/180))
 for(const radius of [1.25,1.6,2.1,2.8].map(v=>v*run+45))
 for(const rise of [.25,.5,.85,1.25,1.8].map(v=>v*run+55)){
   const ex=cx+radius*(dx*Math.cos(theta)+dz*Math.sin(theta)),ez=cz+radius*(dz*Math.cos(theta)-dx*Math.sin(theta));
   const ey=Math.max(cy+rise,world.ground(ex,ez)+30);
   let count=0;
   for(const q of points){
     let visible=true;
     for(let t=.025;t<.98;t+=.025){
       const xx=q[0]+(ex-q[0])*t,zz=q[2]+(ez-q[2])*t,yy=q[1]+(ey-q[1])*t;
       if(yy<world.ground(xx,zz)+1.0){visible=false;break;}
     }
     if(visible)count++;
   }
   // Prefer a full view with a useful projected waterfall length.
   const dist=Math.hypot(radius,ey-cy);
   const span=Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1],points[0][2]-points.at(-1)[2]);
   const dxv=(cx-ex)/dist,dyv=(cy-ey)/dist,dzv=(cz-ez)/dist;
   const parallel=(points[0][0]-points.at(-1)[0])*dxv+(points[0][1]-points.at(-1)[1])*dyv+(points[0][2]-points.at(-1)[2])*dzv;
   const apparent=Math.sqrt(Math.max(0,span*span-parallel*parallel))/dist;
   const score=count*100+Math.min(.85,apparent)*24;
   if(!best||score>best.score)best={score,count,ex,ey,ez};
 }
 const {ex,ey,ez}=best,agl=ey-world.ground(ex,ez);
 console.log('full fall',i,'estimated unobscured stations',best.count,'of',points.length);
 specs.push(['fall'+i+'-full',{x:ex,z:ez,agl,yaw:Math.atan2(cx-ex,-(cz-ez))*180/Math.PI,pitch:Math.atan2(cy-ey,Math.hypot(cx-ex,cz-ez))*180/Math.PI,bank:0,speed:0}]);
}
specs.push(['crest-close',{x:27948,z:7588,agl:3.4,yaw:90,pitch:8,bank:0,speed:0}]);
const filter=process.env.SCENES?.split(',');const poses=process.env.POSES?JSON.parse(fs.readFileSync(process.env.POSES)).stats:[];let stats=[];for(const [name,site] of specs){if(filter&&!filter.includes(name))continue;let d=new world.Drone(site,'Acro'),v=d.view(opt,width/height);const match=poses.find(p=>p.name===name);if(match){v.pos=match.pos;v.agl=v.pos[1]-world.ground(v.pos[0],v.pos[2]);if(v.agl<1)throw new Error('Fixed comparison camera covered by updated terrain: '+name);}render(v,+(process.env.TIME||4.3),opt,scale);rec('qaDamageShot',[name]);if(process.env.TEMPORAL==='1'){for(const t of [4.8,5.8,60.,180.,7200.]){render(v,t,opt,scale);rec('qaDamageShot',[name+'-t'+t]);}}let at=commands.length;const repeats=Math.max(1,+(process.env.SAMPLES||1)),moving=process.env.MOTION==='1',origin=[...v.pos],agl=v.agl;for(let j=0;j<repeats;j++){if(moving){v.pos=[origin[0]+j*.7,0,origin[2]-j*2.1];v.pos[1]=world.ground(v.pos[0],v.pos[2])+agl;}rec('qaDamageStart',[stats.length*100+j,false,name,0]);render(v,+(process.env.TIME||4.3)+.016+j*(moving?.1:.016),opt,scale);rec('qaDamageEnd',[stats.length*100+j,false,name,0]);if(moving&&j%4===0)rec('qaDamageShot',[name+'-motion-'+j]);}const c=commands.slice(at),tri=c.filter(x=>x[0].startsWith('draw')).reduce((p,x)=>p+((x[1]===4?Math.floor(x[0].startsWith('drawElements')?x[2]/3:x[3]/3):0)*(x[0].endsWith('Instanced')?x.at(-1):1)),0);stats.push({name,pos:v.pos,agl:v.agl,draws:c.filter(x=>x[0].startsWith('draw')).length/repeats,triangles:tri/repeats});console.log(name,stats.at(-1))}
fs.closeSync(fd);fs.writeFileSync(out+'.json',JSON.stringify({commands,width,height,media:path.join(root,'media'),stats}));console.log(commands.length,'commands',Math.round(written/1048576),'MiB');
