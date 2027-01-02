// Optional V21 terrain colour storage only. No height/mask/physics/geometry,
 // shader source or flight controls changed. Source JPEGs always retained.
export const FPV_COLOR_PILOT=Object.freeze({
  "worldColor": {
    "path": "worldColor-a22e2616b201.ktx2",
    "sha256": "a22e2616b201c52e3d96e38749410e45d5d7e6a083b4eb1d6a04d898c87de6c3",
    "bytes": 10715275,
    "width": 4096,
    "height": 2048,
    "levels": 13,
    "gpuBytes": 11184848
  },
  "coastColor": {
    "path": "coastColor-0d55e96756be.ktx2",
    "sha256": "0d55e96756be7bd37376e57233d1cada150ae016a1b1a0bda1032b180785b50a",
    "bytes": 5283539,
    "width": 2048,
    "height": 2048,
    "levels": 12,
    "gpuBytes": 5592432
  },
  "basis_transcoder.js": {
    "path": "basis_transcoder-8478b5b6d6b7.js",
    "sha256": "8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1",
    "bytes": 57529
  },
  "basis_transcoder.wasm": {
    "path": "basis_transcoder-6cf17dc88935.wasm",
    "sha256": "6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a",
    "bytes": 527333
  }
});
const key='fpv-gpu-color-v21',prepared=new Map();
export const colorPilotStatus={requested:false,prepared:[],active:[],fallback:[],supported:false};
export function readColorPilot(search='',storage){const q=new URLSearchParams(search);if(q.has('gpuColor'))return q.get('gpuColor')==='bc7'?'bc7':'original';try{return storage?.getItem(key)==='bc7'?'bc7':'original';}catch{return 'original';}}
function preferences(){let storage;try{storage=globalThis.localStorage;}catch{}return {storage,mode:readColorPilot(globalThis.location?.search||'',storage)};}
export function canColorPilot(gl,low,memory=globalThis.navigator?.deviceMemory??8,workerAvailable=typeof Worker!=='undefined'){
 if(low||!gl||memory<4||!workerAvailable||typeof WebAssembly==='undefined'||!globalThis.crypto?.subtle)return false;
 try{return !!gl.getExtension('EXT_texture_compression_bptc')&&gl.getParameter(gl.MAX_TEXTURE_SIZE)>=4096&&!gl.isContextLost?.();}catch{return false;}
}
function validateMips(name,mips){
 const spec=FPV_COLOR_PILOT[name];if(!spec||!Array.isArray(mips)||mips.length!==spec.levels)return false;
 let sum=0;for(let l=0;l<mips.length;l++){const m=mips[l],w=Math.max(1,spec.width>>l),h=Math.max(1,spec.height>>l),n=Math.max(1,Math.ceil(w/4))*Math.max(1,Math.ceil(h/4))*16;if(m.width!==w||m.height!==h||!(m.bytes instanceof Uint8Array)||m.bytes.length!==n)return false;sum+=n;}return sum===spec.gpuBytes;
}
export async function prepareColorPilot(gl,low,{mode=preferences().mode,memory=globalThis.navigator?.deviceMemory??8,makeWorker=()=>new Worker(new URL('./texture-codec-worker.js',import.meta.url)),workerAvailable=typeof Worker!=='undefined',timeoutMs=8500}={}){
 prepared.clear();Object.assign(colorPilotStatus,{requested:mode==='bc7',prepared:[],active:[],fallback:[],supported:canColorPilot(gl,low,memory,workerAvailable)});
 if(!colorPilotStatus.requested||!colorPilotStatus.supported)return colorPilotStatus;
 let worker,timer;
 try{
  worker=makeWorker();
  await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Optional texture codec timed out')),timeoutMs);
   worker.onmessage=({data})=>{
    if(data?.kind==='mips'){if(!['worldColor','coastColor'].includes(data.key)||prepared.has(data.key)||!validateMips(data.key,data.mips)){reject(Error('Optional texture mip contract'));return;}
     prepared.set(data.key,data.mips);colorPilotStatus.prepared.push(data.key);
    }else if(data?.kind==='fallback'){if(['worldColor','coastColor'].includes(data.key))colorPilotStatus.fallback.push(data.key);}
    else if(data?.kind==='done')resolve();
    else if(data?.kind==='error')reject(Error(String(data.error||'Optional codec error')));
   };
   worker.onerror=e=>reject(Error(e.message||'Optional worker failed'));
   worker.postMessage(FPV_COLOR_PILOT);
  });
 }catch(e){colorPilotStatus.error=String(e?.message||e);}
 finally{clearTimeout(timer);worker?.terminate();}
 return colorPilotStatus;
}
export function uploadColorPilot(gl,name,target){
 const mips=prepared.get(name);if(!mips)return false;
 try{
  const ext=gl.getExtension('EXT_texture_compression_bptc');if(!ext||gl.isContextLost?.()||gl.getError()!==gl.NO_ERROR)return false;
  for(let l=0;l<mips.length;l++){const m=mips[l];gl.compressedTexImage2D(target,l,ext.COMPRESSED_RGBA_BPTC_UNORM_EXT,m.width,m.height,0,m.bytes);if(gl.getError()!==gl.NO_ERROR)throw Error('BC7 upload failed level '+l);}
  if(!colorPilotStatus.active.includes(name))colorPilotStatus.active.push(name);return true;
 }catch(e){prepared.delete(name);colorPilotStatus.active=colorPilotStatus.active.filter(n=>n!==name);if(!colorPilotStatus.fallback.includes(name))colorPilotStatus.fallback.push(name);return false;}
}
export function mountColorPilotSettings(doc,gl,low,{storage=preferences().storage,mode=preferences().mode,reload=value=>{const u=new URL(location.href);u.searchParams.set('gpuColor',value);location.assign(u.href);}}={}){
 const row=doc.getElementById('terrainCodecRow'),select=doc.getElementById('terrainCodec'),apply=doc.getElementById('terrainCodecApply'),status=doc.getElementById('terrainCodecStatus');if(!row||!select||!apply||!status)return;
 row.hidden=!canColorPilot(gl,low);if(row.hidden)return;select.value=mode;apply.disabled=true;
 const current=()=>mode==='bc7'?(colorPilotStatus.active.length===2?'BC7 active · both terrain maps':colorPilotStatus.active.length===1?'BC7 active · one map · original fallback':'Original maps (codec unavailable)'):'Original maps';
 status.textContent=current();select.onchange=()=>{apply.disabled=select.value===mode;status.textContent=apply.disabled?current():'Reload game to apply (restarts flight).';};
 apply.onclick=()=>{if(apply.disabled)return;const value=select.value==='bc7'?'bc7':'original';try{storage?.setItem(key,value);}catch{}reload(value);};
}
