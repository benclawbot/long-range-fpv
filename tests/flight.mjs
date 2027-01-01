import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadWorld,sites,Drone,rad,ground} from '../dist/world.js';
import {scans} from '../dist/geology.js';
import {waveHeight} from '../dist/ocean.js';
import {presets,HOVER,angularRate,throttleOutput,throttleStick} from '../dist/rates.js';
import {rotateBody,motorRPM} from '../dist/dynamics.js';
import {FlightClock,FrameBudget,STEP} from '../dist/timing.js';
import {settings,readSettings,storeSettings,CAMERA_TILT_RANGE} from '../dist/settings.js';
import {controller} from '../dist/controller.js';
import {rings} from '../dist/render.js';
global.Image=class{decode(){readFileSync('dist/'+this.src)}};
global.fetch=async path=>new Response(readFileSync('dist/'+path));
await loadWorld(()=>{});
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const dot=(a,b)=>a.reduce((t,v,i)=>t+v*b[i],0);
const neutral={yaw:0,pitch:0,bank:0,lift:0};
const opt=settings({rates:presets.Betaflight});
const level=()=>{const craft=new Drone({x:31000,z:7800,agl:2000,yaw:0,pitch:0,speed:0},'Acro'); craft.level();return craft;};
function advance(d,n,input={},options=opt){
  for(let i=0;i<n;i++)d.step(STEP,{...neutral,...input},options,i*STEP);
}
function ortho(d){
  const axes=[d.forward,d.up,d.right];
  for(const [j,a] of axes.entries())for(const [k,b] of axes.entries())near(dot(a,b),j===k?1:0);
}
for(const p of Object.values(presets)){
  for(const axis of [p.pitch,p.roll,p.yaw]){
    for(let j=-100;j<=100;j++){
      const x=j/100,e=axis.expo/100;
      near(angularRate(x,axis),x*axis.center+(axis.max-axis.center)*Math.abs(x)*(x**5*e+x*(1-e)));
    }
    near(angularRate(1,axis,p.deadband),axis.max);
    near(angularRate(-p.deadband*.01,axis,p.deadband),0);
  }
}
for(const mid of [10,50,75,90])for(const expo of [0,45,100])for(let j=0;j<=100;j++){
  const curve={mid,expo};
  near(throttleOutput(mid/100,curve),HOVER);
  near(throttleStick(throttleOutput(j/100,curve),curve),j/100);
}
let craft=level();
advance(craft,2400,{absolute:.5});near(craft.pos[1],2000);near(craft.speed,0);
near(motorRPM(1)**2,4.2);
for(const key of ['yaw','bank','pitch']){
  const d=level();advance(d,24,{[key]:.5});
  if(key==='yaw')assert.ok(d.forward[0]>0);
  if(key==='bank')assert.ok(d.right[1]<0&&d.vel[0]>0);
  if(key==='pitch')assert.ok(d.forward[1]<0&&d.vel[2]<0);
  advance(d,240);
  const axis=key==='yaw'?d.forward[0]:key==='pitch'?-d.forward[1]:-d.right[1];
  near(axis,Math.sin(18.5*rad));ortho(d);
}
craft=level();rotateBody(craft,0,0,Math.PI/2);rotateBody(craft,Math.PI/2,0,0);near(craft.forward[1],-1);
craft=level();rotateBody(craft,0,0,Math.PI);advance(craft,24,{absolute:.5});
assert.ok(craft.vel[1]<-1.9);near(craft.up[1],-1);
craft=level();craft.level();advance(craft,1,{absolute:0});assert.ok(craft.rpm>0&&craft.rpm<1);
advance(craft,239);assert.ok(craft.vel[1]<-8.5&&craft.vel[1]>-9.81);
craft=level();craft.throttle=0;craft.rpm=0;advance(craft,1);near(craft.vel[1],-9.81*STEP);
craft=level();advance(craft,100,{absolute:.69});const held=craft.throttle;
advance(craft,240);near(craft.throttle,held);
craft.level();near(craft.rpm,1);near(craft.throttle,HOVER);
craft=level();advance(craft,150,{bank:.4,pitch:.2},settings({mode:'Assisted'}));
advance(craft,750,neutral,settings({mode:'Assisted'}));near(craft.up[1],1,.00001);
console.log('Rates, throttle, body axes, inverted thrust, hover and assisted leveling OK');
function replay(hz){
  const d=level(),clock=new FlightClock();
  for(let frame=0;frame<hz*8;frame++){
    const t=Math.floor(frame/hz);
    const cmd={yaw:Math.sin(t)*.57,pitch:Math.cos(t)*.68,bank:t<4?.53:-.47,absolute:t%2?.61:.36};
    clock.advance(d,1000/hz,cmd,opt);
  }
  near(clock.time,8);ortho(d);
  return [...d.forward,...d.right,...d.up,...d.vel,...d.pos,...d.turn,d.rpm];
}
for(const hz of [24,30,50,90,120,144])assert.deepEqual(replay(hz),replay(60));
for(const hz of [60,90,120,144])for(const target of [30,60]){
  const clock=new FlightClock();let count=0;
  for(let i=1;i<=10*hz;i++)if(clock.frame(i*1000/hz,target))count++;
  assert.ok(Math.abs(count-target*10)<=1);
}
const budget=new FrameBudget();budget.reset(true,60);
for(let i=0;i<90;i++)budget.record(1000/30,60,true);
assert.ok(budget.scale<.70&&budget.scale>=.53);
const low=budget.scale;
for(let i=0;i<400;i++)budget.record(1000/60,60,true);
assert.ok(budget.scale>low);
console.log('Identical flight replay at 24–144 FPS, 30/60 pacing and adaptive recovery OK');
for(const site of sites)for(const mode of ['Acro','Assisted']){
  const d=new Drone(site,mode);
  if(mode==='Acro'){near(d.throttle,0);near(d.rpm,0);}
  for(let i=0;i<4000;i++){
    d.step(STEP,{pitch:Math.cos(i/158),bank:Math.sin(i/49),yaw:Math.cos(i/111),lift:0,absolute:i%540/540},{mode},i*STEP);
    assert.ok(d.agl>=1.399&&d.edge>=3.999&&d.pos.every(Number.isFinite));
  }
  ortho(d);
}
for(const [n,first] of [[44,0],[66,0],[32,0],[46,0],[24,8]]){
  const mesh=rings(n,first);
  assert.ok(mesh.idx.every(i=>i<mesh.verts.length/4));
  assert.equal(mesh.end[12],mesh.idx.length);
}
assert.equal(scans.length,4);
for(const map of scans){assert.equal(map.length,4096);assert.ok(map.every(Number.isFinite))}
console.log('40,000 simulated steps across all five launches and both modes, mesh indices OK');
const pad={connected:true,id:'standard',mapping:'standard',index:2,axes:[-.2,-.7,.56,-.41],buttons:Array.from({length:16},()=>({pressed:false}))};
let pads=[null,null,pad],events=[];
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>pads},configurable:true});
global.document={hidden:false};
const poll=controller(p=>events.push(p?.index),button=>events.push(button));
assert.deepEqual(poll(),{yaw:-.2,lift:.7,roll:.56,pitch:.41});
pad.buttons[9].pressed=true;poll();poll();pads=[];poll();assert.deepEqual(events,[2,'start',undefined]);
const memory=new Map();
global.localStorage={setItem:(k,v)=>memory.set(k,v),getItem:k=>memory.get(k)??null};
assert.equal(readSettings().target,60);
memory.set('fpv-settings-v1','{"rate":394,"volume":0.3}');
assert.equal(readSettings().rates.roll.max,394);assert.equal(readSettings().target,60);
const profile=settings({hour:14.5,quality:'High',target:30,volume:.6,rates:presets.Freestyle,telemetry:false});
assert.ok(storeSettings(profile,1));assert.ok(storeSettings(opt,2));assert.ok(storeSettings(opt));
assert.deepEqual(readSettings(),opt);assert.equal(readSettings(3),null);
memory.set('fpv-settings-v1','bad');assert.equal(readSettings().target,60);
for(const mode of ['Acro','Assisted']){
  const craft=new Drone(sites[0],mode);
  const before=JSON.stringify(craft);
  for(const tilt of [-15,0,27,45,60,75,89,90]){
    storeSettings(settings({mode,tilt}));
    const restored=readSettings();
    assert.equal(restored.tilt,tilt);
    const view=craft.view(restored,2.2);
    for(let j=0;j<3;j++){
      near(view.f[j],craft.forward[j]*Math.cos(tilt*rad)+craft.up[j]*Math.sin(tilt*rad));
      near(view.u[j],craft.up[j]*Math.cos(tilt*rad)-craft.forward[j]*Math.sin(tilt*rad));
    }
    near(dot(view.f,view.u),0);near(dot(view.f,view.f),1);near(dot(view.u,view.u),1);
    near(dot(view.f,view.r),0);near(dot(view.u,view.r),0);
    assert.ok([...view.f,...view.u,...view.r,view.tx,view.ty].every(Number.isFinite));
    assert.equal(JSON.stringify(craft),before);
  }
}
assert.deepEqual(CAMERA_TILT_RANGE,[-15,90]);
assert.equal(settings({tilt:110}).tilt,90);
assert.equal(settings({tilt:-45}).tilt,-15);
const input=readFileSync('dist/index.html','utf8').match(/<input id="tilt"[^>]+>/)[0];
assert.ok(input.includes('min="-15"')&&input.includes('max="90"'));
const vertical=level().view(settings({tilt:90}),16/9);
near(vertical.f[1],1);near(vertical.f[0],0);near(vertical.f[2],0);
const ninety=settings({tilt:90});
assert.ok(storeSettings(ninety,3));assert.equal(readSettings(3).tilt,90);
storeSettings(opt);
global.localStorage.setItem=()=>{throw Error('blocked')};assert.equal(storeSettings(opt),false);
global.localStorage.setItem=(k,v)=>memory.set(k,v);
const complete={
  mode:'Assisted',hour:17.75,fov:117,tilt:27,
  rates:{roll:{center:65,max:565,expo:53},pitch:{center:88,max:688,expo:15},yaw:{center:92,max:500,expo:22},
    throttle:{mid:63,expo:71},deadband:6,linked:false},
  pad:false,soundOn:false,props:.63,wind:.42,blur:1.1,volume:.35,quality:'Performance',telemetry:false,target:30,
  fullscreen:false,site:{x:12856.5,z:4331.14},track:'aaaa1111-aaaa-1111-aaaa-aaaa11111111'
};
assert.deepEqual(Object.keys(complete).sort(),Object.keys(settings()).sort());
assert.ok(storeSettings(complete,3));assert.ok(storeSettings(complete));
assert.deepEqual(readSettings(),complete);assert.deepEqual(readSettings(3),complete);
assert.deepEqual(settings(JSON.parse(JSON.stringify(complete))),complete);
const modified=readSettings();modified.rates.roll.expo=98;modified.site.x=199;
assert.ok(storeSettings(modified));assert.deepEqual(readSettings(3),complete);
assert.deepEqual(readSettings(1),profile);assert.deepEqual(readSettings(2),opt);
const camera=level();near(camera.view(readSettings(3),16/9).f[1],Math.sin(27*rad));
near(camera.view(readSettings(3),16/9).tx,Math.tan(117*rad/2));
console.log('Gamepad, migration, settings and independent slots OK');
let highest=0,lowest=0;
for(const xx of [27952,31000]){
  const d=new Drone({...sites[4],x:xx,agl:1.55,speed:0,pitch:0},'Acro');
  for(let i=0;i<8000;i++){
    const t=i*STEP;d.step(STEP,{...neutral,absolute:0},opt,t);
    const [x,y,z]=d.pos,h=ground(x,z);assert.ok(h<0);
    const sea=waveHeight(x,z,t,-h);highest=Math.max(highest,sea);lowest=Math.min(lowest,sea);
    assert.ok(y>=sea+1.04999);
  }
}
assert.ok(highest>2.4&&lowest< -1.8);
console.log('Crest clearance OK over 16,000 steps, nearshore and open water');

// Both readings use metres. The ocean floor must not raise the AGL value.
{
  const craft=new Drone(sites[0],'Acro');
  craft.pos[1]=1980.25;
  craft.updateInfo(1942);
  near(craft.asl,1980.25);near(craft.agl,38.25);
  craft.pos[1]=7.5;
  craft.updateInfo(-60);
  near(craft.asl,7.5);near(craft.agl,7.5);
}
console.log('ASL and AGL over mountain and ocean OK');
