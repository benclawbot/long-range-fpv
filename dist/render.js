import {GpuTimerQueries} from './gpu-timer.js';
import {bindRelief,stoneMesh,fields} from './geology.js';
import {uploadColorPilot} from './texture-pilot.js';
import {makeForestRenderer} from './forest.js';
import {assets,materials,clamp,mix,ground} from './world.js';
import * as shaders from './shaders.js?v=21';
import {fallProfileWidth,fallProfileHeight,fallProfileBase64} from './falls-data.js';
import {atlasW,atlasH,atmosphereBytes,atmosphereProfile} from './atmosphere-v21.js';

export function daylight(hour){
  const t=(hour-6)*Math.PI/12;
  const up=Math.sin(t);
  const sunDir=[Math.cos(t),up*.89,up*.456];
  const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
  const day=smooth((up+.13)/.58);
  const rise=smooth((up+.025)/.25);
  const warm=1-smooth((up-.04)/.83);
  // The measured sky-only irradiance of the source panorama is
  // RGB 1:1.176:1.747 (solar disk excluded). One directional sun supplies
  // direct light; the environment provides cool fill, not a second sun.
  const fill=.195*day, twilight=(1-day)*Math.max(0,1-Math.abs(up)/.45);
  return {sunDir,daylight:day,
    solar:[1.31,1.18-.58*warm,1.05-.78*warm].map(v=>v*rise),
    ambient:[.014+fill+twilight*.030,.022+fill*1.176+twilight*.026,.042+fill*1.747+twilight*.036],
    haze:[.082+day*(.49+.14*warm)+twilight*.19,.105+day*.558+twilight*.08,.175+day*.595+twilight*.055]};
}
// Terrain is drawn as nested square rings. Their total cost is independent of map size.
export function rings(n,first=0){
  const vertices=[],indices=[],end=[];
  for(let level=first;level<13;level++){
    const step=.375*2**level,origin=vertices.length/4;
    for(let j=-n;j<=n;j++)for(let i=-n;i<=n;i++){
      vertices.push(i,j,step,n);
      if(i===n||j===n)continue;
      if(level!==first&&i>=-n/2&&i<n/2&&j>=-n/2&&j<n/2)continue;
      const a=origin+(j+n)*(2*n+1)+i+n,b=a+2*n+1;
      indices.push(a,b,a+1,a+1,b,b+1);
    }
    end[level]=indices.length;
  }
  return {verts:new Float32Array(vertices),idx:new Uint32Array(indices),end};
}
export function webRenderer(gl,low){
  const gpuTimer=new GpuTimerQueries();gpuTimer.attach(gl);
  let supportsHDR=false,sceneHDR=false,gradeEV=0,gradeTime=NaN,gradeHour=NaN;
  try{supportsHDR=!low&&!!gl.getExtension('EXT_color_buffer_float');}catch{}
  const colorPrograms=[];
  const diag={hdr:false,hdrAvailable:supportsHDR,sceneWidth:0,sceneHeight:0,outputWidth:0,outputHeight:0,allocationFallbacks:0};
  // Every authored scene color uses the existing sqrt-radiance convention.
  // Decode at the fragment boundary; transparent waterfall/spray then blend
  // in linear half-float radiance, without clamping bright sunlight to RGBA8.
  function colorFragment(fs){
    if(fs.includes('uniform sampler2D scene;')||!fs.includes('out vec4 result;'))return fs;
    return fs.replace('void main(){','uniform float fpvHdrScene;\nvoid fpvOriginalColor(){')+'\nvoid main(){fpvOriginalColor();if(fpvHdrScene>.5){vec3 c=max(vec3(0.),result.rgb);result.rgb=c*c;}}';
  }
  function applyHDR(value){
    sceneHDR=value;diag.hdr=value;
    for(const p of colorPrograms){gl.useProgram(p.id);gl.uniform1f(p.loc.fpvHdrScene,value?1:0);}
  }
  // Compile-time switch: no new texture unit or runtime altitude/cloud lookup
  // in normal play. Explicit opt-in reloads with the experimental renderer.
  const physicalAtmosEnabled=!low&&(()=>{try{
    const force=new URLSearchParams(globalThis.location?.search||'').get('physicalAtmosphere');
    if(force==='0'||force==='1')return force==='1';
    return globalThis.localStorage?.getItem('fpv-physical-atmosphere-v21')==='on';
  }catch{return false;}})();
  function specializeAtmosphere(source){
    return physicalAtmosEnabled?source:source.replace(
      'uniform vec3 fpvAtmosProfile,fpvAtmosControl,fpvAirAway,fpvAirToward,fpvSkyReference;',
      'uniform vec3 fpvAtmosProfile,fpvAirAway,fpvAirToward,fpvSkyReference; const vec3 fpvAtmosControl=vec3(0.);');
  }
  const target=gl.TEXTURE_2D;
  const units={};
  let next=0;
  const anis=gl.getExtension('EXT_texture_filter_anisotropic'),cap=anis?gl.getParameter(anis.MAX_TEXTURE_MAX_ANISOTROPY_EXT):1;
  function texture(key,kind,mips){
    units[key]=next;
    gl.activeTexture(gl.TEXTURE0+next++);
    const tex=gl.createTexture();
    gl.bindTexture(kind,tex);
    gl.texParameteri(kind,gl.TEXTURE_MIN_FILTER,mips?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
    gl.texParameteri(kind,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]){
      gl.texParameteri(kind,axis,key==='relief'||(key==='sky'&&axis===gl.TEXTURE_WRAP_S)?gl.REPEAT:key==='mats'?gl.MIRRORED_REPEAT:gl.CLAMP_TO_EDGE);
    }
    if(mips&&anis){const requested=low?2:(key==='mats'||key==='nearScans'?8:4);gl.texParameterf(kind,anis.TEXTURE_MAX_ANISOTROPY_EXT,Math.max(1,Math.min(Number.isFinite(cap)?cap:1,requested)));}
    return tex;
  }
  for(const key of ['worldHeight','coastHeight','worldColor','coastColor','worldSky','coastSky','sky','horizonHeight','horizonColor','horizonSky']){
    const img=assets[key];
    texture(key,target,!img.rg);
    if(img.rg){
      // Preserve the original 1/16 m samples at summit elevations as well.
      const bytes=new Uint8Array(img.rg.length*2);
      for(let j=0;j<img.rg.length;j++){
        bytes[2*j]=img.rg[j]>>8;bytes[2*j+1]=img.rg[j]&255;
      }
      gl.texImage2D(target,0,gl.RG8,img.w,img.h,0,gl.RG,gl.UNSIGNED_BYTE,bytes);
    }
    else if(!uploadColorPilot(gl,key,target)){
      gl.texImage2D(target,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(target);
    }
  }
  texture('relief',target,true);
  gl.texImage2D(target,0,gl.R8,512,512,0,gl.RED,gl.UNSIGNED_BYTE,assets.relief);
  gl.generateMipmap(target);
  const array=gl.TEXTURE_2D_ARRAY;
  texture('mats',array,true);
  gl.texStorage3D(array,10,gl.RGBA8,512,512,materials.length);
  materials.forEach((name,i)=>gl.texSubImage3D(array,0,0,0,i,512,512,1,gl.RGBA,gl.UNSIGNED_BYTE,assets[name]));
  gl.generateMipmap(array);
  // Source-resolution-derived near scans are one mipmapped texture array,
  // no extra pass. Mobile/performance use the existing material array.
  const sharpScans=!low&&['near-rock','near-moss','near-snow'].every(k=>assets[k]);
  texture('nearScans',array,true);gl.texParameteri(array,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);gl.texParameteri(array,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
  if(sharpScans){gl.texStorage3D(array,11,gl.RGBA8,1024,1024,3);['near-rock','near-moss','near-snow'].forEach((k,i)=>gl.texSubImage3D(array,0,0,0,i,1024,1024,1,gl.RGBA,gl.UNSIGNED_BYTE,assets[k]));}
  else {gl.texStorage3D(array,1,gl.RGBA8,1,1,3);gl.texSubImage3D(array,0,0,0,0,1,1,3,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(12).fill(128));}
  gl.generateMipmap(array);
  // One 100 KiB immutable texture, generated offline from terrain and
  // relief, used by both the water surface and its attached droplets.
  texture('fallProfile',target,false);
  const profile=Uint8Array.from(atob(fallProfileBase64),x=>x.charCodeAt(0));
  gl.texImage2D(target,0,gl.RGBA8,fallProfileWidth,fallProfileHeight,0,gl.RGBA,gl.UNSIGNED_BYTE,profile);
  // One immutable optical/cloud cache, one sampler, no added scene draw.
  if(physicalAtmosEnabled){texture('fpvAtmosAtlas',target,false);
    gl.texImage2D(target,0,gl.RGBA8,atlasW,atlasH,0,gl.RGBA,gl.UNSIGNED_BYTE,atmosphereBytes());}
  const updateRelief=bindRelief(gl,texture,units);
  const shadowSize=low?768:1280;
  const shadowDepth=texture('shadeMap',target,false);
  // Opt-in desktop experiment. Same original depth sampler; 3 used atlas
  // quadrants. Unsupported formats/sizes restore legacy allocation.
  const requested=!low&&(()=>{try{const force=new URLSearchParams(globalThis.location?.search||'').get('shadow21');if(force==='0'||force==='1')return force==='1';return globalThis.localStorage?.getItem('fpv-wide-shadows-v21')==='on';}catch{return false;}})();
  let bandsEnabled=requested&&gl.getParameter(gl.MAX_TEXTURE_SIZE)>=shadowSize*2;
  if(bandsEnabled){
    gl.texImage2D(target,0,gl.DEPTH_COMPONENT24,shadowSize*2,shadowSize*2,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    if(gl.getError()!==gl.NO_ERROR){bandsEnabled=false;gl.texImage2D(target,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);}
  }else gl.texStorage2D(target,1,gl.DEPTH_COMPONENT24,shadowSize,shadowSize);
  gl.texParameteri(target,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(target,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  const shadeBuffer=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,shadeBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,target,shadowDepth,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  let shadowOK=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  if(bandsEnabled&&!shadowOK){
    bandsEnabled=false;
    gl.texImage2D(target,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    shadowOK=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  let shadeCenter=null,lastHour;
  const bands=[
    {half:1500,depth:12000,threshold:145,center:null,hour:null,tile:[1,0]},
    {half:6000,depth:32000,threshold:580,center:null,hour:null,tile:[0,1]}
  ];
  function snappedCenter(pos,right,up,half){
    const unit=2*half/shadowSize,center=pos.slice();
    for(const axis of [right,up]){
      const v=axis.reduce((sum,a,i)=>sum+a*pos[i],0),shift=Math.round(v/unit)*unit-v;
      for(let j=0;j<3;j++)center[j]+=axis[j]*shift;
    }
    return center;
  }
  const scene=texture('scene',target,false);
  function program(vs,fs){
    vs=specializeAtmosphere(vs);fs=specializeAtmosphere(fs);
    const id=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,colorFragment(fs)]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);gl.compileShader(shader);
      gl.attachShader(id,shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
    }
    gl.linkProgram(id);
    if(!gl.getProgramParameter(id,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(id));
    const loc={};
    gl.useProgram(id);
    for(let i=0;i<gl.getProgramParameter(id,gl.ACTIVE_UNIFORMS);i++){
      const key=gl.getActiveUniform(id,i).name;
      loc[key]=gl.getUniformLocation(id,key);
      if(key in units)gl.uniform1i(loc[key],units[key]);
    }
    const p={id,loc};if(loc.fpvHdrScene)colorPrograms.push(p);return p;
  }
  const forest=makeForestRenderer(gl,program,shaders,texture,units,fields,ground,low);
  const land=program(shaders.landVS,shaders.landFS);
  const sea=program(shaders.seaVS,shaders.seaFS);
  const sky=program(shaders.screenVS,shaders.skyFS);
  const scatter=program(shaders.scatterVS,shaders.scatterFS);
  // Compile the original Digital path with optional code removed. Even the
  // driver optimizer cannot perturb the original arithmetic with extra branches.
  const post=program(shaders.screenVS,shaders.postFS.replace('#define FPV_CAMERA_APPEARANCE 1',''));
  let cameraPost=null;
  try{cameraPost=program(shaders.screenVS,shaders.postFS);}
  catch(error){/* original Digital program remains available */}
  const cameraLooksSupported=!!cameraPost;
  const spray=program(shaders.sprayVS,shaders.sprayFS);
  const falls=program(shaders.fallsVS,shaders.fallsFS);
  const stone=stoneMesh(),stoneVao=gl.createVertexArray();
  gl.bindVertexArray(stoneVao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,stone.vertices,gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,12,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,stone.indices,gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  function upload(mesh,level){
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,mesh.verts,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    const idx=mesh.idx.subarray(0,mesh.end[level]);
    const small=mesh.verts.length/4<=65535;
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,small?new Uint16Array(idx):idx,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
    gl.bindVertexArray(null);
    return {vao,count:idx.length,type:small?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT};
  }
  const shadowLand=program(shaders.shadowVS,shaders.depthFS);

  const terrain=upload(rings(low?44:66),11);
  // Low preset keeps the same finest mesh spacing, with earlier LOD transitions.
  // It is preallocated once so the adaptive budget never allocates during flight.
  const compactTerrain=low?terrain:upload(rings(44),11);
  const casters=upload(rings(low?44:66,1),5);
  if(bandsEnabled){
    bands[0].mesh=upload(rings(24,4),11);
    bands[1].mesh=upload(rings(24,6),12);
  }
  const water=upload(rings(low?32:46),12);
  const compactWater=low?water:upload(rings(32),12);
  const distantWater=upload(rings(24,8),12);
  const discardDepth=[gl.DEPTH_ATTACHMENT];
  const frame=gl.createFramebuffer(),depth=gl.createRenderbuffer();
  let width=0,height=0,requestedW=0,requestedH=0,compact=low,desiredHDR=false,frameIndex=0,lastOutputW=0,lastOutputH=0;
  function allocate(w,h,wantHDR){
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
    gl.activeTexture(gl.TEXTURE0+units.scene);gl.bindTexture(target,scene);
    gl.texImage2D(target,0,wantHDR?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,wantHDR?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,target,scene,0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindTexture(target,null);return ok;
  }
  function prepareScene(w,h,wantHDR){
    if(w===requestedW&&h===requestedH&&wantHDR===desiredHDR&&width>0&&height>0)return true;
    requestedW=w;requestedH=h;gpuTimer.invalidate();desiredHDR=wantHDR;
    if(!allocate(w,h,wantHDR)){
      if(wantHDR){supportsHDR=false;diag.hdrAvailable=false;diag.allocationFallbacks++;wantHDR=desiredHDR=false;}
      if(!allocate(w,h,false)){
        // Bounded fallback, no incomplete target may be drawn or sampled.
        diag.allocationFallbacks++;w=Math.max(1,Math.floor(w*.67));h=Math.max(1,Math.floor(h*.67));
        if(!allocate(w,h,false)){width=height=0;gl.bindFramebuffer(gl.FRAMEBUFFER,null);return false;}
      }
    }
    width=w;height=h;applyHDR(wantHDR);diag.sceneWidth=w;diag.sceneHeight=h;return true;
  }
  function render(view,time,opt,scale=1,size=null){
    const outW=Number(gl.drawingBufferWidth)||gl.canvas.width,outH=Number(gl.drawingBufferHeight)||gl.canvas.height;
    const w=Math.min(outW,Math.max(1,Math.floor(size?.width||outW))),h=Math.min(outH,Math.max(1,Math.floor(size?.height||outH)));
    if(outW!==lastOutputW||outH!==lastOutputH){gpuTimer.invalidate();lastOutputW=outW;lastOutputH=outH;}
    diag.outputWidth=outW;diag.outputHeight=outH;
    if(!prepareScene(w,h,supportsHDR&&opt.quality!=='Performance'&&opt.hdr!==false))return;
    const now=globalThis.performance?.now?.()||0;gpuTimer.poll(gl,now);
    const passProfile=!!size?.profilePasses;
    // A sparse single-pass sample never nests TIME_ELAPSED queries.
    const pass=passProfile&&++frameIndex%12===0?['shadow','scene','post'][Math.floor(frameIndex/12)%3]:'frame';
    const whole=pass==='frame'&&gpuTimer.begin('frame',now);
    try{
    if(low||opt.quality==='Performance')compact=true;
    else if(opt.quality!=='Adaptive'||scale>.77)compact=false;
    else if(scale<.65)compact=true;
    const {pos,f,r,u,tx,ty}=view;
    const coastHeight=pos[1]<65&&pos[0]>25500?ground(pos[0],pos[2]):1000;
    const plungeEnabled=coastHeight<25&&coastHeight> -32;
    updateRelief(pos[0],pos[2],ground);
    const lighting=daylight(opt.hour);
    // An optional photographic curve uses a slowly adapted light proxy from
    // the actual sun/sky, not a fabricated luminance readback. Preserve night.
    const targetEV=clamp((.70-lighting.daylight)*.24,-.12,.22);
    if(!Number.isFinite(gradeTime)||time<gradeTime||Math.abs(opt.hour-gradeHour)>.40)gradeEV=targetEV;
    else gradeEV+=(targetEV-gradeEV)*(1-Math.exp(-Math.min(.25,time-gradeTime)/.75));
    gradeTime=time;gradeHour=opt.hour;
    const atmoScale=clamp((scale-.60)/.20,0,1);
    const physical=opt.quality!=='Performance'?atmoScale*atmoScale*(3.-2.*atmoScale):0;
    if(physicalAtmosEnabled)Object.assign(lighting,atmosphereProfile(lighting,pos[1],physical));
    const nightVisual=Number.isFinite(opt.hour)&&opt.hour>20.;
    lighting.fpvNightPreset=[nightVisual?1:0,0,0];
    if(nightVisual){lighting.ambient=lighting.ambient.map((v,i)=>v+[.010,.014,.023][i]);}
    const basis=[...r,...u,...f];
    const [x,y,z]=lighting.sunDir,inv=1/Math.hypot(x,z);
    const shadows=shadowOK&&view.agl<320&&y>.05&&opt.quality!=='Performance';
    const refresh=shadows&&(!shadeCenter||lastHour!==opt.hour||
      Math.hypot(pos[0]-shadeCenter[0],pos[1]-shadeCenter[1],pos[2]-shadeCenter[2])>33);
    lighting.shadeRight=[z*inv,0,-x*inv];
    lighting.shadeUp=[-y*x*inv,1/inv,-y*z*inv];
    if(refresh){
      // Snap both projected axes to the existing texel lattice on refresh.
      const unit=436/shadowSize;
      shadeCenter=pos.slice();
      for(const axis of [lighting.shadeRight,lighting.shadeUp]){
        const center=axis.reduce((v,a,i)=>v+a*pos[i],0);
        const shift=Math.round(center/unit)*unit-center;
        for(let j=0;j<3;j++)shadeCenter[j]+=axis[j]*shift;
      }
      lastHour=opt.hour;
    }
    lighting.shadeCenter=shadeCenter||pos;
    const broadWeight=opt.quality==='Adaptive'?clamp((scale-.68)/.12,0,1):1;
    const broadActive=bandsEnabled&&shadowOK&&y>.05&&opt.quality!=='Performance'&&broadWeight>0;
    const broadAnchor=[pos[0],broadActive?ground(pos[0],pos[2]):0,pos[2]];
    // Stagger the broad passes; invalidate stale solar direction immediately.
    // Position changes refresh one band at a time, never resize or allocate.
    let broadRefresh=null;
    if(broadActive){
      broadRefresh=bands.find(b=>b.hour!==opt.hour||!b.center||Math.hypot(broadAnchor[0]-b.center[0],broadAnchor[2]-b.center[2])>b.threshold)||null;
      if(broadRefresh){
        broadRefresh.center=snappedCenter(broadAnchor,lighting.shadeRight,lighting.shadeUp,broadRefresh.half);
        broadRefresh.hour=opt.hour;
      }
    }
    if(bandsEnabled){
      lighting.shadeProjection=[218,900,0];
      lighting.shadeMidCenter=bands[0].center||broadAnchor;
      lighting.shadeFarCenter=bands[1].center||broadAnchor;
      lighting.shadeBands=[1,...bands.map(b=>Number(broadActive&&b.center&&b.hour===opt.hour)*broadWeight)];
    }
    forest?.update(view,opt,scale,compact,time);
    function draw(obj,count,side=0,spacing=0){
      gl.useProgram(obj.id);
      const l=obj.loc;
      if(l.camera)gl.uniform3fv(l.camera,pos);
      if(l.lens)gl.uniform2f(l.lens,tx,ty);
      if(l.basis)gl.uniformMatrix3fv(l.basis,false,basis);
      if(l.time)gl.uniform1f(l.time,time);
      if(l.plungeEnabled)gl.uniform1f(l.plungeEnabled,plungeEnabled?1:0);
      if(l.plungeCrests)gl.uniform1i(l.plungeCrests,compact?3:5);
      if(l.plungeSpan)gl.uniform1f(l.plungeSpan,compact?100:132);
      if(l.renderQuality)gl.uniform1f(l.renderQuality,opt.quality==='Performance'||low?0:scale);
      if(l.nearScansReady)gl.uniform1f(l.nearScansReady,sharpScans&&opt.quality!=='Performance'?1:0);
      if(l.strength)gl.uniform1f(l.strength,clamp(view.speed/49,0,1.36)*opt.blur);
      if(l.cameraLook)gl.uniform1f(l.cameraLook,opt.cameraLook===1||opt.cameraLook===2?opt.cameraLook:0);
      if(l.cameraMotion)gl.uniform1f(l.cameraMotion,opt.cameraMotion===1?1:0);
      if(l.fpvFilm)gl.uniform1f(l.fpvFilm,opt.displayGrade==='Filmic'?1:0);
      if(l.fpvExposure)gl.uniform1f(l.fpvExposure,gradeEV);
      for(const key in lighting)if(l[key]){
        if(key==='daylight')gl.uniform1f(l[key],lighting[key]);
        else gl.uniform3fv(l[key],lighting[key]);
      }
      if(l.shadowReady)gl.uniform1f(l.shadowReady,shadows?clamp((320-view.agl)/100,0,1):0);
      if(obj===falls){
        // Each visible cascade is a single small mesh draw; no new textures.
        for(let i=0;i<shaders.falls.length;i++){
          const [x,z,dx,dz,run]=shaders.falls[i];
          const lateral=Math.hypot(pos[0]-x-dx*run*.5,pos[2]-z-dz*run*.5);
          if(lateral>2700)continue;
          const y=ground(x+dx*run*.5,z+dz*run*.5);
          const delta=[x+dx*run*.5-pos[0],y-pos[1],z+dz*run*.5-pos[2]];
          const dist=Math.hypot(...delta);
          if(dist>3000)continue;
          const forward=delta.reduce((sum,v,j)=>sum+v*f[j],0);
          const across=delta.reduce((sum,v,j)=>sum+v*r[j],0);
          const vertical=delta.reduce((sum,v,j)=>sum+v*u[j],0);
          // Conservative sphere encloses the terrain-following cascade.
          const radius=run*1.7+30;
          if(forward< -radius||Math.abs(across)>Math.max(0,forward)*tx+radius*(1+tx)||Math.abs(vertical)>Math.max(0,forward)*ty+radius*(1+ty))continue;
          const rows=lateral>700?96:low?140:220;
          gl.uniform1i(l.fallId,i);gl.uniform1i(l.fallRows,rows);
          gl.drawArrays(gl.TRIANGLES,0,rows*24*6);
        }
      }else if(obj===spray){
        gl.uniform1f(l.pixelScale,height/(2*ty));
        // Each fall stays in a fixed 4096-slot ID block. Interleaved
        // emitter types retain the same identity at reduced particle budgets.
        for(let i=0;i<shaders.falls.length;i++){
          const [x,z,dx,dz,run]=shaders.falls[i];
          const lateral=Math.hypot(pos[0]-x-dx*run*.5,pos[2]-z-dz*run*.5);
          if(lateral>1400)continue;
          const y=ground(x+dx*run*.5,z+dz*run*.5);
          const distance=Math.hypot(lateral,(pos[1]-y)*.7);
          if(distance>1480)continue;
          const budget=opt.quality==='Performance'||low?1024:scale<.77||distance>100?2048:4096;
          gl.drawArrays(gl.POINTS,i*4096,distance>470?Math.min(budget,1024):budget);
        }
        // Stable world-grid particles. Only coastal low flights invoke
        // them; a 60x60 / 80x80 pool reduces cost on lower presets.
        if(pos[1]<30&&pos[0]>25500){
          const seaSide=opt.quality==='Performance'||low?60:scale<.78?80:100;
          gl.uniform1i(l.seaSide,seaSide);
          gl.drawArrays(gl.POINTS,16384,seaSide*seaSide);
        }
      }else if(side){
        gl.uniform1f(l.spacing,spacing);
        gl.uniform1i(l.side,side);
        if(spacing>1){
          gl.bindVertexArray(stoneVao);
          gl.drawElementsInstanced(gl.TRIANGLES,stone.indices.length,gl.UNSIGNED_SHORT,0,side*side);
          gl.bindVertexArray(null);
        }else gl.drawArraysInstanced(gl.TRIANGLES,0,count,side*side);
      }else if(count){
        gl.bindVertexArray(count.vao);
        gl.drawElements(gl.TRIANGLES,count.count,count.type,0);
        gl.bindVertexArray(null);
      }
      else gl.drawArrays(gl.TRIANGLES,0,3);
    }
    function shadowTile(tx,ty){
      gl.bindFramebuffer(gl.FRAMEBUFFER,shadeBuffer);
      gl.viewport(tx*shadowSize,ty*shadowSize,shadowSize,shadowSize);
      if(bandsEnabled){gl.enable(gl.SCISSOR_TEST);gl.scissor(tx*shadowSize,ty*shadowSize,shadowSize,shadowSize);}
      gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    const shadowQuery=(refresh||broadRefresh)&&pass==='shadow'&&gpuTimer.begin('shadow',now);
    if(refresh){
      shadowTile(0,0);
      draw(shadowLand,casters);
      forest?.paint(view,time,lighting,shadows,true);
      if(bandsEnabled)gl.disable(gl.SCISSOR_TEST);
    }
    if(broadRefresh){
      const original=lighting.shadeCenter;
      lighting.shadeCenter=broadRefresh.center;
      lighting.shadeProjection=[broadRefresh.half,broadRefresh.depth,1];
      shadowTile(...broadRefresh.tile);
      draw(shadowLand,broadRefresh.mesh);
      gl.disable(gl.SCISSOR_TEST);
      lighting.shadeCenter=original;
      lighting.shadeProjection=[218,900,0];
    }
    if(shadowQuery)gpuTimer.end();
    const sceneQuery=pass==='scene'&&gpuTimer.begin('scene',now);
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
    gl.viewport(0,0,width,height);
    gl.activeTexture(gl.TEXTURE0+units.scene);gl.bindTexture(target,null);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);draw(land,compact?compactTerrain:terrain);gl.disable(gl.CULL_FACE);
    forest?.paint(view,time,lighting,shadows);

    if(view.agl<120){
      draw(scatter,stone.indices.length,low?12:18,6.5);
      if(view.agl<18)draw(scatter,18,low||opt.quality==='Performance'?32:scale<.77?40:50,.51);
    }
    if(pos[0]>12000)draw(sea,pos[0]<25000?distantWater:compact?compactWater:water);
    gl.depthFunc(gl.LEQUAL);draw(sky);gl.depthFunc(gl.LESS);
    if(pos[0]>22700&&pos[0]<30500&&pos[2]>5300&&pos[2]<13300){
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      draw(falls);gl.disable(gl.BLEND);
    }
    if((pos[1]<30&&pos[0]>25500)||(pos[0]>23700&&pos[0]<29300&&pos[2]>6200&&pos[2]<12500)){
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);draw(spray);gl.depthMask(true);gl.disable(gl.BLEND);
    }
    gl.invalidateFramebuffer(gl.FRAMEBUFFER,discardDepth);
    if(sceneQuery)gpuTimer.end();
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,outW,outH);
    gl.activeTexture(gl.TEXTURE0+units.scene);gl.bindTexture(target,scene);
    const postQuery=pass==='post'&&gpuTimer.begin('post',now);
    draw(cameraPost&&(opt.cameraLook===1||opt.cameraLook===2)?cameraPost:post);
    if(postQuery)gpuTimer.end();
    }finally{if(whole||gpuTimer.active)gpuTimer.end();}
  }
  render.gpuTimers=gpuTimer;render.diagnostics=()=>({...diag,gpu:gpuTimer.status()});
  render.resetGpuTimers=()=>gpuTimer.invalidate();render.cameraLooksSupported=cameraLooksSupported;return render;
}
