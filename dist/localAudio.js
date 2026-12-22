import {readSettings} from './settings.js?v=11';
function db(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('fpv-audio',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('tracks');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=request.onblocked=()=>reject(Error('Local storage unavailable'));
  });
}
export async function audioFile(key,file){
  const connection=await db();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=connection.transaction('tracks',file?'readwrite':'readonly');
      const store=tx.objectStore('tracks');
      const request=file?store.put(file,key):store.get(key);
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=tx.onerror=()=>reject(Error('Track could not be stored'));
    });
  }finally{connection.close()}
}
export async function pruneAudio(){
  try{
    const connection=await db(),tx=connection.transaction('tracks','readwrite');
    const cursor=tx.objectStore('tracks').openCursor();
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row)return;
      if(![undefined,1,2,3].some(slot=>readSettings(slot)?.track===row.key))row.delete();
      row.continue();
    };
    connection.close();
  }catch{}
}
