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
export function selectForest(view,n,low,quality,ground,fields,buckets=forestAssets.buckets,coarseBuckets=forestAssets.coarseBuckets){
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
    const y=row.y??ground(row.x,row.z),dy=y+row.h*.48-cam[1],d=Math.hypot(dx,dy,dz);if(y<15||d<min||d>max)continue;
    const forward=dx*view.f[0]+dy*view.f[1]+dz*view.f[2],right=dx*view.r[0]+dy*view.r[1]+dz*view.r[2],up=dx*view.u[0]+dy*view.u[1]+dz*view.u[2],margin=row.h*(row.scale||1.)+12;
    if(forward< -margin||Math.abs(right)>forward*view.tx+margin||Math.abs(up)>forward*view.ty+margin)continue;
    const detail=row.h/Math.max(1,d)/Math.max(.60,view.ty);if(kind>0&&detail<.0016)continue;
    const lod=kind>0?3:detail>(low?.25:.19)&&d<120?0:detail>(low?.095:.070)&&d<360?1:2;
    // Stable world-space dithering makes transitions overlap without a hard frontier.
    let fade=kind===0?1-smooth(radius*.80,radius,d):kind===1?smooth(radius*.74,radius*.97,d)*(1-smooth(farBreak*.80,farBreak*1.07,d)):smooth(farBreak*.74,farBreak*.96,d)*(1-smooth(farEnd*.85,farEnd,d));
    if(fade<=0)continue;target.push({row,d,lod,fade});
   }
  }
 }
 collect(buckets,0,radius,0,rows);
 collect(coarseBuckets?.[0],radius*.74,farBreak*1.07,1,nearGroups);
 collect(coarseBuckets?.[1],farBreak*.74,farEnd,2,farGroups);
 rows.sort((a,b)=>a.d-b.d);nearGroups.sort((a,b)=>a.d-b.d);farGroups.sort((a,b)=>a.d-b.d);
 const limits=perf?[5,15,360,500]:low?[9,32,620,990]:[14,45,1000,1700],used=[0,0,0,0],out=[];
 function append(q,k){used[k]++;const row=q.row;out.push({species:row.species,lod:k,x:row.x,z:row.z,h:row.h,root:forestGround(row.x,row.z,view,n,ground,fields),seed:row.seed,scale:row.scale||1,fade:q.fade,d:q.d});}
 for(const q of rows){let k=q.lod;while(k<3&&used[k]>=limits[k])k++;if(k===3)continue;append(q,k);}
 // Reserve coverage for distant slopes rather than let a single near valley
 // exhaust the entire budget. Spend unused slots in either band afterwards.
 const farReserve=Math.floor(limits[3]*.38);let farUsed=0,nearUsed=0;
 for(;nearUsed<nearGroups.length&&nearUsed<limits[3]-farReserve;nearUsed++)append(nearGroups[nearUsed],3);
 for(;farUsed<farGroups.length&&used[3]<limits[3];farUsed++)append(farGroups[farUsed],3);
 for(;nearUsed<nearGroups.length&&used[3]<limits[3];nearUsed++)append(nearGroups[nearUsed],3);
 return out;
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
  const inst=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,inst);const storage=new Float32Array((lod===3?1700:lod===2?1000:64)*8);gl.bufferData(gl.ARRAY_BUFFER,storage.byteLength,gl.DYNAMIC_DRAW);for(const [index,off] of [[5,0],[6,16]]){gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,4,gl.FLOAT,false,32,off);gl.vertexAttribDivisor(index,1)}
  batches.push({vao,inst,storage,count:0,verts:geom.length/12,lod,species});gl.bindVertexArray(null);
 }
 let prev=null,quality='',lastCompact=false;const stats={trees:0,triangles:0,draws:0};
 function update(view,opt,scale=1,compact=low){
  const effective=opt.quality==='Adaptive'&&scale<.72?'Performance':opt.quality;
  if(prev&&lastCompact===compact&&quality===effective&&Math.hypot(...view.pos.map((v,i)=>v-prev.pos[i]))<(view.agl>180?15:9)&&view.f.reduce((v,x,i)=>v+x*prev.f[i],0)>.9975&&Math.abs(view.tx-prev.tx)<.03&&Math.abs(view.ty-prev.ty)<.03)return;
  prev={pos:[...view.pos],f:[...view.f],tx:view.tx,ty:view.ty};quality=effective;lastCompact=compact;const candidates=selectForest(view,compact?44:66,compact,effective,ground,fields);for(const q of batches)q.count=0;stats.trees=stats.triangles=stats.draws=0;
  for(const row of candidates){const q=batches[row.species*4+row.lod],i=q.count++*8;q.storage.set([row.x,row.root,row.z,row.h,row.seed*6.2831853,row.seed,row.fade,row.scale],i)}
  for(const q of batches)if(q.count){gl.bindBuffer(gl.ARRAY_BUFFER,q.inst);gl.bufferSubData(gl.ARRAY_BUFFER,0,q.storage.subarray(0,q.count*8));stats.trees+=q.count;stats.triangles+=q.verts*q.count/3;stats.draws++}
 }
 function paint(view,time,lighting,shadows,toShadow=false){
  const p=toShadow?shadow:obj,l=p.loc;gl.useProgram(p.id);if(l.forestShadow)gl.uniform1i(l.forestShadow,toShadow?1:0);if(l.camera)gl.uniform3fv(l.camera,view.pos);if(l.lens)gl.uniform2f(l.lens,view.tx,view.ty);if(l.basis)gl.uniformMatrix3fv(l.basis,false,[...view.r,...view.u,...view.f]);if(l.time)gl.uniform1f(l.time,time);
  for(const key in lighting)if(l[key]){if(key==='daylight')gl.uniform1f(l[key],lighting[key]);else gl.uniform3fv(l[key],lighting[key]);}if(l.shadowReady)gl.uniform1f(l.shadowReady,shadows?clamp((320-view.agl)/100,0,1):0);
  for(const q of batches)if(q.count&&(!toShadow||q.lod<2)){gl.bindVertexArray(q.vao);gl.drawArraysInstanced(gl.TRIANGLES,0,q.verts,q.count)}gl.bindVertexArray(null);
 }
 return {update,paint,stats};
}
