import assert from 'node:assert/strict';
import {fallProfileWidth as W,fallProfileHeight as H,fallProfileBase64} from '../dist/falls-data.js';
import {falls,fallsFS,fallsVS,sprayVS} from '../dist/shaders.js';
const bytes=Buffer.from(fallProfileBase64,'base64'),ROWS=257;
assert.equal(bytes.length,W*H*4);
const decode=(id,row,lane)=>{const k=((id*ROWS+row)*W+lane)*4;return [(bytes[k]*256+bytes[k+1])/32-128,(bytes[k+2]*256+bytes[k+3])/1024]};
const mix=(a,b,t)=>a+(b-a)*t;
function sample(id,t,lane){
 const row=Math.max(0,Math.min(256,t*256)),col=Math.max(0,Math.min(24,(lane*.5+.5)*24));
 const [r,c]=[Math.floor(row),Math.floor(col)],rn=Math.min(256,r+1),cn=Math.min(24,c+1);
 return [0,1].map(j=>mix(mix(decode(id,r,c)[j],decode(id,r,cn)[j],col-c),mix(decode(id,rn,c)[j],decode(id,rn,cn)[j],col-c),row-r));
}
function station(id,elapsed,lane){
 let lo=0,hi=256;for(let i=0;i<8;i++){const mid=Math.floor((lo+hi)/2);if(decode(id,mid,lane)[1]<elapsed)lo=mid;else hi=mid;}
 const a=decode(id,lo,lane)[1],b=decode(id,hi,lane)[1];return (lo+Math.max(0,Math.min(1,(elapsed-a)/Math.max(.00001,b-a))))/256;
}
let checked=0,pulses=0,maxError=0;
for(let id=0;id<4;id++){
 let minDy=Infinity,minDt=Infinity,maxPhaseError=0;
 for(let lane=0;lane<25;lane++){
   let prev=decode(id,0,lane);
   for(let j=1;j<ROWS;j++){
      const p=decode(id,j,lane);
      assert(p[0]<prev[0],`uphill fall ${id}, lane ${lane}, node ${j}`);
      assert(p[1]>prev[1],'negative travel time');
      minDy=Math.min(minDy,prev[0]-p[0]);minDt=Math.min(minDt,p[1]-prev[1]);checked++;prev=p;
   }
   const duration=prev[1];
   for(const uptime of [0,4,60,180,900,7200,86400]){
      for(let i=1;i<100;i++){
        const t=duration*i/100,dt=Math.min(.033,duration-t);
        const q1=station(id,t,lane),q2=station(id,t+dt,lane);
        assert(q2>q1);
        const a=sample(id,q1,lane/12-1),b=sample(id,q2,lane/12-1);
        assert(b[0]<a[0],'moving marker climbed');
        // A fixed retarded-time phase travels from head to basin, at any
        // app uptime. It must retain its phase and descend at every frame.
        const ph1=Math.fround((a[1]-(uptime+t))*2.2),ph2=Math.fround((b[1]-(uptime+t+dt))*2.2);
        maxPhaseError=Math.max(maxPhaseError,Math.abs(ph2-ph1));pulses++;
      }
   }
 }
 for(const rows of [48,140,220])for(let lane=0;lane<=120;lane++){
    let prev=sample(id,0,lane/60-1);
    for(let j=1;j<=rows;j++){const p=sample(id,j/rows,lane/60-1);assert(p[0]<prev[0]&&p[1]>prev[1],`LOD ${rows}`);prev=p;checked++}
 }
 maxError=Math.max(maxError,maxPhaseError);
 console.log(`fall ${id}: head ${decode(id,0,12)[0]} m → basin ${decode(id,256,12)[0]} m, time ${decode(id,256,12)[1].toFixed(3)} s, minimum drop ${minDy.toFixed(4)} m, minimum travel step ${minDt.toFixed(4)} s, max pulse phase error ${maxPhaseError}`);
}
assert(fallsFS.includes('float flow=(travelTime-time)*2.2'));
assert(fallsFS.includes('int id=waterfallId;'));
assert(!fallsVS.includes('sin(along*.271+time'));
assert(sprayVS.includes('hydraulicStation(elapsed,lane,id)'));
assert(maxError<.025);
console.log(checked+' monotone baked/LOD intervals, '+pulses+' moving-marker samples at uptimes 0–24 h; maximum phase error '+maxError);
