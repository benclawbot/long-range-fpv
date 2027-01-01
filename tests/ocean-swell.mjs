import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {loadWorld,ground} from '../dist/world.js';
import {breakerState,waveHeight,shore} from '../dist/ocean.js';
import {seaVS,seaFS,landFS,sprayVS} from '../dist/shaders.js';
global.Image=class{decode(){readFileSync('dist/'+this.src)}};
global.fetch=async path=>new Response(readFileSync('dist/'+path));
await loadWorld(()=>{});
const old=process.argv[2]?await import(pathToFileURL(resolve(process.argv[2]))):null;
const p=(a,q)=>a.toSorted((x,y)=>x-y)[Math.floor(q*(a.length-1))];
let near=[],deep=[],nearOld=[],deepOld=[],runups=[],oldRunups=[],slope=0,checks=0;
for(let z=7200;z<=8050;z+=17){
 let lo=26000,hi=31000;
 for(let j=0;j<25;j++){const x=(lo+hi)/2;if(ground(x,z)>0)lo=x;else hi=x}
 for(let t=0;t<25;t+=.31){
  const states=[];
  for(let i=-60;i<=280;i+=4){
    const x=hi+i,depth=-ground(x,z),h=waveHeight(x,z,t,depth);
    assert(Number.isFinite(h));assert(h===waveHeight(x,z,t,depth));
    if(depth>0)assert(h+depth>=.27999*depth);
    if(depth<=shore.wetEdge)assert.equal(h,0);
    if(depth>5&&depth<32){near.push(h);if(old)nearOld.push(old.waveHeight(x,z,t,depth))}
    if(depth>45){deep.push(h);if(old)deepOld.push(old.waveHeight(x,z,t,depth))}
    checks++;
  }
  // Depth bands measure actual swash advancing and retreating on land
  // independent of sand mesh spacing.
  let reach=0,oldReach=0;
  for(let y=.02;y<1.20;y+=.02){const h=waveHeight(hi,z,t,-y);if(h>y+.003)reach=y;if(old&&old.waveHeight(hi,z,t,-y)>y+.003)oldReach=y;}
  runups.push(reach);oldRunups.push(oldReach);
  const x=hi+28,d=-ground(x,z),h=waveHeight(x,z,t,d);
  slope=Math.max(slope,Math.abs(h-waveHeight(x,z,t+.016,d)));
 }
}
assert(checks>100000&&near.length>1000);
assert(p(runups,.9)>.27&&p(runups,.9)-p(runups,.1)>.25);
assert(slope<.35,'water teleports between ordinary frames');
for(const src of [seaVS,seaFS,landFS,sprayVS])assert(src.includes('float breakerPhase(vec2 p)'));
assert(seaVS.includes('2.04*shoal')&&seaFS.includes('float swash=wash')&&landFS.includes('float strandMask='));
const summary={checks,nearShoreP95Meters:p(near,.95),nearShoreMaxMeters:near.reduce((a,b)=>Math.max(a,b),-Infinity),deepP95Meters:deep.length?p(deep,.95):null,runupP10Meters:p(runups,.1),runupP90Meters:p(runups,.9),runupMaxMeters:Math.max(...runups),maxFrameHeightChangeMeters:slope};
if(old){summary.previousNearP95Meters=p(nearOld,.95);summary.previousNearMaxMeters=nearOld.reduce((a,b)=>Math.max(a,b),-Infinity);summary.previousRunupP90Meters=p(oldRunups,.9);assert(summary.nearShoreP95Meters>summary.previousNearP95Meters*1.15);}
console.log(JSON.stringify(summary,null,2));
