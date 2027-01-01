import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {loadWorld,Drone,sites} from '../dist/world.js';
import {settings} from '../dist/settings.js';
import {throttleStick,throttleOutput} from '../dist/rates.js';
import {FlightClock} from '../dist/timing.js';
global.Image=class{decode(){fs.readFileSync('dist/'+this.src)}};
global.fetch=async path=>new Response(fs.readFileSync('dist/'+path));
await loadWorld(()=>{});
const source=fs.readFileSync('dist/game.js','utf8');
const start=source.indexOf('const keys=new Set()'),end=source.indexOf('let lastThrottlePercent',start);
const nodes={left:{firstElementChild:{style:{}},getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),setPointerCapture(){}},right:{firstElementChild:{style:{}},getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),setPointerCapture(){}}};
const opt=settings({mode:'Acro'});
const context=vm.createContext({opt,drone:null,clamp:(a,l,h)=>Math.max(l,Math.min(h,a)),throttleOutput,throttleStick,$:k=>nodes[k],controller:()=>()=>null,document:{querySelectorAll:()=>[]},navigator:{},notify:()=>{},requestAnimationFrame:()=>{}});
vm.runInContext(source.slice(start,end)+'\n globalThis.setPad=(p,spring)=>{padInput=p;padSpring=spring;padThrottle=true};globalThis.key=(k,on)=>on?keys.add(k):keys.delete(k);',context);
const pad=(lift=0,yaw=0,roll=0,pitch=0)=>({lift,yaw,roll,pitch});
const make=(site=sites[0])=>{context.drone=new Drone(site,'Acro');context.resetInput();return context.drone;};
function advance(seconds){let clock=new FlightClock();for(let i=0;i<Math.round(seconds*60);i++)clock.advance(context.drone,1000/60,context.controls(),opt);}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
for(const site of sites){
 const d=make(site);context.setPad(pad(),true);near(d.throttle,0);near(d.rpm,0);advance(.2);near(d.throttle,0);
}
let d=make();context.setPad(pad(.6,.35,-.28,.42),true);
const cmd=context.controls();near(cmd.yaw,.35);near(cmd.bank,-.28);near(cmd.pitch,.42);assert.equal(cmd.absolute,undefined);
advance(.4);assert.ok(d.throttle>0&&d.throttle<.32);
const held=d.throttle;context.setPad(pad(.03),true);advance(3);near(d.throttle,held);
context.setPad(pad(1),true);advance(2);near(d.throttle,1);
context.setPad(pad(),true);advance(1);near(d.throttle,1);
context.setPad(pad(-1),true);advance(2);near(d.throttle,0);
context.setPad(pad(),true);advance(1);near(d.throttle,0);
d=make();context.setPad(pad(-1),false);advance(.2);near(d.throttle,0);
context.setPad(pad(.4),false);advance(.02);near(d.throttle,throttleOutput(.7,opt.rates.throttle));
context.setPad(pad(1),false);advance(.02);near(d.throttle,1);
context.setPad(pad(-1),false);advance(.02);near(d.throttle,0);
d=make();context.setPad(pad(),true);context.key('KeyW',true);advance(.3);context.key('KeyW',false);const keyHeld=d.throttle;advance(.3);near(d.throttle,keyHeld);
context.key('KeyS',true);advance(2);context.key('KeyS',false);near(d.throttle,0);
// Actual touch handlers, not just synthetic absolute input.
d=make();context.setPad(null,false);
nodes.left.onpointerdown({pointerId:1,clientX:50,clientY:25});advance(.1);
assert.ok(d.throttle>.32);let touchHeld=d.throttle;
nodes.left.onlostpointercapture({pointerId:1});advance(.5);near(d.throttle,touchHeld);
nodes.left.onpointerdown({pointerId:2,clientX:50,clientY:100});advance(.1);near(d.throttle,0);
nodes.left.onlostpointercapture({pointerId:2});advance(.5);near(d.throttle,0);
// Exercise the production start/reset path and its first gauge value.
context.Drone=Drone;context.selected=sites[0];context.playing=false;context.paused=false;context.ready=true;context.queued=false;context.opt.fullscreen=false;context.budget={reset(){}};context.mobile=false;context.isFull=()=>false;context.run=()=>{context.playing=true};const first=[];
context.updateThrottleGauge=()=>first.push(context.drone.throttle);
const bootStart=source.indexOf('function start(){'),bootEnd=source.indexOf('function pause(){',bootStart);
vm.runInContext(source.slice(bootStart,bootEnd),context);
context.start();context.drone.throttle=.6;context.start();assert.deepEqual(first,[0,0]);
console.log('Acro launch at 0% on five sites, spring-centre hold, full range, radio absolute, touch latch and keyboard throttle verified using game input arbitration and real flight clock');
