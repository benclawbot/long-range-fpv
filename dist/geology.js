// Project the upper envelopes of the four source scans onto the same
// continuous grid as the ground. No loose, intersecting cliff shells.
export const scans=[];
export const SIZE=512, TILE=32, PITCH=[.375,1.5,6];
const clamp=x=>Math.min(1,Math.max(0,x));
const smooth=x=>{const a=clamp(x);return a*a*(3-2*a)};
export async function loadRocks(){
  const response=await fetch('media/outcrops.bin');
  if(!response.ok)throw Error('Missing rock relief');
  const raw=new Uint8Array(await response.arrayBuffer());
  if(raw.length!==4*4096)throw Error('Incomplete rock relief');
  scans.length=0;
  for(let k=0;k<4;k++){
    let map=Float32Array.from(raw.subarray(k*4096,k*4096+4096),v=>v/375);
    // Fill isolated scan pinholes and taper the edge before resampling.
    for(let pass=0;pass<4;pass++){
      const dst=new Float32Array(4096);
      for(let z=1;z<63;z++)for(let x=1;x<63;x++){
        const i=z*64+x;
        dst[i]=(map[i]*4+2*(map[i-1]+map[i+1]+map[i-64]+map[i+64])+
          map[i-65]+map[i-63]+map[i+65]+map[i+63])*.0625;
      }
      map=dst;
    }
    scans.push(map);
  }
}
function noise(x,z){
  let r=Math.imul(x,1779033703)^Math.imul(z,3144134277);
  r=Math.imul(r^(r>>>16),0x7feb352d);r=Math.imul(r^(r>>>15),0x846ca68b);
  return ((r^(r>>>16))>>>0)/4294967296;
}
function place(i,j,step,surface){
  const a=noise(i+step,j),b=noise(i,j+step),r=noise(i+728,j-508);
  const x=(i+.13+.74*a)*step,z=(j+.12+.76*b)*step,y=surface(x,z);
  if(y<5)return;
  const h=.21*step;
  const sx=surface(x-h,z)-surface(x+h,z),sz=surface(x,z-h)-surface(x,z+h);
  const grade=Math.sqrt(sx*sx+sz*sz)/(2*h),large=step>50;
  if(grade<(large?.56:.27)+.36*r)return;
  const id=large?(y<360?3:grade>1.1?2:1):(r<.48?0:grade>.98?2:1);
  const angle=Math.atan2(sx,sz)+(a-.5)*.6,size=(.75+.65*b)*step;
  const width=size*[.46,1.09,.89,1.54][id];
  const depth=size*[.51,.8,.58,.53][id];
  const height=size*[.29,.38,.35,.44][id]*Math.min(1,y/26);
  return {x,y,z,dx:Math.sin(angle),dz:Math.cos(angle),width,depth,height,id,step};
}

