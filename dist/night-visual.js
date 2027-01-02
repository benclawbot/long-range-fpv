// A scenic night option is independent of flight-control settings and save
// slots. The original 05:00–20:00 range and camera/input remain unchanged.
export const NIGHT_HOUR=22;
const KEY='fpv-night-visual-v21';
export function loadNightVisual(storage=globalThis.localStorage){
 try{return storage?.getItem(KEY)==='on';}catch{return false;}
}
export function saveNightVisual(on,storage=globalThis.localStorage){
 try{storage?.setItem(KEY,on?'on':'off');return true;}catch{return false;}
}
export function scenicHour(hour,night){return night===true?NIGHT_HOUR:hour;}
export function nightRenderOptions(options,night){return night===true?{...options,hour:NIGHT_HOUR}:options;}
