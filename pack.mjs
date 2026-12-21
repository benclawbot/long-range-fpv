import {readFileSync,writeFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
for(const [name,size] of [['world','4096x2048'],['coast','2048x2048'],['horizon','1280x1024']]){
 const buf=readFileSync('/tmp/'+name+'.bin');
 const src=new Uint16Array(buf.buffer,buf.byteOffset,buf.length/2);
 const out=new Uint8Array(src.length*2);
 for(let i=0;i<src.length;i++){
   let n=src[i]-(src[i-1]||0);
   out[i]=n&255;out[i+src.length]=n>>8;
 }
 writeFileSync('dist/media/'+name+'.dat',deflateSync(out,{level:7}));
 for(const suffix of ['Color','Sky']){
   execFileSync('convert',['-size',size,'-depth','8','rgb:/tmp/'+name+suffix+'.rgb','-quality',suffix==='Sky'?'80':'91','dist/media/'+name+suffix+'.jpg']);
 }
}
execFileSync("convert",["-size","4096x2048","-depth","8","rgb:/tmp/world.rgb","-resize","1900","-quality","88","dist/media/map.webp"]);
