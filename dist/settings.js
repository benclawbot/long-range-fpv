import {loadRates} from './rates.js';
export const defaults={mode:'Acro',hour:8.25,fov:105,tilt:0,rates:loadRates(),pad:true,throttleMode:'Original',soundOn:true,props:.52,wind:.55,blur:.85,volume:.55,quality:'Adaptive',telemetry:true,target:60,fullscreen:true,site:0,track:null};
const key=i=>i?'fpv-slot-v1-'+i:'fpv-settings-v1';
export const CAMERA_TILT_RANGE=Object.freeze([-15,90]);
const ranges={hour:[5,20],fov:[80,125],tilt:CAMERA_TILT_RANGE,blur:[0,1.5],volume:[0,1],props:[0,1],wind:[0,1]};
export function settings(data){
  const s={...defaults,rates:loadRates(data?.rates,data?.rate)};
  if(!data||typeof data!=='object')return s;
  for(const [k,[min,max]] of Object.entries(ranges)){
    if(Number.isFinite(data[k]))s[k]=Math.max(min,Math.min(max,data[k]));
  }
  for(const k of ['telemetry','pad','soundOn','fullscreen'])if(typeof data[k]==='boolean')s[k]=data[k];
  if(Number.isInteger(data.site)&&data.site>=0&&data.site<=4)s.site=data.site;
  else if(Number.isFinite(data.site?.x)&&Number.isFinite(data.site?.z))s.site={x:data.site.x,z:data.site.z};
  if(typeof data.track==='string'&&/^[a-f0-9-]{36}$/.test(data.track))s.track=data.track;
  if(data.mode==='Assisted')s.mode='Assisted';
  if(data.throttleMode==='Hold')s.throttleMode='Hold';
  if(data.target===30)s.target=30;
  if(['High','Performance'].includes(data.quality))s.quality=data.quality;
  return s;
}
export function readSettings(slot){
  try{
    const raw=JSON.parse(localStorage.getItem(key(slot)));
    if(raw&&typeof raw==='object'&&!Array.isArray(raw))return settings(raw);
  }catch{}
  return slot?null:settings();
}
export function storeSettings(s,slot){
  try{
    const name=key(slot),value=JSON.stringify(settings(s));
    localStorage.setItem(name,value);
    return localStorage.getItem(name)===value;
  }catch{return false}
}
export function profiles(current,apply){
  const el=id=>document.getElementById(id);
  const list=el('slots'),load=el('loadSlot'),save=el('saveSlot'),status=el('saveStatus'),file=el('settingsFile');
  let confirm=null;
  function message(text,error=false){
    status.textContent=text;status.classList.toggle('problem',error);
  }
  function refresh(){
    confirm=null;save.textContent='Save settings';
    for(const row of list.options){
      const stored=readSettings(row.value);
      row.textContent='Slot '+row.value+' · '+(stored?stored.mode+' · '+stored.target+' FPS':'Empty');
    }
    load.disabled=!readSettings(list.value);
  }
  function reset(){
    refresh();message('Changes autosave here. Save a slot to keep a separate copy.');
  }
  try{const last=localStorage.getItem('fpv-active-slot');if(['1','2','3'].includes(last))list.value=last}catch{}
  list.onchange=()=>{try{localStorage.setItem('fpv-active-slot',list.value)}catch{}reset()};
  save.onclick=()=>{
    const i=list.value;
    if(readSettings(i)&&confirm!==i){
      confirm=i;save.textContent='Replace slot '+i;
      message('Tap again to replace the setup saved in slot '+i+'.');return;
    }
    const ok=storeSettings(current,i);refresh();
    message(ok?'Settings saved in slot '+i+' on this device.':'Storage unavailable. Export a settings file instead.',!ok);
  };
  load.onclick=()=>{
    const i=list.value,stored=readSettings(i);
    if(!stored){refresh();message('No settings in this slot.',true);return}
    const ok=apply(stored);refresh();
    message('Loaded slot '+i+(ok?'.':'. Autosave unavailable.'),!ok);
  };
  el('exportSettings').onclick=()=>{
    const body=JSON.stringify({game:'Long Range FPV',version:1,settings:settings(current)},null,2);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([body],{type:'application/json'}));
    link.download='long-range-fpv-settings.json';document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  el('importSettings').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];file.value='';if(!f)return;
    try{
      if(f.size>65536)throw Error();
      const data=JSON.parse(await f.text());
      if(data.game!=='Long Range FPV'||data.version!==1||!data.settings?.rates||
        !['Acro','Assisted'].includes(data.settings.mode))throw Error();
      const ok=apply(settings(data.settings));refresh();
      message(ok?'Imported settings. Saved slots are unchanged.':'Imported for this session. Autosave unavailable.',!ok);
    }catch{message('Choose a Long Range FPV settings JSON file.',true)}
  };
  reset();
  return ok=>{refresh();message(ok?'Current settings saved on this device.':'Autosave unavailable. Export a settings file instead.',!ok)};
}
