// Betaflight Actual Rates. See betaflight.com/docs/wiki/guides/current/Rate-Calculator
// and applyActualRates / initRcProcessing in betaflight/src/main/fc/rc.c.
export const HOVER=.32;
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
function profile(roll,yaw,expo=0,deadband=5){
  const axis=([center,max,expo])=>({center,max,expo});
  return {roll:axis(roll),pitch:axis(roll),yaw:axis(yaw),throttle:{mid:50,expo},deadband,linked:true};
}
function longRange(max=230){
  return profile([Math.round(max*.44),max,40],[Math.round(max*.44*.72),Math.round(max*.72),40]);
}
export const presets={
  'Long range':longRange(),
  Cinematic:profile([50,290,65],[40,220,55],40),
  Betaflight:profile([70,670,0],[70,670,0],0,0),
  Freestyle:profile([160,900,35],[120,700,30],15)
};
export function loadRates(saved,oldRate){
  const value=(x,d,min,max)=>Number.isFinite(x)?clamp(Math.round(x),min,max):d;
  const r=longRange(value(oldRate,230,80,620));
  if(!saved)return r;
  for(const k of ['roll','pitch','yaw']){
    const s=saved[k],a=r[k];
    a.max=value(s?.max,a.max,10,1998);
    a.center=value(s?.center,Math.min(a.center,a.max),0,a.max);
    a.expo=value(s?.expo,a.expo,0,100);
  }
  r.throttle.mid=value(saved.throttle?.mid,50,10,90);
  r.throttle.expo=value(saved.throttle?.expo,0,0,100);
  r.deadband=value(saved.deadband,5,0,20);
  r.linked=saved.linked===true&&['center','max','expo'].every(k=>r.roll[k]===r.pitch[k]);
  return r;
}
export function angularRate(stick,axis,deadband=0){
  const dz=deadband*.01;
  const x=clamp((Math.abs(stick)-dz)/(1-dz),0,1),e=axis.expo*.01;
  return Math.sign(stick)*(axis.center*x+(axis.max-axis.center)*x*x*(1-e+e*x**4));
}
// Two quadratic segments meet at level hover. The fractional distance
// from hover is softened by the same expo on both sides of the stick.
export function throttleOutput(stick,curve){
  const mid=curve.mid*.01,e=curve.expo*.01;
  const delta=clamp(stick,0,1)-mid,x=delta/(delta<0?mid:1-mid);
  return HOVER+(x<0?HOVER:1-HOVER)*x*(1-e+e*Math.abs(x));
}
export function throttleStick(thrust,curve){
  const mid=curve.mid*.01,e=curve.expo*.01;
  const delta=clamp(thrust,0,1)-HOVER;
  if(!delta)return mid;
  const d=Math.abs(delta)/(delta<0?HOVER:1-HOVER);
  return mid+(delta<0?-mid:1-mid)*2*d/(1-e+Math.sqrt((1-e)**2+4*e*d));
}
