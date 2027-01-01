// Fallback for browsers without a 3D context. Rasterize the same heightfield
// into an inverse-depth buffer, then shade only the nearest visible surface.
import {assets,ground,baseGround,materials,clamp,mix,horizonWeight} from './world.js';
import {waveHeight} from './ocean.js';
import {prepareRelief,fields} from './geology.js';
import {daylight} from './render.js';
import {falls} from './shaders.js';
import {fallProfileBase64,fallProfileWidth} from './falls-data.js';
function smooth(x){
  const t=clamp(x,0,1);
  return t*t*(3-2*t);
}
// The CPU fallback retains its inexpensive terrain-decal rendering but
// uses the identical downstream travel coordinate and static channel width.
const hydraulicBytes=Uint8Array.from(atob(fallProfileBase64),c=>c.charCodeAt(0));
function fallTravel(id,station){
  const row=clamp(station*256,0,256),i=Math.floor(row),j=Math.min(256,i+1);
  const a=((id*257+i)*fallProfileWidth+12)*4,b=((id*257+j)*fallProfileWidth+12)*4;
  return mix(hydraulicBytes[a+2]*256+hydraulicBytes[a+3],hydraulicBytes[b+2]*256+hydraulicBytes[b+3],row-i)/1024;
}
function pixels(image){
  const c=document.createElement('canvas');
  c.width=image.width;c.height=image.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  const data=ctx.getImageData(0,0,c.width,c.height).data;
  c.width=0;
  return data;
}
function tile(arr,x,z){
  let i=x&1023,j=z&1023;
  if(i>511)i=1023-i;
  if(j>511)j=1023-j;
  return arr[(j*512+i)*4+1];
}
export function software(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  const world=pixels(assets.worldColor),coast=pixels(assets.coastColor),horizon=pixels(assets.horizonColor);
  const sky=pixels(assets.sky),sw=assets.sky.width,sh=assets.sky.height;
  const [rock,sod,snow,foam,cliffs,meadow,ice,sand,crags,pasture,drifts,tidal,faces,scree]=materials.slice(0,14).map(name=>pixels(assets[name]));
  const [basalt,shale,rockyGrass,dryGrass,leaves,woodSoil,powder,wetSand,drySand]=materials.slice(19,28).map(name=>pixels(assets[name]));
  const n=22,side=2*n+1;
  const px=new Float32Array(side**2+2),py=px.slice(),iz=px.slice(),shade=px.slice(),viewZ=px.slice();
  let w=0,h=0,depth,light,frame,blur;
  let water=false;
  function triangle(a,b,c){
    const ax=px[a],ay=py[a],bx=px[b],by=py[b],cx=px[c],cy=py[c];
    const xmin=Math.max(0,Math.ceil(Math.min(ax,bx,cx)));
    const xmax=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)));
    if(xmin>xmax)return;
    const ymin=Math.max(0,Math.ceil(Math.min(ay,by,cy)));
    const ymax=Math.min(h-1,Math.floor(Math.max(ay,by,cy)));
    if(ymin>ymax)return;
    const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
    if(!area)return;
    const du=(cy-ay)/area,dv=(ay-by)/area;
    for(let y=ymin;y<=ymax;y++){
      let u=(xmin-ax)*du-(y-ay)*(cx-ax)/area;
      let v=(xmin-ax)*dv+(y-ay)*(bx-ax)/area;
      for(let x=xmin,k=y*w+x;x<=xmax;x++,k++,u+=du,v+=dv){
        if(u<-.00001||v<-.00001||u+v>1.00001)continue;
        const t=1-u-v;
        const z=iz[a]*t+iz[b]*u+iz[c]*v;
        if(z<=Math.abs(depth[k]))continue;
        depth[k]=water?-z:z;
        light[k]=shade[a]*t+shade[b]*u+shade[c]*v;
      }
    }
  }
  // Clip mixed triangles in view space rather than dropping them as a unit.
  const near=.14,tmp=side**2;
  function crossPlane(a,b,k){
    const t=(near-viewZ[a])/(viewZ[b]-viewZ[a]);
    const s=Math.max(viewZ[a],near)/near, r=Math.max(viewZ[b],near)/near;
    iz[k]=1/near;
    px[k]=w*.5+mix((px[a]-w*.5)*s,(px[b]-w*.5)*r,t);
    py[k]=h*.5+mix((py[a]-h*.5)*s,(py[b]-h*.5)*r,t);
    shade[k]=mix(shade[a],shade[b],t);
  }
  function clipped(a,b,c){
    const i=viewZ[a]>=near,j=viewZ[b]>=near,k=viewZ[c]>=near;
    if(i===j&&i===k){if(i)triangle(a,b,c);return}
    if(i===j){const t=c;c=b;b=a;a=t}
    else if(i===k){const t=b;b=c;c=a;a=t}
    crossPlane(a,b,tmp);
    crossPlane(a,c,tmp+1);
    if(viewZ[a]>=near)triangle(a,tmp,tmp+1);
    else{triangle(b,c,tmp);triangle(c,tmp+1,tmp)}
  }
  return function render(view,time,opt){
    if(canvas.width!==w||canvas.height!==h){
      w=canvas.width;h=canvas.height;
      frame=ctx.createImageData(w,h);
      depth=new Float32Array(w*h);light=depth.slice();blur=new Uint8ClampedArray(w*h*4);
    }
    const data=frame.data,{r,u,f,tx,ty,pos}=view;
    const [ex,ey,ez]=pos;
    const {sunDir,ambient,solar,haze,daylight:day}=daylight(opt.hour);
    const sunAz=Math.atan2(sunDir[0],-sunDir[2]);
    const sunStrength=clamp(Math.max(...solar)/.95,0,1);
    const warm=(1-smooth((sunDir[1]-.18)/.50))*sunStrength;
    const skyLight=[.14+.86*day,.19+.81*day,.30+.70*day].map((v,i)=>v*mix(1,[1.10,.91,.83][i],warm*.63));
    const fogLight=[.17,.105,.044],molecularColor=[.0000058,.0000135,.0000331];
    depth.fill(0);
    const fx=w/(tx*2),fy=h/(ty*2);
    prepareRelief(ex,ez,ground);
    const surface=(x,z)=>{
      const d=Math.hypot(x-ex,z-ez);
      if(d>=1296)return baseGround(x,z);
      const y=d<=320?ground(x,z):d>=550?baseGround(x,z):mix(ground(x,z),baseGround(x,z),smooth((d-320)/230));
      if(y<=1)return y;
      let relief;
      if(d>=312)relief=fields[2].sample(x,z)*(1-smooth((d-720)/576));
      else if(d>210)relief=mix(fields[1].sample(x,z),fields[2].sample(x,z),smooth((d-210)/102));
      else if(d>=75)relief=fields[1].sample(x,z);
      else if(d<=36)relief=fields[0].sample(x,z);
      else relief=mix(fields[0].sample(x,z),fields[1].sample(x,z),smooth((d-36)/39));
      return y+relief*smooth((y-1)/8);
    };
    const nearWater=ex>25000&&ey<85;
    for(let layer=0;layer<(nearWater?2:1);layer++){
      water=layer===1;
      // Keep the fallback grid fixed as AGL changes to avoid terrain crawling.
      const start=water?.5:.75;
      for(let step=start;step<(water?96:1024);step*=2){
        const baseX=Math.floor(ex/step),baseZ=Math.floor(ez/step);
        for(let j=-n,k=0;j<=n;j++)for(let i=-n;i<=n;i++,k++){
          if(Math.max(Math.abs(i),Math.abs(j))<n/2&&step>start)continue;
          const cx=baseX+i,cz=baseZ+j;
          const t=smooth((Math.max(Math.abs(cx-ex/step),Math.abs(cz-ez/step))-.66*n)/(.34*n-2));
          const x=(cx-t*(cx&1))*step,z=(cz-t*(cz&1))*step;
          const dx=x-ex,dz=z-ez;
          let y;
          if(water){
            y=dx*dx+dz*dz<220*220?waveHeight(x,z,time,-ground(x,z))*clamp((220-Math.hypot(dx,dz))/110,0,1):0;
            shade[k]=clamp(y*.7,-1,1);
          }else{
            y=t>0&&t<1&&((cx|cz)&1)?
              mix(surface(cx*step,cz*step),surface((cx&~1)*step,(cz&~1)*step),t):surface(x,z);
          }
          const dy=y-ey;
          const distance=dx*f[0]+dy*f[1]+dz*f[2];
          viewZ[k]=distance;iz[k]=1/Math.max(distance,near);
          px[k]=(r[0]*dx+r[1]*dy+r[2]*dz)*iz[k]*fx+w*.5;
          py[k]=h*.5-(u[0]*dx+u[1]*dy+u[2]*dz)*iz[k]*fy;
          if(!water&&distance> -8*step){
            const e=Math.max(1.5,Math.hypot(dx,dz)*.031);
            const sample=surface;
            const a=y-sample(x+e,z),b=y-sample(x,z+e);
            shade[k]=Math.max(0,(a*sunDir[0]+e*sunDir[1]+b*sunDir[2])/Math.sqrt(a*a+e*e+b*b));
          }
          else if(!water)shade[k]=.45;
        }
        for(let j=-n,k=0;j<n;j++,k++)for(let i=-n;i<n;i++,k++){
          if(Math.max(Math.abs(i+.5),Math.abs(j+.5))<n/2&&step>start)continue;
          clipped(k,k+1,k+side);
          clipped(k+side+1,k+side,k+1);
        }
      }
    }
    for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
      const sx=(i-w*.5)/fx,sy=(h*.5-j)/fy;
      const rx=f[0]+sx*r[0]+sy*u[0],ry=f[1]+sx*r[1]+sy*u[1],rz=f[2]+sx*r[2]+sy*u[2];
      const projected=-ry/ey;
      if(ex>12000 && projected>0 && projected>Math.abs(depth[k]) && (!nearWater||projected<.001)){
        depth[k]=-projected;
        const u=ex+rx/projected, v=ez+rz/projected;
        light[k]=Math.abs(v-7550)<1050?Math.sin((u-27900-.00038*(v-7550)**2)*.203+time*1.38):0;
      }
      const d=1/Math.abs(depth[k]),offset=k*4;
      if(!depth[k]){
        // Match the WebGL 360-degree panorama, sun alignment and fog hue.
        const inv=1/Math.sqrt(1+sx*sx+sy*sy),elevation=clamp(ry*inv,0,1);
        const turn=((Math.atan2(rx,-rz)-sunAz)/(2*Math.PI)+1.59509277)%1;
        const b=(1-2*Math.asin(elevation)/Math.PI)*(sh-1)|0;
        const t=(b*sw+(turn*sw|0))*4;
        const up=smooth(elevation/.105);
        const sun=clamp((rx*sunDir[0]+ry*sunDir[1]+rz*sunDir[2])*inv,0,1);
        const glow=.10*sun**45+.45*sun**1500+2.8*smooth((sun-.999978)/.000013);
        for(let ch=0;ch<3;ch++){
          const v=sky[t+ch]/255*skyLight[ch];
          const fog=haze[ch]+solar[ch]*fogLight[ch]*sun**8;
          data[offset+ch]=255*Math.sqrt(mix(fog*fog,v*v,up)+solar[ch]*glow);
        }
        data[offset+3]=255;
        continue;
      }
      const x=ex+d*rx,z=ez+d*rz,y=ey+d*ry;
      let red,green,blue;
      if(depth[k]<0){
        const near=clamp((28040-x+.00038*Math.min(1e6,(z-7550)**2))*.01,0,1);
        const fleck=tile(foam,x*26+time*48,z*26)*.00392;
        const wave=light[k];
        const strands=tile(foam,x*9-time*29,z*14+time*7)*.00392;
        const froth=clamp((wave-.38+fleck*.73+strands*.27)*1.68,0,.98)*near;
        red=8+fleck*25+froth*204;
        green=62+near*45+wave*22+fleck*27+froth*113;
        blue=90+near*37+wave*18+fleck*22+froth*102;

        light[k]=.6;
      }else{
        const local=x>=23552&&x<29693&&z>=6144&&z<12285;
        const map=local?coast:world;
        const at=local?(((x-23552)/3|0)+2048*((z-6144)/3|0))*4:((clamp(x*.125,0,4095)|0)+4096*(clamp(z*.125,0,2047)|0))*4;
        red=map[at];green=map[at+1];blue=map[at+2];
        const outer=horizonWeight(x,z);
        if(outer>0){
          const i=clamp(Math.round(x/64+384),0,1279),j=clamp(Math.round(z/64+384),0,1023);
          const index=4*(i+j*1280);
          red=mix(red,horizon[index],outer);
          green=mix(green,horizon[index+1],outer);
          blue=mix(blue,horizon[index+2],outer);
        }
        if(d<2400){
          const grassy=green-blue>25,white=blue>157,beach=y<8;
          const tex=beach?sand:white?snow:grassy?sod:rock;
          const detail=d<250?tile(tex,(x-y*.38)*62,(z+y*.74)*62):0;
          const mid=tile(white?ice:grassy?meadow:cliffs,x*6-y*4,z*6);
          const factor=1+((mid-(white?189:104))*.004)*(1-d/3300)+((detail-(beach?155:white?214:102))*.004)*clamp((255-d)/157,0,1);
          const patch=tile(crags,x*.51,z*.51);
          // Same scan palette on non-WebGL devices. Existing macro sample
          // chooses an organically varying, world-locked material.
          const variant=tile(crags,x*.31+123,z*.27+57)>98;
          const fine=beach?(y<1.2?wetSand:drySand):white?(variant?powder:drifts):grassy?(variant?(patch>108?dryGrass:rockyGrass):leaves):(variant?shale:basalt);
          const avg=beach?(y<1.2?85:84):white?(variant?152:135):grassy?(variant?(patch>108?61:78):131):(variant?71:52);
          const blend=factor*(1+clamp((tile(fine,(x-y*.18)*2,z*2)-avg)*.003,-.24,.24)*(1-d/2400));
          const tint=white||grassy||beach?0:clamp((patch-99)*.0018,-.12,.12);
          red*=blend*(1+tint);green*=blend;blue*=blend*(1-tint);
          if(x>25250&&x<27900&&z>7730&&z<11000){
            const id=x<25450?0:x<26100?1:x<27400?2:3;
            const [cx,cz,dx,dz,run,width]=falls[id];
            const along=(x-cx)*dx+(z-cz)*dz,side=(x-cx)*dz-(z-cz)*dx;
            if(Math.abs(side)<38&&along> -8&&along<run+25){
              const across=side+1.3*Math.sin(along*.127+id)+1.5*Math.sin(along*.067-.9);
              const channel=width*(.48+.65*clamp(along/run,0,1)+.10*Math.sin(along*.14))*
                (.88+.105*Math.sin(along*.271)+.065*Math.sin(along*1.13)+.045*Math.sin(along*2.47));
              const lane=across/Math.max(.1,channel);
              const tau=fallTravel(id,(along+3)/(run+6));
              const spray=tile(foam,lane*width*.75*.54*512,(tau-time)*2.2*.36*512)/255;
              const edge=Math.abs(lane);
              const flow=smooth((1.12-edge+.28*(spray-.5))/.6)*smooth((along+7)/11)*smooth((run+6-along)/12);
              const pool=smooth(1.52-Math.hypot(side*.76,along-run)/width);
              const alpha=Math.max(flow,pool)*smooth((2400-d)/400);
              red=mix(red,26+flow*137+spray*85,alpha);
              green=mix(green,102+flow*91+spray*62,alpha);
              blue=mix(blue,118+flow*83+spray*57,alpha);
              light[k]=mix(light[k],.67,alpha);
            }
          }
        }
      }
      const range=d*Math.sqrt(1+sx*sx+sy*sy);
      // Cheap midpoint integration for the CPU-only fallback; preserve
      // ridge shape at altitude, but let low valleys accumulate haze.
      const lum=light[k],alt=(Math.max(0,y)+Math.max(0,ey))*.5;
      const aerosol=Math.exp(-alt*.00070),molecular=Math.exp(-alt*.000125);
      const phase=clamp((rx*sunDir[0]+ry*sunDir[1]+rz*sunDir[2])*d/range,0,1)**8;
      for(let ch=0;ch<3;ch++){
        const v=ch===0?red:ch===1?green:blue;
        const trans=Math.exp(-range*(.000052*aerosol+molecularColor[ch]*molecular));
        const lit=v*v*(ambient[ch]+solar[ch]*lum),fog=(haze[ch]+solar[ch]*fogLight[ch]*phase)*255;
        data[offset+ch]=Math.sqrt(lit*trans+fog*fog*(1-trans));
      }
      data[offset+3]=255;
    }
    const amount=opt.blur*Math.min(.018,view.speed*.00036);
    if(amount>.0015){
      blur.set(data);
      for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k+=4){
        const a=w/2-x,b=h/2-y;
        const s=amount*(a*a/(w*w)+b*b/(h*h))*2;
        if(s<.002)continue;
        const t=k+4*(Math.round(a*s)+Math.round(b*s)*w);
        const t2=k+4*(Math.round(2*a*s)+Math.round(2*b*s)*w);
        for(let ch=0;ch<3;ch++)data[k+ch]=(blur[k+ch]*2+blur[t+ch]+blur[t2+ch])*.25;
      }
    }
    ctx.putImageData(frame,0,0);
  };
}