// A ring of fixed tiles. Only newly exposed rows/columns are rasterized.
// Texture wrap leaves every retained sample at the exact same address.
export class ReliefField{
  constructor(pitch){
    this.pitch=pitch;this.stride=SIZE*pitch;
    this.values=new Uint16Array(SIZE*SIZE);
    this.tiles=Array((SIZE/TILE)**2);
    this.scratch=new Uint8Array(TILE*TILE*2);
    this.blocks=new Map();
  }
  build(tx,tz,surface){
    const {pitch,values}=this;
    const x0=tx*TILE*pitch,z0=tz*TILE*pitch,span=pitch*TILE;
    const ix=(tx*TILE)&511,iz=(tz*TILE)&511;
    for(let j=0;j<TILE;j++){
      const a=(iz+j)*SIZE+ix;values.fill(0,a,a+TILE);
    }
    for(const step of [29,94]){
      const margin=1.17*step;
      const imax=Math.floor((x0+span+margin)/step),jmax=Math.floor((z0+span+margin)/step);
      for(let j=Math.floor((z0-margin)/step);j<=jmax;j++){
        for(let i=Math.floor((x0-margin)/step);i<=imax;i++){
          const key=(step===29?0:16777216)+(i+512)*4096+(j+512);
          let b=this.blocks.get(key);
          if(b===undefined){
            b=place(i,j,step,surface)||null;
            this.blocks.set(key,b);
          }
          if(!b)continue;
          const rx=(Math.abs(b.dz)*b.width+Math.abs(b.dx)*b.depth)/2;
          const rz=(Math.abs(b.dx)*b.width+Math.abs(b.dz)*b.depth)/2;
          if(b.x+rx<x0||b.z+rz<z0||b.x-rx>=x0+span||b.z-rz>=z0+span)continue;
          const a=Math.max(0,Math.ceil((b.x-rx-x0)/pitch)),c=Math.min(TILE-1,Math.floor((b.x+rx-x0)/pitch));
          const d=Math.max(0,Math.ceil((b.z-rz-z0)/pitch)),e=Math.min(TILE-1,Math.floor((b.z+rz-z0)/pitch));
          const data=scans[b.id],gain=b.height*(step===29?390:262);
          for(let row=d;row<=e;row++){
            const dz=z0+row*pitch-b.z;
            for(let col=a;col<=c;col++){
              const dx=x0+col*pitch-b.x;
              const u=((dx*b.dz-dz*b.dx)/b.width+.5)*63,v=((dx*b.dx+dz*b.dz)/b.depth+.5)*63;
              if(u<0||u>=63||v<0||v>=63)continue;
              const l=u|0,h=v|0,k=l+h*64,f=u-l,g=v-h;
              const val=(data[k]*(1-f)+data[k+1]*f)*(1-g)+(data[k+64]*(1-f)+data[k+65]*f)*g;
              const index=(iz+row)*SIZE+ix+col;
              values[index]=Math.max(values[index],Math.round(val*gain));
            }
          }
        }
      }
    }
  }
  update(x,z,surface){
    const tx=Math.floor(x/(TILE*this.pitch)),tz=Math.floor(z/(TILE*this.pitch));
    if(this.tx===tx&&this.tz===tz)return;
    this.tx=tx;this.tz=tz;
    if(this.blocks.size>(this.pitch===6?20000:7500))this.blocks.clear();
    for(let j=tz-8;j<tz+8;j++)for(let i=tx-8;i<tx+8;i++){
      const id=(j&15)*16+(i&15),prev=this.tiles[id];
      if(prev&&prev.i===i&&prev.j===j)continue;
      this.build(i,j,surface);
      this.tiles[id]={i,j};
    }
  }
  sample(x,z){
    const a=x/this.pitch,b=z/this.pitch,i=Math.floor(a),j=Math.floor(b);
    const x0=i&511,x1=(i+1)&511,z0=(j&511)*SIZE,z1=((j+1)&511)*SIZE;
    const f=a-i,g=b-j,p=this.values;
    return ((p[z0+x0]*(1-f)+p[z0+x1]*f)*(1-g)+(p[z1+x0]*(1-f)+p[z1+x1]*f)*g)/1024;
  }
}
export const fields=PITCH.map(step=>new ReliefField(step));
export function prepareRelief(x,z,surface){
  for(const field of fields)field.update(x,z,surface);
}
export function rockHeight(x,z,base,surface){
  if(!scans.length||base<1)return base;
  const field=fields[0];
  if(field.tx===undefined||Math.abs(x-(field.tx+.5)*12)>15||Math.abs(z-(field.tz+.5)*12)>15)
    field.update(x,z,surface);
  return base+fields[0].sample(x,z)*smooth((base-1)/8);
}
// Each context independently tracks which tiles it uploaded, including after
// a context restore or a jump to a custom map position.
export function bindRelief(gl,texture,units){
  const states=fields.map((field,j)=>{
    const key=['outcropNear','outcropFar','outcropRidge'][j];
    texture(key,gl.TEXTURE_2D,false);
    const target=gl.TEXTURE_2D;
    gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.REPEAT);
    gl.texStorage2D(target,1,gl.RG8,SIZE,SIZE);
    return {field,slot:units[key],seen:[]};
  });
  return (x,z,surface)=>{
    prepareRelief(x,z,surface);
    for(const {field,slot,seen} of states){
      const {tiles,scratch,values}=field;
      gl.activeTexture(gl.TEXTURE0+slot);
      for(let n=0;n<tiles.length;n++){
        if(seen[n]===tiles[n])continue;
        const ox=(n&15)*TILE,oz=(n>>4)*TILE;
        let k=0;
        for(let j=0;j<TILE;j++){
          let p=(oz+j)*SIZE+ox;
          for(let i=0;i<TILE;i++){
            const v=values[p++];scratch[k++]=v>>8;scratch[k++]=v&255;
          }
        }
        gl.texSubImage2D(gl.TEXTURE_2D,0,ox,oz,TILE,TILE,gl.RG,gl.UNSIGNED_BYTE,scratch);
        seen[n]=tiles[n];
      }
    }
  };
}

// Closed index buffer with unique poles and a shared longitude seam.
export function stoneMesh(slices=12,levels=8){
  const points=[0,1,0],indices=[];
  for(let j=1;j<levels;j++)for(let i=0;i<slices;i++){
    const lat=Math.PI*j/levels,lon=Math.PI*2*i/slices;
    points.push(Math.cos(lon)*Math.sin(lat),Math.cos(lat),Math.sin(lon)*Math.sin(lat));
  }
  const bottom=points.length/3;points.push(0,-1,0);
  for(let i=0;i<slices;i++){
    const next=(i+1)%slices;
    indices.push(0,1+next,1+i);
    for(let j=0;j<levels-2;j++){
      const a=1+j*slices+i,b=1+j*slices+next;
      indices.push(a,b,a+slices,b,b+slices,a+slices);
    }
    indices.push(bottom,bottom-slices+i,bottom-slices+next);
  }
  return {vertices:new Float32Array(points),indices:new Uint16Array(indices)};
}
