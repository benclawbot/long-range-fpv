import fs from 'node:fs';
import assert from 'node:assert/strict';
import {breakerState,waveHeight} from '../dist/ocean.js';
import {ground,loadWorld} from '../dist/world.js';
global.fetch=async f=>new Response(fs.readFileSync('dist/'+f));global.Image=class{set src(v){}decode(){return Promise.resolve()}};
await loadWorld(()=>{});
const T=2*Math.PI,PEAK=1.3726,clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,v)=>{const f=clamp((v-a)/(b-a),0,1);return f*f*(3-2*f)};
function index(x,z,t){return Math.floor((breakerState(x,z,t).phase-PEAK)/T+.5)}
function root(x,z,id,t){
  x+=(id*T+PEAK-breakerState(x,z,t).phase)/.147;
  for(let i=0;i<2;i++){
   const slope=.147+.00532*Math.cos((z-7550)*.112+x*.014-t*.41);
   x+=(id*T+PEAK-breakerState(x,z,t).phase)/slope;
  }return x;
}
function state(x,z,id,t){
 const crest=root(x,z,id,t),depth=-ground(crest,z);
 if(depth<2.55||depth>11.2||-ground(crest-14,z)<.8)return null;
 const group=breakerState(crest,z,t).group,bankSlope=(ground(crest-8,z)-ground(crest+8,z))/16;
 const peel=.57+.28*Math.sin(z*.056+id*1.71+t*.14)+.19*Math.sin(z*.133-id*.87-t*.10);
 let active=smooth(2.55,3.45,depth)*(1-smooth(7.9,11.2,depth));
 active*=smooth(.022,.072,bankSlope)*smooth(.55,.85,group)*smooth(.20,.54,peel);
 x=crest+6;
 const rootHeight=waveHeight(x,z,t,-ground(x,z)),h=waveHeight(crest+.65,z,t,-ground(crest+.65,z));
 active*=smooth(.75,2.2,h);
 const age=1-smooth(3.05,8.8,depth);
 const radius=clamp(h*.68,.75,3.55)*smooth(.12,.84,active);
 return {x,z,h,rootHeight,radius,active,age,depth,id,t};
}
function backHeight(st,q){
 const u=clamp(q/5.35,0,1);
 const a=(2*u*u*u-3*u*u+1),b=u*u*u-2*u*u+u,c=(-2*u*u*u+3*u*u),d=u*u*u-u*u;
 return a*st.rootHeight+b*1.45+c*st.h+d*2.30;
}
function point(st,v){
 if(v<.39){const q=v/.39*5.35;return [st.x-q,backHeight(st,q)+.070*smooth(0,.35,q),st.z];}
 const a0=.72,a1=mix(2.48,4.35,smooth(.10,.82,st.age))+.115*Math.sin(st.z*.72-st.t*1.1)+.055*Math.sin(st.z*1.91+st.t*.73),u=clamp((v-.39)/.54,0,1),a=mix(a0,a1,u),roll=smooth(.93,1,v)*Math.PI;
 return [st.x-5.35-st.radius*(Math.cos(a0)-Math.cos(a))-.14*Math.sin(roll),st.h+.070+st.radius*.60*(Math.sin(a)-Math.sin(a0))-.34*st.radius*smooth(.88,1,st.age)*u*u*u+(.22*Math.sin(st.z*.73-st.t*1.2)+.09*Math.sin(st.z*2.21+st.t*.6))*smooth(.62,1,u)-.14*(1-Math.cos(roll)),st.z];
}
function bore(st,x,z,t){
 const h=waveHeight(x,z,t,-ground(x,z)),q=st.x-x;
 if(q<=0)return h;
 const mask=smooth(.20,.45,st.active)*(1-smooth(5.35+st.radius*2+1,5.35+st.radius*2+11,q));
 const lower=Math.max(-1.5,st.h-st.radius*1.95-.35);
 const shape=q<5.35?backHeight(st,q)-.36*smooth(0,1,q):mix(st.h-.36,lower,smooth(5.35,5.35+st.radius*1.45+.75,q));
 return Math.max(ground(x,z)+.075,mix(h,Math.min(h,shape),mask));
}
function warped(st,q){
 const x=st.x-q,z=st.z,t=st.t,source=[x,waveHeight(x,z,t,-ground(x,z)),z];
 let target;
 if(q<=12)target=point(st,q/12);
 else{
   const u=(q-12)/8,w=1-u,a=point(st,1),endX=st.x-20;
   const d=[endX,waveHeight(endX,z,t,-ground(endX,z)),z],b=[a[0]+st.radius*.60,a[1]-st.radius*1.05,z],c=[d[0]+3,d[1]-.60,z];
   target=[0,1,2].map(i=>w*w*w*a[i]+3*w*w*u*b[i]+3*w*u*u*c[i]+u*u*u*d[i]);
 }
 const strength=smooth(.36,.80,st.active);
 const p=source.map((n,i)=>mix(n,target[i],strength));
 if(q===0||q===20)return source;
 p[1]=Math.max(p[1],ground(p[0],z)+.075);
 return p;
}
function intersects(a,b,c,d){
 const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
 return cross(a,b,c)*cross(a,b,d)<-1e-12&&cross(c,d,a)*cross(c,d,b)<-1e-12;
}
let tested=0,open=0,detached=0,phaseError=0,clearance=Infinity,rootError=0,terrainClearance=Infinity,states=[],candidates=[],phaseChecks=0,curveChecks=0,crossings=0,maxEndpoint=0,integratedOpen=0;
const times=[...Array.from({length:240},(_,i)=>i*.5),600,600.5,601,3600,3600.5,3601,86400,86400.5];
for(const t of times)for(let z=7100;z<8450;z+=9){
  const ix=index(28000,z,t);
  for(let id=ix-5;id<=ix+5;id++){
    const st=state(28000,z,id,t);if(!st||st.active<.06)continue;
    tested++;const ph=breakerState(st.x-6,z,t).phase;phaseError=Math.max(phaseError,Math.abs(ph-id*T-PEAK));
    const prev=root(st.x,z,id,t-.033),now=root(st.x,z,id,t);
    assert(now<prev,'crest moved upstream');
    const past=state(st.x,z,id,t-.033);
    if(past&&past.active>.7&&st.active>.7){
      const lip0=point(past,1),lip1=point(st,1);
      // Lip deformation is bounded around the advancing crest; launch
      // is sampled at birth, instead of attaching droplets to a later wave.
      assert(Math.hypot(lip1[0]-lip0[0],lip1[1]-lip0[1])<2);
      phaseChecks++;
    }
    const start=point(st,0);rootError=Math.max(rootError,Math.abs(start[1]-waveHeight(start[0],z,t,-ground(start[0],z))));
    let minX=Infinity;let minTerrain=Infinity;
    for(let k=0;k<=32;k++){
      const q=point(st,k/32);minX=Math.min(minX,q[0]);minTerrain=Math.min(minTerrain,q[1]-ground(q[0],z));
    }
    terrainClearance=Math.min(terrainClearance,minTerrain);
    const tip=point(st,1),overhang=tip[0]-minX,airGap=tip[1]-bore(st,tip[0],z,t);
    if(st.active>.70&&overhang>.1&&airGap>.35){
      open++;
      if(open%5===0){
        const pts=Array.from({length:65},(_,j)=>warped(st,20*j/64));
        for(const q of [0,20]){
          const p=warped(st,q),x=st.x-q,y=waveHeight(x,z,t,-ground(x,z));
          maxEndpoint=Math.max(maxEndpoint,Math.hypot(p[0]-x,p[1]-y));
        }
        let crossed=false;
        for(let i=0;i<64;i++)for(let j=i+2;j<64;j++)if(intersects(pts[i],pts[i+1],pts[j],pts[j+1]))crossed=true;
        if(crossed)crossings++;
        if(pts.slice(1).some((p,i)=>p[0]>pts[i][0]+.01))integratedOpen++;
        curveChecks++;
      }clearance=Math.min(clearance,airGap);candidates.push({st,tip,airGap,overhang});}
    if(st.active>.70&&overhang>.1&&airGap<.05)detached++;
  }
}
assert(phaseError<.002);assert(rootError<1e-7);assert(open>50);assert(terrainClearance>0);assert(crossings===0);assert(maxEndpoint<1e-7);assert(integratedOpen===curveChecks);
console.log(JSON.stringify({tested,open,detached,phaseError,rootError,minimumOpenAirGap:clearance,minimumTerrainClearance:terrainClearance,phaseChecks,curveChecks,crossings,maxEndpoint,integratedOpen},null,2));
// Mirror the lip particle launch and current-surface reject used in the
// GPU shader. This counts analytic launch/clearance decisions, not GPU
// fragment visibility; the actual rendered particle pass is tested natively.
let launched=0,accepted=0,rejected=0,minAcceptedClearance=Infinity;
for(let i=0;i<candidates.length;i+=7){
 const birth=candidates[i].st;
 for(const seed of [.07,.25,.55,.91])for(const age of [.1,.35,.65,.9]){
   const lipMist=seed<.16,impact=lipMist&&birth.age>.78;
   const t=age*(lipMist?1.15:.70);
   const lip=point(birth,.84+.125*seed);lip[1]+=.12;
   if(impact){lip[0]-=1.1+seed*1.7;lip[1]=bore(birth,lip[0],lip[2],birth.t)+.16}
   const horizontal=-7.4-4*seed,lift=impact?2.6+2.4*seed:lipMist?1.8+2.6*seed:1+2.2*seed;
   const q=[lip[0]+horizontal*t,lip[1]+lift*t-(lipMist?1.6:4.905)*t*t,lip[2]+(seed-.5)*3.2*t];
   const clock=birth.t+t,dep=-ground(q[0],q[2]);
   const cs=state(q[0],q[2],index(q[0],q[2],clock),clock);
   const h=cs&&cs.active>.005?bore(cs,q[0],q[2],clock):waveHeight(q[0],q[2],clock,dep);
   const clear=q[1]-Math.max(-dep+.06,h);launched++;
   if(clear<0){rejected++;continue;}
   accepted++;minAcceptedClearance=Math.min(minAcceptedClearance,clear);
 }
}
assert(accepted>0&&rejected>0&&accepted+rejected===launched&&minAcceptedClearance>=0);
console.log(JSON.stringify({lipParticleLaunchChecks:launched,accepted,rejected,minimumAcceptedClearance:minAcceptedClearance}));
let ranked=candidates.filter(c=>c.st.t===4.5&&c.st.z>7400&&c.st.z<7950).sort((a,b)=>b.airGap*b.overhang-a.airGap*a.overhang);
if(!ranked.length)ranked=candidates.sort((a,b)=>b.airGap*b.overhang-a.airGap*a.overhang);
console.log('candidate',ranked[0]);
const boundaries=[];
for(const c of candidates){
 if(c.st.t!==4.5||c.st.z<7400||c.st.z>8000)continue;
 for(const dir of [-1,1]){
  const low=state(c.st.x,c.st.z+dir*18,c.st.id,c.st.t);
  if(!low||low.active<.45){
    const tx=c.tip[0],tz=c.st.z,ty=c.tip[1]+.7;
    const x=tx-9,z=tz+dir*15,depth=-ground(x,z);
    if(depth<.15)continue;
    const floor=Math.max(1.55,waveHeight(x,z,c.st.t,depth)+1.05);
    boundaries.push({score:c.airGap*c.overhang,st:c.st,pose:{x,z,agl:floor+.35,yaw:Math.atan2(tx-x,-(tz-z))*180/Math.PI,pitch:Math.atan2(ty-floor-.35,Math.hypot(tx-x,tz-z))*180/Math.PI}});
  }
 }
}
boundaries.sort((a,b)=>b.score-a.score);console.log('reachable peel end camera',boundaries.slice(0,4));
fs.writeFileSync('/tmp/fpv-surf-peel.json',JSON.stringify(boundaries.slice(0,10),null,2));
const cameraCandidates=[];
for(const c of ranked.slice(0,25)){
  const st=c.st;
  for(let z=st.z-9;z<=st.z+9;z+=3){
    const m=state(st.x,z,st.id,st.t);if(!m||m.active<.75)continue;
    const pt=point(m,1),rear=m.x-5.35;
    for(const x of [pt[0]+.25,pt[0]+.65,pt[0]+1.0]){
      const floor=bore(m,x,z,st.t);
      const y=floor+.50;
      if(y<pt[1]-.25&&y>1.5)cameraCandidates.push({x,z,y,yaw:180,pitch:2,st:m,tip:pt,floor,collision:waveHeight(x,z,st.t,-ground(x,z))+1.05});
    }
  }
}
console.log('above-bore camera candidates',cameraCandidates.slice(0,3));
fs.writeFileSync('/tmp/fpv-surf-camera.json',JSON.stringify(cameraCandidates.slice(0,20),null,2));
fs.writeFileSync('/tmp/fpv-surf-candidates.json',JSON.stringify(ranked.slice(0,30),null,2));
