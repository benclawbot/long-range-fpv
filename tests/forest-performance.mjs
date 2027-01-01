// Compare the real production CPU driver against an optional pre-crossfade
// forest.js module (copied as .mjs). A GL recording adapter counts uploads;
// this deliberately measures selection and buffer preparation, not GPU FPS.
import fs from 'node:fs';import {pathToFileURL} from 'node:url';import path from 'node:path';import {performance} from 'node:perf_hooks';
import * as next from '../dist/forest.js';import {loadWorld,ground,Drone} from '../dist/world.js';import {fields,prepareRelief} from '../dist/geology.js';import {settings} from '../dist/settings.js';
global.fetch=async f=>new Response(fs.readFileSync('dist/'+f));global.Image=class{decode(){fs.accessSync('dist/'+this.src);return Promise.resolve()}};await loadWorld(()=>{});
const before=process.argv[2]?await import(pathToFileURL(path.resolve(process.argv[2]))):null;if(before)Object.assign(before.forestAssets,next.forestAssets);
const bench=mod=>{
 let upload=0,calls=0;const gl=new Proxy({TEXTURE_2D:1,ARRAY_BUFFER:2,R8:3,RED:4,UNSIGNED_BYTE:5,RGBA8:6,RGBA:7,FLOAT:8,DYNAMIC_DRAW:9,STATIC_DRAW:10,bufferSubData(_target,_offset,buf){upload+=buf.byteLength;calls++;}},{get(target,k){return k in target?target[k]:()=>({});}});
 const renderer=mod.makeForestRenderer(gl,()=>({loc:{},id:0}),{},()=>{},null,fields,ground,false);
 return {renderer,tick(v,opt,t,compact){upload=calls=0;const a=performance.now();renderer.update(v,opt,1,compact,t);return {ms:performance.now()-a,upload,calls,triangles:renderer.stats.triangles,trees:renderer.stats.trees}}};};
function summary(rows){const quant=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(p*a.length))]};const dirty=rows.filter(r=>r.calls);return {frames:rows.length,uploads:dirty.length,medianAllMs:quant(rows.map(r=>r.ms),.5),p95AllMs:quant(rows.map(r=>r.ms),.95),medianUpdateMs:quant(dirty.map(r=>r.ms),.5),p95UpdateMs:quant(dirty.map(r=>r.ms),.95),uploadBytes:rows.reduce((v,r)=>v+r.upload,0),uploadCalls:rows.reduce((v,r)=>v+r.calls,0),peakTrees:Math.max(...rows.map(r=>r.trees)),peakForestTriangles:Math.max(...rows.map(r=>r.triangles))};}
const out={};for(const quality of ['Adaptive','Performance']){
 const opts=settings({quality}),compact=quality==='Performance',candidate=bench(next),old=before&&bench(before);const paths=[];
 for(let i=0;i<190;i++){const t=i*.05,craft=new Drone({x:27950+i*.4,z:8800-i*1.15,agl:24,yaw:6+Math.sin(i*.03)*3,pitch:-12,bank:0,speed:16},'Acro');paths.push({v:craft.view(opts,16/9),t});}
 // Warm constructor, asset indexing, shader-independent JS loops.
 for(const {v,t} of paths.slice(0,20)){prepareRelief(v.pos[0],v.pos[2],ground);old?.tick(v,opts,t,compact);candidate.tick(v,opts,t,compact);}
 const b=[],a=[];let i=0;for(const {v,t} of paths.slice(20)){prepareRelief(v.pos[0],v.pos[2],ground);if(old&&i++%2===0){b.push(old.tick(v,opts,t,compact));a.push(candidate.tick(v,opts,t,compact));}else{a.push(candidate.tick(v,opts,t,compact));if(old)b.push(old.tick(v,opts,t,compact));}}
 out[quality]={before:before?summary(b):null,after:summary(a)};
}console.log(JSON.stringify(out,null,2));
