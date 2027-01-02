// EXT_disjoint_timer_query_webgl2: actual asynchronous elapsed GPU queries.
// No read of QUERY_RESULT until QUERY_RESULT_AVAILABLE, no gl.finish/wait.
// Scope and data epochs prevent stale samples after a resize/context change.
const median=(a,p=.5)=>{if(!a.length)return null;const x=[...a].sort((u,v)=>u-v);return x[Math.min(x.length-1,Math.floor((x.length-1)*p))];};
export class GpuTimerQueries{
 constructor({maxPending=8,maxAgeMs=2000,sampleWindow=24}={}){
  this.maxPending=maxPending;this.maxAgeMs=maxAgeMs;this.sampleWindow=sampleWindow;this.gl=null;this.ext=null;this.active=null;this.pending=[];this.samples=new Map();this.epoch=0;this.disabled=false;this.disjoints=0;this.dropped=0;
 }
 attach(gl,force=false){
  if(this.gl===gl&&!force)return;
  this.clear();this.gl=gl;this.ext=null;this.disabled=false;this.epoch++;
  if(!gl||gl.isContextLost?.())return;
  try{
   const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
   if(!ext||!['createQuery','beginQuery','endQuery','getQueryParameter','deleteQuery','getParameter'].every(k=>typeof gl[k]==='function'))return;
   if(gl.getQuery&&Number(gl.getQuery(ext.TIME_ELAPSED_EXT,ext.QUERY_COUNTER_BITS_EXT))===0)return;
   this.ext=ext;
  }catch{this.ext=null;}
 }
 clear(){
  const gl=this.gl,ext=this.ext;
  if(this.active){try{if(!gl?.isContextLost?.())gl?.endQuery(ext.TIME_ELAPSED_EXT);}catch{}try{gl?.deleteQuery(this.active.q);}catch{}this.active=null;}
  for(const p of this.pending)try{gl?.deleteQuery(p.q);}catch{}
  this.pending.length=0;this.samples.clear();
 }
 invalidate(){this.clear();this.epoch++;}
 get supported(){return !!this.ext&&!this.disabled&&!this.gl?.isContextLost?.();}
 fail(){this.invalidate();this.disabled=true;}
 poll(gl,t){
  this.attach(gl);if(!this.supported||!this.pending.length)return;
  try{
   if(gl.getParameter(this.ext.GPU_DISJOINT_EXT)){this.disjoints++;this.invalidate();return;}
   const ready=[];
   while(this.pending.length){
    const p=this.pending[0];
    if(!gl.getQueryParameter(p.q,gl.QUERY_RESULT_AVAILABLE)){
     if(t-p.t>this.maxAgeMs){this.dropped+=this.pending.length;this.fail();}
     break;
    }
    this.pending.shift();
    try{
     const ms=Number(gl.getQueryParameter(p.q,gl.QUERY_RESULT))/1e6;
     if(Number.isFinite(ms)&&ms>0&&ms<2000&&p.epoch===this.epoch)ready.push({...p,ms,tReceived:t});else this.dropped++;
    }finally{gl.deleteQuery(p.q);}
   }
   // A reset while obtaining available results invalidates the whole batch.
   if(!this.supported)return;
   if(ready.length&&gl.getParameter(this.ext.GPU_DISJOINT_EXT)){this.disjoints++;this.invalidate();return;}
   for(const p of ready){let a=this.samples.get(p.label);if(!a){a=[];this.samples.set(p.label,a);}a.push(p);if(a.length>this.sampleWindow)a.shift();}
  }catch{this.fail();}
 }
 begin(label,t){
  if(!this.supported||this.active||this.pending.length>=this.maxPending){if(this.supported)this.dropped++;return false;}
  let q=null;
  try{q=this.gl.createQuery();if(!q)return false;this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT,q);this.active={q,label,t,epoch:this.epoch};return true;}
  catch{if(q)try{this.gl.deleteQuery(q);}catch{}this.fail();return false;}
 }
 end(){
  if(!this.active)return;
  const p=this.active;this.active=null;
  try{this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.pending.push(p);}
  catch{try{this.gl.deleteQuery(p.q);}catch{}this.fail();}
 }
 measure(label,t,work){
  const owned=this.begin(label,t);
  try{return work();}finally{if(owned)this.end();}
 }
 recent(label,t,age=1500){
  const a=(this.samples.get(label)||[]).filter(x=>x.epoch===this.epoch&&t-x.t<=age);
  const times=a.map(x=>x.ms);
  return {count:a.length,p50:median(times),p90:median(times,.90),last:a.at(-1)?.ms??null};
 }
 status(t=performance.now()){
  const labels={};for(const k of this.samples.keys())labels[k]=this.recent(k,t,5000);
  return {supported:this.supported,pending:this.pending.length,epoch:this.epoch,disjoints:this.disjoints,dropped:this.dropped,labels};
 }
}
