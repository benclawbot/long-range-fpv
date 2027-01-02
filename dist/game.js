import {graphicsCaps,graphicsPlan,GraphicsBudget,readVisualPreferences,saveVisualPreferences,graphicsQuality} from './graphics-budget.js';
import {throttleStick,throttleOutput} from './rates.js';
import {profiles,readSettings,settings,storeSettings} from './settings.js?v=15';
import {FlightClock,FrameBudget} from './timing.js?v=15';
import {audioFile,pruneAudio} from './localAudio.js?v=15';
import {tuner,profileName} from './tuner.js';
import {controller} from './controller.js?v=15';
import {audioEngine} from './audio.js';
import {sites,Drone,clamp,loadWorld,launchHeight,customSite} from './world.js';
import {webRenderer} from './render.js?v=21';
import {mapView} from './map.js';
import {loadNightVisual,saveNightVisual,scenicHour,nightRenderOptions} from './night-visual.js';
import {prepareColorPilot,mountColorPilotSettings} from './texture-pilot.js';
import {createCameraAppearance} from './camera-look.js?v=21';
const $=id=>document.getElementById(id);
const icons={
  audio:'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 5q7 7 0 14',
  muted:'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  controls:'M8 6h8q4 0 5 6l1 5q0 4-4 2l-3-3H9l-3 3q-4 2-4-2l1-5q1-6 5-6Z M6 11h5m-2.5-2.5v5 M15 12h.5M17 10h.5',
  settings:'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h5m4 0h9 M7 4h4v4H7zM14 10h4v4h-4zM8 16h4v4H8z',
  expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  mountain:'M2 19 10 4l5 9 3-5 5 11zm5-9 3 2 3-2',
  sun:'M12 2v2m0 16v2m10-10h-2M4 12H2m3-7 1.5 1.5M19 19l-1.5-1.5M19 5l-1.5 1.5M5 19l1.5-1.5 M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  fly:'M3 11 21 3l-8 18-2-8z',
  map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
  close:'M6 6l12 12M18 6 6 18',pause:'M8 5v14M16 5v14',
  reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7'
};
function icon(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
}
for(const [key,name]of Object.entries({sound:'audio',help:'controls',settings:'settings',expand:'expand',fit:'expand',full:'expand',pause:'pause',return:'reset'}))$(key).innerHTML=icon(name);
$('openMap').innerHTML=icon('map')+'Launch map';
$('fly').innerHTML=icon('fly')+'Fly now';
for(const b of document.querySelectorAll('.close')){
  b.innerHTML=icon('close');b.onclick=()=>b.closest('dialog').close();
}
const mobile=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
const opt=readSettings();let nightVisual=loadNightVisual();
const timer=new FlightClock(),budget=new FrameBudget();
budget.reset(mobile,opt.target);
const graphicsBudget=new GraphicsBudget(),visualPrefs=readVisualPreferences();let caps=graphicsCaps(null),lastGraphics=null;
const profilePasses=new URLSearchParams(location.search).get('gpuPasses')==='1';
function resetGraphics(restart=false){if(restart)graphicsBudget.resetWindow(performance.now());else graphicsBudget.reset(performance.now(),mobile,opt.target);render?.resetGpuTimers?.();}
let selected=sites[0],pending=selected,drone,render,ready=false,playing=false,paused=false;
let progress=0,queued=false,soft=false,animation=0,lastHud=-Infinity;
$('mini').inert=true;
const canvas=$('flight');
const cameraAppearance=createCameraAppearance(opt,$,()=>{if(paused&&!draggingTilt)draw();});
const mini=mapView($('mini'),$('pins'),true,setSite,()=>selected);
const atlas=mapView($('atlas'),$('atlasPins'),false,setPending,()=>pending);
const timeLabel=v=>String(Math.floor(v)).padStart(2,'0')+':'+String(Math.round(v%1*60)).padStart(2,'0');
function alt(site){return ready?Math.round(launchHeight(site)).toLocaleString('en-US')+' m ASL':'Loading terrain'}
function restoreLaunch(){
  if(typeof opt.site==='number')setSite(sites[opt.site],false);
  else if(ready)setSite(customSite(opt.site.x,opt.site.z),false);
  else setSite(sites[0],false);
}
function setSite(site,persist=true){
  selected=site;
  const n=sites.indexOf(site)+1;
  if(persist){opt.site=n?n-1:{x:site.x,z:site.z};storeSettings(opt)}
  $('location').textContent=site.name;
  $('hero').style.backgroundImage='url(media/'+(n||'map')+'.webp)';
  $('elevation').innerHTML=icon('mountain')+alt(site);
  mini.center();
}
function setPending(site){
  pending=site;
  $('point').textContent=site.name+' · '+alt(site);
  atlas.draw();
}
function openMap(){
  if(!ready){notify('Terrain is loading · '+Math.round(progress*100)+'%');return}
  $('mapDialog').showModal();
  atlas.focus();
  setPending(selected);
}
$('openMap').onclick=$('expand').onclick=openMap;
$('zoomIn').onclick=()=>atlas.setZoom(1.65);
$('zoomOut').onclick=()=>atlas.setZoom(1/1.65);
$('fit').onclick=()=>atlas.center();
$('choose').onclick=()=>{setSite(pending);$('mapDialog').close()};
let toast;
function notify(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toast);toast=setTimeout(()=>$('toast').hidden=true,3200);
}
const sound=audioEngine(opt,notify);
const previewStick=tuner(opt,syncOptions);
function applySetup(saved){
  Object.assign(opt,saved);
  restoreLaunch();restoreTrack();
  budget.reset(mobile,opt.target);resetGraphics();
  if(opt.soundOn)sound.unlock();
  return syncOptions();
}
const savedStatus=profiles(opt,applySetup);
function audioState(){
  $('sound').innerHTML=icon(opt.soundOn?'audio':'muted');
  $('sound').setAttribute('aria-pressed',String(opt.soundOn));
  $('soundOn').checked=opt.soundOn;
  sound.sync();
}
$('sound').onclick=()=>{
  if(sound.blocked()&&opt.soundOn){sound.unlock();return}
  opt.soundOn=!opt.soundOn;if(opt.soundOn)sound.unlock();syncOptions();
};
$('soundOn').onchange=()=>{opt.soundOn=$('soundOn').checked;if(opt.soundOn)sound.unlock();syncOptions()};
$('customAudio').onclick=()=>$('songFile').click();
let activeTrack=null,trackRequest=0;
function writingMusic(busy){$('saveSlot').disabled=$('exportSettings').disabled=busy}
async function restoreTrack(){
  const request=++trackRequest;
  writingMusic(false);
  if(activeTrack===opt.track)return;
  if(!opt.track){activeTrack=null;sound.select(null,true);return}
  const file=await audioFile(opt.track).catch(()=>null);
  if(request!==trackRequest)return;
  if(file){activeTrack=opt.track;sound.select(file,true)}
  else{
    activeTrack=null;sound.select(null,true);
    $('track').textContent='Choose your local audio again on this device. Using Snowline to Surf.';
  }
}
$('songFile').onchange=async()=>{
  const pick=$('songFile'),file=pick.files[0];if(!file)return;
  const request=++trackRequest;
  pick.value='';sound.select(file);activeTrack='session';
  writingMusic(true);
  $('track').textContent=file.name+' · Saving on this device…';
  let id,ok=false;
  try{id=crypto.randomUUID();await audioFile(id,file);ok=true}catch{}
  if(request!==trackRequest)return;
  writingMusic(false);
  opt.track=ok?id:null;
  if(ok){activeTrack=id;$('track').textContent=file.name}
  else $('track').textContent=file.name+' · Local audio unavailable after reload';
  if(syncOptions()&&ok)pruneAudio();
};
$('builtIn').onclick=()=>{
  trackRequest++;writingMusic(false);opt.track=activeTrack=null;sound.select(null);
  if(syncOptions())pruneAudio();
};
const pct=v=>Math.round(v*100)+'%';
const format={hour:timeLabel,fov:v=>v+'°',tilt:v=>v===0?'0° level':Math.abs(v)+'° '+(v>0?'up':'down'),props:pct,wind:pct,blur:v=>Math.round(v*100)+'%',volume:v=>Math.round(v*100)+'%'};
function syncOptions(){
  for(const key in format){
    $(key).value=opt[key];
    $(key).previousElementSibling.value=format[key](opt[key]);
  }
  for(const n of [30,60]){
    const btn=$('fps'+n);
    btn.classList.toggle('active',n===opt.target);btn.setAttribute('aria-pressed',String(n===opt.target));
  }
  $('autoFull').checked=opt.fullscreen;
  $('pad').checked=opt.pad;
  $('hoverMark').textContent=opt.rates.throttle.mid+'%';
  $('presetName').textContent=profileName(opt.rates);
  $('quality').value=graphicsQuality(opt.quality,visualPrefs);$('displayGrade').value=visualPrefs.grade;$('telemetry').checked=opt.telemetry;
  $('instruments').hidden=!opt.telemetry;
  cameraAppearance.sync(soft||render?.cameraLooksSupported===false);
  $('mode').innerHTML=icon('controls')+opt.mode;
  $('nightVisual').checked=nightVisual;$('hour').disabled=nightVisual;
  $('clock').innerHTML=icon('sun')+timeLabel(scenicHour(opt.hour,nightVisual));
  $('acro').classList.toggle('active',opt.mode==='Acro');
  $('assist').classList.toggle('active',opt.mode==='Assisted');
  const day=clamp(Math.sin((scenicHour(opt.hour,nightVisual)-6)*Math.PI/12)*1.6+.28,.28,1);
  $('hero').style.filter='brightness('+day+') saturate('+(day*.6+.4)+') sepia('+((1-day)*.28)+')';
  audioState();
  const ok=storeSettings(opt);savedStatus(ok);
  if(paused&&!draggingTilt)draw();
  return ok;
}
for(const key in format)$(key).oninput=()=>{opt[key]=+$(key).value;syncOptions()};
$('nightVisual').onchange=()=>{nightVisual=$('nightVisual').checked;saveNightVisual(nightVisual);syncOptions()};
$('defaults').addEventListener('click',()=>{nightVisual=false;saveNightVisual(false);},{capture:true});
// Use the same projection and attitude as flight, with physics frozen.
let previewTimer,previewFrame,draggingTilt=false;
function endTilt(){
  clearTimeout(previewTimer);
  cancelAnimationFrame(previewFrame);
  draggingTilt=false;
  document.body.classList.remove('tilting');
  if(!playing)canvas.hidden=true;
}
function previewTilt(){
  if(!ready||!$('preferences').open)return;
  clearTimeout(previewTimer);
  cancelAnimationFrame(previewFrame);
  previewFrame=requestAnimationFrame(()=>{
    canvas.hidden=false;
    document.body.classList.add('tilting');
    if(!paused)draw(new Drone(selected,opt.mode));
    else draw();
  });
  if(!draggingTilt)previewTimer=setTimeout(endTilt,1050);
}
$('tilt').onpointerdown=e=>{
  $('tilt').setPointerCapture(e.pointerId);
  draggingTilt=true;
  previewTilt();
};
$('tilt').onlostpointercapture=()=>{draggingTilt=false;previewTilt()};
$('tilt').addEventListener('input',previewTilt);
$('preferences').addEventListener('close',endTilt);
$('telemetry').oninput=()=>{opt.telemetry=$('telemetry').checked;syncOptions()};
$('quality').onchange=()=>{const q=$('quality').value;visualPrefs.ultra=q==='Ultra';opt.quality=q==='Ultra'?'High':q;saveVisualPreferences(visualPrefs);budget.reset(mobile,opt.target);resetGraphics();syncOptions()};
$('displayGrade').onchange=()=>{visualPrefs.grade=$('displayGrade').value;saveVisualPreferences(visualPrefs);syncOptions()};
$('pad').onchange=()=>{opt.pad=$('pad').checked;syncOptions()};
$('defaults').onclick=()=>applySetup(settings());
for(const target of [30,60])$('fps'+target).onclick=()=>{
  opt.target=target;budget.reset(mobile,target);resetGraphics();syncOptions();
};
$('acro').onclick=()=>{opt.mode='Acro';syncOptions()};
$('assist').onclick=()=>{opt.mode='Assisted';syncOptions()};
$('help').onclick=$('pauseHelp').onclick=()=>$('controls').showModal();
$('settings').onclick=$('pauseSettings').onclick=()=>$('preferences').showModal();
$('clock').onclick=()=>{$('preferences').showModal();$('hour').focus()};
$('mode').onclick=()=>{opt.mode=opt.mode==='Acro'?'Assisted':'Acro';syncOptions()};
$('autoFull').onchange=()=>{opt.fullscreen=$('autoFull').checked;syncOptions()};
const fullRoot=document.documentElement,installedFull=matchMedia('(display-mode: fullscreen)');
const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement||installedFull.matches);
function fullLabel(){
  const native=!!(document.fullscreenElement||document.webkitFullscreenElement);
  $('full').hidden=$('pauseFull').hidden=installedFull.matches&&!native;
  if(isFull())$('fullNote').hidden=true;
  const label=isFull()?'Exit full screen':'Full screen';
  $('pauseFull').textContent=label;
  $('full').title=label;$('full').setAttribute('aria-label',label);
}
fullLabel();
installedFull.addEventListener?.('change',fullLabel);
document.addEventListener('fullscreenchange',fullLabel);
document.addEventListener('webkitfullscreenchange',fullLabel);
async function fullscreen(enter,automatic=false){
  if(isFull()===enter)return;
  try{
    if(enter){
      if(fullRoot.requestFullscreen)await fullRoot.requestFullscreen({navigationUI:'hide'});
      else if(fullRoot.webkitRequestFullscreen)await fullRoot.webkitRequestFullscreen();
      else throw Error();
    }else await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    fullLabel();
  }catch{
    if(enter)$('fullNote').hidden=false;
    if(!automatic&&!paused)notify('Full screen is unavailable in this browser');
  }
}
$('full').onclick=$('pauseFull').onclick=()=>fullscreen(!isFull());
const keys=new Set(),sticks=[{x:0,y:0},{x:0,y:0}];
function resetInput(){
  keys.clear();for(const v of sticks){v.x=0;v.y=0;v.pointer=null}
  updateSticks();
}
function updateSticks(){
  sticks.forEach((v,i)=>{
    const k=$(i?'right':'left').firstElementChild;

    let y=v.y;
    if(!i&&opt.mode==='Acro'&&drone&&v.pointer==null)y=2*throttleStick(drone.throttle,opt.rates.throttle)-1;
    if(v.drawX===v.x&&v.drawY===y)return;
    v.drawX=v.x;v.drawY=y;
    k.style.transform='translate('+(-50+v.x*150)+'%,'+(-50-y*150)+'%)';
  });
}
sticks.forEach((v,i)=>{
  const pad=$(i?'right':'left');
  function move(e){
    if(e.pointerId!==v.pointer)return;
    const box=v.box;
    v.x=clamp(((e.clientX-box.left)/box.width-.5)/.42,-1,1);
    v.y=clamp((.5-(e.clientY-box.top)/box.height)/.42+v.offset,-1,1);
    if(!i&&opt.mode==='Acro'&&drone)drone.throttle=throttleOutput((1+v.y)*.5,opt.rates.throttle);
    updateSticks();
  }
  pad.onpointerdown=e=>{
    if(v.pointer!=null)return;
    pad.setPointerCapture(e.pointerId);v.pointer=e.pointerId;
    v.box=pad.getBoundingClientRect();v.offset=0;
    if(!i&&opt.mode==='Acro'&&drone){
      const held=throttleStick(drone.throttle,opt.rates.throttle)*2-1;
      const y=(.5-(e.clientY-v.box.top)/v.box.height)/.42;
      if(Math.abs(y-held)<.30&&Math.abs(y)<.98)v.offset=held-y;
    }
    move(e);
  };
  pad.onpointermove=move;
  pad.onlostpointercapture=e=>{if(e.pointerId===v.pointer){v.x=v.y=0;v.pointer=null;updateSticks()}};
});
let padInput=null,padThrottle=true,padSpring=false;
// Standard gamepads spring to center; a radio transmitter normally has a physical throttle lever.
function padChanged(pad,previous){
  padThrottle=true;
  padSpring=pad?.mapping==='standard';
  const message=pad?'Connected · '+pad.id:'Press a joypad button to connect';
  for(const status of document.querySelectorAll('.padStatus')){
    status.textContent=message;status.classList.toggle('connected',!!pad);
  }
  if(!opt.pad)return;
  if(previous&&playing&&!paused){pause();$('padNotice').hidden=false}
  else if(pad)notify('Joypad connected · Mode 2');
  else notify('Joypad disconnected');
}
function padPress(action){
  if(!opt.pad)return;
  const dialogs=[...document.querySelectorAll('dialog[open]')];
  const top=dialogs.at(-1);
  if(top&&top!==$('paused')||$('rateDialog').open||$('controls').open||$('preferences').open){
    if(action==='back'){
      for(const name of ['rateDialog','controls','preferences','mapDialog'])if($(name).open){$(name).close();break}
    }
    return;
  }
  if(playing){
    if(action==='start'||action==='back'){if(paused)run();else pause()}
    else if(action==='fly'&&paused)run();
    else if(action==='reset')start();
  }else if(action==='fly'||action==='start')start();
  else if(action==='next'||action==='previous'){
    setSite(sites[(Math.max(0,sites.indexOf(selected))+(action==='next'?1:-1)+sites.length)%sites.length]);
  }
}
const pollPad=controller(padChanged,padPress);
function updatePad(){
  const active=pollPad();
  padInput=opt.pad?active:null;
  previewStick(padInput);
  requestAnimationFrame(updatePad);
}
if(navigator.getGamepads)requestAnimationFrame(updatePad);
function controls(){
  const key=c=>keys.has(c)?1:0;
  const fine=(keys.has('ShiftLeft')||keys.has('ShiftRight')) ? .35 : 1;
  const pad=padInput,acro=opt.mode==='Acro';
  const stick=(i,axis,k)=>{
    const x=sticks[i].pointer!=null?sticks[i][k]:(pad?.[axis]??0);
    return !acro&&Math.abs(x)<.065?0:x;
  };
  const y=stick(0,'lift','y'),delta=key('KeyW')-key('KeyS');
  const touching=sticks[0].pointer!=null;
  if(delta||touching)padThrottle=false;
  else if(pad&&Math.abs(pad.lift)>.09)padThrottle=true;
  const spring=acro&&padSpring;
  const lever=touching||pad&&padThrottle&&!spring&&!delta;
  // In Acro a spring-centered stick adjusts the held throttle, not a hover setpoint.
  // Use a dead zone to prevent neutral-axis drift. Physical radio and touch remain absolute.
  const lift=touching?y:delta?delta:spring?(Math.abs(y)>.09?Math.sign(y)*(Math.abs(y)-.09)/.91:0):pad&&padThrottle?y:0;
  return {yaw:clamp(stick(0,'yaw','x')+fine*(key('KeyD')-key('KeyA')),-1,1),
    lift:clamp(acro?lift:y+delta,-1,1),
    absolute:lever?(y+1)*.5:undefined,
    pitch:clamp(stick(1,'pitch','y')+fine*(key('ArrowUp')-key('ArrowDown')),-1,1),
    bank:clamp(stick(1,'roll','x')+fine*(key('ArrowRight')-key('ArrowLeft')),-1,1)};
}
let lastThrottlePercent=-1;
function updateThrottleGauge(){
  if(!drone)return;
  const percent=Math.round(clamp(Number.isFinite(drone.throttle)?drone.throttle:0,0,1)*100);
  if(percent===lastThrottlePercent)return;
  lastThrottlePercent=percent;
  $('throttleValue').firstChild.nodeValue=String(percent);
  $('throttleArc').setAttribute('stroke-dashoffset',String(100-percent));
  $('throttleGauge').setAttribute('aria-valuenow',String(percent));
  $('throttleGauge').setAttribute('aria-valuetext',percent+' percent');
}
function draw(subject=drone){
  const aspect=innerWidth/innerHeight;
  const quality=graphicsQuality(opt.quality,visualPrefs);
  const plan=graphicsPlan(innerWidth,innerHeight,devicePixelRatio,mobile,quality,caps,soft?budget.scale:graphicsBudget.scale,soft);
  const {width,height,sceneWidth,sceneHeight}=plan;
  const prev=lastGraphics;lastGraphics=plan;
  if(prev&&(prev.width!==width||prev.height!==height||prev.tier!==plan.tier)&&((prev.scale===plan.scale)||prev.tier!==plan.tier))resetGraphics(true);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  render(subject.view(opt,aspect),timer.time,nightRenderOptions({...opt,quality,displayGrade:visualPrefs.grade},nightVisual),quality==='High'||quality==='Ultra'?1.1:plan.scale,{width:sceneWidth,height:sceneHeight,profilePasses});
}
function loop(now){
  if(!playing||paused)return;
  animation=requestAnimationFrame(loop);
  const target=opt.target,delta=timer.frame(now,target);
  if(!delta)return;
  timer.advance(drone,delta,controls(),opt);
  updateThrottleGauge();
  sound.update(drone);draw();
  budget.record(delta,target,soft&&opt.quality==='Adaptive');
  if(!soft&&opt.quality==='Adaptive'&&lastGraphics)graphicsBudget.observe(now,delta,target,true,render.gpuTimers?.recent('frame',performance.now()),lastGraphics.floor);
  if(now-lastHud>=100){
    lastHud=now;
    $('edge').hidden=drone.edge>140&&drone.pos[1]<4600;
    if(opt.telemetry){
      $('airspeed').textContent=Math.round(drone.speed*3.6)+' km/h';
      $('heights').textContent=Math.round(drone.agl)+' m AGL · '+Math.round(drone.asl)+' m ASL';
      $('fps').textContent=opt.mode+'  ·  '+Math.round(drone.throttle*100)+'% THR'+(budget.fps?'  ·  '+budget.fps+' FPS':'')+(soft?'  ·  CPU':'');
    }
  }
  if(mobile&&sticks[0].pointer==null)updateSticks();
}
function run(){
  playing=true;paused=false;queued=false;
  $('padNotice').hidden=true;sound.flight(true);
  $('paused').close();
  $('home').hidden=true;
  canvas.hidden=$('hud').hidden=false;
  updateThrottleGauge();
  $('touch').hidden=!mobile;
  resetInput();
  timer.reset(performance.now());lastHud=-Infinity;budget.restart();resetGraphics();
  cancelAnimationFrame(animation);animation=requestAnimationFrame(loop);
}
function start(){
  if(!playing&&opt.fullscreen&&!isFull()&&!queued)fullscreen(true,true);
  if(!ready){queued=true;$('fly').textContent='Loading '+Math.round(progress*100)+'%';return}
  drone=new Drone(selected,opt.mode);
  updateThrottleGauge();
  if(!playing)budget.reset(mobile,opt.target);
  if(!playing||paused)run();
  else resetInput();
}
function pause(){
  if(!playing||paused)return;
  cancelAnimationFrame(animation);paused=true;render?.resetGpuTimers?.();sound.flight(false);resetInput();fullLabel();$('paused').showModal();
}
function exit(){
  cancelAnimationFrame(animation);playing=paused=false;sound.flight(false);$('paused').close();$('home').hidden=false;
  canvas.hidden=$('hud').hidden=true;setSite(selected);
}
$('fly').onclick=$('reset').onclick=$('return').onclick=start;
$('pause').onclick=pause;
$('resume').onclick=run;
$('exit').onclick=()=>{exit();openMap()};
$('paused').oncancel=e=>{e.preventDefault();run()};
window.addEventListener('keydown',e=>{
  if(e.repeat||!playing)return;
  if(paused){
    if(e.code==='KeyP'&&document.querySelectorAll('dialog[open]').length===1)run();
    return;
  }
  e.preventDefault();keys.add(e.code);
  if(e.code==='Escape'||e.code==='KeyP')pause();
  if(e.code==='KeyR')start();
  if(e.code==='KeyM'){exit();openMap()}
  if(e.code==='Space'){
    drone.level();
  }
});
window.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
canvas.onwebglcontextlost=e=>{e.preventDefault();pause()};
canvas.onwebglcontextrestored=()=>{const gl=canvas.getContext('webgl2');caps=graphicsCaps(gl);render=webRenderer(gl,mobile);resetGraphics();cameraAppearance.sync(render?.cameraLooksSupported===false)};
restoreLaunch();restoreTrack();syncOptions();
async function boot(){
  try{
    await loadWorld(p=>{progress=p;if(queued)$('fly').textContent='Loading '+Math.round(p*100)+'%'});
    const gl=canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false,powerPreference:'high-performance'});
    soft=!gl;caps=graphicsCaps(gl);resetGraphics();
    await prepareColorPilot(gl,mobile);
    render=gl?webRenderer(gl,mobile):(await import('./software.js')).software(canvas);
    mountColorPilotSettings(document,gl,mobile);
    const visualExperiments=$('visualExperiments');visualExperiments.hidden=mobile||!gl;
    for(const [id,param,key] of [['physicalAtmosphere','physicalAtmosphere','fpv-physical-atmosphere-v21'],['wideShadows','shadow21','fpv-wide-shadows-v21']]){
      const checkbox=$(id),q=new URLSearchParams(location.search),force=q.get(param);
      try{checkbox.checked=force==='1'||(force!=='0'&&localStorage.getItem(key)==='on');}catch{checkbox.checked=force==='1';}
      checkbox.onchange=()=>{try{localStorage.setItem(key,checkbox.checked?'on':'off');const url=new URL(location.href);url.searchParams.delete(param);history.replaceState(null,'',url);}catch{}$('visualExperimentStatus').textContent='Saved. Applies on the next game launch.';};
    }

    cameraAppearance.sync(soft||render?.cameraLooksSupported===false);
    ready=true;$('mini').inert=false;restoreLaunch();
    $('fly').innerHTML=icon('fly')+'Fly now';
    if(queued&&!document.querySelector('dialog[open]'))start();
    queued=false;
  }catch(error){
    console.error(error);
    $('elevation').textContent='Couldn’t load terrain';
    $('fly').textContent='Retry';
    $('fly').onclick=()=>location.reload();
  }
}
// Diagnostics are deliberately not a gameplay overlay. Actual GPU pass
// durations are only returned when the browser exposes a usable timer.
globalThis.__fpvGraphics=()=>({plan:lastGraphics,adaptive:{scale:graphicsBudget.scale,reason:graphicsBudget.reason},renderer:render?.diagnostics?.()||null});
boot();
