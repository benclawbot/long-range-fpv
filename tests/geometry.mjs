import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadWorld, sites, ground, flightSurface, assets} from '../dist/world.js';
import {fields, prepareRelief, stoneMesh, TILE, SIZE} from '../dist/geology.js';
import {landVS} from '../dist/shaders.js';

global.Image=class{decode(){readFileSync('dist/'+this.src)}};
global.fetch=async path=>new Response(readFileSync('dist/'+path));
await loadWorld(()=>{});

// Each edge must belong to exactly two oppositely wound triangles.
const {vertices,indices}=stoneMesh();
const edges=new Map(),used=new Set();
for(let k=0;k<indices.length;k+=3){
  const ids=indices.slice(k,k+3);
  const [a,b,c]=Array.from(ids,i=>vertices.slice(i*3,i*3+3));
  const normal=[0,1,2].map(i=>{
    const j=(i+1)%3,t=(i+2)%3;
    return (b[j]-a[j])*(c[t]-a[t])-(b[t]-a[t])*(c[j]-a[j]);
  });
  assert.ok(normal.reduce((sum,q,i)=>sum+q*a[i],0)>0,'degenerate or inward triangle');
  ids.forEach((u,i)=>{
    const v=ids[(i+1)%3],key=Math.min(u,v)+':'+Math.max(u,v);
    used.add(u);
    const pair=edges.get(key)||[];
    pair.push(Math.sign(u-v));edges.set(key,pair);
  });
}
for(const pair of edges.values())assert.deepEqual(pair.sort(),[-1,1]);
assert.equal(used.size,vertices.length/3);
assert.equal(used.size-edges.size+indices.length/3,2);
console.log('Closed stone shell',used.size,'vertices,',edges.size,'paired edges,',indices.length/3,'faces');

// A packed 16-bit height must be fetched before filtering the byte channels.
// For example, rounding the blended high byte at 0x7fff -> 0x8000
// introduces an 8 m discontinuity in the middle of a 6.25 cm slope.
assert.match(landVS,/texelFetch\(tex,/);
const {rg}=assets.coastHeight;
let carries=0;
for(let i=0;i<rg.length-1;i+=19){
  const a=rg[i],b=rg[i+1];
  if((a>>8)===(b>>8))continue;
  const encoded=v=>Math.fround((v&255)/255);
  const mid=(encoded(a>>8)+encoded(b>>8))*2040+(encoded(a)+encoded(b))*7.96875;
  assert.ok(Math.abs(mid-(a+b)/32)<.001);
  carries++;
}
assert.ok(carries>1000);
console.log('Sub-millimetre midpoint error at',carries,'height byte transitions');

let checks=0,nonzero=0;
for(const point of [...sites,{x:2600,z:2300},{x:6600,z:11880},{x:27830,z:2380}]){
  const x=Math.round(point.x/48)*48,z=Math.round(point.z/48)*48;
  function snapshot(){
    const list=[];
    for(const field of fields){
      assert.equal(field.tiles.length,(SIZE/TILE)**2);
      for(let i=-18;i<=18;i++)for(let j=-18;j<=18;j++){
        const v=field.sample(x+i*field.pitch*6+.11,z+j*field.pitch*6-.07);
        assert.ok(Number.isFinite(v)&&v>=0&&v<32);
        list.push(v);checks++;if(v>0)nonzero++;
      }
    }
    return list;
  }
  prepareRelief(x-.01,z-.01,ground);
  const original=snapshot();
  prepareRelief(x+.01,z+.01,ground);
  assert.deepEqual(snapshot(),original);
  prepareRelief(x+1450,z-1200,ground);
  prepareRelief(x,z,ground);
  assert.deepEqual(snapshot(),original);
  assert.ok(Math.abs(flightSurface(x,z)-ground(x,z)-fields[0].sample(x,z))<.0001||ground(x,z)<9);
}
assert.ok(nonzero>1000);
console.log(checks,'rock samples stable across tile crossings and map jumps');

// The fine ring collapses its boundary to exactly the coarse ring's hole.
for(const n of [22,24,32,44,46,66]){
  for(const center of [-843.1,-.1,0,.999,1,14883.4,73208.8]){
    const even=i=>2*Math.floor((Math.floor(center)+i)/2);
    const fine=new Set(Array.from({length:2*n+1},(_,k)=>even(k-n)));
    const coarse=new Set(Array.from({length:n+1},(_,k)=>2*(Math.floor(center/2)+k-n/2)));
    assert.deepEqual(fine,coarse);
  }
}
console.log('All land and ocean ring boundaries coincide');

// Simulate approaching the same terrain from 720 m out. At shared grid
// nodes all three caches must reconstruct exactly the same scanned rock.
let samples=0,raised=0;
for(const site of sites.slice(0,4)){
  const x=6*Math.round(site.x/6),z=6*Math.round(site.z/6);
  const sample=field=>{
    const values=[];
    for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){
      values.push(field.sample(x+i*6,z+j*6));
    }
    return values;
  };
  prepareRelief(x,z+720,ground);
  const distant=sample(fields[2]);
  prepareRelief(x,z+246,ground);
  assert.deepEqual(sample(fields[1]),distant);
  assert.deepEqual(sample(fields[2]),distant);
  prepareRelief(x,z,ground);
  assert.deepEqual(sample(fields[0]),distant);
  samples+=distant.length;
  raised+=distant.filter(h=>h>.25).length;
}
assert.ok(raised>20);
console.log(samples,'shared ridge heights preserved on approach, including',raised,'raised rock samples');
