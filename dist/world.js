import {loadForest} from './forest.js';
import {waveHeight} from './ocean.js';
import {loadRocks,rockHeight} from './geology.js';
import {HOVER} from './rates.js';
import {acroStep,motorRPM,trimForTilt} from './dynamics.js';
export const W = 32768, D = 16384;
export const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
export const mix = (a,b,t) => a + (b-a)*t;
export const rad = Math.PI/180;
export const sites = [
  {name:'Snow Summit', x:25146,z:11484,agl:52, yaw:26,pitch:-32,bank:-6, speed:18},
  {name:'Rock Saddle', x:25734,z:10515,agl:56, yaw:29,pitch:-32,bank:-6, speed:21},
  {name:'Grass Ridge', x:26794,z:9110,agl:90, yaw:42,pitch:-33,bank:-5, speed:24},
  {name:'Cliff Dive', x:27933,z:8340,agl:72, yaw:19,pitch:-31,bank:-8, speed:25},
  {name:'Crescent Bay', x:27952,z:7570,agl:4.5, yaw:3,pitch:-13,bank:-4, speed:17}
];
export const materials=['stone','grass','snow','foam','cliffs','meadow','ice','sand','aerial_rocks_02','aerial_grass_rock','snow_field_aerial','coast_sand_rocks_02','rock_face_03','rocky_terrain_03',
  'aerial_rocks_02_n','rock_face_03_n','aerial_grass_rock_n','snow_field_aerial_n','coast_sand_rocks_02_n',
  'terrain-dark_rock_02','terrain-rock_face_04','terrain-rocky_terrain_02','terrain-sparse_grass','terrain-leafy_grass','terrain-forest_ground_04','terrain-snow_04','terrain-damp_beach_sand_02','terrain-coast_sand_04'];
