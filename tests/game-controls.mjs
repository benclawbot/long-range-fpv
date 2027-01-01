import assert from 'node:assert/strict';
import {gamepadAxes,composeInput} from '../dist/input.js';
import {settings} from '../dist/settings.js';
import {controller} from '../dist/controller.js';
import {FrameBudget} from '../dist/timing.js';

const sticks=[{pointer:null,x:0,y:0},{pointer:null,x:0,y:0}];
const keys=new Set();
function run(axes,more={}) {
  return composeInput({keys,sticks,pad:gamepadAxes(axes),mode:'Acro',...more});
}
// Every original axis sign and magnitude, including diagonal inputs:
// no new deadzone, remap or rate change on the standard joypad.
let tested=0;
for(let x=-1;x<=1.0001;x+=.1)for(let y=-1;y<=1.0001;y+=.1){
  const a=[x,y,y,x],raw=gamepadAxes(a),{input}=run(a);
  assert.equal(input.yaw,Math.min(1,Math.max(-1,a[0])));
  assert.equal(input.bank,Math.min(1,Math.max(-1,a[2])));
  assert.equal(input.pitch,-Math.min(1,Math.max(-1,a[3])));
  assert.equal(input.absolute,(1-Math.min(1,Math.max(-1,a[1])))*.5);
  tested++;
}
assert.deepEqual(gamepadAxes([NaN,Infinity,-2,2]),{yaw:0,lift:0,roll:-1,pitch:-1});
assert.deepEqual(run([0,-1,0,0]).input,{yaw:0,lift:1,absolute:1,pitch:0,bank:0});
assert.deepEqual(run([0,1,0,0]).input,{yaw:0,lift:-1,absolute:0,pitch:0,bank:0});
assert.equal(run([0,0,0,0]).input.absolute,.5);
assert.equal(run([0,0,0,0],{throttleMode:'Hold'}).input.absolute,undefined);
assert.equal(run([0,0,0,0],{throttleMode:'Hold'}).input.lift,0);
assert.equal(run([0,-.03,0,0],{throttleMode:'Hold'}).input.lift,0);
assert.ok(run([0,-.6,0,0],{throttleMode:'Hold'}).input.lift>.5);
assert.ok(run([0,.6,0,0],{throttleMode:'Hold'}).input.lift<-.5);
keys.add('KeyW');assert.equal(run([0,.7,0,0]).input.lift,1);
assert.equal(run([0,.7,0,0]).input.absolute,undefined);keys.clear();
const released=run([0,.04,0,0],{padThrottle:false});assert.equal(released.input.lift,0);
assert.equal(released.input.absolute,undefined);
assert.equal(run([0,-.3,0,0],{padThrottle:false}).input.absolute,.65);
const touchSticks=[{pointer:1,x:.3,y:.6},{pointer:2,x:-.6,y:.25}];
const touch=run([-.4,.9,.9,.7],{sticks:touchSticks,throttleMode:'Hold'});
assert.equal(touch.input.absolute,.8);assert.equal(touch.input.yaw,.3);
assert.equal(touch.input.bank,-.6);assert.equal(touch.input.pitch,.25);
assert.equal(settings({}).throttleMode,'Original');
assert.equal(settings({throttleMode:'bogus'}).throttleMode,'Original');
assert.equal(settings({throttleMode:'Hold'}).throttleMode,'Hold');
assert.deepEqual(settings(JSON.parse(JSON.stringify(settings({throttleMode:'Hold'})))),settings({throttleMode:'Hold'}));

const pad={connected:true,id:'mock',mapping:'standard',index:3,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({pressed:false}))};
let pads=[null,null,null,pad],events=[];
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>pads},configurable:true});
global.document={hidden:false};
const poll=controller(p=>events.push(p?.index),a=>events.push(a));
poll();
for(let i=0;i<20;i++){pad.axes=[i/20,0,-i/20,-.6];assert.equal(poll().yaw,i/20);}
pad.buttons[9].pressed=true;poll();poll();pads=[];assert.equal(poll(),null);assert.deepEqual(events,[3,'start',undefined]);

const budget=new FrameBudget();budget.reset(false,60);
budget.record(100,60,true);budget.record(100,60,true);
assert.ok(budget.scale<1&&budget.scale>=.53);
const fixed=new FrameBudget();fixed.record(150,60,false);fixed.record(150,60,false);assert.equal(fixed.scale,1);
console.log(tested+' original analog pairs; hold/keyboard/touch arbitration, saved preferences, live poll, disconnect and fast adaptive response passed');
