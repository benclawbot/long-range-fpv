// Scenic rendering only. Fixed offline ecological points, source LOD meshes,
// bounded instancing, no changes to the aircraft or collision surface.
export const forestAssets={ready:false};
async function inflate(file){const r=await fetch('media/'+file);if(!r.ok)throw Error(file);return new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()}
async function image(file){const im=new Image();im.src='media/'+file;await im.decode();return im}
// Sorted cell ranges index packed 8/12-byte records directly. Keeping almost
// a million objects in JS would be wasteful on integrated/shared memory GPUs.
function packedIndex(data,start,count,stride){
 const map=new Map();map.data=data;map.stride=stride;
 let previous=-1,range;
 for(let i=0;i<count;i++){
  const at=start+i*stride,x=data.getUint16(at,true),z=data.getUint16(at+2,true),species=data.getUint8(at+6),size=data.getUint8(at+7);
  if(species>2||!size||z>32767)throw Error('Forest record');
  const k=(z>>9)*128+(x>>9);if(k<previous)throw Error('Forest cell order');
  if(k!==previous){range={first:at,length:1};map.set(k,range);previous=k;}else range.length++;
 }
 return map;
}
function* forestRows(map,k){
 const range=map.get(k);if(!range)return;const data=map.data,stride=map.stride;
 // Also support compact test fixtures using plain record lists.
 if(!data){yield*range;return;}
 for(let i=0;i<range.length;i++){
  const at=range.first+i*stride,x=data.getUint16(at,true)*.5,z=data.getUint16(at+2,true)*.5,seed=data.getUint16(at+4,true)/65535,species=data.getUint8(at+6),h=data.getUint8(at+7)/8;
  if(stride===8)yield{x,z,seed,species,h};else{const count=data.getUint16(at+8,true);yield{x,z,seed,species,h,y:data.getUint16(at+10,true)-128,scale:Math.min(1.85,Math.max(1.,Math.sqrt(count)*.83)),count};}
 }
}
export async function loadForest(){
 try{
  const [meta,mesh,points,clusters,density,atlas,far]=await Promise.all([fetch('media/forest-meta.json').then(r=>r.json()),inflate('forest-mesh.dat'),inflate('forest-points.dat'),inflate('forest-clusters.dat'),fetch('media/forest-density.bin').then(r=>r.arrayBuffer()),image('forest-atlas.webp'),image('forest-far.webp')]);
  const groups=meta.clusters||[0,0];if(mesh.byteLength!==meta.vertices*48||points.byteLength!==meta.trees*8||clusters.byteLength!==(groups[0]+groups[1])*12||density.byteLength!==1024*512)throw Error('Forest pack size mismatch');
  const data=new DataView(points),coarse=new DataView(clusters),buckets=packedIndex(data,0,meta.trees,8),coarseBuckets=[packedIndex(coarse,0,groups[0],12),packedIndex(coarse,groups[0]*12,groups[1],12)];
  Object.assign(forestAssets,{ready:true,meta,mesh:new Float32Array(mesh),density:new Uint8Array(density),atlas,far,buckets,coarseBuckets,clusterBytes:clusters.byteLength,pointBytes:points.byteLength});
 }catch(error){console.warn('Scenic forest unavailable; retaining original landscape.',error);forestAssets.ready=false;}
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
function reliefAt(fields,x,z,d){
 if(d>1296)return 0;if(d<=36)return fields[0].sample(x,z);if(d>=312)return fields[2].sample(x,z)*(1-smooth(720,1296,d));
 const mid=fields[1].sample(x,z);if(d>210)return mix(mid,fields[2].sample(x,z),smooth(210,312,d));if(d>=75)return mid;return mix(fields[0].sample(x,z),mid,smooth(36,75,d));
}
// The same grid scale and relief caches as the visible land. Submerge the
// bottom of the trunk in the actual near triangle, not an unrelated height.
export function forestGround(x,z,view,n,ground,fields){
 const dx=x-view.pos[0],dz=z-view.pos[2],d=Math.hypot(dx,dz),extent=Math.max(Math.abs(dx),Math.abs(dz)),step=.375*2**Math.max(0,Math.ceil(Math.log2(Math.max(1,extent/(n*.375)))));
 const qx=Math.floor(x/step)*step,qz=Math.floor(z/step)*step,u=(x-qx)/step,v=(z-qz)/step;
 const at=(a,b)=>{const y=ground(a,b);return y+reliefAt(fields,a,b,Math.hypot(a-view.pos[0],b-view.pos[2]))*smooth(1,9,y)};
 const A=at(qx,qz),B=at(qx+step,qz),C=at(qx,qz+step),D=at(qx+step,qz+step);
 const triangle=u+v<=1?A+(B-A)*u+(C-A)*v:D+(C-D)*(1-u)+(B-D)*(1-v);
 // A conservative extra socket at morph transitions keeps trunks connected.
 return Math.min(at(x,z),triangle)-(.20+Math.min(1.15,step*.10));
}
// Two deterministic HLOD grids sample occupied 28m and 56m stands. Near
// instances stay individually rooted while far groups contribute their canopy
// coverage without requiring thousands of expensive authored leaf meshes.
const treeKey=(row,kind=0)=>kind*2147483648+(row.z*2|0)*65536+(row.x*2|0);
export const forestLimits=(low,quality)=>quality==='Performance'?[5,15,360,500]:low?[9,32,620,990]:[14,45,1000,1700];
export const forestHardLimits=[20,60,1200,2040];
export function selectForest(view,n,low,quality,ground,fields,buckets=forestAssets.buckets,coarseBuckets=forestAssets.coarseBuckets,hints,scopes={individual:true,clusters:true}){
 if(!buckets)return [];const perf=quality==='Performance',radius=perf?410:low?520:690,farBreak=perf?1180:low?1450:1750,farEnd=perf?2150:low?2750:3450,cam=view.pos;
 const [cx,,cz]=cam,rows=[],nearGroups=[],farGroups=[];
 function collect(source,min,max,kind,target){
  if(!source)return;
  const minX=Math.max(0,Math.floor((cx-max)/256)),maxX=Math.min(127,Math.floor((cx+max)/256)),minZ=Math.max(0,Math.floor((cz-max)/256)),maxZ=Math.min(63,Math.floor((cz+max)/256));
  for(let j=minZ;j<=maxZ;j++)for(let i=minX;i<=maxX;i++){
   const binX=(i+.5)*256-cx,binZ=(j+.5)*256-cz,binD=Math.hypot(binX,binZ);
   if(binD>max+182)continue;
   for(const row of forestRows(source,j*128+i)){
    const dx=row.x-cx,dz=row.z-cz,horizontal=Math.hypot(dx,dz);if(horizontal>max)continue;
    const key=treeKey(row,kind),prior=hints?.get(key);const y=row.y??ground(row.x,row.z),dy=y+row.h*.48-cam[1],d=Math.hypot(dx,dy,dz);if(y<15||d<min||d>max)continue;
    const forward=dx*view.f[0]+dy*view.f[1]+dz*view.f[2],right=dx*view.r[0]+dy*view.r[1]+dz*view.r[2],up=dx*view.u[0]+dy*view.u[1]+dz*view.u[2],margin=row.h*(row.scale||1.)+22+(prior!==undefined?8:0);
    if(forward< -margin||Math.abs(right)>forward*view.tx+margin||Math.abs(up)>forward*view.ty+margin)continue;
    const detail=row.h/Math.max(1,d)/Math.max(.60,view.ty);if(kind>0&&detail<.0016)continue;
    // A tree already using a more detailed LOD retains it until 15% beyond
    // the entry threshold. This prevents chatter around projected-size boundaries.
    const nearT=(low?.25:.19)*(prior===0?.85:prior===undefined?1:1.12),midT=(low?.095:.070)*(prior===0||prior===1?.85:prior===undefined?1:1.12);
    const lod=kind>0?3:detail>nearT&&d<(prior===0?138:120)?0:detail>midT&&d<(prior===0||prior===1?414:360)?1:2;
    // Stable world-space dithering makes transitions overlap without a hard frontier.
    let fade=kind===0?1-smooth(radius*.80,radius,d):kind===1?smooth(radius*.74,radius*.97,d)*(1-smooth(farBreak*.80,farBreak*1.07,d)):smooth(farBreak*.74,farBreak*.96,d)*(1-smooth(farEnd*.85,farEnd,d));
    if(fade<=0)continue;target.push({row,d,lod,fade,key,kind,score:d*(prior===lod?.94:1)});
   }
  }
 }
 if(scopes.individual)collect(buckets,0,radius,0,rows);
 if(scopes.clusters){collect(coarseBuckets?.[0],radius*.74,farBreak*1.07,1,nearGroups);collect(coarseBuckets?.[1],farBreak*.74,farEnd,2,farGroups);}
 rows.sort((a,b)=>a.score-b.score);nearGroups.sort((a,b)=>a.score-b.score);farGroups.sort((a,b)=>a.score-b.score);
 const limits=forestLimits(low,quality),used=[0,0,0,0],out=[];
 function append(q,k){used[k]++;const row=q.row;out.push({key:q.key,kind:q.kind,species:row.species,lod:k,x:row.x,z:row.z,h:row.h,root:forestGround(row.x,row.z,view,n,ground,fields),seed:row.seed,scale:row.scale||1,fade:q.fade,d:q.d});}
 for(const q of rows){let k=q.lod;while(k<3&&used[k]>=limits[k])k++;if(k===3)continue;append(q,k);}
 // Reserve coverage for distant slopes rather than let a single near valley
 // exhaust the entire budget. Spend unused slots in either band afterwards.
 const farReserve=Math.floor(limits[3]*.38);let farUsed=0,nearUsed=0;
 for(;nearUsed<nearGroups.length&&nearUsed<limits[3]-farReserve;nearUsed++)append(nearGroups[nearUsed],3);
 for(;farUsed<farGroups.length&&used[3]<limits[3];farUsed++)append(farGroups[farUsed],3);
 for(;nearUsed<nearGroups.length&&used[3]<limits[3];nearUsed++)append(nearGroups[nearUsed],3);
 return out;
}
// Temporal transitions retain the same world-space tree identity through all
// detailed LODs. A 0.52s transition is evaluated in the vertex shader (not a
// CPU rebuild per frame). The old and new representations receive disjoint
// complementary pixel masks, preserving depth writes without alpha sorting.
const transitionSeconds=.52,epsilon=1e-5;
const emptyWeights=()=>[0,0,0,0];
const weightsFor=row=>row?emptyWeights().map((_,k)=>k===row.lod?row.fade:0):emptyWeights();
const covered=w=>w.some(x=>x>epsilon);
function treeAt(state,time){
 const t=smooth(0,transitionSeconds,time-state.start);
 return {weights:state.from.map((v,i)=>mix(v,state.to[i],t)),root:mix(state.rootFrom,state.row.root,t),scale:mix(state.scaleFrom,state.row.scale,t)};
}
function interval(weights,k){let lo=0;for(let i=0;i<k;i++)lo+=weights[i];return [lo,lo+weights[k]];}
function makeState(row,from,to,start,rootFrom,scaleFrom,finished=false){
 const state={row,from,to,start,rootFrom,scaleFrom,finished,instances:[]};
 // Cache unchanged GPU records: only transitions actually retargeted or
 // completed allocate new instance attributes; no per-tree frame garbage.
 for(let k=0;k<4;k++)if(from[k]>epsilon||to[k]>epsilon)state.instances.push({...row,lod:k,mask:[...interval(from,k),...interval(to,k)],timing:[start,1/transitionSeconds,rootFrom,scaleFrom]});
 return state;
}
export class ForestTransitions{
 constructor(){this.states=new Map();this.next=Infinity;this.deferred=0;this.lastRows=null;}
 hints(scope='all'){const m=new Map();for(const [key,s] of this.states)if((scope==='all'||(scope==='near'?s.row.kind===0:s.row.kind!==0))&&covered(s.to))m.set(key,s.row.lod);return m;}
 reset(rows,time){this.states.clear();this.lastRows=rows;for(const row of rows){const w=weightsFor(row);this.states.set(row.key,makeState(row,w,w,time-transitionSeconds,row.root,row.scale,true));}}
 retarget(rows,time,limits,reset=false){
  if(reset){this.reset(rows,time);return this.instances(time);}
  const desired=this.lastRows===rows?null:new Set(rows.map(row=>row.key)),active=[0,0,0,0];this.lastRows=rows;this.deferred=0;
  for(let [key,s] of this.states){
    if(!s.finished&&time>=s.start+transitionSeconds-1e-6){if(!covered(s.to)){this.states.delete(key);continue;}
      // Surviving shader records already clamp to the destination. Preserve
      // them byte-for-byte; prune only completed outgoing LODs.
      s.instances=s.instances.filter(x=>s.to[x.lod]>epsilon);s.from=s.to;s.start=time-transitionSeconds;s.rootFrom=s.row.root;s.scaleFrom=s.row.scale;s.finished=true;}
    for(const x of s.instances)active[x.lod]++;
  }
  const room=limits[0]<=5?[3,7,90,150]:limits[0]<=9?[4,10,140,230]:[6,15,200,340],cap=limits.map((n,k)=>Math.min(forestHardLimits[k],n+room[k]));
  const change=(key,s,row)=>{
   const at=s?treeAt(s,time):{weights:emptyWeights(),root:row.root,scale:row.scale},target=weightsFor(row);
   const flags=[false,false,false,false];if(s)for(const old of s.instances)flags[old.lod]=true;
   // Never drop visible instances to make room for a new LOD. If the overlap
   // headroom is full, wait for one of the old fades to finish, then retry.
   for(let k=0;k<4;k++)if((at.weights[k]>epsilon||target[k]>epsilon)&&!flags[k]&&active[k]>=cap[k]){this.deferred++;return;}
   for(let k=0;k<4;k++)active[k]+=Number(at.weights[k]>epsilon||target[k]>epsilon)-Number(flags[k]);
   this.states.set(key,makeState(row||s.row,at.weights,target,time,at.root,at.scale));
  };
  // Exits start first and free slots as their time fades complete.
  if(desired)for(const [key,s] of this.states)if(!desired.has(key)&&covered(s.to))change(key,s,null);
  for(const row of rows){const s=this.states.get(row.key);if(!s||s.row===row&&covered(s.to))continue;
   const oldLOD=s.row.lod;if(!covered(s.to)||oldLOD!==row.lod||Math.abs(s.to[row.lod]-row.fade)>.018||Math.abs(s.row.root-row.root)>.22||Math.abs(s.row.scale-row.scale)>.03)change(row.key,s,row);}
  // New entries are in nearest-first order from the bounded driver selection.
  for(const row of rows)if(!this.states.has(row.key))change(row.key,null,row);
  const result=this.instances(time);if(this.deferred&&!Number.isFinite(this.next))this.next=time+.28;return result;
 }
 instances(time){const result=[];this.next=Infinity;
  for(const s of this.states.values()){
   if(!s.finished&&s.instances.some(x=>s.to[x.lod]<=epsilon))this.next=Math.min(this.next,Math.ceil((s.start+transitionSeconds+.001)*10)/10);
   for(const row of s.instances)result.push(row);
  }
  return result;
 }
}
function farMesh(species){const result=[];const frame=species===1?.52:species===2?.95:.44;
 for(let i=0;i<3;i++){const a=i*Math.PI/3,x=Math.cos(a)*frame,z=Math.sin(a)*frame;const corners=[[-x,0,-z,0,1],[x,0,z,1,1],[x,1,z,1,0],[-x,1,-z,0,0]];
  for(const k of [0,1,2,0,2,3]){let q=corners[k];result.push(q[0],q[1],q[2],-Math.sin(a),.25,Math.cos(a),q[3],q[4],1,1,1,200+species+(i%2)*3);}}
 // Actual source-model zenith raster complements the side silhouettes.
 // It prevents the forest collapsing into razor-thin crosses from above.
 const crown=species===0?.44:species===1?.49:.96,h=species===0?.56:species===1?.73:.52;
 const q=[[-crown,h,-crown,0,0],[crown,h,-crown,1,0],[crown,h,crown,1,1],[-crown,h,crown,0,1]];
 for(const k of [0,1,2,0,2,3]){const v=q[k];result.push(v[0],v[1],v[2],0,1,0,v[3],v[4],1,1,1,210+species);}
 return new Float32Array(result);
}
export function makeForestRenderer(gl,program,shaders,texture,units,fields,ground,low){
 const target=gl.TEXTURE_2D;const a=forestAssets;texture('forestDensity',target,true);if(a.ready)gl.texImage2D(target,0,gl.R8,1024,512,0,gl.RED,gl.UNSIGNED_BYTE,a.density);else gl.texImage2D(target,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,new Uint8Array([0]));gl.generateMipmap(target);
 if(!a.ready)return null;
 for(const [key,img] of [['forestAtlas',a.atlas],['forestFar',a.far]]){texture(key,target,true);gl.texImage2D(target,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,img);gl.generateMipmap(target);}
 const obj=program(shaders.forestVS,shaders.forestFS),shadow=program(shaders.forestVS,shaders.forestShadowFS),batches=[];
 for(let species=0;species<3;species++)for(let lod=0;lod<4;lod++){
  const detail=a.meta.models[species].lods[lod===0?'near':'medium'];const geom=lod>=2?farMesh(species):a.mesh.subarray(detail.first*12,(detail.first+detail.count)*12),vao=gl.createVertexArray();gl.bindVertexArray(vao);const vbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferData(gl.ARRAY_BUFFER,geom,gl.STATIC_DRAW);
  for(const [index,size,off] of [[0,3,0],[1,3,12],[2,2,24],[3,3,32],[4,1,44]]){gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,size,gl.FLOAT,false,48,off)}
  const inst=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,inst);const storage=new Float32Array(forestHardLimits[lod]*16);gl.bufferData(gl.ARRAY_BUFFER,storage.byteLength,gl.DYNAMIC_DRAW);for(const [index,off] of [[5,0],[6,16],[7,32],[8,48]]){gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,4,gl.FLOAT,false,64,off);gl.vertexAttribDivisor(index,1)}
  batches.push({vao,inst,storage,count:0,verts:geom.length/12,lod,species,slots:[],slotByKey:new Map(),incoming:new Map()});gl.bindVertexArray(null);
 }
 let prev=null,farPrev=null,quality='',lastCompact=false,lastNow=-Infinity,desired=[],cachedTrees=[],cachedClusters=[],limits=forestLimits(low,'Adaptive');const transition=new ForestTransitions(),stats={trees:0,triangles:0,draws:0,transitioning:0,deferred:0,uploadedBytes:0,uploadCalls:0};
 function upload(q){
  const slots=q.slots,indices=q.slotByKey,incoming=q.incoming;
  if(slots.length===incoming.size&&slots.every(row=>incoming.get(row.key)===row))return;
  const dirty=new Set();
  // Preserve indices for unchanged trees. Remove with swap of the last slot
  // to retain a contiguous instanced range, then update just the changed
  // records. Shader time advances every crossfade without CPU buffer writes.
  for(let i=slots.length-1;i>=0;i--)if(!incoming.has(slots[i].key)){
   indices.delete(slots[i].key);const last=slots.pop();if(i<slots.length){slots[i]=last;indices.set(last.key,i);dirty.add(i);}}
  for(const [key,row] of incoming){let i=indices.get(key);if(i===undefined){i=slots.length;slots.push(row);indices.set(key,i);dirty.add(i);}else if(slots[i]!==row){slots[i]=row;dirty.add(i);}}
  q.count=slots.length;if(q.count>forestHardLimits[q.lod])throw Error('Forest transition budget');
  const changed=[...dirty].filter(i=>i<q.count).sort((a,b)=>a-b);if(!changed.length)return;
  for(const i of changed){const row=slots[i];q.storage.set([row.x,row.root,row.z,row.h,row.seed*6.2831853,row.seed,row.fade,row.scale,...row.mask,...row.timing],i*16);}
  const spans=[];let begin=changed[0],end=begin+1;for(const i of changed.slice(1)){if(i-end<=2)end=i+1;else{spans.push([begin,end]);begin=i;end=i+1;}}spans.push([begin,end]);
  gl.bindBuffer(gl.ARRAY_BUFFER,q.inst);
  // Avoid trading one large upload for dozens of driver calls. Merge short
  // gaps and use a full contiguous upload only when most slots changed.
  if(spans.length>8||changed.length>q.count*.55){spans.length=0;spans.push([0,q.count]);}
  for(const [a,b] of spans){gl.bufferSubData(gl.ARRAY_BUFFER,a*64,q.storage.subarray(a*16,b*16));stats.uploadCalls++;stats.uploadedBytes+=(b-a)*64;}
 }
 function update(view,opt,scale=1,compact=low,time=0){
  const effective=opt.quality==='Adaptive'&&scale<.72?'Performance':opt.quality,elapsed=time-lastNow;
  const distance=prev?Math.hypot(...view.pos.map((v,i)=>v-prev.pos[i])):Infinity;
  // Initial render or a scene/clock discontinuity must not carry the last
  // location's canopy into the new view. A normal flight never clears it.
  const reset=!prev||elapsed<-.01||distance>120,change=lastCompact!==compact||quality!==effective;
  const nearDue=reset||change||distance>(view.agl>180?15:8)||view.f.reduce((v,x,i)=>v+x*prev.f[i],0)<.9982||Math.abs(view.tx-prev.tx)>.025||Math.abs(view.ty-prev.ty)>.025;
  const farDue=reset||change||!farPrev||Math.hypot(...view.pos.map((v,i)=>v-farPrev.pos[i]))>(compact?42:30)||view.f.reduce((v,x,i)=>v+x*farPrev.f[i],0)<.993||Math.abs(view.tx-farPrev.tx)>.06||Math.abs(view.ty-farPrev.ty)>.06;
  lastNow=time;if(!nearDue&&!farDue&&time<transition.next)return;
  if(nearDue||farDue){
   quality=effective;lastCompact=compact;limits=forestLimits(compact,effective);
   const snapshot=()=>({pos:[...view.pos],f:[...view.f],tx:view.tx,ty:view.ty,time});
   // In normal flight do the near and far searches on separate frames when
   // both are due. Far groups cover kilometers and use much wider 28/56m
   // cells, so their refresh can safely lag the precise near tree selection.
   // Only a fresh scene/quality change needs both at once.
   if(reset||change){const selected=selectForest(view,compact?44:66,compact,effective,ground,fields,forestAssets.buckets,forestAssets.coarseBuckets,reset?undefined:transition.hints());
    prev=farPrev=snapshot();cachedTrees=selected.filter(x=>x.lod!==3);cachedClusters=selected.filter(x=>x.lod===3);}
   else if(nearDue&&!(farDue&&time-farPrev.time>.36)){prev=snapshot();cachedTrees=selectForest(view,compact?44:66,compact,effective,ground,fields,forestAssets.buckets,forestAssets.coarseBuckets,transition.hints('near'),{individual:true,clusters:false});}
   else{farPrev=snapshot();cachedClusters=selectForest(view,compact?44:66,compact,effective,ground,fields,forestAssets.buckets,forestAssets.coarseBuckets,transition.hints('far'),{individual:false,clusters:true});}
   desired=[...cachedTrees,...cachedClusters];
  }
  const current=transition.retarget(desired,time,limits,reset);for(const q of batches)q.incoming.clear();stats.trees=stats.triangles=stats.draws=stats.transitioning=stats.uploadedBytes=stats.uploadCalls=0;stats.deferred=transition.deferred;
  for(const row of current){const q=batches[row.species*4+row.lod];q.incoming.set(row.key,row);if(Math.abs(row.mask[0]-row.mask[2])+Math.abs(row.mask[1]-row.mask[3])>epsilon)stats.transitioning++;}
  for(const q of batches){upload(q);if(q.count){stats.trees+=q.count;stats.triangles+=q.verts*q.count/3;stats.draws++;}}
 }
 function paint(view,time,lighting,shadows,toShadow=false){
  const p=toShadow?shadow:obj,l=p.loc;gl.useProgram(p.id);if(l.forestShadow)gl.uniform1i(l.forestShadow,toShadow?1:0);if(l.camera)gl.uniform3fv(l.camera,view.pos);if(l.lens)gl.uniform2f(l.lens,view.tx,view.ty);if(l.basis)gl.uniformMatrix3fv(l.basis,false,[...view.r,...view.u,...view.f]);if(l.time)gl.uniform1f(l.time,time);
  for(const key in lighting)if(l[key]){if(key==='daylight')gl.uniform1f(l[key],lighting[key]);else gl.uniform3fv(l[key],lighting[key]);}if(l.shadowReady)gl.uniform1f(l.shadowReady,shadows?clamp((320-view.agl)/100,0,1):0);
  for(const q of batches)if(q.count&&(!toShadow||q.lod<2)){gl.bindVertexArray(q.vao);gl.drawArraysInstanced(gl.TRIANGLES,0,q.verts,q.count)}gl.bindVertexArray(null);
 }
 return {update,paint,stats};
}
