import {spectrum,waveScale,shore} from './ocean.js';
const precision=`#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler2DArray;
uniform vec3 camera;
uniform mat3 basis;
uniform vec2 lens;
uniform float time;
uniform float renderQuality;
uniform sampler2D relief,worldHeight,coastHeight,worldColor,coastColor,sky,worldSky,coastSky;
uniform sampler2D horizonHeight,horizonColor,horizonSky;
uniform sampler2D outcropNear,outcropFar,outcropRidge;
float elevation(sampler2D tex,vec2 uv){
  // Some GPUs round filtered RG8 channels before unpacking, causing
  // 16 m needles at byte carries. Interpolate explicitly at high precision.
  vec2 dims=vec2(textureSize(tex,0));
  vec2 xy=clamp(uv*dims-.5,vec2(0.),dims-1.);
  ivec2 a=ivec2(xy),b=min(a+1,ivec2(dims)-1);
  vec2 f=fract(xy);
  vec2 rowA=mix(texelFetch(tex,a,0).rg,texelFetch(tex,ivec2(b.x,a.y),0).rg,f.x);
  vec2 rowB=mix(texelFetch(tex,ivec2(a.x,b.y),0).rg,texelFetch(tex,b,0).rg,f.x);
  return dot(mix(rowA,rowB,f.y),vec2(4080.,15.9375))-128.;
}
float reliefAt(sampler2D tex,vec2 p,float scale){
  return dot(textureLod(tex,(p/scale+.5)/512.,0.).rg,vec2(63.75,.2490234375));
}
float outcrops(vec2 p,float d){
  // Each cache covers at least seven whole tiles in every direction.
  if(d>=1296.)return 0.;
  if(d<=36.)return reliefAt(outcropNear,p,.375);
  if(d>=312.)return reliefAt(outcropRidge,p,6.)*(1.-smoothstep(720.,1296.,d));
  float coarse=reliefAt(outcropFar,p,1.5);
  if(d>210.)return mix(coarse,reliefAt(outcropRidge,p,6.),smoothstep(210.,312.,d));
  if(d>=75.)return coarse;
  return mix(reliefAt(outcropNear,p,.375),coarse,smoothstep(36.,75.,d));
}
uniform sampler2DArray mats,nearScans;
uniform float nearScansReady;
uniform vec3 sunDir,ambient,solar,haze;
uniform float daylight;
uniform vec3 shadeCenter,shadeRight,shadeUp;
vec3 lightCoords(vec3 p){
  vec3 d=p-shadeCenter;
  return vec3(dot(d,shadeRight)/218.,dot(d,shadeUp)/218.,-dot(d,sunDir)/900.);
}
vec2 local(vec2 p){return p-vec2(23552,6144);}
float weight(vec2 q){
  vec2 edge=min(q,6141.-q);
  return clamp(min(edge.x,edge.y)/96.,0.,1.);
}
vec2 wideUV(vec2 p){return (p+4.)/vec2(32768,16384);}
vec2 coastUV(vec2 q){return (q+1.5)/6144.;}
// The last terrain ring extends past the map. Continue the same landscape
// at 64 m spacing, transitioning over one sample outside the map.
vec2 horizonUV(vec2 p){return (p+24576.+32.)/vec2(81920.,65536.);}
float horizonWeight(vec2 p){
  vec2 outside=max(-p,p-vec2(32768.,16384.));
  return smoothstep(0.,64.,max(outside.x,outside.y));
}
float heightAt(vec2 p){
  vec2 q=local(p);
  float edge=weight(q);
  if(edge>=1.)return elevation(coastHeight,coastUV(q));
  float farMix=horizonWeight(p);
  if(farMix>=1.)return elevation(horizonHeight,horizonUV(p));
  float h=elevation(worldHeight,wideUV(p));
  if(farMix>0.)return mix(h,elevation(horizonHeight,horizonUV(p)),farMix);
  if(edge>0.)h=mix(h,elevation(coastHeight,coastUV(q)),edge);
  return h;
}
// Filter the same displacement as ground() as the grid recedes.
// Derive the footprint from world distance so adjacent rings agree at seams.
float ridgeHeight(vec2 p,float footprint){
  float y=heightAt(p);
  if(y<=1.||footprint>55.)return y;
  vec2 a=vec2(p.x+.21*p.y,p.y-.21*p.x)/vec2(318.,459.);
  vec2 b=mat2(.6,.8,-.8,.6)*p/vec2(89.,117.);
  float lod=log2(max(1.,footprint*.85));
  float big=textureLod(relief,a,lod).r-.575;
  float small=textureLod(relief,b,lod*1.24).r-.575;
  y+=smoothstep(7.,53.,y)*(big*18.+small*5.6)*(1.-smoothstep(22.,55.,footprint));
  return y+outcrops(p,distance(p,camera.xz))*smoothstep(1.,9.,y);
}
`;
const groundShading=`
uniform highp sampler2DShadow shadeMap;
uniform float shadowReady;
uniform sampler2D forestDensity;
float contact(vec3 p){
  vec3 clip=lightCoords(p);
  float edge=max(abs(clip.x),abs(clip.y));
  if(edge>=1.||shadowReady<=0.)return 1.;
  vec3 uvw=.5*clip+.5;
  uvw.z-=(.58+length(p-shadeCenter)*.011)/1800.;
  float visible=texture(shadeMap,uvw);
  return 1.-.76*(1.-visible)*shadowReady*(1.-smoothstep(.60,.98,edge));
}
vec3 terrain(vec2 p){
  vec2 q=local(p);
  vec3 base=mix(texture(worldColor,wideUV(p)).rgb,texture(coastColor,coastUV(q)).rgb,weight(q));
  float blend=horizonWeight(p);
  vec2 uv=horizonUV(p),dx=dFdx(uv),dy=dFdy(uv);
  if(blend>0.)base=mix(base,textureGrad(horizonColor,uv,dx,dy).rgb,blend);
  return base;
}
vec3 lightmap(vec2 p, vec3 n, vec2 localLight){
  vec2 q=local(p);
  vec3 slopes=mix(texture(worldSky,wideUV(p)).rgb,texture(coastSky,coastUV(q)).rgb,weight(q));
  float blend=horizonWeight(p);
  vec2 uv=horizonUV(p),dx=dFdx(uv),dy=dFdy(uv);
  if(blend>0.)slopes=mix(slopes,textureGrad(horizonSky,uv,dx,dy).rgb,blend);
  vec2 weights=abs(sunDir.xz);
  weights/=max(.01,weights.x+weights.y);
  float obstruction=dot(weights,vec2(sunDir.x>0.?slopes.r:slopes.b,slopes.g));
  float shade=smoothstep(-.03,.04,asin(sunDir.y)*.63662-obstruction);
  float lambert=max(0.,dot(n,sunDir));
  // Approximate the sky/ground irradiance split per surface orientation.
  // Terrain colour already includes prebaked visibility and soft bounce;
  // don't multiply a second heavy AO over the entire scene.
  float skyHemisphere=.57+.43*clamp(n.y,0.,1.);
  vec3 bounced=ambient*vec3(.89,.68,.49)*(.32*(1.-skyHemisphere));
  return sqrt((ambient*skyHemisphere+bounced)*localLight.x+solar*shade*lambert*localLight.y);
}
`;
const projection=`
vec4 project(vec3 pos){
  vec3 v=(pos-camera)*basis;
  return vec4(v.xy/lens, v.z*1.000008-.24,v.z);
}
float opticalDensity(float y0,float y1,float k){
  float dh=(y1-y0)*k;
  return abs(dh)<.001?exp(-.5*(y0+y1)*k):(exp(-y0*k)-exp(-y1*k))/dh;
}
vec3 aerial(vec3 rgb,vec3 delta){
  float d=max(.001,length(delta));
  float glow=max(0.,dot(delta/d,sunDir));
  // Two exponential density bands: low aerosol haze and high molecular
  // scattering. Integrate along the sightline and blend optical radiance
  // in linear space. Mountain crests retain contrast above valley haze.
  float y0=max(0.,camera.y),y1=max(0.,camera.y+delta.y);
  float aerosol=opticalDensity(y0,y1,.00070);
  float molecular=opticalDensity(y0,y1,.000125);
  vec3 extinction=vec3(.000052)*aerosol+vec3(.0000058,.0000135,.0000331)*molecular;
  vec3 transmittance=exp(-extinction*d);
  vec3 scatter=haze+solar*vec3(.17,.105,.044)*pow(glow,8.);
  vec3 radiance=rgb*rgb*transmittance+scatter*scatter*(1.-transmittance);
  return sqrt(max(vec3(0.),radiance));
}
`;
const grid=`
layout(location=0) in vec4 vertex;
vec2 gridPoint(vec2 origin){
  vec2 eye=origin/vertex.z;
  vec2 cell=floor(eye)+vertex.xy;
  vec2 dist=abs(cell-eye);
  float t=smoothstep(.66*vertex.w,vertex.w-2.,max(dist.x,dist.y));
  return (cell-t*mod(cell,2.))*vertex.z;
}
// Collapse the complete 3D edge. Sampling at a sliding horizontal
// coordinate can pick up a different peak partway through a transition.
float fixedHeight(vec2 p,vec2 eye){
  return ridgeHeight(p,max(0.,(distance(p,eye)-4.)*.65/vertex.w));
}
vec3 terrainPoint(vec2 origin){
  vec2 eye=origin/vertex.z;
  vec2 cell=floor(eye)+vertex.xy;
  vec2 dist=abs(cell-eye);
  float t=smoothstep(.57*vertex.w,vertex.w-2.,max(dist.x,dist.y));
  vec2 a=cell*vertex.z,b=(cell-mod(cell,2.))*vertex.z;
  if(t==0.||all(equal(a,b)))return vec3(a.x,fixedHeight(a,origin),a.y);
  float parent=fixedHeight(b,origin);
  if(t==1.)return vec3(b.x,parent,b.y);
  return mix(vec3(a.x,fixedHeight(a,origin),a.y),vec3(b.x,parent,b.y),t);
}
`;
export const landVS=precision+projection+grid+`
out vec3 position;
out vec3 normal;
out vec2 localLight;
float obstructionAt(vec2 p,float y,float span){
  float height=heightAt(p+sunDir.xz*span);
  return smoothstep(.012,.087,(height-y)/span-sunDir.y);
}
void main(){
  position=terrainPoint(camera.xz);
  vec2 p=position.xz;
  float dist=distance(p,camera.xz);
  float footprint=max(0.,(dist-4.)*.65/vertex.w);
  float y=position.y;
  gl_Position=project(position);
  // Keep shared vertices in place while skipping light and slope lookups
  // on the far side of the camera or deep beneath the ocean.
  vec2 margin=abs(gl_Position.xy)-vec2(gl_Position.w);
  if(max(margin.x,margin.y)>vertex.z*18.*max(1.,1./min(lens.x,lens.y))||y< -80.){
    normal=vec3(0.,1.,0.); localLight=vec2(1.); return;
  }
  float h=max(.68,footprint);
  vec2 dx=vec2(h,0.);
  float east=ridgeHeight(p+dx,footprint),west=ridgeHeight(p-dx,footprint);
  float north=ridgeHeight(p-dx.yx,footprint),south=ridgeHeight(p+dx.yx,footprint);
  normal=normalize(vec3(west-east,2.*h,north-south));
  // A short shadow ray closes the gap between the baked horizon directions.
  float sky=1.,shade=1.;
  if(dist<2700. && y>0.){
    float cavity=(east+west+north+south-4.*y)/h;
    sky=1.-.34*smoothstep(.02,1.3,cavity);
    float nearShade=obstructionAt(p,y+1.2,14.);
    float midShade=obstructionAt(p,y+1.4,49.);
    float farShade=obstructionAt(p,y+1.6,149.);
    shade=1.-max(max(nearShade,midShade),farShade);
  }
  localLight=mix(vec2(sky,shade),vec2(1.),smoothstep(1200.,2700.,dist));
}`;
// Surveyed lips, downhill directions, run lengths and half widths in metres.
export const falls=[
  [25336,10814,-.27,.96,132,9],[25534,9745,.25,.97,109,13],
  [26794,8860,0,1,51,6],[27763,7790,.3,.95,98,8]
];
const vec=a=>'vec'+a.length+'('+a.map(v=>v.toFixed(2)).join(',')+')';
const cascades=`
const vec4 lips[4]=vec4[4](${falls.map(row=>vec(row.slice(0,4)))});
const vec2 sizes[4]=vec2[4](${falls.map(row=>vec(row.slice(4)))});
`;
export const landFS=precision+projection+groundShading+cascades+`
in vec3 position;
in vec3 normal;
in vec2 localLight;
out vec4 result;
vec3 sampleMat(vec2 uv,float kind){return texture(mats,vec3(uv,kind),.03).rgb;}
vec3 cascade(vec3 col,vec2 p,vec3 illumination){
  int id=p.x<25450.?0:p.x<26100.?1:p.x<27400.?2:3;
  vec4 lip=lips[id];
  vec2 q=p-lip.xy;
  float run=sizes[id].x;
  float along=dot(q,lip.zw);
  float lateral=dot(q,vec2(lip.w,-lip.z));
  if(abs(lateral)>38.||along< -8.||along>run+25.)return col;
  float t=clamp(along/run,0.,1.);
  float drift=sin(along*.127+float(id))*1.3+sin(along*.067-.9)*1.5;
  float x=lateral+drift;
  float width=sizes[id].y*(.48+.65*t+.10*sin(along*.14));
  // Downhill flow coordinates use both horizontal travel and the falling
  // surface's elevation. Stretch cellular foam into narrow moving rivulets,
  // then fracture them at a second scale.
  float flow=along-position.y*.48;
  vec2 stream=vec2(x*.25,flow*.011-time*.55);
  vec3 a=texture(mats,vec3(stream,3.)).rgb;
  vec3 b=texture(mats,vec3(stream*vec2(2.03,2.71)+vec2(.01*time,-.17*time),3.)).rgb;
  float ribbons=smoothstep(.06,.63,a.r*.82+b.r*.53);
  float foam=smoothstep(.06,.66,b.r*.72+a.r*.59);
  float edge=abs(x)/max(width,1.)+.27*(.5-b.r);
  float ends=smoothstep(-3.,3.,along)*(1.-smoothstep(run-4.,run+6.,along));
  float pool=length(vec2(lateral*.71,along-run))/sizes[id].y;
  vec2 poolUV=vec2(lateral,along-run)*.095+vec2(.004*time,-.039*time);
  float swirls=texture(mats,vec3(poolUV,3.)).r;
  float basin=1.-smoothstep(.64,1.44,pool+.21*swirls);
  float water=(1.-smoothstep(.61,1.05,edge))*ends;
  float wet=(1.-smoothstep(.77,1.85,edge))*ends;
  // Darkened rocky runnel and plunge pool remain visible through the edge
  // of the flow; only the aerated centre actually reaches white.
  col*=1.-.56*wet;
  vec3 transparentFlow=mix(col,vec3(.135,.42,.46)*illumination,.51);
  vec3 ribbonColor=mix(vec3(.52,.70,.74),vec3(.99,1.,1.),clamp(.32+.60*ribbons+.45*foam-.21*edge,0.,1.));
  float aerated=(1.-smoothstep(.42,.96,edge))*(.61+.39*foam);
  vec3 sheet=mix(transparentFlow,ribbonColor*illumination,clamp(aerated+.35*ribbons,0.,1.));
  vec3 plunge=mix(vec3(.076,.30,.326),vec3(.83,.93,.95),smoothstep(.20,.79,swirls+.19*foam+.24-.43*pool));
  return mix(mix(col,plunge*illumination,basin),sheet,water);
}
// Tangent gradients from the same scans as the color layers. Mirrored
// repeats reverse the appropriate component of each normal.
vec2 detailNormal(vec2 uv,float layer){
  vec2 signs=1.-2.*mod(floor(uv),2.);
  return (texture(mats,vec3(uv,layer),.15).rg*2.-1.)*signs*vec2(1.,-1.);
}
// Seamless physically scaled world-space projection. Skip negligible axis
// contributions to prevent near-horizontal texture stretches and save reads.
vec3 triMat(vec3 pos,float freq,float layer,vec3 w,vec3 posDx,vec3 posDy){
  vec3 v=vec3(0.);float total=0.;
  vec2 x=pos.zy*freq+vec2(.17,.54), y=mat2(.8,.6,-.6,.8)*pos.xz*freq, z=pos.xy*freq+vec2(.51,.14);
  vec2 dx=posDx.zy*freq,dy=posDy.zy*freq,ex=mat2(.8,.6,-.6,.8)*posDx.xz*freq,ey=mat2(.8,.6,-.6,.8)*posDy.xz*freq,fx=posDx.xy*freq,fy=posDy.xy*freq;
  if(w.x>.018){v+=w.x*textureGrad(mats,vec3(x,layer),dx,dy).rgb;total+=w.x;}
  if(w.y>.018){v+=w.y*textureGrad(mats,vec3(y,layer),ex,ey).rgb;total+=w.y;}
  if(w.z>.018){v+=w.z*textureGrad(mats,vec3(z,layer),fx,fy).rgb;total+=w.z;}
  return v/max(.01,total);
}
void main(){
  vec3 delta=position-camera;
  float d=length(delta);
  vec2 p=position.xz;
  if(position.y< -9.)discard;
  vec3 n=normalize(normal);
  vec3 base=terrain(p);
  float woodland=texture(forestDensity,p/vec2(32768.,16384.)).r;
  vec3 anchor=position-vec3(16384.,1024.,8192.);
  vec3 anchorDx=dFdx(anchor),anchorDy=dFdy(anchor);
  float detailQuality=smoothstep(.60,.88,renderQuality);
  vec3 triWeight=n*n;triWeight*=triWeight;
  triWeight/=max(.0001,dot(triWeight,vec3(1.)));
  float cliff=1.-smoothstep(.36,.83,n.y);
  float snowMask=smoothstep(.46,.77,base.b+.18*(base.b-base.r));
  float greenMask=smoothstep(.035,.175,base.g-base.b);
  float shore=(1.-smoothstep(3.,10.,position.y))*smoothstep(.038,.166,base.r-base.b);
  vec2 turn=mat2(.6,.8,-.8,.6)*anchor.xz;
  vec3 color=base;
  float green=greenMask,ice=snowMask;
  float highFreq=.44;
  // Large-scale lithological units remain fixed in world space. Their folded
  // bedding is exposed by cliff normals rather than drawn across the grass.
  // Two CC0 aerial scans drive contiguous mineral/soil domains at different
  // physical scales; their variations are not warped with perspective.
  if(d<11000.){
    float district=sampleMat(turn*.00064+vec2(.237,.713),8.).g;
    float regolith=sampleMat(anchor.xz*.0022+vec2(.52,.17),13.).g;
    float meadowPatch=sampleMat(turn*.0037+vec2(.71,.28),9.).g;
    float shelf=smoothstep(.55,.92,n.y)*smoothstep(32.,185.,position.y);
    float facies=smoothstep(.25,.55,district);
    float scree=smoothstep(.10,.35,regolith)*(1.-smoothstep(.48,.83,n.y));
    float foldedY=anchor.y+dot(anchor.xz,vec2(.225,-.135))
               +36.*sin(anchor.x*.0016+anchor.z*.0021)+14.*sin(anchor.z*.0061);
    float bedding=sin(foldedY*.072+district*2.1);
    float seam=sin(foldedY*.187+regolith*3.8);
    float bedEdge=smoothstep(.67,.96,bedding)*smoothstep(-.72,.42,seam);
    vec3 mineralTint=mix(vec3(.86,.93,1.01),vec3(1.08,.98,.83),facies);
    mineralTint*=1.-.11*bedEdge*cliff;
    // Distinct exposed stone and turf rather than multiplying the same
    // color-noise over every biome. Upper snowline follows slope and shelter.
    float grassCover=greenMask*smoothstep(.41,.80,n.y);
    grassCover=clamp(grassCover+(.27*(meadowPatch-.39)+.14*(district-.36))*shelf*greenMask,0.,1.);
    // Alpine soil and scree interrupt the turf along exposed faces and on
    // drier local pockets. The region comes from genuine aerial scans.
    float barePatch=smoothstep(.40,.57,regolith+.35*(meadowPatch-.39));
    grassCover*=1.-barePatch*(.29+.23*cliff)*(1.-woodland*.58);
    float snowHold=smoothstep(.34,.88,n.y+(.46-regolith)*.30);
    ice=snowMask*mix(.46,1.,snowHold);
    ice=clamp(ice+(1.-ice)*snowMask*.23*smoothstep(.41,.68,meadowPatch)*shelf,0.,1.);
    green=grassCover*(1.-ice);
    float rockAmount=(1.-grassCover)*(1.-ice)*(1.-shore);
    vec3 dryStone=mix(vec3(.375,.356,.335),base*.87,.42);
    if(rockAmount>.024){
      vec3 stone=vec3(1.);
      if(cliff<.975)stone=sampleMat(anchor.xz*.0058+vec2(.41,.17),8.)/vec3(.431,.364,.205);
      if(cliff>.025){
        vec3 wallRock=triMat(anchor,.0091,4.,triWeight,anchorDx,anchorDy)/vec3(.419,.397,.346);
        stone=mix(stone,wallRock,cliff);
      }
      dryStone*=clamp(stone,.51,1.62)*mineralTint*(1.-.16*scree);
      dryStone=mix(dryStone,dryStone*vec3(1.18,1.09,.92),scree*.31);
    }
    vec3 turfTone=mix(vec3(.24,.31,.13),vec3(.44,.42,.21),smoothstep(.12,.46,regolith));
    if(grassCover*(1.-ice)>.024){
      vec3 turf=triMat(anchor,.016,5.,triWeight,anchorDx,anchorDy);
      turfTone*=clamp(turf/vec3(.389,.390,.220),.54,1.43);
      turfTone=mix(turfTone,vec3(.47,.435,.29),smoothstep(.44,.64,district)*shelf*.52);
      float forestSoil=woodland*(1.-smoothstep(350.,1050.,d))*shelf;
      turfTone=mix(turfTone,vec3(.26,.24,.145)*clamp(turf/vec3(.389,.390,.220),.62,1.4),forestSoil*.56);
    }
    vec3 frost=vec3(.86,.88,.91);
    if(ice>.024){
      vec3 drift=triMat(anchor,.0107,10.,triWeight,anchorDx,anchorDy);
      frost*=clamp(drift/vec3(.528,.528,.578),.69,1.22);
      frost=mix(frost,vec3(.67,.73,.79),snowMask*(1.-snowHold)*.27);
    }
    vec3 mixed=mix(mix(dryStone,turfTone,grassCover),frost,ice);
    if(shore>.024){vec3 tidal=sampleMat(anchor.xz*.033,11.);mixed=mix(mixed,vec3(.72,.63,.51)*clamp(tidal/vec3(.294,.269,.176),.72,1.30),shore);}
    float materialBlend=.82*(1.-smoothstep(6500.,11000.,d));
    color=mix(base,mixed,materialBlend);
  }
  // Actual scanned mid-frequency textures supply the surface character;
  // independent scales avoid the uniform painted-looking noise of one repeated
  // texture. Triplanar rock texture is used only at the distances that resolve it.
  float midRange=mix(3200.,4600.,detailQuality);
  if(d<midRange){
    float macro=.397,rockContrast=0.,leafSoil=.39,iceDetail=.77;
    if((1.-green)*(1.-ice)*(1.-shore)>.035){
      macro=triMat(anchor,.0242,4.,triWeight,anchorDx,anchorDy).g;
      float rubble=sampleMat(anchor.xz*.024+vec2(.41,.26),13.).g;
      rockContrast=mix((rubble-.25)*.98,(macro-.397)*1.26,cliff);
    }
    if(green>.035)leafSoil=triMat(anchor,.043,5.,triWeight,anchorDx,anchorDy).g;
    if(ice>.035)iceDetail=triMat(anchor,.048,6.,triWeight,anchorDx,anchorDy).r;
    float textureFade=1.-smoothstep(midRange*.37,midRange,d);
    float variance=mix(rockContrast,(leafSoil-.39)*.93,green);
    variance=mix(variance,(iceDetail-.77)*.82,ice);
    color*=1.+clamp(variance,-.37,.48)*textureFade*(1.-shore);
    highFreq=mix(macro,leafSoil,green);
    if(d<520.){
      vec3 rock=vec3(.421,.40,.368),sod=vec3(.4,.4,.238),frost=vec3(.81,.845,.89),sand=vec3(.73,.625,.5);
      float rockAmt=(1.-green)*(1.-ice)*(1.-shore),grassAmt=green*(1.-ice)*(1.-shore);
      if(rockAmt>.025)rock=triMat(anchor,.085,0.,triWeight,anchorDx,anchorDy);
      if(grassAmt>.025)sod=sampleMat(turn*.143,1.);
      if(ice>.025)frost=sampleMat(turn*.105,2.);
      if(shore>.025)sand=sampleMat(anchor.xz*.10,7.);
      float closeUp=(1.-smoothstep(25.,165.,d))*detailQuality;
      if(closeUp>.005&&nearScansReady>0.){
        mat2 twist=mat2(.8,.6,-.6,.8);
        if(rockAmt>.025){
          vec3 micro=vec3(0.);float sum=0.;
          if(triWeight.x>.025){micro+=texture(nearScans,vec3(twist*anchor.zy*.35,0.)).rgb*triWeight.x;sum+=triWeight.x;}
          if(triWeight.y>.025){micro+=texture(nearScans,vec3(twist*anchor.xz*.35,0.)).rgb*triWeight.y;sum+=triWeight.y;}
          if(triWeight.z>.025){micro+=texture(nearScans,vec3(twist*anchor.xy*.35,0.)).rgb*triWeight.z;sum+=triWeight.z;}
          rock*=mix(vec3(1.),clamp(micro/max(.02,sum)/vec3(.35,.32,.27),.55,1.55),closeUp*.65);
        }
        if(grassAmt>.025){vec3 moss=texture(nearScans,vec3(turn*.28,1.)).rgb;sod*=mix(vec3(1.),clamp(moss/vec3(.40,.40,.32),.64,1.55),closeUp*.49);}
        if(ice>.025){vec3 snow=texture(nearScans,vec3(turn*.24,2.)).rgb;frost*=mix(vec3(1.),clamp(snow/vec3(.64,.63,.60),.64,1.46),closeUp*.45);}
      }
      vec3 grain=mix(rock/vec3(.421,.40,.368),sod/vec3(.4,.4,.238),green);
      grain=mix(grain,frost/vec3(.81,.845,.89),ice);
      grain=mix(grain,sand/vec3(.73,.625,.5),shore);
      color*=mix(vec3(1.),clamp(grain,.48,1.66),.69*(1.-smoothstep(160.,520.,d)));
    }
  }
  // Material-space normal maps span the middle flight distance, independent
  // of the height field. Steep faces use a vertical projection; near grain
  // is triplanar and fades at the Nyquist-safe footprint.
  float normalRange=mix(1850.,2600.,detailQuality);
  if(d<normalRange){
    vec3 v=vec3(0.);
    if((1.-green)*(1.-ice)>.035){
      vec2 top=detailNormal(anchor.xz*.0084+vec2(.22,.36),14.);
      v=vec3(top.x,0.,top.y);
      if(cliff>.09){
        vec2 flankX=detailNormal(anchor.zy*.0223,15.);
        vec2 flankZ=detailNormal(anchor.xy*.0223,15.);
        vec3 faceNormal=(vec3(0.,flankX.y,flankX.x)*triWeight.x+vec3(flankZ.x,flankZ.y,0.)*triWeight.z)/max(.001,triWeight.x+triWeight.z);
        v=mix(v,faceNormal,cliff);
      }
    }
    if(green>.035){vec2 pasture=detailNormal(turn*.029,16.);v=mix(v,vec3(.6*pasture.x+.8*pasture.y,0.,-.8*pasture.x+.6*pasture.y),green);}
    if(ice>.035){vec2 snow=detailNormal(turn*.033,17.);v=mix(v,vec3(snow.x,0.,snow.y)*1.12,ice);}
    if(shore>.01)v=mix(v,vec3(detailNormal(anchor.xz*.057,18.),0.).xzy*.65,shore);
    float fade=1.-smoothstep(normalRange*.385,normalRange,d);
    n=normalize(n+(v-n*dot(v,n))*fade*.93);
    if(d<150.&&detailQuality>.005){
      float faceMask=(1.-shore)*(1.-ice*.85)*(1.-green*.9);
      float sharpness=(1.-smoothstep(35.,150.,d))*faceMask*detailQuality;
      vec2 dx=detailNormal(anchor.zy*.078,15.);
      vec2 dy=detailNormal(anchor.xz*.078,15.);
      vec2 dz=detailNormal(anchor.xy*.078,15.);
      vec3 micro=triWeight.x*vec3(0.,dx.y,dx.x)+triWeight.y*vec3(dy.x,0.,dy.y)+triWeight.z*vec3(dz.x,dz.y,0.);
      n=normalize(n+.46*sharpness*(micro-n*dot(micro,n)));
    }
  }
  // Aerial canopy shading makes forest coverage legible beyond tree LOD
  // distance. Macro patches use the offline ecological mask, not a uniform
  // green tint; unforested rock and snow retain their mineral material.
  float distantForest=smoothstep(170.,620.,d)*woodland*greenMask*(1.-ice)*(1.-shore);
  if(distantForest>.002){
    float canopyPattern=sampleMat(turn*.053,5.).g;
    float aerialCanopy=sampleMat(anchor.xz*.0143+vec2(.34,.23),9.).g;
    float canopy=clamp(.94+(canopyPattern-.39)*1.6+(aerialCanopy-.38)*.65,.68,1.27);
    vec3 canopyColor=mix(vec3(.25,.30,.16),vec3(.34,.37,.21),smoothstep(.36,.57,aerialCanopy))*canopy;
    color=mix(color,canopyColor,clamp(distantForest*.82,0.,.72));
  }
  float wetness=1.-smoothstep(.2,2.8,position.y);
  if(position.y<8.){
    float swash=.36+.26*sin(time*1.07+p.y*.058+.09*p.x)+.11*sin(p.y*.164-time*.76);
    float wet=1.-smoothstep(swash,swash+1.35,position.y);
    color=mix(color,color*vec3(.57,.63,.68)+vec3(.057,.064,.073),wet);
  }
  vec3 surface=lightmap(p,n,localLight*vec2(1.,contact(position)));
  color=max(color,.025)*surface;
  vec3 viewDir=-normalize(delta);
  float glint=clamp(dot(reflect(-viewDir,n),sunDir),0.,1.);
  color=mix(color,haze*sqrt(ambient+solar*.48),wetness*.45*pow(max(0.,1.-max(0.,dot(n,viewDir))),3.));
  // Roughness varies per facies; dry scree and grass are almost diffuse,
  // snow has a broad soft sheen, while the surf produces narrower glints.
  float roughness=mix(.83,.51,ice);roughness=mix(roughness,.22,wetness);
  roughness=clamp(roughness+(highFreq-.443)*.19,.14,.94);
  float specPower=mix(16.,92.,1.-roughness);
  color+=solar*localLight.y*(wetness*.27+ice*.056+.010*(1.-green))*pow(glint,specPower);
  if(d<3200.&&p.x>25250.&&p.x<27900.&&p.y>7730.&&p.y<11000.)
    color=mix(color,cascade(color,p,sqrt(ambient+solar*.63)),1.-smoothstep(2200.,3200.,d));
  color-=max(color-.81,vec3(0.))*.58;
  result=vec4(aerial(color,delta),1.);
}`;
const skySample=`
vec3 skyColor(vec3 ray){
  // True orientable 360° sky-only panorama derived from unclipped
  // measured HDR radiance. The captured sun was removed offline, and its
  // azimuth is aligned to the game's one sun, also used for reflections.
  float turn=fract((atan(ray.x,-ray.z)-atan(sunDir.x,-sunDir.z))/6.2831853+.59509277);
  float elevation=clamp(ray.y,0.,1.);
  float v=1.-asin(elevation)*.63661977;
  vec3 col=textureLod(sky,vec2(turn,v),0.).rgb;
  float sunlight=clamp(max(solar.r,max(solar.g,solar.b))/.95,0.,1.);
  // Daylight uses the calibrated panorama directly. Clouds fade in low
  // light but adopt the warm tone from a low sun instead of staying white.
  vec3 exposure=vec3(.14,.19,.30)+daylight*vec3(.86,.81,.70);
  col*=exposure;
  float warm=(1.-smoothstep(.18,.68,sunDir.y))*sunlight;
  col=mix(col,col*vec3(1.10,.91,.83),warm*.63);
  float horizon=smoothstep(0.,.105,elevation);
  float toward=max(0.,dot(ray,sunDir));
  vec3 fogColor=haze+solar*vec3(.17,.105,.044)*pow(toward,8.);
  return sqrt(mix(fogColor*fogColor,col*col,horizon));
}
`;
const wave=`
float breakerPhase(vec2 p){
  float z=p.y-7550.;
  float bend=.00038*min(1e6,z*z);
  return (p.x-27900.-bend)*.175+time*1.31+.52*sin(z*.042+time*.43)+.7*sin(z*.018-time*.31);
}
float groupHeight(vec2 p){
  return .78+.22*sin((p.y-7550.)*.022+p.x*.012+time*.39);
}
`;
const oceanSurface=wave+`
void addWave(inout vec3 s,vec4 component,float distanceToEye,vec2 p){
  vec2 k=component.yz;
  float amplitude=component.x*(1.-smoothstep(21.,64.,distanceToEye*length(k)));
  float a=dot(k,p)+component.w*time;
  float sn=sin(a),cs=cos(a);
  s+=amplitude*vec3(sn-.09*(1.-2.*sn*sn),k*cs*(1.+.36*sn));
}
vec3 surfaceAt(vec2 p,float dist,float depth,out float waveTop){
  vec3 waves=vec3(0.);waveTop=0.;
  if(dist<900.&&depth>${shore.wetEdge}){
    // Advect the spectrum and transform its slope by the warp Jacobian.
    float a1=p.y*.024+p.x*.006+time*.21;
    float a2=p.y*.053-p.x*.009-time*.29;
    float a3=p.x*.021+p.y*.013-time*.17;
    vec2 wp=p+vec2(7.8*sin(a1)+3.7*sin(a2),5.3*cos(a3));
    ${spectrum.map(v=>'addWave(waves,vec4('+v.join(',')+'),dist,wp);').join('\n    ')}
    vec2 flow=7.8*cos(a1)*vec2(.006,.024)+3.7*cos(a2)*vec2(-.009,.053);
    waves.yz+=waves.y*flow-waves.z*5.3*sin(a3)*vec2(.021,.013);
    float shoal=1.-smoothstep(5.,28.,depth);
    float phase=breakerPhase(p);
    float a=sin(phase)+.24*sin(phase*2.-.84);
    float grad=cos(phase)+.48*cos(phase*2.-.84);
    float z=p.y-7550.;
    float strength=1.56*groupHeight(p)*shoal*(1.-smoothstep(165.,390.,dist));
    vec2 direction=vec2(.175,abs(z)<1000.?-.000133*z:0.);
    vec3 sea=waves*(1.-.51*shoal)+strength*vec3(a,direction*grad);
    sea*=${waveScale}*smoothstep(${shore.wetEdge},2.3,depth);
    // Match shoreHeight() for the mesh, spray and aircraft. The derivative
    // of the soft trough limit keeps reflections from creasing at its onset.
    // The far ocean rings are coarser than the sand mesh. Reserve a
    // little more clearance for interpolation error as their cells widen.
    float waterDepth=max(0.,depth-.004*max(dist-55.,0.));
    float knee=${shore.knee}*waterDepth;
    if(sea.x< -knee){
      float travel=${shore.travel}*waterDepth,excess=-sea.x-knee;
      float factor=travel/(travel+excess);
      sea.x=-knee-excess*factor;
      sea.yz*=factor*factor;
    }
    if(depth<${shore.washDepth}){
      float wet=smoothstep(${shore.wetEdge},0.,depth)*(1.-smoothstep(0.,${shore.washDepth},depth));
      sea.x+=wet*(${shore.film}+${shore.runup}*smoothstep(-1.,1.,a))*(1.-smoothstep(165.,390.,dist));
    }
    waveTop=waves.x;return sea;
  }
  return vec3(0.);
}`;
export const seaVS=precision+projection+grid+oceanSurface+`
out vec3 position;
out float depth;
out vec2 waveSlope;
out float waveTop;
void main(){
  vec2 p=gridPoint(camera.xz);
  float dist=distance(p,camera.xz);
  depth=dist<920.?-heightAt(p):70.;
  vec3 sea=surfaceAt(p,dist,depth,waveTop);
  waveSlope=-sea.yz;
  position=vec3(p.x,sea.x,p.y);
  gl_Position=project(position);
}`;
export const seaFS=precision+projection+skySample+wave+`
in vec3 position;
in float depth;
in vec2 waveSlope;
in float waveTop;
out vec4 result;
void main(){
  vec2 p=position.xz;
  vec3 delta=position-camera;
  vec3 view=normalize(-delta);
  float dist=length(delta);
  float closeup=1.-smoothstep(160.,1080.,dist);
  float phase=breakerPhase(p);
  float floorDepth=mix(depth,-heightAt(p),smoothstep(55.,280.,dist));
  float crest=(sin(phase)+.24*sin(phase*2.-.84))*groupHeight(p);
  // Coherent long wind fronts with two independently advected local
  // capillary scales. Mips quiet both scales beyond their pixel footprints.
  vec3 pattern=texture(mats,vec3(p*.039+vec2(.043,.003)*time,3.)).rgb;
  vec3 detail=pattern;
  if(renderQuality>.45&&closeup>.002)detail=texture(mats,vec3(vec2(.8*p.x+.6*p.y,-.6*p.x+.8*p.y)*.24+vec2(.033,-.056)*time,3.)).rgb;
  float swellA=pattern.r;
  float swellB=detail.r;
  float whitecaps=texture(mats,vec3(p*vec2(.0032,.0063)+vec2(.004,-.002)*time,3.)).r;
  float patches=texture(mats,vec3(p*.016+vec2(.013,.005)*time,3.)).r;
  vec2 ripple=vec2(0.);
  if(closeup>.002)ripple=texture(mats,vec3(p*.105+time*vec2(.033,-.030),17.)).rg*2.-1.;
  vec2 chop=texture(mats,vec3(p*.0063+time*vec2(.011,.005),14.)).rg*2.-1.;
  vec2 slope=waveSlope+vec2(.09*(swellA-.38),.10*(swellB-.38))*closeup;
  slope+=.42*ripple*closeup+.23*chop*(1.-smoothstep(1000.,6400.,dist));
  vec3 normal=normalize(vec3(slope.x,1.,slope.y));
  float facing=max(0.,dot(view,normal));
  // Schlick water/air dielectric F0=0.020, with a grazing-angle reflection
  // and depth/view-dependent transmission calculated in linear radiance.
  float fresnel=.0204+.9796*pow(1.-facing,5.);
  // Unresolved surface roughness gently reduces perfectly mirrored grazing
  // peaks, especially at a dense breaking crest.
  fresnel*=.93+.07*smoothstep(.06,.7,facing);
  float shallows=1.-smoothstep(2.,28.,floorDepth);
  float nearshore=1.-smoothstep(4.,17.,floorDepth);
  float visibility=1.-smoothstep(.9,3.2,fwidth(phase));
  float column=max(0.,floorDepth+position.y);
  vec3 deep=vec3(.050,.192,.255);
  deep*=deep;
  vec3 shallow=vec3(.126,.58,.49);
  shallow*=shallow;
  float waterColor=exp(-column*.058);
  vec3 body=mix(deep,shallow,waterColor);
  body*=.87+.24*(patches-.20)+.13*(whitecaps-.22);
  // The ocean floor scan appears through a short water column; normal-based
  // offset models refracted sightlines. Turquoise water is a depth effect,
  // not white foam pasted over all incoming swell.
  if(column<22.&&dist<2200.){
    vec2 refractUV=(p+normal.xz*min(4.,column*.35))*.034;
    vec3 bottom=texture(mats,vec3(refractUV,11.)).rgb;
    float angle=max(.54,sqrt(.44+.56*facing*facing));
    vec3 transmission=exp(-column/angle*vec3(.40,.15,.11));
    float reveal=(1.-smoothstep(1400.,2200.,dist));
    // A pair of refracted ripple lattices break up the sunlit sand in very
    // shallow water (never screen-space caustics or added render passes).
    if(renderQuality>.45&&column<8.){
      float caustic=pow(clamp(.5+.5*sin(p.x*.91+p.y*.53+1.4*sin(p.y*.70-time*.68)+time*.44),0.,1.),8.);
      float cross=pow(clamp(.5+.5*cos(p.x*.68-p.y*.77+1.0*sin(p.x*.35+time*.71)),0.,1.),8.);
      bottom*=.96+.22*(caustic+cross)*exp(-column*.24)*daylight*(1.-smoothstep(4.,8.,column));
    }
    body=mix(body,body*(1.-transmission)+bottom*bottom*transmission,reveal);
  }
  body+=vec3(.006,.033,.028)*smoothstep(.35,2.2,position.y)*shallows*closeup;
  body+=vec3(.001,.014,.013)*crest*shallows*nearshore*visibility;
  vec3 reflected=reflect(-view,normal);
  // A roughness floor avoids a false hard horizon at individual small facets.
  vec3 reflectionDir=normalize(vec3(reflected.x,max(.008,reflected.y),reflected.z));
  vec3 skyLight=mix(haze,vec3(.34,.55,.88)*sqrt(ambient+solar*.7),smoothstep(.02,.65,reflectionDir.y));
  if(dist<3000.)skyLight=mix(skyLight,skyColor(reflectionDir),1.-smoothstep(1700.,3000.,dist));
  vec3 skyRadiance=skyLight*skyLight;
  vec3 illumination=max(vec3(.015),ambient+solar*.61);
  vec3 col=mix(body*illumination,skyRadiance,fresnel);
  // Narrow grazing solar highlights and their wider capillary tails.
  vec3 h=normalize(view+sunDir);
  float nDotH=max(0.,dot(normal,h));
  float light=max(0.,dot(reflectionDir,sunDir));
  float glitter=pow(nDotH,190.)*.73+pow(nDotH,42.)*.047;
  col+=solar*(glitter*fresnel*.95+pow(light,92.)*.12)*smoothstep(0.,.1,sunDir.y);
  // Foam follows the advancing high-curvature crest only. The retreating
  // lace pattern and patchy deep-water whitecaps are a separate thin layer,
  // leaving clean water between crests rather than a continuous milky sheet.
  float wash=1.-smoothstep(.18,1.68,floorDepth);
  float head=position.y/${waveScale}-.5*waveTop;
  float lace=smoothstep(.23,.67,swellA*.76+swellB*.39);
  float crestBand=smoothstep(.58,1.15,crest+.30*(patches-.25)+.19*(swellA-.30))*visibility;
  float curl=smoothstep(.57,1.23,head+.19*(swellA-.3))*nearshore*closeup;
  float openCrest=.07+.93*smoothstep(.18,.55,whitecaps+.36*patches+.15*swellA);
  float aeration=crestBand*nearshore*(.32+.48*lace)*openCrest;
  float breakup=smoothstep(.31,.79,swellA+.20*swellB);
  float foam=(aeration+curl*.44*openCrest)*(.56+.44*breakup);
  float tail=smoothstep(.19,.83,swellA*.78+swellB*.42+.04*whitecaps);
  foam+=nearshore*visibility*smoothstep(.08,.71,crest)*tail*.23*openCrest;
  foam+=wash*(.18+.66*breakup);
  float fringe=(1.-smoothstep(.05,.36,column))*closeup;
  foam+=fringe*(.19+.54*lace);
  float openSea=smoothstep(.41,.80,whitecaps)*smoothstep(.34,.72,patches);
  foam+=.25*openSea*lace;
  foam+=smoothstep(1.25,2.2,waveTop+.55*(swellA-.32))*smoothstep(.41,.78,patches)*lace*.52;
  float aerialBand=smoothstep(420.,1300.,dist)*(1.-smoothstep(5200.,11000.,dist));
  foam+=aerialBand*(.22*openSea+.12*(1.-smoothstep(2.,13.,floorDepth))*smoothstep(.31,.78,swellA));
  vec3 bubbles=vec3(.89,.94,.95)*(.62+.31*breakup+.13*swellB);
  vec3 bubbleRadiance=bubbles*bubbles*illumination;
  // Preserve glossy highlights in foam but don't blow out the entire wave.
  col=mix(col,bubbleRadiance,clamp(foam,0.,.93));
  result=vec4(aerial(sqrt(max(vec3(0.),col)),delta),1.);
}`;
export const screenVS=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,1.,1.);
}`;
export const skyFS=precision+skySample+`
in vec2 uv;
out vec4 result;
void main(){
  vec3 ray=normalize(basis*vec3((uv*2.-1.)*lens,1.));
  vec3 col=skyColor(ray);
  float sun=max(0.,dot(ray,sunDir));
  // Separate solar radiance for a measured angular disk, soft camera glow,
  // and low-sun color. Preserve cloud detail instead of a giant white spot.
  float disk=smoothstep(.999978,.999991,sun);
  float aureole=.10*pow(sun,45.)+.45*pow(sun,1500.);
  col=sqrt(col*col+solar*(aureole+2.8*disk));
  result=vec4(col,1.);
}`;
export const postFS=precision+`
in vec2 uv;
uniform sampler2D scene;
uniform float strength;
out vec4 result;
float luma(vec3 rgb){return dot(rgb,vec3(.2126,.7152,.0722));}
void main(){
  vec2 r=uv-.5;
  float radius=dot(r,r);
  // Mild real FPV lens distortion, no artificial fisheye vignette.
  vec2 coord=.5+r*(1.+.050*(.28-radius));
  vec2 px=1./vec2(textureSize(scene,0));
  vec3 m=texture(scene,coord).rgb;
  vec3 nw=texture(scene,coord+px*vec2(-.5,.5)).rgb;
  vec3 ne=texture(scene,coord+px*vec2(.5,.5)).rgb;
  vec3 sw=texture(scene,coord+px*vec2(-.5,-.5)).rgb;
  vec3 se=texture(scene,coord+px*vec2(.5,-.5)).rgb;
  float lm=luma(m),lnw=luma(nw),lne=luma(ne),lsw=luma(sw),lse=luma(se);
  float lo=min(lm,min(min(lnw,lne),min(lsw,lse))),hi=max(lm,max(max(lnw,lne),max(lsw,lse)));
  vec3 color=m;
  // Directional edge AA: integrate along the local edge, not all four
  // neighbours. Limited luma bounds prevent halos and smeared foliage.
  if(hi-lo>max(.027,hi*.095)){
    vec2 dir=vec2(-((lnw+lne)-(lsw+lse)),(lnw+lsw)-(lne+lse));
    float reduce=max((lnw+lne+lsw+lse)*.021,.008);
    dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-4.),vec2(4.))*px;
    vec3 aa=(texture(scene,coord+dir*.25).rgb+texture(scene,coord-dir*.25).rgb)*.5;
    float la=luma(aa);
    if(la>=lo&&la<=hi)color=mix(m,aa,.86);
  }
  // Speed-related optical smear fades in toward the edges. Fixed centre
  // focus remains crisp at all speeds, and still frames retain the AA result.
  float amount=clamp(strength,0.,1.36)*smoothstep(.052,.42,radius);
  if(amount>.015){
    vec2 delta=r*amount*.036;
    vec3 b1=texture(scene,coord-delta*.33).rgb;
    vec3 b2=texture(scene,coord-delta*.67).rgb;
    vec3 b3=texture(scene,coord-delta).rgb;
    color=color*.46+b1*.28+b2*.18+b3*.08;
  }
  // Gentle display-referred highlight rolloff with no crushed shadows.
  float peak=max(color.r,max(color.g,color.b));
  float shoulder=.88+.12*(1.-exp(-max(0.,peak-.88)/.12));
  color*=min(1.,shoulder/max(.001,peak));
  color*=1.-radius*.10;
  result=vec4(clamp(color,0.,1.),1.);
}`;

// A rolling patch of embedded stones and grass disappears into the ground at its rim.
export const scatterVS=precision+projection+`
layout(location=0)in vec3 stonePoint;
out vec3 position;
out vec3 shapeNormal;
out float occlusion;
uniform float spacing;
uniform int side;
float hash(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
void main(){
  int id=gl_InstanceID;
  vec2 grid=floor(camera.xz/spacing)+vec2(id%side-side/2,id/side-side/2);
  float seed=hash(grid);
  vec2 p=(grid+vec2(seed,hash(grid+11.)))*spacing;
  float y=ridgeHeight(p,0.);
  vec3 start=vec3(p.x,y,p.y);
  float dist=distance(camera,start);
  float edge=spacing*(float(side)*.5-1.05);
  float fade=1.-smoothstep(edge*.76,edge,dist);
  bool grass=spacing<1.;
  if(fade<=0.||dot(start-camera,basis[2])<-5.||y<2.|| (grass&&y>1480.)){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float rand=hash(grid-23.);
  vec2 q=local(p);
  vec3 surface=mix(textureLod(worldColor,wideUV(p),0.).rgb,textureLod(coastColor,coastUV(q),0.).rgb,weight(q));
  if(grass){
    float amount=smoothstep(.045,.17,surface.g-surface.b);
    int blade=gl_VertexID/3;
    int corner=gl_VertexID%3;
    float angle=rand*6.28+float(blade)*2.4;
    vec2 dir=vec2(cos(angle),sin(angle));
    float top=corner==2?1.:0.;
    float gust=.04*sin(time*1.5+dot(p,vec2(.71,.32)));
    if(amount<.05){gl_Position=vec4(2.,2.,2.,1.);return;}
    float size=fade*amount*(.23+.20*seed);
    vec2 offset=dir*(.12+top*.13)+vec2(gust,.03)*top;
    if(corner==0)offset+=vec2(-dir.y,dir.x)*.059;
    vec2 root=dir*.08;
    float foot=ridgeHeight(p+root,0.);
    // Reject blades that would protrude sideways through a cliff.
    if(abs(foot-y)>.06||abs(ridgeHeight(p+vec2(-root.y,root.x),0.)-y)>.06){
      gl_Position=vec4(2.,2.,2.,1.);return;
    }
    position=vec3(p.x+offset.x,foot-.12+size*top,p.y+offset.y);
    shapeNormal=vec3(dir.x,.9,dir.y);
    occlusion=.51+.8*top;
  }else{
    // The indexed shell shares each vertex along the seam and both poles.
    vec3 unit=stonePoint;
    vec3 faceted=sign(unit)*pow(abs(unit),vec3(.74));
    float scale=(.17+seed*seed*.83)*fade;
    scale*=mix(1.,.43,smoothstep(.06,.17,surface.g-surface.b));
    float vein=sin(dot(faceted,vec3(4.,6.,2.))+seed*16.);
    vec3 offset=faceted*vec3(1.17,.6+rand,.9)*(.96+.096*vein);
    offset.x+=.38*offset.y;
    float yaw=rand*6.283;
    mat2 turn=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
    offset.xz=turn*offset.xz;
    shapeNormal=normalize(offset);
    position=start+scale*(offset-vec3(0.,.52,0.));
    occlusion=.58+.44*smoothstep(-.45,.84,unit.y);
  }
  gl_Position=project(position);
}`;
export const scatterFS=precision+projection+groundShading+`
in vec3 position;
in vec3 shapeNormal;
in float occlusion;
uniform float spacing;
out vec4 result;
void main(){
  vec3 n=normalize(mix(normalize(cross(dFdx(position),dFdy(position))),normalize(shapeNormal),.48));
  vec2 uv=position.xz+position.y*vec2(.6,.28);
  bool grassy=spacing<1.;
  vec3 col=texture(mats,vec3(uv*.24,grassy?1.:0.)).rgb;
  if(grassy)col*=vec3(1.22,1.24,.82);
  vec3 lit=lightmap(position.xz,n,vec2(1.,contact(position)));
  result=vec4(col*lit*occlusion,1.);
}`;

export const sprayVS=precision+projection+oceanSurface+cascades+`
uniform float pixelScale;
out float opacity;
float randomCell(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
void main(){
  if(gl_VertexID<640){
    int i=gl_VertexID/160;
    vec4 lip=lips[i];
    vec2 foot=lip.xy+lip.zw*sizes[i].x;
    float dist=distance(camera.xz,foot);
    gl_Position=vec4(2.,2.,2.,1.);opacity=0.;gl_PointSize=1.;
    if(dist>1500.)return;
    vec2 seed=vec2(float(gl_VertexID),1.);
    float life=fract(time*.68+randomCell(seed));
    float span=(randomCell(seed.yx)-.5)*sizes[i].y*1.85;
    float lateral=(randomCell(seed+19.)-.5)*12.;
    vec2 side=vec2(lip.w,-lip.z);
    vec2 base=foot+side*span-lip.zw*randomCell(seed+7.)*5.;
    float rise=(2.+randomCell(seed+13.)*14.)*sin(life*2.5);
    vec2 pos=base+life*(vec2(5.,2.)+side*lateral)+lip.zw*life*7.;
    float y=ridgeHeight(pos,1.)+rise;
    gl_Position=project(vec3(pos.x,y,pos.y));
    gl_PointSize=clamp((2.5+life*12.)*pixelScale/max(.6,gl_Position.w),1.,76.);
    opacity=.18*sin(life*3.14159)*(1.-smoothstep(850.,1500.,dist));
    return;
  }
  int particle=gl_VertexID-640;
  vec2 cell=floor(camera.xz/.77)+vec2(particle%100-50,particle/100-50);
  float phase=time*1.92+randomCell(cell);
  float age=fract(phase);
  vec2 seed=vec2(randomCell(cell+floor(phase)),randomCell(cell+vec2(-63.,51.)));
  vec2 p=(cell+seed)*.77;
  float d=distance(p,camera.xz);
  float depth=-heightAt(p);
  opacity=0.;gl_PointSize=1.;gl_Position=vec4(2.,2.,2.,1.);
  if(d>36.||depth<.7||depth>24.)return;
  float top;
  vec3 surface=surfaceAt(p,d,depth,top);
  float force=smoothstep(.31,.92,sin(breakerPhase(p)))*smoothstep(.52,1.85,surface.x);
  float t=age*.52;
  vec2 drift=vec2(-1.9-seed.y*2.,seed.x*2.-.55)*t;
  float y=surface.x+.06+t*(1.82+seed.x*1.57)-4.905*t*t;
  gl_Position=project(vec3(p.x+drift.x,y,p.y+drift.y));
  gl_PointSize=clamp(mix(.014,.115,seed.y*seed.y)*pixelScale/max(.6,gl_Position.w),1.,10.);
  opacity=.52*force*(1.-smoothstep(24.,36.,d))*smoothstep(0.,.09,age)*(1.-smoothstep(.28,1.,age));
  opacity*=1.-smoothstep(13.,30.,camera.y);
}`;
export const sprayFS=precision+`
in float opacity;
out vec4 result;
void main(){
  vec2 pos=gl_PointCoord*2.-1.;
  float amount=1.-smoothstep(.02,1.,dot(pos,pos));
  result=vec4(vec3(.92,.97,1.)*sqrt(ambient+solar*.58),amount*opacity*.78);
}`;

export const shadowVS=precision+grid+`
void main(){
  gl_Position=vec4(lightCoords(terrainPoint(shadeCenter.xz)),1.);
}`;
export const depthFS=`#version 300 es
precision highp float;
void main(){}`;

// V12 forest: source mesh, native cutout materials, local gust and sky bounce.
const forestMaterials=`
uniform sampler2D forestAtlas,forestFar;
const vec4 treeRects[40]=vec4[40](vec4(0.00390625,0.00390625,0.24218750,0.24218750),vec4(0.25390625,0.00390625,0.24218750,0.24218750),vec4(0.50390625,0.00390625,0.24218750,0.24218750),vec4(0.75390625,0.00390625,0.24218750,0.24218750),vec4(0.62792969,0.37792969,0.11914062,0.11914062),vec4(0.00390625,0.25390625,0.24218750,0.24218750),vec4(0.25390625,0.25390625,0.24218750,0.24218750),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.25292969,0.50292969,0.11914062,0.11914062),vec4(0.37792969,0.50292969,0.11914062,0.11914062),vec4(0.50292969,0.50292969,0.11914062,0.11914062),vec4(0.62792969,0.50292969,0.11914062,0.11914062),vec4(0.75292969,0.50292969,0.11914062,0.11914062),vec4(0.00292969,0.62792969,0.11914062,0.11914062),vec4(0.25292969,0.62792969,0.11914062,0.11914062),vec4(0.50292969,0.62792969,0.11914062,0.11914062),vec4(0.75292969,0.62792969,0.11914062,0.11914062),vec4(0.00292969,0.75292969,0.11914062,0.11914062),vec4(0.12792969,0.75292969,0.11914062,0.11914062),vec4(0.25292969,0.75292969,0.11914062,0.11914062),vec4(0.50292969,0.25292969,0.11914062,0.11914062),vec4(0.62792969,0.25292969,0.11914062,0.11914062),vec4(0.75292969,0.25292969,0.11914062,0.11914062),vec4(0.87792969,0.25292969,0.11914062,0.11914062),vec4(0.50292969,0.37792969,0.11914062,0.11914062),vec4(0.75292969,0.37792969,0.11914062,0.11914062),vec4(0.87792969,0.37792969,0.11914062,0.11914062),vec4(0.00292969,0.50292969,0.11914062,0.11914062),vec4(0.12792969,0.50292969,0.11914062,0.11914062),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.87792969,0.50292969,0.11914062,0.11914062),vec4(0.12792969,0.62792969,0.11914062,0.11914062),vec4(0.37792969,0.62792969,0.11914062,0.11914062),vec4(0.62792969,0.62792969,0.11914062,0.11914062),vec4(0.87792969,0.62792969,0.11914062,0.11914062),vec4(0.00000000,0.00000000,0.00050000,0.00050000),vec4(0.00000000,0.00000000,0.00050000,0.00050000));
bool wood(int t){return t>=100&&t<120;}
vec4 forestSample(vec2 uv,int t){
 if(t>=210){vec2 p=vec2((float(t-210)*256.+.5+uv.x*255.)/1024.,(512.5+uv.y*255.)/1024.);return texture(forestFar,p);}
 if(t>=200){int s=(t-200)%3,alt=(t-200)/3;int card=s+3*alt;vec2 p=vec2((float(card)*160.+.5+uv.x*159.)/1024.,(.5+uv.y*511.)/1024.);return texture(forestFar,p);}
 int i=wood(t)?t-100+20:t-80;vec4 r=treeRects[clamp(i,0,39)];vec2 p=r.xy+(wood(t)?fract(uv):clamp(uv,0.,1.))*r.zw;
 if(wood(t))return textureGrad(forestAtlas,p,dFdx(uv)*r.zw,dFdy(uv)*r.zw);
 return texture(forestAtlas,p);
}
// Matching old/new models use the same stable pixel mask, so only one
// representation can cover an overlapping fragment during a crossfade.
float forestDither(vec2 p,float seed){return fract(52.9829189*fract(dot(floor(p)+vec2(seed*211.,seed*89.),vec2(.06711056,.00583715))));}
`;
export const forestVS=precision+projection+`
layout(location=0)in vec3 point;
layout(location=1)in vec3 sourceNormal;
layout(location=2)in vec2 sourceUV;
layout(location=3)in vec3 sourceTint;
layout(location=4)in float sourceTag;
layout(location=5)in vec4 root;
layout(location=6)in vec4 variation;
layout(location=7)in vec4 transitionMask;
layout(location=8)in vec4 transitionTiming;
uniform int forestShadow;
out vec3 position;
out vec3 normal;
out vec2 uvTree;
out vec3 tint;
flat out vec2 fadeInterval;
flat out float treeSeed;
out float trunkHeight;
flat out int treeTag;
void main(){
 float cs=cos(variation.x),sn=sin(variation.x);mat2 yaw=mat2(cs,sn,-sn,cs);
 vec3 localPoint=point;vec2 offset=yaw*point.xz;
 float gust=sin(time*1.16+root.x*.027+root.z*.014)*.037+sin(time*2.17+variation.y*6.28)*.017;
 float blend=smoothstep(0.,1.,(time-transitionTiming.x)*transitionTiming.y);
 offset*=max(1.,mix(transitionTiming.w,variation.w,blend));
 offset+=vec2(.78,.62)*gust*point.y*point.y*(1.-smoothstep(180.,650.,distance(root.xyz,camera)));
 position=vec3(root.x+offset.x*root.w,mix(transitionTiming.z,root.y,blend)+point.y*root.w,root.z+offset.y*root.w);
 vec2 nn=yaw*sourceNormal.xz;normal=normalize(vec3(nn.x,sourceNormal.y,nn.y));
 tint=sourceTint*mix(vec3(.84,.95,.88),vec3(1.13,1.04,.81),variation.y);uvTree=sourceUV;treeTag=int(sourceTag+.5);fadeInterval=mix(transitionMask.xy,transitionMask.zw,blend);treeSeed=variation.y;trunkHeight=point.y;
 gl_Position=forestShadow==1?vec4(lightCoords(position),1.):project(position);
}`;
export const forestFS=precision+projection+groundShading+forestMaterials+`
in vec3 position;
in vec3 normal;
in vec2 uvTree;
in vec3 tint;
flat in vec2 fadeInterval;
flat in float treeSeed;
in float trunkHeight;
flat in int treeTag;
out vec4 result;
void main(){
 vec4 tex=forestSample(uvTree,treeTag);float hi=fadeInterval.y;if(treeTag>=210)hi=mix(fadeInterval.x,hi,smoothstep(.26,.57,normalize(camera-position).y));float mask=forestDither(gl_FragCoord.xy,treeSeed);if(tex.a<.32||mask<fadeInterval.x||mask>=hi)discard;
 vec3 n=normalize(normal);float leaf=wood(treeTag)?0.:1.;
 // Leaf card normals approximate rounded canopies, not flat sunny sheets.
 n=normalize(mix(n,vec3(0.,1.,0.),leaf*.25));
 float shade=contact(position),d=length(position-camera),transmission=max(0.,dot(-n,sunDir));
 vec3 lighting=lightmap(position.xz,n,vec2(.84+.22*max(n.y,0.),shade));
 lighting+=sqrt(max(ambient,vec3(0.)))*leaf*.17+sqrt(max(solar,vec3(0.)))*leaf*transmission*shade*.085;
 vec3 color=tex.rgb*mix(vec3(1.),tint,.60)*(1.0+.12*leaf);
 color*=mix(.64,1.,smoothstep(.13,.82,trunkHeight));
 result=vec4(aerial(max(color,.018)*lighting,position-camera),1.);
}`;
export const forestShadowFS=precision+forestMaterials+`
in vec3 position;
in vec2 uvTree;
flat in vec2 fadeInterval;
flat in float treeSeed;
flat in int treeTag;
void main(){float mask=forestDither(gl_FragCoord.xy,treeSeed);if(forestSample(uvTree,treeTag).a<.32||mask<fadeInterval.x||mask>=fadeInterval.y)discard;}
`;
