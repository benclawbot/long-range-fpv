// One cached RGBA8 atlas. Spherical single + approximate isotropic multiple
// scattering, banked sky and finite-path transmission LUTs. Not full Hillaire.
// Cloud atlas is one nonperiodic world-domain map, shared with direct sun.
export {atlasW,atlasH,opticalBase64} from './atmosphere-v21-data.js';
import {atlasW,atlasH,opticalBase64} from './atmosphere-v21-data.js';
const alt=[-12,-6,0,5,12,25,45,65,90],clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),mix=(a,b,t)=>a+(b-a)*t;
let raw=null;
export function atmosphereBytes(){return raw??=Uint8Array.from(atob(opticalBase64),c=>c.charCodeAt(0));}
function sample(tile,u,v,log=false){
 const b=atmosphereBytes(),ox=tile%2*66+1,oy=Math.floor(tile/2)*34+1,fx=clamp(u)*63,fy=clamp(v)*31,x=Math.floor(fx),y=Math.floor(fy),xx=Math.min(63,x+1),yy=Math.min(31,y+1),a=fx-x,c=fy-y;
 const read=(i,j,k)=>b[((oy+j)*atlasW+ox+i)*4+k]/255;
 return [0,1,2].map(k=>{const z=mix(mix(read(x,y,k),read(xx,y,k),a),mix(read(x,yy,k),read(xx,yy,k),a),c);return log?(2**(z*8)-1)/64:z;});
}
const L=[.2126,.7152,.0722],luma=v=>v.reduce((s,x,i)=>s+x*L[i],0);
export function atmosphereProfile(lighting,y,enabled){
 const strength=clamp(Number(enabled)||0);
 const clear=lighting.haze.map(x=>x*x);
 if(strength<=.0001)return {fpvAtmosProfile:[0,0,0],fpvAtmosControl:[0,0,0],fpvAirAway:clear,fpvAirToward:clear,fpvSkyReference:[0,0,0]};
 const el=Math.asin(clamp(lighting.sunDir[1],-1,1))*180/Math.PI;
 let lo=0;while(lo<alt.length-2&&el>alt[lo+1])lo++;
 const b=clamp((el-alt[lo])/(alt[lo+1]-alt[lo])),h=clamp((y-20)/2480);
 const sky=(u,v)=>[0,1,2].map((_,i)=>mix(mix(sample(2+lo,u,v,true)[i],sample(3+lo,u,v,true)[i],b),mix(sample(11+lo,u,v,true)[i],sample(12+lo,u,v,true)[i],b),h));
 const legacy=lighting.haze.map(x=>x*x),Y=luma(legacy);
 const tint=a=>{const yy=Math.max(.00001,luma(a));return a.map((v,i)=>mix(legacy[i],clamp(v*Y/yy,0,1.8),.45));};
 const physical=strength*lighting.daylight;
 const morning=clamp(1-Math.abs(el-6)/28);
 const sun=lighting.solar[0]>0?physical:0;
 return {fpvAtmosProfile:[lo,b,h],fpvAtmosControl:[physical,sun*(.32+.12*morning),physical*(.025+.085*morning)],fpvAirAway:tint(sky(0,.15)),fpvAirToward:tint(sky(1,.15)),fpvSkyReference:sky(.5,.52)};
}
