// Purely fictional optical presentation preferences. No flight data,
// radio simulation, controller mapping or camera-matrix changes.
export const CAMERA_LOOKS=Object.freeze(['Digital HD','Analog film','Recorded wide']);
export const APPEARANCE_KEY='fpv-camera-appearance-v1';
export function cameraAppearance(data){
 const mode=CAMERA_LOOKS.includes(data?.mode)?data.mode:CAMERA_LOOKS[0];
 return {mode,hideReadouts:data?.hideReadouts===true};
}
export function readAppearance(storage){
 try{return cameraAppearance(JSON.parse((storage??globalThis.localStorage)?.getItem(APPEARANCE_KEY)||'null'));}catch{return cameraAppearance();}
}
export function writeAppearance(value,storage){
 try{const shelf=storage??globalThis.localStorage;if(!shelf)return false;shelf.setItem(APPEARANCE_KEY,JSON.stringify(cameraAppearance(value)));return true;}catch{return false;}
}
export function applyAppearance(opt,state,{software=false,reduced=false}={}){
 state=cameraAppearance(state);
 opt.cameraLook=software?0:CAMERA_LOOKS.indexOf(state.mode);
 opt.cameraMotion=reduced?0:1;
 return {mode:CAMERA_LOOKS[opt.cameraLook],clean:!software&&opt.cameraLook===2&&state.hideReadouts,analog:opt.cameraLook===1};
}
export function createCameraAppearance(opt,el,onChange){
 let state=readAppearance(),soft=false;
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
 const select=el('cameraLook'),clean=el('cameraClean'),hint=el('cameraLookHint'),row=el('cameraCleanRow');
 function sync(software=soft){
  soft=software;const a=applyAppearance(opt,state,{software:soft,reduced:!!reduced?.matches});
  if(select){select.value=state.mode;select.disabled=soft;}
  if(clean){clean.checked=state.hideReadouts;clean.disabled=soft||opt.cameraLook!==2;}
  if(row)row.hidden=soft||opt.cameraLook!==2;
  if(hint)hint.textContent=soft?'Digital view on this renderer. Other looks require WebGL2.':
    opt.cameraLook===1?'Simulated vintage video texture, not a radio or connectivity indicator.':
    opt.cameraLook===2?'Clean wide-angle video look. Hide readouts only when recording.':'Original clean flight view.';
  const hud=el('hud');
  if(hud){hud.classList.toggle('cameraAnalogLook',a.analog);hud.classList.toggle('cameraCleanLook',a.clean);}
  return a;
 }
 if(select)select.onchange=()=>{state=cameraAppearance({...state,mode:select.value});writeAppearance(state);sync();onChange?.();};
 if(clean)clean.onchange=()=>{state=cameraAppearance({...state,hideReadouts:clean.checked});writeAppearance(state);sync();onChange?.();};
 reduced?.addEventListener?.('change',()=>{sync();onChange?.();});
 sync();return {sync,get state(){return {...state};}};
}
