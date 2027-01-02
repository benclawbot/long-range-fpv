// Output resolution is independent of simulation/FOV and adaptive scene shading.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const HD=1920*1080,IRIS=2560000,QHD=2560*1440,UHD=3840*2160;
export function gpuClass(label){
 const s=String(label||'');
 if(/swiftshader|llvmpipe|software|basic render|warp/i.test(s))return 'software';
 if(/geforce|quadro|nvidia.*(?:rtx|gtx|titan)|radeon(?:\s*\(tm\))?\s+rx\s*\d{3,5}|intel.*arc\s*(?:\(tm\)\s*)?[ab]\d{3}/i.test(s))return 'discrete';
 if(/iris|intel.*(?:uhd|hd graphics|graphics)|radeon.*(?:[56789]\d{2}m|graphics)|apple|adreno|mali|powervr/i.test(s))return 'integrated';
 return 'unknown';
}
export function graphicsCaps(gl){
 let gpu='unknown',maxWidth=4096,maxHeight=4096;
 if(gl)try{
  const ext=gl.getExtension('WEBGL_debug_renderer_info');gpu=gpuClass(ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const size=gl.getParameter(gl.MAX_TEXTURE_SIZE),rb=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),vp=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const cap=v=>Number.isFinite(v)&&v>0?v:4096;
  maxWidth=Math.min(cap(size),cap(rb),cap(vp?.[0]));maxHeight=Math.min(cap(size),cap(rb),cap(vp?.[1]));
 }catch{}
 return {gpu,maxWidth,maxHeight};
}
export function graphicsPlan(width,height,dpr,mobile,quality,caps={},scale=1,soft=false){
 width=Math.max(1,Number(width)||1);height=Math.max(1,Number(height)||1);
 const area=width*height,native=clamp(Number(dpr)||1,.5,4),max=Math.min((caps.maxWidth||4096)/width,(caps.maxHeight||4096)/height);
 let budget,base,start=1,floor=1,tier=quality;
 if(soft){budget=126000;tier='software';base=Math.min(native,Math.sqrt(budget/area),max);start=quality==='High'||quality==='Ultra'?1:quality==='Performance'?.65:clamp(scale,.53,1);}
 else if(mobile){budget=1050000;tier='phone-'+quality;base=Math.min(native,Math.sqrt(budget/area),max);start=quality==='High'||quality==='Ultra'?1:quality==='Performance'?.65:clamp(scale,.53,1);}
 else{const discrete=caps.gpu==='discrete',software=caps.gpu==='software';
  budget=quality==='Performance'?HD:quality==='High'?HD:quality==='Ultra'?(discrete?UHD:IRIS):discrete?QHD:software?HD:IRIS;
  base=Math.min(native,Math.sqrt(budget/area),max);
  if(quality==='Adaptive'){floor=discrete?.67:software?.53:.63;start=clamp(scale,floor,1);tier=discrete?'Adaptive-discrete':'Adaptive-safe';}
  else if(quality==='Performance')start=.65;
  else tier=quality==='Ultra'?(discrete?'Ultra-native':'Ultra-safe'):'High-1080p';
 }
 if(mobile||soft||quality==='Performance')base=Math.min(max,base*start*(mobile&&(quality==='High'||quality==='Ultra')?1.1:1)); // no increased phone/preset presentation bandwidth
 const scene=mobile||soft||quality==='Performance'?1:start;
 return {tier,floor:(mobile||soft)?.53:floor,scale:start,width:Math.min(caps.maxWidth||4096,Math.max(1,Math.floor(width*base))),height:Math.min(caps.maxHeight||4096,Math.max(1,Math.floor(height*base))),sceneWidth:Math.max(1,Math.floor(width*base*scene)),sceneHeight:Math.max(1,Math.floor(height*base*scene))};
}
// Adaptive only: reversible, sustained resolution trials, rejecting CPU-limited
// reductions and stale/disjoint query comparisons. Phone keeps lower floor.
export class GraphicsBudget{
 constructor(){this.reset(0,false,60);}
 reset(now,mobile,target){this.scale=mobile&&target===60?.88:1;this.resetWindow(now);}
 resetWindow(now){this.warm=now+2200;this.last=now;this.cool=now;this.samples=[];this.slow=0;this.fast=0;this.trial=null;this.rejected=null;this.reason='warmup';}
 observe(now,delta,target,active,gpu,floor=.63){
  if(!active||!Number.isFinite(delta)||delta<=0)return this.scale;
  this.samples.push(delta);if(this.samples.length>30)this.samples.shift();
  if(now<this.warm||now-this.last<500||this.samples.length<5)return this.scale;
  const elapsed=Math.min(1,(now-this.last)/1000);this.last=now;
  const present=this.samples.reduce((a,b)=>a+b,0)/this.samples.length;
  const period=1000/target,valid=gpu?.count>=3&&Number.isFinite(gpu.p90)&&gpu.p90>0;
  const metric=valid?gpu.p90:present;
  if(this.trial){const tr=this.trial;if(now-tr.at<1000)return this.scale;
   if(tr.gpu&&!valid&&now-tr.at<3500)return this.scale;
   const comparable=!tr.gpu||valid;const value=tr.gpu&&valid?gpu.p90:present;
   tr.values.push({value,present,comparable});if(tr.values.length<3)return this.scale;
   const comparableValues=tr.values.filter(x=>x.comparable),p=tr.values.reduce((a,x)=>a+x.present,0)/tr.values.length;
   const v=comparableValues.reduce((a,x)=>a+x.value,0)/Math.max(1,comparableValues.length);
   const useful=tr.direction<0?((comparableValues.length&&v<=tr.metric*.94)||p<=tr.present*.94):(comparableValues.length&&v<=Math.max(tr.metric*1.16,period*.9)&&p<=Math.max(tr.present*1.12,period*1.13));
   this.trial=null;this.slow=this.fast=0;this.cool=now+(useful?1800:8000);
   if(!useful){this.scale=tr.before;this.rejected={metric:tr.metric,present:tr.present,gpu:tr.gpu,direction:tr.direction,before:tr.before};this.reason='trial rollback';}
   else {this.rejected=null;this.reason='trial accepted';}return this.scale;
  }
  if(valid&&gpu.p90<period*.79&&present>period*1.23){this.slow=this.fast=0;this.reason='CPU/presentation limited';return this.scale;}
  if(now<this.cool)return this.scale;
  const slow=valid?gpu.p90>period*1.06&&(present>period*1.08||gpu.p90>period*1.18):present>period*1.22;
  const fast=valid?gpu.p90<period*.69&&present<=period*1.10:present<=period*1.08;
  this.slow=slow?this.slow+elapsed:0;this.fast=fast?this.fast+elapsed:0;
  const direction=this.slow>=1.25?-1:this.fast>=4?1:0;if(!direction)return this.scale;
  const before=this.scale,next=clamp(before*(direction<0?.90:1.065),floor,1);if(Math.abs(next-before)<.005)return this.scale;
  const r=this.rejected;if(r&&r.direction===direction&&r.gpu===valid&&Math.abs(r.before-before)<.007&&!(direction<0?(metric>r.metric*1.2||present>r.present*1.2):metric<r.metric*.85)){this.reason='rejected scale until workload changes';this.slow=this.fast=0;return this.scale;}
  this.scale=next;this.trial={at:now,before,direction,metric,present,gpu:valid,values:[]};this.reason=direction<0?'load trial down':'headroom trial up';this.slow=this.fast=0;this.samples=[];return this.scale;
 }
}
// Graphics-only sidecar; original FPV settings, saved flight profiles and
// input/dynamics files remain byte-for-byte unchanged.
export function readVisualPreferences(storage){
 try{storage??=globalThis.localStorage;const r=JSON.parse(storage?.getItem('fpv-visuals-v21')||'null');return {ultra:r?.ultra===true,grade:r?.grade==='Filmic'?'Filmic':'Neutral'};}catch{return {ultra:false,grade:'Neutral'};}
}
export function saveVisualPreferences(p,storage){try{storage??=globalThis.localStorage;storage?.setItem('fpv-visuals-v21',JSON.stringify({ultra:p.ultra===true,grade:p.grade==='Filmic'?'Filmic':'Neutral'}));return !!storage;}catch{return false;}}
export function graphicsQuality(base,prefs){return base==='High'&&prefs?.ultra?'Ultra':base;}
