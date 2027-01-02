import test from 'node:test';import assert from 'node:assert/strict';
import {graphicsCaps,graphicsPlan,gpuClass,GraphicsBudget,graphicsQuality,readVisualPreferences,saveVisualPreferences} from '../dist/graphics-budget.js';
import {GpuTimerQueries} from '../dist/gpu-timer.js';
const i={gpu:'integrated',maxWidth:8192,maxHeight:8192},d={...i,gpu:'discrete'},u={...i,gpu:'unknown'};
test('exact native desktop tiers, separate Adaptive scene size, phone caps',()=>{
 for(const c of [i,d,u]){let p=graphicsPlan(1920,1080,1,false,'High',c);assert.deepEqual([p.width,p.height,p.sceneWidth,p.sceneHeight],[1920,1080,1920,1080]);}
 let p=graphicsPlan(2560,1440,1,false,'Ultra',d);assert.deepEqual([p.width,p.height],[2560,1440]);p=graphicsPlan(3840,2160,1,false,'Ultra',d);assert.deepEqual([p.width,p.height],[3840,2160]);
 for(const c of [u,i]){p=graphicsPlan(3840,2160,1,false,'Ultra',c);assert(p.width*p.height<=2560000);assert(p.width<2560);}
 p=graphicsPlan(1920,1080,1,false,'Adaptive',i,.75);assert.deepEqual([p.width,p.height,p.sceneWidth,p.sceneHeight],[1920,1080,1440,810]);
 p=graphicsPlan(390,844,3,true,'High',d);assert(p.width*p.height<=1270500);assert.deepEqual(graphicsPlan(390,844,3,true,'Ultra',d).sceneWidth,p.sceneWidth);
 p=graphicsPlan(1920,1080,1,false,'Ultra',{...d,maxWidth:1024,maxHeight:512});assert(p.width<=1024&&p.height<=512);
 p=graphicsPlan(1920,1080,1,false,'Adaptive',i,.88,true);assert(p.width*p.height<=126000);
 assert.equal(gpuClass('ANGLE Intel Iris Xe'),'integrated');assert.equal(gpuClass('ANGLE NVIDIA GeForce RTX 4070'),'discrete');assert.equal(gpuClass('SwiftShader'),'software');assert.equal(gpuClass('masked WebKit'),'unknown');
});
test('real capability max sizes and separate visual preferences',()=>{
 const gl={MAX_TEXTURE_SIZE:1,MAX_RENDERBUFFER_SIZE:2,MAX_VIEWPORT_DIMS:3,getExtension:()=>({UNMASKED_RENDERER_WEBGL:4}),getParameter:i=>({1:8192,2:4096,3:[8192,2048],4:'Intel Iris Xe'})[i]};
 assert.deepEqual(graphicsCaps(gl),{gpu:'integrated',maxWidth:4096,maxHeight:2048});
 const store={s:null,getItem(){return this.s},setItem(k,v){this.s=v;}};assert.deepEqual(readVisualPreferences(store),{ultra:false,grade:'Neutral'});saveVisualPreferences({ultra:true,grade:'Filmic'},store);assert.deepEqual(readVisualPreferences(store),{ultra:true,grade:'Filmic'});assert.equal(graphicsQuality('High',readVisualPreferences(store)),'Ultra');assert.equal(graphicsQuality('Performance',readVisualPreferences(store)),'Performance');
});
function feed(policy,until,delta,query,target=60){for(let t=16.7;t<until;t+=16.7){policy.observe(t,typeof delta==='function'?delta(policy):delta,target,true,typeof query==='function'?query(policy):query,.63);}}
test('CPU/presentation stalls never silently drop render scale',()=>{const p=new GraphicsBudget();feed(p,20000,40,{count:8,p90:8});assert.equal(p.scale,1);assert.equal(p.reason,'CPU/presentation limited');});
test('confirmed GPU pressure reduces scene scale; governor supports 30fps target',()=>{const p=new GraphicsBudget();feed(p,10500,q=>q.scale<.99?16.7:31,q=>({count:8,p90:q.scale<.99?12:29}));assert(p.scale<1);const q=new GraphicsBudget();feed(q,12000,33.33,{count:8,p90:23},30);assert.equal(q.scale,1);});
test('no-timer downscale trial rolls back if it does not improve actual frame interval',()=>{const p=new GraphicsBudget();feed(p,28000,38,null);assert.equal(p.scale,1);assert(p.reason.includes('rejected')||p.reason.includes('rollback'));});
test('no lost or blocked timer reads and asynchronous result gating',()=>{
 let ready=false,reads=0,disjoint=false,lost=false,n=0;const ext={TIME_ELAPSED_EXT:1,GPU_DISJOINT_EXT:2,QUERY_COUNTER_BITS_EXT:3};
 const gl={QUERY_RESULT_AVAILABLE:4,QUERY_RESULT:5,getExtension:()=>ext,isContextLost:()=>lost,getQuery:()=>64,createQuery:()=>++n,beginQuery(){},endQuery(){},deleteQuery(){},getParameter:()=>disjoint,getQueryParameter:(q,k)=>{if(k===4)return ready;assert(ready);reads++;return 12500000}};
 const q=new GpuTimerQueries({maxPending:2,maxAgeMs:100});q.attach(gl);assert(q.begin('frame',0));assert(!q.begin('nested',0));q.end();q.begin('scene',16);q.end();assert(!q.begin('full',20));q.poll(gl,30);assert.equal(reads,0);ready=true;q.poll(gl,50);assert.equal(q.recent('frame',50).p90,12.5);assert.equal(reads,2);q.begin('frame',60);q.end();disjoint=true;q.poll(gl,70);assert.equal(reads,2);assert.equal(q.recent('frame',70).count,0);disjoint=false;ready=false;q.begin('frame',80);q.end();q.poll(gl,200);assert(!q.supported);lost=true;q.attach(gl,true);assert(!q.supported);
});
