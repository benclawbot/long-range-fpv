import fs from 'node:fs';import assert from 'node:assert/strict';import {performance} from 'node:perf_hooks';
import {loadWorld,ground,Drone} from '../dist/world.js';import {forestAssets,selectForest,ForestTransitions,forestLimits,forestHardLimits} from '../dist/forest.js';import {fields,prepareRelief} from '../dist/geology.js';import {settings} from '../dist/settings.js';
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)};
function sample(row,time){const [start,inv,rootFrom,scaleFrom]=row.timing,t=smooth((time-start)*inv),[a,b,c,d]=row.mask;return {lo:a+(c-a)*t,hi:b+(d-b)*t,root:rootFrom+(row.root-rootFrom)*t,scale:scaleFrom+(row.scale-scaleFrom)*t};}
const limits=forestLimits(false,'Adaptive');
const make=(id,lod,fade=1,root=100,scale=1)=>({key:id,kind:0,species:id%3,lod,x:100+id,z:200,h:14,root,seed:id/65536,scale,fade,d:50+id});
let tm=new ForestTransitions(),r=tm.retarget([make(1,0)],0,limits,true);assert.equal(r.length,1);
r=tm.retarget([make(1,1,1,102)],1,limits);assert.equal(r.length,2);assert.equal(sample(r[0],1).hi,1);assert.equal(sample(r[1],1).hi-sample(r[1],1).lo,0);
// Complementary coverage at every instant and an interrupted transition
// preserve the exact previous weights, rather than resetting or swapping.
for(let t=1;t<=1.52;t+=.017){const q=r.map(x=>sample(x,t));assert(Math.abs(q[0].hi-q[1].lo)<1e-6);assert(Math.abs(q[1].hi-1)<1e-6);assert(q[0].lo===0);assert(Math.abs(q[0].root-q[1].root)<1e-6);}
const prior=r.map(x=>sample(x,1.22));r=tm.retarget([make(1,2,1,103)],1.22,limits);assert.equal(r.length,3);for(let k=0;k<2;k++){const q=sample(r[k],1.22);assert(Math.abs(q.lo-prior[k].lo)<1e-6);assert(Math.abs(q.hi-prior[k].hi)<1e-6);assert(Math.abs(q.root-prior[k].root)<1e-6)}
for(let t=1.22;t<1.74;t+=.011){const q=r.map(x=>sample(x,t));assert(Math.abs(q[0].hi-q[1].lo)<1e-6);assert(Math.abs(q[1].hi-q[2].lo)<1e-6);assert(Math.abs(q[2].hi-1)<1e-6)}
r=tm.retarget([make(1,2,1,103)],1.8,limits);assert.equal(r.length,1);assert.equal(r[0].lod,2);
r=tm.retarget([],2,limits);assert.equal(r.length,1);assert(Math.abs(sample(r[0],2).hi-1)<1e-6);assert.equal(tm.retarget([],2.6,limits).length,0);
// Cap pressure must defer new entries rather than abruptly deleting old visible
// geometry. Parent quality budget may change; the absolute cap always holds.
tm=new ForestTransitions();let rows=Array.from({length:14},(_,i)=>make(i,0));r=tm.retarget(rows,0,limits,true);
const replacement=Array.from({length:14},(_,i)=>make(i+20,0));r=tm.retarget(replacement,.1,limits);assert.equal(r.length,20);assert.equal(tm.deferred,8);for(const old of r.filter(x=>x.key<14))assert.equal(sample(old,.1).hi,1);r=tm.retarget(replacement,.7,limits);assert.equal(r.length,14);assert.equal(tm.deferred,0);
// Actual world, actual ecological records, actual near/mid/far thresholds.
global.fetch=async f=>new Response(fs.readFileSync('dist/'+f));global.Image=class{decode(){fs.accessSync('dist/'+this.src);return Promise.resolve()}};
await loadWorld(()=>{});assert(forestAssets.ready);const opt=settings({}),aspect=16/9,site={x:27950,z:8800,agl:24,yaw:6,pitch:-12,bank:0,speed:16};
let previousTarget=new Map(),lodChanges=0,discontinuities=0,samples=0,peak=[0,0,0,0],peakTransition=0,deferred=0,ticks=[];tm=new ForestTransitions();r=[];
const key=x=>`${x.key}/${x.lod}`;
for(let i=0;i<100;i++){
 const time=i*.1,angle=site.yaw+Math.sin(i*.09)*6,craft=new Drone({...site,x:site.x+0.7*i,z:site.z-2.1*i,yaw:angle},'Acro'),v=craft.view(opt,aspect);prepareRelief(v.pos[0],v.pos[2],ground);
 // Actual frequent camera motion, including a mid-flight quality change.
 const q=i>65&&i<80?'Performance':'Adaptive',compact=q==='Performance',useLimits=forestLimits(compact,q),hint=tm.hints(),start=performance.now();rows=selectForest(v,compact?44:66,compact,q,ground,fields,forestAssets.buckets,forestAssets.coarseBuckets,hint);const previous=new Map(r.map(x=>[key(x),sample(x,time)]));
 for(const row of rows){if(previousTarget.has(row.key)&&previousTarget.get(row.key)!==row.lod)lodChanges++;}previousTarget=new Map(rows.map(x=>[x.key,x.lod]));
 r=tm.retarget(rows,time,useLimits,i===0);ticks.push(performance.now()-start);deferred+=tm.deferred;
 let count=[0,0,0,0],trans=0;const next=new Map();for(const row of r){count[row.lod]++;const v=sample(row,time);next.set(key(row),v);assert(v.lo>=-1e-6&&v.hi>=v.lo-1e-6&&v.hi<=1.00001);if(Math.abs(row.mask[0]-row.mask[2])+Math.abs(row.mask[1]-row.mask[3])>1e-5)trans++;}
 if(i>0){for(const [id,b] of previous){const a=next.get(id);if(a){samples++;if((a.hi-a.lo>1e-4||b.hi-b.lo>1e-4)&&(Math.abs(a.lo-b.lo)>1e-4||Math.abs(a.hi-b.hi)>1e-4||Math.abs(a.root-b.root)>1e-4))discontinuities++;}else if(b.hi-b.lo>1e-4)discontinuities++;}for(const [id,a] of next)if(!previous.has(id)&&a.hi-a.lo>1e-4)discontinuities++;}
 count.forEach((n,k)=>{assert(n<=forestHardLimits[k],`cap ${k}: ${n}`);peak[k]=Math.max(peak[k],n)});peakTransition=Math.max(peakTransition,trans);
}
assert(lodChanges>10);assert(peakTransition>0);assert.equal(discontinuities,0);ticks.sort((a,b)=>a-b);
console.log(JSON.stringify({passed:true,treeRecords:forestAssets.meta.trees,movingFrames:100,lodChanges,trackedIntervals:samples,discontinuities,peakLods:peak,peakTransition,capacityDeferred:deferred,updateMedianMs:ticks[50],updateP95Ms:ticks[95],transitionSeconds:.52},null,2));
