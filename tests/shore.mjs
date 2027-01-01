import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadWorld,ground} from '../dist/world.js';
import {shoreHeight,waveHeight,shore} from '../dist/ocean.js';
import {seaVS,sprayVS} from '../dist/shaders.js';

global.Image=class{decode(){readFileSync('dist/'+this.src)}};
global.fetch=async path=>new Response(readFileSync('dist/'+path));
await loadWorld(()=>{});

// Transition into a trough without clipping the wave to a flat plane.
for(const depth of [.001,.1,.6,1,2,3,5,8,10,32,100]){
  const knee=-shore.knee*depth;
  const f=h=>shoreHeight(h,depth,0);
  const step=depth*1e-6;
  const left=(f(knee)-f(knee-step))/step;
  const right=(f(knee+step)-f(knee))/step;
  assert.ok(Math.abs(left-right)<1e-5);
  assert.ok(f(-8)>-.721*depth && f(-8)<f(-6));
  if(depth>=shore.washDepth){
    for(const h of [knee,0,.1,1,2,3,5])assert.equal(f(h),h);
  }
}
assert.equal(waveHeight(27900,7550,1,-1.1),0);
for(const shader of [seaVS,sprayVS]){
  assert.ok(shader.includes('float knee='+shore.knee+'*waterDepth;'));
  assert.ok(shader.includes('sea.x=-knee-excess*factor;'));
}

// Use the actual decoded map, including the transition out of the bay.
// Sample at wave phases independent of the vertex spacing.
let samples=0,shoals=0,troughs=0,crests=0,minColumn=Infinity;
function check(x,z,t){
  const depth=-ground(x,z);
  if(depth<=0)return;
  const water=waveHeight(x,z,t,depth);
  const column=(water+depth)/depth;
  assert.ok(Number.isFinite(water)&&column>=.27999,
    'Exposed seabed at '+[x,z,t,depth,water].join(', '));
  minColumn=Math.min(minColumn,column);
  samples++;
  if(depth<5){
    shoals++;
    if(water<-.5*depth)troughs++;
    if(water>2)crests++;
  }
}
for(let z=5;z<16384;z+=31){
  let left=24000,right=32764;
  while(right-left>.075){
    const x=(left+right)/2;
    if(ground(x,z)<0)right=x;else left=x;
  }
  for(const dx of [.03,.3,1,3,5,9,12,16,20,26,33,40,52,70,90,130,300]){
    const x=right+dx;
    if(x>=32768)continue;
    for(let frame=0;frame<24;frame++)check(x,z,frame*.419);
  }
}
// A 94 km/h pass along the breaking waves and six previously failing views.
for(let frame=0;frame<720;frame++){
  const t=frame/60,z=7860-94/3.6*t;
  const x=27900+.00038*(z-7550)**2;
  for(let dx=.5;dx<=50;dx+=.5)check(x+dx,z,3.3+t);
}
for(const [z,t] of [[7550,18],[7620,15.7],[7740,5.3],[7850,14.6],[7900,13.8],[8100,15.5]]){
  const x=27900+.00038*(z-7550)**2;
  for(let dz=-80;dz<0;dz+=2)for(let dx=6;dx<56;dx+=2)check(x+dx,z+dz,t);
}
assert.ok(shoals>50000&&troughs>500&&crests>100);
console.log(samples,'water samples,',shoals,'in shallow water,',troughs,'deep troughs,',
  crests,'crests above 2 m. Minimum column', (100*minColumn).toFixed(2)+'%');
