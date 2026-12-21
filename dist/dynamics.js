import {HOVER,angularRate,throttleOutput,throttleStick,presets} from './rates.js';
const RAD=Math.PI/180,G=9.81;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
// Mass-normalized quad. Level hover at 32%, full thrust 4.2 times weight.
const POWER=.5*Math.log(4.2)/Math.log(1/HOVER);
export const motorRPM=command=>Math.pow(command/HOVER,POWER);
export const trimForTilt=cosine=>Math.min(1,HOVER*Math.max(.01,cosine)**(-.5/POWER));
function track(w,i,target,dt,tau){
  const change=(target-w[i])*(-Math.expm1(-dt/tau));
  w[i]+=change;
  return target*dt-tau*change;
}
// Integrate pitch, roll and yaw simultaneously about the drone's own axes.
export function rotateBody(body,yaw,pitch,roll){
  const {forward:f,up:u,right:r}=body;
  const angle=Math.sqrt(yaw*yaw+pitch*pitch+roll*roll);
  if(!angle)return;
  const a=angle<1e-6?1:Math.sin(angle)/angle;
  const b=angle<1e-6?.5:(1-Math.cos(angle))/(angle*angle);
  for(let j=0;j<3;j++){
    const df=yaw*r[j]-pitch*u[j],du=pitch*f[j]+roll*r[j],dr=-yaw*f[j]-roll*u[j];
    f[j]+=a*df+b*(yaw*dr-pitch*du);
    u[j]+=a*du+b*(pitch*df+roll*dr);
    r[j]+=a*dr+b*(-yaw*df-roll*du);
  }
}
export function acroStep(body,dt,input,options){
  const profile=options.rates||presets['Long range'];
  const {forward:f,up:u,right:r,turn:w,vel:v}=body;
  const yaw=angularRate(input.yaw,profile.yaw,profile.deadband)*RAD;
  const pitch=angularRate(input.pitch,profile.pitch,profile.deadband)*RAD;
  const roll=angularRate(input.bank,profile.roll,profile.deadband)*RAD;
  rotateBody(body,track(w,0,yaw,dt,.042),track(w,1,pitch,dt,.025),track(w,2,roll,dt,.025));
  if(input.absolute!=null)body.throttle=throttleOutput(input.absolute,profile.throttle);
  else if(input.lift){
    const lever=throttleStick(body.throttle,profile.throttle);
    body.throttle=throttleOutput(lever+input.lift*dt*.65,profile.throttle);
  }
  const target=motorRPM(body.throttle);
  body.rpm+=(target-body.rpm)*(-Math.expm1(-dt/(target>body.rpm?.035:.048)));
  const speed=Math.sqrt(dot(v,v)),rotorDrag=.078*body.rpm;
  const axial=G*body.rpm*body.rpm-dot(v,u)*(.0155*speed+.024*body.rpm);
  const forward=-dot(v,f)*(.0058*speed+rotorDrag);
  const lateral=-dot(v,r)*(.0081*speed+rotorDrag);
  for(let i=0;i<3;i++)v[i]+=dt*(axial*u[i]+forward*f[i]+lateral*r[i]);
  v[1]-=dt*G;
}