export const assets={};
const fields = {};
async function getField(name,w,h) {
  const reply=await fetch('media/'+name+'.dat');
  if(!reply.ok)throw Error('Terrain download failed');
  const stream=reply.body.pipeThrough(new DecompressionStream('deflate'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  const size=w*h;
  if(bytes.length!==size*2)throw Error('Incomplete terrain');
  const values=new Uint16Array(size);
  for(let i=0,last=0;i<size;i++) {
    last=(last+bytes[i]+256*bytes[i+size])&65535;
    values[i]=last;
  }
  fields[name]=values;
  assets[name+'Height']={rg:values,w,h};
}
async function loadRelief(){
  const result=await fetch('media/relief.bin');
  if(!result.ok)throw Error('Relief download failed');
  const data=new Uint8Array(await result.arrayBuffer());
  if(data.length!==512*512)throw Error('Incomplete rock relief');
  assets.relief=data;
}
export async function loadWorld(progress) {
  const images=[...materials,'sky','coastColor','worldColor','coastSky','worldSky','horizonColor','horizonSky'];
  const tasks=images.map(async name=>{
    const img=new Image();
    img.src='media/'+name+(name.endsWith('Color')||name.endsWith('Sky')?'.jpg':'.webp');
    await img.decode();
    assets[name]=img;
  });
  tasks.push(Promise.all(['near-rock','near-moss','near-snow'].map(async name=>{const img=new Image();img.src='media/'+name+'.webp';await img.decode();assets[name]=img;})).catch(()=>{for(const k of ['near-rock','near-moss','near-snow'])delete assets[k];}),loadForest(),loadRocks(),loadRelief(),getField('world',4096,2048),getField('coast',2048,2048),getField('horizon',1280,1024));
  let count=0;
  await Promise.all(tasks.map(p=>p.then(()=>progress(++count/tasks.length))));
}
function sample(data,u,v,w,h){
  u=clamp(u,0,w-1.001);v=clamp(v,0,h-1.001);
  const i=u|0,j=v|0,k=i+j*w;
  return mix(mix(data[k],data[k+1],u-i),mix(data[k+w],data[k+1+w],u-i),v-j)/16-128;
}
// The outer landscape is only for rendering. Blend outside the playable rectangle
// so the detailed collision surface and all launch heights remain unchanged.
export function horizonWeight(x,z){
  const t=clamp(Math.max(-x,-z,x-W,z-D)/64,0,1);
  return t*t*(3-2*t);
}
// Repeat a scanned displacement field in two rotated coordinate systems.
function bedrock(u,v){
  const a=assets.relief;
  u=u*512-.5;v=v*512-.5;
  const i=Math.floor(u),j=Math.floor(v);
  const x=i&511,y=(j&511)*512,x1=(i+1)&511,y1=((j+1)&511)*512;
  return mix(mix(a[x+y],a[x1+y],u-i),mix(a[x+y1],a[x1+y1],u-i),v-j)/255-.575;
}
export function ground(x,z){
  const y=baseGround(x,z);
  if(y<=7)return y;
  const t=clamp((y-7)/46,0,1);
  const coarse=bedrock((x+.21*z)/318,(z-.21*x)/459);
  const fine=bedrock((.6*x-.8*z)/89,(.8*x+.6*z)/117);
  return y+t*t*(3-2*t)*(coarse*18+fine*5.6);
}
export function baseGround(x,z){
  const u=x-23552,v=z-6144;
  const edge=Math.min(u,v,6141-u,6141-v);
  if(edge>=96)return sample(fields.coast,u/3,v/3,2048,2048);
  const far=horizonWeight(x,z);
  if(far>0){
    const h=sample(fields.horizon,x/64+384,z/64+384,1280,1024);
    return far===1?h:mix(sample(fields.world,x/8,z/8,4096,2048),h,far);
  }
  const outer=sample(fields.world,x/8,z/8,4096,2048);
  if(edge<=0)return outer;
  return mix(outer,sample(fields.coast,u/3,v/3,2048,2048),edge/96);
}
export function flightSurface(x,z,height=0){
  const y=ground(x,z);
  if(height>y+65)return y;
  const h=rockHeight(x,z,y,ground);
  if(h<1||!height||height>h+6)return h;
  // Keep the lens clear on slanted rock, including the two corners of
  // the closest terrain triangle that need not lie under the drone.
  let high=h;
  const ix=Math.floor(x/.375),iz=Math.floor(z/.375);
  for(let j=iz;j<=iz+1;j++)for(let i=ix;i<=ix+1;i++){
    const a=.375*i,b=.375*j;
    high=Math.max(high,rockHeight(a,b,ground(a,b),ground)-.55*Math.hypot(a-x,b-z));
  }
  return h+Math.min(3,high-h)*clamp((h+6-height)*.5,0,1);
}
export function launchHeight(p){return Math.max(0,flightSurface(p.x,p.z))+p.agl}
export function customSite(x,z){
  x=clamp(x,8,W-8);z=clamp(z,8,D-8);
  const dx=ground(x-50,z)-ground(x+50,z),dz=ground(x,z+50)-ground(x,z-50);
  return {name:'Custom launch',x,z,agl:30,yaw:Math.atan2(dx,dz)/rad,pitch:-12,speed:10};
}
function rotate(a,b,angle){
  const c=Math.cos(angle),s=Math.sin(angle);
  for(let i=0;i<3;i++){
    const old=a[i];a[i]=old*c+b[i]*s;b[i]=b[i]*c-old*s;
  }
}
export class Drone {
  constructor(site,mode){
    this.pos=[site.x,launchHeight(site),site.z];
    this.vel=[0,0,0];
    this.turn=[0,0,0];
    this.throttle=.32;
    this.attitude(site.yaw*rad,mode==='Acro'?site.pitch*rad:0,mode==='Acro'?(site.bank||0)*rad:0);
    if(mode==='Acro'){
      this.vel=this.forward.map(n=>n*site.speed);
      this.throttle=trimForTilt(this.up[1]);
    }
    this.rpm=motorRPM(this.throttle);this.updateInfo();
  }
  level(){
    this.attitude(this.heading,0,0);this.vel.fill(0);this.turn.fill(0);this.throttle=HOVER;this.rpm=1;
  }
  attitude(yaw,pitch,bank){
    this.forward=[Math.sin(yaw),0,-Math.cos(yaw)];
    this.right=[Math.cos(yaw),0,Math.sin(yaw)];
    this.up=[0,1,0];
    rotate(this.forward,this.up,pitch);
    rotate(this.up,this.right,bank);
  }
  updateInfo(h=flightSurface(this.pos[0],this.pos[2],this.pos[1])){
    const [x,y,z]=this.pos;
    this.heading=Math.atan2(this.forward[0],-this.forward[2]);
    this.speed=Math.hypot(...this.vel);
    this.asl=y;
    this.agl=this.asl-Math.max(0,h);
    this.edge=Math.min(x,W-x,z,D-z);
  }
  step(dt,input,options,time=0){
    const {yaw,pitch,bank,lift}=input, p=this.pos,v=this.vel;
    if(options.mode==='Acro'){
      acroStep(this,dt,input,options);
    }else{
      const heading=this.heading+(yaw*1.65+bank*.66)*dt;
      this.attitude(heading,mix(Math.asin(this.forward[1]),-.52*pitch,dt*5),mix(Math.asin(this.up[1]>0?-this.right[1]:0),bank*.65,dt*5));
      const f=Math.sin(heading),r=Math.cos(heading);
      v[0]=mix(v[0],pitch*48*f+bank*20*r,dt*1.9);
      v[2]=mix(v[2],-pitch*48*r+bank*20*f,dt*1.9);
      v[1]=mix(v[1],lift*29,dt*3);
      this.throttle=HOVER+lift*.29;this.rpm=motorRPM(this.throttle);this.turn.fill(0);
    }
    for(let i=0;i<3;i++)p[i]+=v[i]*dt;
    for(const i of [0,2]){
      const b=i===0?W:D;
      if(p[i]<4||p[i]>b-4){p[i]=clamp(p[i],4,b-4);v[i]=0}
    }
    if(p[1]>4800){p[1]=4800;v[1]=Math.min(0,v[1])}
    const h=flightSurface(p[0],p[2],p[1]);
    const sea=h<0&&p[1]<10?waveHeight(p[0],p[2],time,-h):0;
    const floor=h<0?Math.max(1.55,sea+1.05):h+1.4;
    if(p[1]<floor){
      p[1]=floor;
      v[1]=Math.max(v[1],0);
      const drag=Math.exp(-dt*5);
      v[0]*=drag;v[2]*=drag;
    }
    this.updateInfo(h);
  }
  view(opt,aspect){
    const f=[...this.forward],u=[...this.up];
    rotate(f,u,opt.tilt*rad);
    const wide=Math.tan(opt.fov*rad/2);
    const tx=wide*Math.min(1,Math.sqrt(aspect/1.35));
    return {pos:this.pos,f,u,r:this.right,tx,ty:tx/aspect,speed:this.speed,agl:this.agl};
  }
}
