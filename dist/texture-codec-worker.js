// Classic isolated worker. Exact Basis transcoder JS/WASM from the existing
// project-approved Three 0.188 bundle. Apache-2.0 notice in media directory.
// All alternate payload bytes authenticated before decode.
const directory='./media/fpv-codec-v21/';
async function checked(spec){
 const response=await fetch(directory+spec.path);if(!response.ok)throw Error('Codec HTTP '+response.status);
 if(Number(response.headers.get('content-length'))>spec.bytes)throw Error('Codec length');
 const bytes=await response.arrayBuffer();if(bytes.byteLength!==spec.bytes)throw Error('Codec incomplete');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==spec.sha256)throw Error('Codec hash mismatch');
 return bytes;
}
self.onmessage=async({data:specs})=>{
 try{
  // Verify both decoder files. Execute the original same-origin wrapper via
  // fixed, immutable URL after verification (browser HTTP cache may serve it).
  const script=await checked(specs['basis_transcoder.js']);void script;
  const wasmBinary=await checked(specs['basis_transcoder.wasm']);
  importScripts(directory+specs['basis_transcoder.js'].path);
  const module=await BASIS({wasmBinary});module.initializeBasis();
  // Sequential large assets to avoid two simultaneous decoder memory peaks.
  for(const key of ['coastColor','worldColor']){
   let file;
   try{
    const spec=specs[key],data=await checked(spec);
    file=new module.KTX2File(new Uint8Array(data));if(!file.isValid()||!file.startTranscoding()||!file.isUASTC()||file.getHasAlpha()||file.getLayers()||file.getFaces()!==1||file.getWidth()!==spec.width||file.getHeight()!==spec.height||file.getLevels()!==spec.levels)throw Error('Codec source format');
    const mips=[],transfers=[];let sum=0;
    for(let l=0;l<spec.levels;l++){
     const dims=file.getImageLevelInfo(l,0,0),width=Math.max(1,spec.width>>l),height=Math.max(1,spec.height>>l),size=Math.max(1,Math.ceil(width/4))*Math.max(1,Math.ceil(height/4))*16;
     if(dims.origWidth!==width||dims.origHeight!==height||file.getImageTranscodedSizeInBytes(l,0,0,7)!==size)throw Error('Codec dimensions');
     const bytes=new Uint8Array(size);if(!file.transcodeImage(bytes,l,0,0,7,0,-1,-1))throw Error('BC7 transcode failed');
     sum+=size;mips.push({width,height,bytes});transfers.push(bytes.buffer);
    }
    if(sum!==spec.gpuBytes)throw Error('Codec storage size');self.postMessage({kind:'mips',key,mips},transfers);
   }catch(error){self.postMessage({kind:'fallback',key,error:String(error?.message||error)});}
   finally{file?.close();file?.delete();}
  }
  self.postMessage({kind:'done'});
 }catch(error){self.postMessage({kind:'error',error:String(error?.message||error)});}
};
