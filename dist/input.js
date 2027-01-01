// Browser-game input arbitration only. The original Mode 2 mapping stays
// unchanged; game physics and the existing Acro rate functions are not edited.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export const axisValue=x=>Number.isFinite(x)?clamp(x,-1,1):0;
export function gamepadAxes(axes){
  return {yaw:axisValue(axes[0]),lift:-axisValue(axes[1])||0,
    roll:axisValue(axes[2]),pitch:-axisValue(axes[3])||0};
}
function centerDeadzone(x,d=.065){return Math.abs(x)<=d?0:Math.sign(x)*(Math.abs(x)-d)/(1-d);}
export function composeInput({keys,sticks,pad,mode='Acro',throttleMode='Original',padThrottle=true}){
  const has=c=>keys.has(c)?1:0;
  const fine=(has('ShiftLeft')||has('ShiftRight'))?.35:1;
  const acro=mode==='Acro',left=sticks[0],right=sticks[1];
  const stick=(v,axis,k)=>{
    const x=axisValue(v.pointer!=null?v[k]:pad?.[axis]);
    return !acro&&Math.abs(x)<.065?0:x;
  };
  const y=stick(left,'lift','y'),delta=has('KeyW')-has('KeyS');
  if(delta||left.pointer!=null)padThrottle=false;
  else if(pad&&Math.abs(pad.lift)>.09)padThrottle=true;
  // The original game used absolute left-stick travel. Keep this default.
  // Optional Hold throttle gives a spring-centred controller the same
  // persistent in-game throttle position as touch and keyboard.
  const hold=acro&&throttleMode==='Hold';
  const lever=left.pointer!=null||(!hold&&pad&&padThrottle&&!delta);
  let lift=clamp(y+delta,-1,1);
  // Never let the inactive controller move keyboard throttle. A neutral
  // spring stick in Hold mode does not slowly change the existing setting.
  if(delta)lift=delta;
  else if(hold&&left.pointer==null)lift=pad?centerDeadzone(y):0;
  else if(acro&&left.pointer==null&&!padThrottle)lift=0;
  return {padThrottle,input:{
    yaw:clamp(stick(left,'yaw','x')+fine*(has('KeyD')-has('KeyA')),-1,1),
    lift,absolute:lever?(y+1)*.5:undefined,
    pitch:clamp(stick(right,'pitch','y')+fine*(has('ArrowUp')-has('ArrowDown')),-1,1),
    bank:clamp(stick(right,'roll','x')+fine*(has('ArrowRight')-has('ArrowLeft')),-1,1)
  }};
}
