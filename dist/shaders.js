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
// Cached physical optical basis and single nonperiodic cloud density map.
// Domain covers the actual world plus all horizon rings; no wrapped repetition.
uniform sampler2D fpvAtmosAtlas;
uniform vec3 fpvAtmosProfile,fpvAtmosControl,fpvAirAway,fpvAirToward,fpvSkyReference;
vec3 fpvOptical(float tile,vec2 uv,bool encoded){
  vec2 offset=vec2(mod(tile,2.)*66.,floor(tile*.5)*34.);
  vec3 value=textureLod(fpvAtmosAtlas,(offset+vec2(1.5)+clamp(uv,0.,1.)*vec2(63.,31.))/vec2(390.,374.),0.).rgb;
  return encoded?(exp2(value*8.)-1.)/64.:value;
}
float fpvCloudDensity(vec2 p){
  vec2 uv=(p+vec2(24576.)+vec2(-7.5,4.4)*time)/vec2(81920.,65536.);
  vec2 e=min(uv,1.-uv);float edge=smoothstep(0.,.035,min(e.x,e.y));
  float f=textureLod(fpvAtmosAtlas,(vec2(133.5,1.5)+clamp(uv,0.,1.)*255.)/vec2(390.,374.),0.).r;
  return smoothstep(.54,.86,f)*edge;
}
const float fpvCloudY=1380.;
float fpvCloudDirect(vec3 world){
  if(fpvAtmosControl.y<.001||world.y>fpvCloudY||sunDir.y<.055)return 1.;
  vec2 p=world.xz+sunDir.xz*((fpvCloudY-world.y)/max(.055,sunDir.y));
  return 1.-fpvAtmosControl.y*fpvCloudDensity(p)*smoothstep(.055,.18,sunDir.y);
}
float fpvAzimuth(vec3 ray){return clamp(dot(ray.xz,sunDir.xz)/max(.0001,length(ray.xz)*length(sunDir.xz)),-1.,1.);}
vec3 fpvSkyRadiance(vec3 ray){
  vec3 p=fpvAtmosProfile;
  vec2 uv=vec2(.5+.5*fpvAzimuth(ray),sqrt(clamp(ray.y,0.,1.)));
  vec3 a=mix(fpvOptical(2.+p.x,uv,true),fpvOptical(3.+p.x,uv,true),p.y);
  vec3 b=mix(fpvOptical(11.+p.x,uv,true),fpvOptical(12.+p.x,uv,true),p.y);
  return mix(a,b,p.z);
}
vec3 fpvSolarAir(vec3 ray){
  return mix(fpvAirAway,fpvAirToward,smoothstep(-.9,1.,fpvAzimuth(ray)));
}
vec3 fpvAtmosSky(vec3 base,vec3 ray){
  if(fpvAtmosControl.x<.001||ray.y<=.004)return base;
  vec3 rad=fpvSkyRadiance(ray);
  float Y=max(.00001,dot(rad,vec3(.2126,.7152,.0722))),Yref=max(.00001,dot(fpvSkyReference,vec3(.2126,.7152,.0722)));
  float grey=dot(base*base,vec3(.2126,.7152,.0722));
  // Preserve measured cloud contrast and detail; only tint clear sky.
  float blue=smoothstep(.012,.16,base.b-base.r);
  vec3 spectral=min(vec3(2.),rad/Y*grey);
  vec3 color=mix(base*base,spectral,blue*.34*fpvAtmosControl.x*smoothstep(.015,.18,ray.y));
  // Thin atmospheric gradient at lower elevations, not a second solar disk.
  color*=mix(1.,clamp(pow(Y/Yref,.12),.84,1.16),blue*.35*fpvAtmosControl.x);
  return sqrt(max(vec3(0.),color));
}
// Thin cloud layer uses the exact density which attenuates direct sunlight.
// At horizon the distant photographed cloudscape remains the source, never
// repeat or stretch the world cache into grazing-angle striations.
vec3 fpvSkyCloud(vec3 base,vec3 ray){
  if(fpvAtmosControl.y<.001||ray.y<.085||camera.y>=fpvCloudY-20.)return base;
  float distanceToPlane=(fpvCloudY-camera.y)/ray.y;
  if(distanceToPlane<0.||distanceToPlane>26000.)return base;
  float mask=fpvCloudDensity(camera.xz+ray.xz*distanceToPlane);
  mask*=smoothstep(.085,.25,ray.y)*(1.-smoothstep(16000.,26000.,distanceToPlane))*.37*fpvAtmosControl.x;
  vec3 cloud=clamp(ambient+solar*.48,vec3(.035),vec3(1.12));
  return sqrt(mix(base*base,cloud,mask));
}

uniform vec3 shadeCenter,shadeRight,shadeUp;
uniform vec3 shadeProjection,shadeBands,shadeMidCenter,shadeFarCenter;
vec3 lightCoords(vec3 p){
  vec3 d=p-shadeCenter;
  vec2 extent=shadeProjection.x>0.?shadeProjection.xy:vec2(218.,900.);
  return vec3(dot(d,shadeRight)/extent.x,dot(d,shadeUp)/extent.x,-dot(d,sunDir)/extent.y);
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
// Three independent depth tiles share the original sampler. Keep the
// legacy single map verbatim unless the explicitly enabled atlas is ready.
vec2 bandShadow(vec3 p,vec3 center,vec2 span,vec2 tile,float strength,float bias){
  vec3 d=p-center;
  vec3 clip=vec3(dot(d,shadeRight)/span.x,dot(d,shadeUp)/span.x,-dot(d,sunDir)/span.y);
  float edge=max(abs(clip.x),abs(clip.y));
  if(edge>=.99||abs(clip.z)>=.98||strength<=0.)return vec2(1.,0.);
  vec3 uvw=.5*clip+.5;
  uvw.xy=(uvw.xy+tile)*.5;
  uvw.z-=bias/(2.*span.y);
  vec2 texel=1./vec2(textureSize(shadeMap,0));
  float visible=0.;
  // Four bilinear PCF taps: no sampler addition and a bounded footprint.
  for(int y=0;y<2;y++)for(int x=0;x<2;x++){
    vec2 off=vec2(float(x)-.5,float(y)-.5)*texel*1.6;
    visible+=texture(shadeMap,vec3(uvw.xy+off,uvw.z))*.25;
  }
  return vec2(1.-.76*(1.-visible)*strength,1.-smoothstep(.58,.96,edge));
}
float contact(vec3 p){
  if(shadeBands.x>.5){
    vec2 nearShade=bandShadow(p,shadeCenter,vec2(218.,900.),vec2(0.),shadowReady,.58+length(p-shadeCenter)*.011);
    float nearBlend=nearShade.y*shadowReady;
    if(nearBlend>=.999)return nearShade.x;
    vec2 midShade=bandShadow(p,shadeMidCenter,vec2(1500.,12000.),vec2(1.,0.),shadeBands.y*.88,4.5+length(p-shadeMidCenter)*.003);
    if(midShade.y>=.999&&shadeBands.y>=.999)return mix(midShade.x,nearShade.x,nearBlend);
    vec2 farShade=bandShadow(p,shadeFarCenter,vec2(6000.,32000.),vec2(0.,1.),shadeBands.z*.82,18.+length(p-shadeFarCenter)*.0018);
    float result=mix(1.,farShade.x,farShade.y);
    result=mix(result,midShade.x,midShade.y*shadeBands.y);
    return mix(result,nearShade.x,nearBlend);
  }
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
vec3 lightmap(vec2 p, vec3 n, vec2 localLight,float elevation){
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
  return sqrt((ambient*skyHemisphere+bounced)*localLight.x+solar*fpvCloudDirect(vec3(p.x,elevation,p.y))*shade*lambert*localLight.y);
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
  vec3 scatterLinear=scatter*scatter;
  if(fpvAtmosControl.x>.001&&d>500.){
    vec3 ray=delta/d;
    vec2 uv=vec2(clamp(log(1.+d*.001)/log(81.),0.,1.),.5+.5*sign(ray.y)*sqrt(abs(ray.y)));
    vec3 T=mix(fpvOptical(20.,uv,false),fpvOptical(21.,uv,false),fpvAtmosProfile.z);
    // Keep the authored low-aerosol mountain model, but replace part of its
    // over-dense far extinction with measured spectral optical distances.
    float amount=.34*fpvAtmosControl.x*smoothstep(500.,4000.,d);
    transmittance=mix(transmittance,max(T,transmittance*.82),amount);
    scatterLinear=mix(scatterLinear,fpvSolarAir(ray),amount*.72);
    // Morning valley inversion: retain clear nearby roads and rocky ridgelines.
    // Inversion density varies across the world instead of a flat grey blanket.
    float valley=(1.-smoothstep(240.,780.,.5*(y0+y1)))*smoothstep(550.,2000.,d);
    float mist=valley*fpvAtmosControl.z*fpvCloudDensity((camera.xz+(camera+delta).xz)*.5);
    transmittance*=1.-mist;
    // When crossing a cloud plane, bounded thin mist only. Grazing views
    // are faded so distant ridges do not vanish into an opaque white sheet.
    float crossDistance=(fpvCloudY-camera.y)/((abs(ray.y)<.045)?(ray.y<0.?-.045:.045):ray.y);
    if(crossDistance>0.&&crossDistance<d&&abs(ray.y)>.045){
      float cloud=fpvCloudDensity(camera.xz+ray.xz*crossDistance)*smoothstep(.045,.18,abs(ray.y));
      transmittance*=1.-cloud*fpvAtmosControl.x*.17;
    }
  }
  vec3 radiance=rgb*rgb*transmittance+scatterLinear*(1.-transmittance);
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
float fallDrift(float along,int id){return sin(along*.127+float(id))*1.3+sin(along*.067-.9)*1.5;}
float fallWidth(float along,int id){return sizes[id].y*(.48+.65*clamp(along/sizes[id].x,0.,1.)+.10*sin(along*.14));}
vec2 fallSide(int id){return vec2(lips[id].w,-lips[id].z);}
vec2 fallPath(float along,float Across,int id){return lips[id].xy+lips[id].zw*along+fallSide(id)*(Across-fallDrift(along,id));}

`;
// Baked hydraulic path sampled in the same coordinate by the sheet and
// all attached droplets. RG are 1/32m heights; BA are 1/1024s travel times.
const hydraulic=`
uniform sampler2D fallProfile;
float hydraulicWidth(float along,int id){
  return fallWidth(along,id)*(.88+.105*sin(along*.271)+.065*sin(along*1.13)+.045*sin(along*2.47));
}
vec2 hydraulicPath(float along,float lane,int id){return fallPath(along,lane*hydraulicWidth(along,id),id);}
vec2 hydraulicTexel(int row,int lane,int id){
  vec4 q=texelFetch(fallProfile,ivec2(lane,id*257+row),0)*255.;
  return vec2(dot(q.rg,vec2(256.,1.))/32.-128.,dot(q.ba,vec2(256.,1.))/1024.);
}
vec2 hydraulicSample(float t,float lane,int id){
  vec2 grid=clamp(vec2((lane*.5+.5)*24.,t*256.),vec2(0.),vec2(24.,256.));
  ivec2 p=ivec2(floor(grid)),n=min(p+1,ivec2(24,256));
  vec2 a=fract(grid);
  return mix(mix(hydraulicTexel(p.y,p.x,id),hydraulicTexel(p.y,n.x,id),a.x),
             mix(hydraulicTexel(n.y,p.x,id),hydraulicTexel(n.y,n.x,id),a.x),a.y);
}
// Invert monotone travel time; attached droplets follow the same sequence
// of gravity-descending nodes as the surface (no independent animation).
float hydraulicStation(float elapsed,int lane,int id){
  int lo=0,hi=256;
  for(int i=0;i<8;i++){
    int mid=(lo+hi)/2;
    if(hydraulicTexel(mid,lane,id).y<elapsed)lo=mid;else hi=mid;
  }
  float a=hydraulicTexel(lo,lane,id).y,b=hydraulicTexel(hi,lane,id).y;
  return (float(lo)+clamp((elapsed-a)/max(.00001,b-a),0.,1.))/256.;
}
`;
const wave=`
float breakerPhaseAt(vec2 p,float clock){
  float z=p.y-7550.;
  float bend=.00038*min(1e6,z*z);
  return (p.x-27900.-bend)*.147+clock*1.21+.79*sin(z*.039+clock*.27)+.65*sin(z*.016-clock*.24)+.38*sin(z*.112+p.x*.014-clock*.41);
}
float groupHeightAt(vec2 p,float clock){
  return .86+.29*sin((p.y-7550.)*.019+p.x*.009+clock*.25)+.17*sin((p.y-7550.)*.067-p.x*.004-clock*.28);
}
float swashTonguesAt(vec2 p,float clock){
  float z=p.y-7550.;
  return .85+.22*sin(z*.43+1.6*sin(z*.067)+clock*.30)+.14*sin(z*.91-p.x*.17+clock*.47);
}
float breakerPhase(vec2 p){return breakerPhaseAt(p,time);}
float groupHeight(vec2 p){return groupHeightAt(p,time);}
float swashTongues(vec2 p){return swashTonguesAt(p,time);}
`;
const skySample=`
vec3 skyColor(vec3 ray){
  // True orientable 360° sky-only panorama derived from unclipped
  // measured HDR radiance. The captured sun was removed offline, and its
  // azimuth is aligned to the game's one sun, also used for reflections.
  float turn=fract((atan(ray.x,-ray.z)-atan(sunDir.x,-sunDir.z))/6.2831853+.59509277+time*.000006*fpvAtmosControl.x);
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
  col=fpvAtmosSky(col,ray);
  return fpvSkyCloud(sqrt(mix(fogColor*fogColor,col*col,horizon)),ray);
}
`;
export const landFS=precision+projection+groundShading+cascades+skySample+wave+`
in vec3 position;
in vec3 normal;
in vec2 localLight;
out vec4 result;
vec3 sampleMat(vec2 uv,float kind){return texture(mats,vec3(uv,kind),.03).rgb;}
// Waterfall banks only: the actual falling water is a separate surface mesh.
vec3 cascade(vec3 col,vec2 p,vec3 illumination,vec3 surfaceN,float sunVisibility){
  int id=p.x<25450.?0:p.x<26100.?1:p.x<27400.?2:3;
  vec2 q=p-lips[id].xy;
  float along=dot(q,lips[id].zw),run=sizes[id].x;
  float lateral=dot(q,fallSide(id));
  if(abs(lateral)>38.||along< -8.||along>run+25.)return col;
  float x=lateral+fallDrift(along,id),width=fallWidth(along,id);
  float ends=smoothstep(-3.,3.,along)*(1.-smoothstep(run-4.,run+6.,along));
  float wet=(1.-smoothstep(.58,1.46,abs(x)/max(width,1.)))*ends;
  float pool=length(vec2(lateral*.77,along-run))/sizes[id].y;
  float basin=(1.-smoothstep(.64,1.25,pool))*smoothstep(.28,.82,abs(surfaceN.y));
  vec3 damp=col*(1.-.46*max(wet,basin));
  if(basin<.002)return damp;
  vec2 uv=vec2(lateral*.77,along-run)*.18+vec2(.018*time,-.075*time);
  float a=texture(mats,vec3(uv,3.)).r,b=texture(mats,vec3(uv*2.15+vec2(.14*time,0.),3.)).r;
  vec3 view=normalize(camera-position),n=normalize(vec3((a-.5)*.21,1.,(b-.5)*.21));
  vec3 r=reflect(-view,n);
  float F=.02+.98*pow(1.-max(0.,dot(view,n)),5.);
  vec3 body=mix(damp*vec3(.65,.85,.9),skyColor(normalize(vec3(r.x,max(.012,r.y),r.z))),F);
  float foam=smoothstep(.25,.79,a*.8+b*.4+.35*(1.-pool));
  return mix(damp,mix(body,vec3(.93,.96,.98)*illumination,.18+.75*foam),basin);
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
// V16: fixed-coordinate scan mixture. Each facies normally samples one
// texture; two scans are read only in their narrow organic transition.
vec3 terrainTriPair(vec3 pos,float freq,vec4 a,vec4 b,float t,vec3 w,vec3 dx,vec3 dy){
  if(t<=.025)return triMat(pos,freq,a.w,w,dx,dy)/a.rgb;
  if(t>=.975)return triMat(pos,freq,b.w,w,dx,dy)/b.rgb;
  return mix(triMat(pos,freq,a.w,w,dx,dy)/a.rgb,triMat(pos,freq,b.w,w,dx,dy)/b.rgb,t);
}
vec3 terrainPlanarPair(vec2 uv,vec4 a,vec4 b,float t,vec2 dx,vec2 dy){
  if(t<=.025)return textureGrad(mats,vec3(uv,a.w),dx,dy).rgb/a.rgb;
  if(t>=.975)return textureGrad(mats,vec3(uv,b.w),dx,dy).rgb/b.rgb;
  return mix(textureGrad(mats,vec3(uv,a.w),dx,dy).rgb/a.rgb,textureGrad(mats,vec3(uv,b.w),dx,dy).rgb/b.rgb,t);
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
  // V19. Material boundaries are climatic and geological, not giant
  // projections of the scan itself. All controlling coordinates are fixed
  // in world metres; scan samples furnish relative stone/soil detail below.
  if(d<11000.){
    float h=position.y;
    // Read two independent, rotated CC0 fields at landscape and local
    // scales. Wide remaps make the control fields continuous, never tiles
    // of an individual scan's dark and bright areas.
    float coarse=sampleMat(turn*.00165+vec2(.237,.713),8.).g;
    float local=sampleMat(anchor.xz*.0147+vec2(.52,.17),13.).g;
    float faciesNoise=clamp(.50+(coarse-.364)*.55+(local-.25)*.23,.15,.85);
    float exposed=clamp(-n.z*.72+n.x*.34,-1.,1.);
    // Baked albedo retains terrain-erosion, broad canopy and moist-valley
    // information. Never derive a binary vegetation boundary from it.
    float moisture=clamp(.40+.32*greenMask+.19*woodland+.09*(1.-exposed)+.12*(faciesNoise-.5),0.,1.);
    float slope=1.-smoothstep(.36,.82,n.y);
    float grassSlope=smoothstep(.43,.88,n.y+(moisture-.55)*.16);
    float alpine=1.-smoothstep(1000.,1670.,h+55.*exposed);
    float grassCover=grassSlope*alpine*mix(.54,.98,moisture);
    // Incised bare channels remain darker; protected turf is bright.
    grassCover*=mix(.82,1.12,greenMask);
    grassCover=clamp(grassCover*(1.-shore),0.,1.);
    float snowline=1450.+120.*exposed+92.*(faciesNoise-.5)-80.*(moisture-.5);
    float snowSupply=smoothstep(snowline-190.,snowline+245.,h);
    float snowHold=mix(.12,1.,smoothstep(.36,.84,n.y+.16*(faciesNoise-.5)));
    float frostCover=snowSupply*snowHold*(.97+.06*faciesNoise);
    // Atlas evidence is a weak, smooth drainage/shelter correction, not
    // a second independently mottled coat of snow.
    ice=clamp(mix(frostCover,snowMask*snowHold,.24),0.,1.)*smoothstep(1110.,1360.,h);
    green=grassCover*(1.-ice);
    // Gently folded rock formations: coherent elevation-oriented strata
    // cross valleys, with finer bands only on exposed flanks. Local slip
    // and runoff break the bands; avoid high-contrast horizontal stripes.
    float foldedY=anchor.y+dot(anchor.xz,vec2(.18,-.12))
      +64.*sin(anchor.x*.00074+anchor.z*.0013)+30.*sin(anchor.z*.0031+.7*sin(anchor.x*.0044));
    float lithology=smoothstep(-.86,.86,sin(foldedY*.021+.44*sin(anchor.x*.0041))+.22*(faciesNoise-.5));
    float bedding=sin(foldedY*.073+.29*sin(anchor.z*.0067));
    float bedEdge=smoothstep(.38,.95,bedding+.62*(local-.25))*slope;
    float talus=smoothstep(.33,.73,n.y)*(1.-smoothstep(.83,.98,n.y))*(1.-grassCover);
    float darkMix=smoothstep(.08,.90,.62*lithology+.38*moisture);
    float rockAmount=(1.-grassCover)*(1.-ice)*(1.-shore);
    vec3 dryStone=mix(vec3(.438,.404,.358),vec3(.32,.355,.385),lithology*.75);
    dryStone=mix(dryStone,vec3(.431,.402,.357),talus*.45);
    dryStone*=1.-.08*bedEdge;
    dryStone*=1.+clamp((coarse-.364)*.18+(local-.25)*.30,-.13,.12);
    // Normalized relative scan grain is intentionally close to neutral:
    // a brown photographic scan never recolours an entire mountainside.
    // Material-scale triplanar samples prevent vertical streaking.
    if(rockAmount>.024&&d<8000.){
      vec3 bedPos=vec3(anchor.x*.74,anchor.y*1.15+dot(anchor.xz,vec2(.17,-.12)),anchor.z*.74);
      vec3 bedDx=vec3(anchorDx.x*.74,anchorDx.y*1.15+dot(anchorDx.xz,vec2(.17,-.12)),anchorDx.z*.74);
      vec3 bedDy=vec3(anchorDy.x*.74,anchorDy.y*1.15+dot(anchorDy.xz,vec2(.17,-.12)),anchorDy.z*.74);
      vec3 stone=terrainTriPair(bedPos,.038,vec4(vec3(.419,.397,.346),4.),vec4(vec3(.33161,.27940,.22140),20.),lithology,triWeight,bedDx,bedDy);
      float st=dot(stone,vec3(.25,.55,.20));
      // Use actual dark rock on the gentler talus, but avoid additional
      // texture reads when too far to resolve these fragments.
      if(talus>.35&&d<2100.){
        vec3 det=terrainPlanarPair(anchor.xz*.092+vec2(.41,.17),vec4(vec3(.431,.364,.205),8.),vec4(vec3(.22868,.20275,.17277),19.),darkMix,anchorDx.xz*.092,anchorDy.xz*.092);
        st=mix(st,dot(det,vec3(.25,.55,.20)),talus*.68);
      }
      dryStone*=mix(1.,clamp(st,.50,1.60),.83*(1.-smoothstep(2700.,8000.,d)));
    }
    vec3 turfTone=mix(vec3(.39,.415,.235),vec3(.25,.352,.155),moisture);
    turfTone=mix(turfTone,vec3(.43,.414,.252),smoothstep(930.,1580.,h)*(1.-moisture)*.35);
    if(grassCover*(1.-ice)>.024&&d<5200.){
      float dryMix=smoothstep(.26,.67,1.-moisture+.12*(faciesNoise-.5));
      float leafMix=smoothstep(.38,.88,moisture);
      vec3 turf=vec3(0.);
      if(dryMix<.975)turf+=(1.-dryMix)*terrainTriPair(anchor,.062,vec4(vec3(.389,.390,.220),5.),vec4(vec3(.59219,.51506,.34953),23.),leafMix,triWeight,anchorDx,anchorDy);
      if(dryMix>.025)turf+=dryMix*terrainTriPair(anchor,.075,vec4(vec3(.31135,.24077,.08314),22.),vec4(vec3(.31329,.30751,.11009),21.),lithology,triWeight,anchorDx,anchorDy);
      turfTone*=mix(1.,clamp(dot(turf,vec3(.25,.55,.20)),.57,1.48),.80*(1.-smoothstep(2700.,5200.,d)));
      float forestSoil=smoothstep(.12,.57,woodland)*(1.-smoothstep(950.,1700.,h))*(1.-smoothstep(450.,1450.,d))*grassSlope;
      if(forestSoil>.025){
        vec3 soil=triMat(anchor,.13,24.,triWeight,anchorDx,anchorDy)/vec3(.41678,.35214,.26538);
        turfTone=mix(turfTone,vec3(.29,.265,.190)*clamp(dot(soil,vec3(.25,.55,.20)),.55,1.5),forestSoil*.58);
      }
    }
    vec3 frost=mix(vec3(.84,.87,.91),vec3(.95,.96,.97),snowHold);
    if(ice>.024&&d<6500.){
      float snowMix=smoothstep(.31,.74,moisture+.14*(faciesNoise-.5));
      vec3 drift=terrainTriPair(anchor,.068,vec4(vec3(.528,.528,.578),10.),vec4(vec3(.59926,.59487,.57745),25.),snowMix,triWeight,anchorDx,anchorDy);
      frost*=mix(1.,clamp(dot(drift,vec3(.25,.55,.20)),.78,1.22),.70*(1.-smoothstep(2500.,6500.,d)));
    }
    vec3 mixed=mix(mix(dryStone,turfTone,grassCover),frost,ice);
    if(shore>.024){
      float beachMix=smoothstep(.18,2.45,h+.35*(faciesNoise-.5));
      vec3 tidal=terrainPlanarPair(anchor.xz*.038,vec4(vec3(.36062,.33293,.27047),26.),vec4(vec3(.36947,.32868,.24980),27.),beachMix,anchorDx.xz*.038,anchorDy.xz*.038);
      vec3 beachTone=mix(vec3(.51,.45,.38),vec3(.72,.63,.51),beachMix);
      mixed=mix(mixed,beachTone*clamp(tidal,.55,1.49),shore);
    }
    // Retain source DEM's baked occlusion as broad brightness only.
    // Otherwise its former diffuse mottling bleeds back into the new mix.
    float diffuseAO=clamp(dot(base,vec3(.25,.55,.20))/max(.16,mix(mix(.44,.36,greenMask),.80,snowMask)),.74,1.12);
    mixed*=mix(1.,diffuseAO,.46);
    color=mix(base,mixed,.91*(1.-smoothstep(7200.,11000.,d)));
  }
  // Actual scanned mid-frequency textures supply the surface character;
  // independent scales avoid the uniform painted-looking noise of one repeated
  // texture. Triplanar rock texture is used only at the distances that resolve it.
  float midRange=mix(5600.,8400.,detailQuality);
  if(d<midRange){
    float macro=.397,rockContrast=0.,leafSoil=.39,iceDetail=.77;
    if((1.-green)*(1.-ice)*(1.-shore)>.035){
      // A second, coarser geological structure band, neutral in chroma.
      // Cross the smaller mineral grain without converting one entire face
      // to a single photographed patch. Suppress at sub-pixel footprints.
      vec3 bed=vec3(anchor.x*.78,anchor.y*1.16+dot(anchor.xz,vec2(.16,-.12)),anchor.z*.78);
      vec3 bx=vec3(anchorDx.x*.78,anchorDx.y*1.16+dot(anchorDx.xz,vec2(.16,-.12)),anchorDx.z*.78);
      vec3 by=vec3(anchorDy.x*.78,anchorDy.y*1.16+dot(anchorDy.xz,vec2(.16,-.12)),anchorDy.z*.78);
      float meso=triMat(bed,.0195,4.,triWeight,bx,by).g;
      macro=meso;
      float rubble=sampleMat(turn*.071+vec2(.41,.26),13.).g;
      rockContrast=mix((rubble-.25)*.80,(macro-.397)*1.56,mix(.54,1.,cliff));
    }
    if(green>.035)leafSoil=triMat(anchor,.055,5.,triWeight,anchorDx,anchorDy).g;
    if(ice>.035)iceDetail=triMat(anchor,.063,6.,triWeight,anchorDx,anchorDy).r;
    float textureFade=1.-smoothstep(midRange*.56,midRange,d);
    float variance=mix(rockContrast,(leafSoil-.39)*1.05,green);
    variance=mix(variance,(iceDetail-.77)*.50,ice);
    color*=1.+clamp(variance,-.30,.36)*textureFade*(1.-shore);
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
      vec2 top=detailNormal(anchor.xz*.045+vec2(.22,.36),14.);
      v=vec3(top.x,0.,top.y);
      if(cliff>.09){
        vec2 flankX=detailNormal(anchor.zy*.076,15.);
        vec2 flankZ=detailNormal(anchor.xy*.076,15.);
        vec3 faceNormal=(vec3(0.,flankX.y,flankX.x)*triWeight.x+vec3(flankZ.x,flankZ.y,0.)*triWeight.z)/max(.001,triWeight.x+triWeight.z);
        v=mix(v,faceNormal,cliff);
      }
    }
    if(green>.035){vec2 pasture=detailNormal(turn*.11,16.);v=mix(v,vec3(.6*pasture.x+.8*pasture.y,0.,-.8*pasture.x+.6*pasture.y),green);}
    if(ice>.035){vec2 snow=detailNormal(turn*.12,17.);v=mix(v,vec3(snow.x,0.,snow.y)*1.12,ice);}
    if(shore>.01)v=mix(v,vec3(detailNormal(anchor.xz*.057,18.),0.).xzy*.65,shore);
    float fade=1.-smoothstep(normalRange*.385,normalRange,d);
    n=normalize(n+(v-n*dot(v,n))*fade*mix(.67,.95,cliff));
    if(d<150.&&detailQuality>.005){
      float faceMask=(1.-shore)*(1.-ice*.85)*(1.-green*.9);
      float sharpness=(1.-smoothstep(35.,150.,d))*faceMask*detailQuality;
      vec2 dx=detailNormal(anchor.zy*.38,15.);
      vec2 dy=detailNormal(anchor.xz*.38,15.);
      vec2 dz=detailNormal(anchor.xy*.38,15.);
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
  if(position.y<8.&&shore>.01){
    // The exposed beach retains a wet footprint of the previous swash.
    // Near the actual waterline, disconnected foam tongues strand on sand
    // and dissolve as the next wave arrives. The edge is world-anchored.
    float phase=breakerPhase(p),group=groupHeight(p);
    float retreat=sin(phase-.83)+.23*sin(phase*2.-.2);
    float reach=.15+1.25*smoothstep(-.56,.96,retreat)*(.48+.52*group)*swashTongues(p);
    wetness=(1.-smoothstep(reach*.54,reach+1.6,position.y))*shore;
    color=mix(color,color*vec3(.54,.60,.65)+vec3(.036,.043,.050),wetness);
    if(position.y>=0.&&position.y<1.5&&d<850.){
      vec2 warp=vec2(.34*sin(p.y*.072+time*.34),.52*sin(p.y*.043-time*.27));
      float strands=sampleMat(p*.072+warp+vec2(.020,-.009)*time,3.).r;
      float cells=sampleMat(p*.28+warp*.7+vec2(.012,.018)*time,3.).r;
      float irregular=clamp(reach+.48*(strands-.36)+.27*(cells-.38),.04,1.32);
      float strandMask=(1.-smoothstep(irregular*.57,irregular,position.y))*smoothstep(.06,.42,shore)*smoothstep(.55,.85,n.y);
      float residue=strandMask*smoothstep(.34,.70,strands*.70+cells*.52);
      residue*=.46+.53*smoothstep(-.56,.83,retreat);
      residue*=1.-smoothstep(400.,850.,d);
      color=mix(color,vec3(.87,.91,.92),residue);
    }
  }
  vec3 surface=lightmap(p,n,localLight*vec2(1.,contact(position)),position.y);
  color=max(color,.025)*surface;
  vec3 viewDir=-normalize(delta);
  float glint=clamp(dot(reflect(-viewDir,n),sunDir),0.,1.);
  color=mix(color,haze*sqrt(ambient+solar*.48),wetness*.45*pow(max(0.,1.-max(0.,dot(n,viewDir))),3.));
  // Roughness varies per facies; dry scree and grass are almost diffuse,
  // snow has a broad soft sheen, while the surf produces narrower glints.
  float roughness=mix(.83,.51,ice);roughness=mix(roughness,.22,wetness);
  roughness=clamp(roughness+(highFreq-.443)*.19,.14,.94);
  float specPower=mix(16.,92.,1.-roughness);
  color+=solar*fpvCloudDirect(position)*localLight.y*(wetness*.27+ice*.056+.010*(1.-green))*pow(glint,specPower);
  if(d<3200.&&p.x>25250.&&p.x<27900.&&p.y>7730.&&p.y<11000.)
    color=mix(color,cascade(color,p,max(clamp(surface*1.20+sqrt(ambient)*.32,0.,1.3),sqrt(ambient+solar*.40)),n,localLight.y),1.-smoothstep(2200.,3200.,d));
  color-=max(color-.81,vec3(0.))*.58;
  result=vec4(aerial(color,delta),1.);
}`;
const oceanSurface=wave+`
void addWave(inout vec3 s,vec4 component,float distanceToEye,vec2 p,float clock){
  vec2 k=component.yz;
  float amplitude=component.x*(1.-smoothstep(21.,64.,distanceToEye*length(k)));
  float a=dot(k,p)+component.w*clock;
  float sn=sin(a),cs=cos(a);
  s+=amplitude*vec3(sn-.09*(1.-2.*sn*sn),k*cs*(1.+.36*sn));
}
vec3 surfaceAtTime(vec2 p,float dist,float depth,float clock,out float waveTop,out vec3 shoreDynamics){
  vec3 waves=vec3(0.);waveTop=0.;shoreDynamics=vec3(0.,1.,.85);
  if(dist<900.&&depth>${shore.wetEdge}){
    // Advect the spectrum and transform its slope by the warp Jacobian.
    float a1=p.y*.024+p.x*.006+clock*.21;
    float a2=p.y*.053-p.x*.009-clock*.29;
    float a3=p.x*.021+p.y*.013-clock*.17;
    vec2 wp=p+vec2(7.8*sin(a1)+3.7*sin(a2),5.3*cos(a3));
    ${spectrum.map(v=>'addWave(waves,vec4('+v.join(',')+'),dist,wp,clock);').join('\n    ')}
    vec2 flow=7.8*cos(a1)*vec2(.006,.024)+3.7*cos(a2)*vec2(-.009,.053);
    waves.yz+=waves.y*flow-waves.z*5.3*sin(a3)*vec2(.021,.013);
    float shoal=1.-smoothstep(5.,32.,depth);
    float a=0.,group=1.;
    vec3 sea=waves*(1.-.49*shoal);
    // Carry the long-wave phase and packet to the fragment shader.
    // The finest ocean mesh is 0.375m: wavelengths are tens of metres,
    // so interpolation preserves the actual wave while removing per-pixel
    // trigonometric evaluation of several world-scale modulation fields.
    if(shoal>0.&&dist<900.){
      shoreDynamics.x=breakerPhaseAt(p,clock);shoreDynamics.y=groupHeightAt(p,clock);
      if(depth<5.)shoreDynamics.z=swashTonguesAt(p,clock);
    }
    // The shallow breaker envelope is identically zero in deep water and
    // beyond its detail radius; do not compute costly slope terms there.
    if(shoal>0.&&dist<390.){
      float phase=shoreDynamics.x;
      a=sin(phase)+.30*sin(phase*2.-.84);
      float grad=cos(phase)+.60*cos(phase*2.-.84);
      float z=p.y-7550.;
      group=shoreDynamics.y;
      float envelope=2.04*shoal*(1.-smoothstep(165.,390.,dist));
      float wobble=.38*cos(z*.112+p.x*.014-clock*.41);
      vec2 direction=vec2(.147+.014*wobble,(abs(z)<1000.?-.00011172*z:0.)+.79*.039*cos(z*.039+clock*.27)+.65*.016*cos(z*.016-clock*.24)+.112*wobble);
      vec2 groupSlope=.29*cos(z*.019+p.x*.009+clock*.25)*vec2(.009,.019)+.17*cos(z*.067-p.x*.004-clock*.28)*vec2(-.004,.067);
      sea+=envelope*vec3(group*a,group*direction*grad+a*groupSlope);
    }
    sea*=${waveScale}*smoothstep(0.,3.2,depth);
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
    if(depth<${shore.washDepth}&&dist<390.){
      float wet=smoothstep(${shore.wetEdge},0.,depth)*(1.-smoothstep(0.,${shore.washDepth},depth));
      sea.x+=wet*(${shore.film}+${shore.runup}*smoothstep(-.30,.95,a)*(.45+.55*group)*shoreDynamics.z)*(1.-smoothstep(165.,390.,dist));
    }
    waveTop=waves.x;return sea;
  }
  return vec3(0.);
}
vec3 surfaceAt(vec2 p,float dist,float depth,out float waveTop,out vec3 shoreDynamics){
  return surfaceAtTime(p,dist,depth,time,waveTop,shoreDynamics);
}`;
// Selected shoaling crests grow a separate 3D sheet. Root x and phase
// come from the exact existing breaker, not an independently moving wave.
const plungeGeometry=`
uniform float plungeEnabled,plungeSpan;
uniform int plungeCrests;
const float TURN=6.28318530718,PEAK=1.3726;
float crestIndex(vec2 p,float clock){return floor((breakerPhaseAt(p,clock)-PEAK)/TURN+.5);}
float crestRoot(vec2 guess,float id,float clock){
  float x=guess.x+(id*TURN+PEAK-breakerPhaseAt(guess,clock))/.147;
  for(int k=0;k<2;k++){
    float z=guess.y-7550.;
    float slope=.147+.00532*cos(z*.112+x*.014-clock*.41);
    x+=(id*TURN+PEAK-breakerPhaseAt(vec2(x,guess.y),clock))/slope;
  }
  return x;
}
// x=root attachment, y=height at that root, z=radius, w=activation.
// The radius and opening grow with shoaling, then decay at impact.
vec4 plungeState(vec2 guess,float id,float clock,out float age,out float rootHeight){
  age=0.;rootHeight=0.;
  float band=crestIndex(camera.xz,time);
  float zFade=1.-smoothstep(.40,.50,abs(guess.y-floor(camera.z/2.)*2.)/plungeSpan);
  if(zFade<.001||abs(id-band)>float(plungeCrests/2))return vec4(guess.x,0.,0.,0.);
  float crest=crestRoot(guess,id,clock);
  vec2 p=vec2(crest,guess.y);
  float depth=-heightAt(p);
  if(depth<2.55||depth>11.2||-heightAt(vec2(crest-14.,p.y))<.8)return vec4(crest+6.0,0.,0.,0.);
  float group=groupHeightAt(p,clock);
  float bankSlope=(heightAt(p-vec2(8.,0.))-heightAt(p+vec2(8.,0.)))/16.;
  // Stable along-crest packets leave gaps and peel progressively along
  // the crest. No endless, perfectly simultaneous wall of water.
  float peel=.57+.28*sin(p.y*.056+id*1.71+clock*.14)+.19*sin(p.y*.133-id*.87-clock*.10);
  float plungeActive=smoothstep(2.55,3.45,depth)*(1.-smoothstep(7.9,11.2,depth));
  plungeActive*=smoothstep(.022,.072,bankSlope)*smoothstep(.55,.85,group)*smoothstep(.20,.54,peel);
  float rootX=crest+6.0;
  if(plungeActive<.005)return vec4(rootX,0.,0.,0.);
  vec2 root=vec2(rootX,p.y);
  float rootDepth=-heightAt(root),top;vec3 dynamics;
  rootHeight=surfaceAtTime(root,length(root-camera.xz),rootDepth,clock,top,dynamics).x;
  vec2 crown=vec2(crest+.65,p.y);
  float crownHeight=surfaceAtTime(crown,length(crown-camera.xz),-heightAt(crown),clock,top,dynamics).x;
  plungeActive*=smoothstep(.75,2.2,crownHeight);
  plungeActive*=(1.-smoothstep(115.,158.,length(root-camera.xz)))*zFade;
  age=1.-smoothstep(3.05,8.8,depth);
  float radius=clamp(crownHeight*.68,.75,3.55)*smoothstep(.12,.84,plungeActive);
  return vec4(rootX,crownHeight,radius,plungeActive);
}
// The backface replaces the entire old crest. Its smooth slope starts
// at the actual seaward surface and joins the analytical curled crown.
float backHeight(vec4 st,float rootHeight,float q){
  float u=clamp(q/5.35,0.,1.);
  float a=(2.*u*u*u-3.*u*u+1.),b=u*u*u-2.*u*u+u;
  float c=(-2.*u*u*u+3.*u*u),d=u*u*u-u*u;
  return a*rootHeight+b*1.45+c*st.y+d*2.30;
}
vec3 plungePoint(vec4 st,float age,float rootHeight,float z,float v,float clock){
  if(v<.39){
    float q=v/.39*5.35;
    return vec3(st.x-q,backHeight(st,rootHeight,q)+.070*smoothstep(0.,.35,q),z);
  }
  float a0=.72,a1=mix(2.48,4.35,smoothstep(.10,.82,age));
  a1+=.115*sin(z*.72-clock*1.1)+.055*sin(z*1.91+clock*.73);
  float roll=smoothstep(.93,1.,v)*3.14159265;
  float u=clamp((v-.39)/.54,0.,1.),a=mix(a0,a1,u);
  float q=5.35+st.z*(cos(a0)-cos(a))+.14*sin(roll);
  float y=st.y+.070+st.z*.60*(sin(a)-sin(a0))-.34*st.z*smoothstep(.88,1.,age)*u*u*u;
  y+=(.22*sin(z*.73-clock*1.2)+.09*sin(z*2.21+clock*.6))*smoothstep(.62,1.,u)-.14*(1.-cos(roll));
  return vec3(st.x-q,y,z);
}
// The bore remains underneath the ENTIRE added strip. A smooth
// depression starts behind the crest, never cuts a separate white wall,
// and rejoins the existing spectrum well past the lip.
float plungeBore(vec2 p,float h,vec4 st,float rootHeight){
  float q=st.x-p.x;
  if(q<=0.)return h;
  float strength=smoothstep(.20,.45,st.w);
  float mask=strength*(1.-smoothstep(5.35+st.z*2.+1.,5.35+st.z*2.+11.,q));
  float lower=max(-1.5,st.y-st.z*1.95-.35);
  float shape=q<5.35?backHeight(st,rootHeight,q)-.36*smoothstep(0.,1.,q):
    mix(st.y-.36,lower,smoothstep(5.35,5.35+st.z*1.45+.75,q));
  return mix(h,min(h,shape),mask);
}

`;
export const seaVS=precision+projection+grid+oceanSurface+plungeGeometry+`
out vec3 position;
out float depth;
out vec2 waveSlope;
out float waveTop;
out vec3 shoreDynamics;
out float boreMask;
out vec2 sheet;
out vec3 rolledNormal;
void main(){
  boreMask=0.;sheet=vec2(0.);rolledNormal=vec3(0.,1.,0.);
  vec2 p=gridPoint(camera.xz);
  float dist=distance(p,camera.xz);
  depth=dist<920.?-heightAt(p):70.;
  vec3 sea=surfaceAt(p,dist,depth,waveTop,shoreDynamics);
  waveSlope=-sea.yz;
  position=vec3(p.x,sea.x,p.y);
  // A SINGLE connected parametric sea mesh. The crest neighbourhood
  // folds horizontally into a curved lip, then returns below it to the
  // moving trough. At either endpoint it exactly equals the old spectrum.
  // No separately layered curtain, no duplicate faces or z-fighting.
  if(plungeEnabled>.5&&dist<100.&&depth>1.2&&depth<12.5&&p.x>25500.){
    float rel=mod(shoreDynamics.x-PEAK+3.14159265,TURN)-3.14159265;
    if(rel<.97&&rel> -2.88){
      float age,rootHeight;
      vec4 st=plungeState(p,crestIndex(p,time),time,age,rootHeight);
      float q=st.x-p.x;
      const float lipStation=12.0,endStation=20.0;
      float strength=smoothstep(.36,.80,st.w)*(1.-smoothstep(75.,100.,dist));
      if(strength>.001&&q>0.&&q<endStation){
        vec3 warped,pathDerivative;
        if(q<=lipStation){
          float v=q/lipStation;
          warped=plungePoint(st,age,rootHeight,p.y,v,time);
          float a=max(0.,v-.012),b=min(1.,v+.012);
          pathDerivative=(plungePoint(st,age,rootHeight,p.y,b,time)-plungePoint(st,age,rootHeight,p.y,a,time))/max(.001,(b-a)*lipStation);
          sheet=vec2(v,strength);
        }else{
          float u=(q-lipStation)/(endStation-lipStation),w=1.-u;
          vec3 a=plungePoint(st,age,rootHeight,p.y,1.,time);
          vec2 endpoint=vec2(st.x-endStation,p.y);
          float top;vec3 dyn;
          float endY=surfaceAt(endpoint,length(endpoint-camera.xz),-heightAt(endpoint),top,dyn).x;
          vec3 d=vec3(endpoint.x,endY,p.y);
          vec3 b=a+vec3(st.z*.60,-st.z*1.05,0.);
          vec3 c=d+vec3(3.,-.60,0.);
          warped=w*w*w*a+3.*w*w*u*b+3.*w*u*u*c+u*u*u*d;
          pathDerivative=(3.*w*w*(b-a)+6.*w*u*(c-b)+3.*u*u*(d-c))/(endStation-lipStation);
          sheet=vec2(1.+u,strength*(1.-smoothstep(.68,1.,u)));
        }
        // Blending the entire parameterization keeps modest/nonbreaking
        // waves smooth. Physical beach/terrain remain unchanged.
        position=mix(position,warped,strength);
        // Smooth analytical tangents of the same curve. Interpolate these
        // normals across the mesh instead of triangle-flat dFdx planes.
        float z=p.y-7550.;
        float wobble=.38*cos(z*.112+p.x*.014-time*.41);
        float slopeX=.147+.014*wobble;
        float slopeZ=(abs(z)<1000.?-.00011172*z:0.)+.79*.039*cos(z*.039+time*.27)+.65*.016*cos(z*.016-time*.24)+.112*wobble;
        float dxDz=-slopeZ/slopeX;
        vec3 tangent=mix(vec3(-1.,-sea.y,0.),pathDerivative,strength);
        vec3 crossCrest=mix(vec3(0.,sea.z,1.),vec3(dxDz,clamp(sea.z+sea.y*dxDz,-1.5,1.5),1.),strength);
        rolledNormal=normalize(cross(tangent,crossCrest));
        depth=-heightAt(position.xz);
        position.y=max(position.y,-depth+.075);
        boreMask=sheet.y;
      }
    }
  }
  gl_Position=project(position);
}`;
export const seaFS=precision+projection+skySample+wave+`
in vec3 position;
in float depth;
in vec2 waveSlope;
in float waveTop;
in vec3 shoreDynamics;
in float boreMask;
in vec2 sheet;
in vec3 rolledNormal;
out vec4 result;
void main(){
  bool isSheet=sheet.y>.001;
  vec2 p=position.xz;
  vec3 delta=position-camera;
  vec3 view=normalize(-delta);
  float dist=length(delta);
  float closeup=1.-smoothstep(160.,1080.,dist);
  float floorDepth=mix(depth,-heightAt(p),smoothstep(55.,280.,dist));
  float phase=0.,packet=1.,crest=0.;
  // Crest-dependent fragment shading is fully faded by 28m depth.
  // Open-ocean highlights still use the resolved mesh and whitecaps.
  if(floorDepth<32.){
    phase=shoreDynamics.x;packet=shoreDynamics.y;
    crest=(sin(phase)+.30*sin(phase*2.-.84))*packet;
  }
  // Coherent long wind fronts with two independently advected local
  // capillary scales. Mips quiet both scales beyond their pixel footprints.
  vec2 foamUV=isSheet?vec2(p.y*.13+.045*sin(sheet.x*15.),sheet.x*2.4-time*.73):p*.039+vec2(.043,.003)*time;
  vec3 pattern=texture(mats,vec3(foamUV,3.)).rgb;
  vec3 detail=pattern;
  if(renderQuality>.45&&closeup>.002)detail=texture(mats,vec3(isSheet?foamUV*vec2(2.2,1.55)+vec2(.01*time,-.07*time):vec2(.8*p.x+.6*p.y,-.6*p.x+.8*p.y)*.24+vec2(.033,-.056)*time,3.)).rgb;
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
  if(boreMask>.002||isSheet){
    vec3 geom=normalize(rolledNormal);
    if(isSheet){if(dot(geom,view)<0.)geom=-geom;}else if(geom.y<0.)geom=-geom;
    geom=normalize(geom+vec3(.12*ripple.x,0.,.12*ripple.y));
    normal=normalize(mix(normal,geom,smoothstep(.0,.45,max(boreMask,sheet.y))));
  }
  float facing=max(0.,dot(view,normal));
  // Schlick water/air dielectric F0=0.020, with a grazing-angle reflection
  // and depth/view-dependent transmission calculated in linear radiance.
  float fresnel=.0204+.9796*pow(1.-facing,5.);
  // Unresolved surface roughness gently reduces perfectly mirrored grazing
  // peaks, especially at a dense breaking crest.
  fresnel*=.93+.07*smoothstep(.06,.7,facing);
  float shallows=1.-smoothstep(2.,28.,floorDepth);
  float nearshore=1.-smoothstep(5.,23.,floorDepth);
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
  float weatherSun=fpvCloudDirect(position);
  vec3 illumination=max(vec3(.015),ambient+solar*.61*weatherSun);
  vec3 col=mix(body*illumination,skyRadiance,fresnel*(1.-.68*boreMask)*(isSheet?mix(1.,.66,smoothstep(.34,.81,sheet.x)):1.));
  // Narrow grazing solar highlights and their wider capillary tails.
  vec3 h=normalize(view+sunDir);
  float nDotH=max(0.,dot(normal,h));
  float light=max(0.,dot(reflectionDir,sunDir));
  float glitter=pow(nDotH,190.)*.73+pow(nDotH,42.)*.047;
  col+=solar*weatherSun*(glitter*fresnel*.95+pow(light,92.)*.12)*smoothstep(0.,.1,sunDir.y);
  // Foam follows the advancing high-curvature crest only. The retreating
  // lace pattern and patchy deep-water whitecaps are a separate thin layer,
  // leaving clean water between crests rather than a continuous milky sheet.
  float head=position.y/${waveScale}-.5*waveTop;
  // Thick turbulent caps tear into elongated foam tongues. Two existing
  // advected texture scales break the edges; no additional texture sampler.
  float lace=smoothstep(.19,.65,swellA*.70+swellB*.49);
  float breakup=smoothstep(.27,.72,swellA+.28*swellB);
  float openCrest=.25+.75*smoothstep(.13,.48,whitecaps+.48*patches+.20*swellA);
  float crestBand=smoothstep(.35,.93,crest+.36*(patches-.25)+.26*(swellA-.30))*visibility;
  float curl=smoothstep(.75,1.75,head+.25*(swellA-.3))*nearshore*closeup;
  float aeration=crestBand*nearshore*(.60+.51*lace)*openCrest;
  float foam=(aeration+curl*.65*openCrest)*(.61+.39*breakup);
  // Retreating, expanding foam behind the crest has a different, slower
  // phase from the new crest, so two successive waves do not end identically.
  float trail=sin(phase-.83)+.23*sin(phase*2.-.2);
  float tail=smoothstep(.15,.76,swellA*.67+swellB*.51+.09*whitecaps);
  foam+=nearshore*visibility*smoothstep(-.08,.64,trail)*tail*.40*openCrest;
  // The new free lip carries the bright crest. In the lowered bore,
  // suppress its duplicated foamy wall but retain broken impact foam.
  foam*=1.-.96*boreMask;
  foam+=boreMask*smoothstep(.25,.70,swellA*.7+swellB*.35)*.22;
  // Irregular swash follows actual water depth and the receding packet.
  // Narrow foam fingers reach land at different depths and distances.
  if(floorDepth<5.){
    float washDepth=2.15+.95*(patches-.42)+.55*(packet-.6)+.72*(shoreDynamics.z-.7);
    float wash=1.-smoothstep(.08,washDepth,floorDepth);
    float swash=wash*(.26+.50*smoothstep(-.62,.75,trail))*tail;
    foam+=swash*(.45+.66*breakup);
    float fringe=(1.-smoothstep(.025,.27+.24*lace,column))*closeup;
    foam+=fringe*(.32+.72*lace)*(.44+.56*smoothstep(-.55,.75,crest));
  }
  float openSea=smoothstep(.35,.76,whitecaps)*smoothstep(.29,.71,patches);
  foam+=.33*openSea*lace;
  foam+=smoothstep(1.05,2.12,waveTop+.55*(swellA-.32))*smoothstep(.34,.75,patches)*lace*.67;
  float aerialBand=smoothstep(420.,1300.,dist)*(1.-smoothstep(5200.,11000.,dist));
  foam+=aerialBand*(.27*openSea+.18*(1.-smoothstep(2.,17.,floorDepth))*smoothstep(.27,.75,swellA));
  if(isSheet){
    // Same native reflection and transmission as the parent wave.
    // Only the free lip carries strongly aerated whitewater.
    float lip=smoothstep(.82,.97,sheet.x)*(1.-smoothstep(1.07,1.36,sheet.x));
    float froth=smoothstep(.90,.99,sheet.x)*(1.-smoothstep(1.05,1.30,sheet.x));
    float whitewater=.018+.06*lace+.54*lip+.32*lip*breakup+.30*froth;
    foam=mix(foam,whitewater,sheet.y);
    // The returning wall lies underneath the overhanging shoulder.
    // Approximate self-shadow/refraction rather than a broad grey sky sheen.
    float under=smoothstep(1.01,1.13,sheet.x)*(1.-smoothstep(1.55,1.91,sheet.x));
    col*=mix(vec3(1.),vec3(.60,.79,.78),under*sheet.y);
  }
  vec3 bubbles=vec3(.94,.97,.97)*(.77+.22*breakup+.09*swellB);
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
// Visual-only star dome for explicit night preset (hour > 20). Original
// 05:00–20:00 slider and solar model remain unmodified.
uniform vec3 fpvNightPreset;
float nightHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 fpvNightSky(vec3 col,vec3 ray){
  if(fpvNightPreset.x<.5||ray.y<.015)return col;
  vec3 moon=normalize(vec3(.42,.58,-.70));
  float moonAngle=max(0.,dot(moon,ray));
  float disc=smoothstep(.99996,.999986,moonAngle);
  float glow=.023*pow(moonAngle,100.)+.07*pow(moonAngle,1500.);
  vec2 uv=vec2(atan(ray.x,-ray.z)*120.,asin(clamp(ray.y,-1.,1.))*120.);
  vec2 cell=floor(uv),local=fract(uv)-.5;
  float aa=clamp(max(length(dFdx(uv)),length(dFdy(uv))),.035,.26);
  float r=nightHash(cell),rare=step(.989,r);
  vec2 jitter=vec2(nightHash(cell+42.),nightHash(cell-19.))*.54-.27;
  float radius=.035+.042*nightHash(cell+9.);
  float star=rare*(1.-smoothstep(radius,max(radius+.015,aa),length(local-jitter)));
  float horizon=smoothstep(.03,.21,ray.y);
  star*=horizon*(1.-glow*6.)*(.055+.17*nightHash(cell+15.));
  vec3 lunar=vec3(.58,.72,.93)*(glow+disc*.95);
  return sqrt(max(vec3(0.),col*col+lunar+vec3(.64,.78,1.)*star));
}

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
  result=vec4(fpvNightSky(col,ray),1.);
}`;
export const postFS=precision+`
in vec2 uv;
uniform sampler2D scene;
uniform float strength;
#define FPV_CAMERA_APPEARANCE 1
#ifdef FPV_CAMERA_APPEARANCE
uniform float cameraLook,cameraMotion;
float cameraFilmHash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);
}
#endif
uniform float fpvHdrScene,fpvFilm,fpvExposure;
vec4 fpvSceneSample(vec2 p){vec4 s=texture(scene,p);if(fpvHdrScene>.5)s.rgb=sqrt(max(vec3(0.),s.rgb));return s;}
// Hue-preserving filmic luminance curve in the legacy sqrt working space.
// Neutral is near original in midtones; only HDR highlights use more headroom.
vec3 fpvFilmGrade(vec3 c){
  if(fpvFilm>.5){
    c=max(vec3(0.),c)*exp2(fpvExposure*.5);
    vec3 y=vec3(dot(c,vec3(.2126,.7152,.0722)));
    c=max(vec3(0.),mix(y,c,1.035));
  }
  float peak=max(c.r,max(c.g,c.b));
  float knee=fpvHdrScene>.5?(fpvFilm>.5?.73:.82):.88;
  float span=1.-knee;
  float shoulder=knee+span*(1.-exp(-max(0.,peak-knee)/span));
  return c*min(1.,shoulder/max(.001,peak));
}
out vec4 result;
float luma(vec3 rgb){return dot(rgb,vec3(.2126,.7152,.0722));}
void main(){
  vec2 r=uv-.5;
  float radius=dot(r,r);
  // Mild real FPV lens distortion, no artificial fisheye vignette.
  vec2 coord=.5+r*(1.+.050*(.28-radius));
  #ifdef FPV_CAMERA_APPEARANCE
  // Optical styling only, same camera rays and original flight projection.
  // Original Digital HD path is exact when cameraLook == 0.
  if(cameraLook>1.5)coord=.5+r*(1.+.120*(.25-radius));
  else if(cameraLook>.5){
   float row=floor(uv.y*96.);
   float wave=sin(row*.47+time*cameraMotion*1.1);
   float ragged=smoothstep(.88,.99,sin(row*1.23+.2*sin(time*cameraMotion*.9)));
   coord.x+=cameraMotion*(wave*.0016+ragged*.0024);
   coord=clamp(coord,vec2(.002),vec2(.998));
  }
  #endif
  vec2 px=1./vec2(textureSize(scene,0));
  vec3 m=fpvSceneSample(coord).rgb;
  vec3 nw=fpvSceneSample(coord+px*vec2(-.5,.5)).rgb;
  vec3 ne=fpvSceneSample(coord+px*vec2(.5,.5)).rgb;
  vec3 sw=fpvSceneSample(coord+px*vec2(-.5,-.5)).rgb;
  vec3 se=fpvSceneSample(coord+px*vec2(.5,-.5)).rgb;
  float lm=luma(m),lnw=luma(nw),lne=luma(ne),lsw=luma(sw),lse=luma(se);
  float lo=min(lm,min(min(lnw,lne),min(lsw,lse))),hi=max(lm,max(max(lnw,lne),max(lsw,lse)));
  vec3 color=m;
  // Directional edge AA: integrate along the local edge, not all four
  // neighbours. Limited luma bounds prevent halos and smeared foliage.
  if(hi-lo>max(.027,hi*.095)){
    vec2 dir=vec2(-((lnw+lne)-(lsw+lse)),(lnw+lsw)-(lne+lse));
    float reduce=max((lnw+lne+lsw+lse)*.021,.008);
    dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-4.),vec2(4.))*px;
    vec3 aa=(fpvSceneSample(coord+dir*.25).rgb+fpvSceneSample(coord-dir*.25).rgb)*.5;
    float la=luma(aa);
    if(la>=lo&&la<=hi)color=mix(m,aa,.86);
  }
  // Speed-related optical smear fades in toward the edges. Fixed centre
  // focus remains crisp at all speeds, and still frames retain the AA result.
  float amount=clamp(strength,0.,1.36)*smoothstep(.052,.42,radius);
  if(amount>.015){
    vec2 delta=r*amount*.036;
    vec3 b1=fpvSceneSample(coord-delta*.33).rgb;
    vec3 b2=fpvSceneSample(coord-delta*.67).rgb;
    vec3 b3=fpvSceneSample(coord-delta).rgb;
    color=color*.46+b1*.28+b2*.18+b3*.08;
  }
  // Gentle display-referred highlight rolloff with no crushed shadows.
  color=fpvFilmGrade(color);
  color*=1.-radius*.10;
  #ifdef FPV_CAMERA_APPEARANCE
  // Optional cosmetic finishes only. No simulated real-world link state,
  // signal-strength estimates, blackouts, targeting or navigation logic.
  if(cameraLook>.5&&cameraLook<1.5){
   vec3 chromaSoft=(nw+ne+sw+se)*.25;
   vec3 analog=mix(vec3(luma(color)),color,.72);
   analog+=.16*((chromaSoft-vec3(luma(chromaSoft)))-(color-vec3(luma(color))));
   float line=cos(uv.y*6.2831853*min(260.,1./px.y*.44));
   float film=cameraFilmHash(floor(uv*vec2(480.,300.))+vec2(floor(time*cameraMotion*4.)*17.,0.))-.5;
   // Gentle low-contrast scan pattern and texture; no flashing.
   color=analog*(.989+.017*line)+film*.039;
  }else if(cameraLook>1.5){
   // Wider recorded-lens styling, clear central focus, restrained grade.
   float mid=luma(color);
   color=mix(vec3(mid),color,1.055)*vec3(1.018,1.006,.990);
   color=clamp(color,0.,1.);
  }
  #endif
  result=vec4(clamp(color,0.,1.),1.);
}`;

// A rolling patch of embedded stones and grass disappears into the ground at its rim.
export const scatterVS=precision+projection+cascades+`
layout(location=0)in vec3 stonePoint;
out vec3 position;
out vec3 shapeNormal;
out float occlusion;
out float bladeKind;
out float bladeHeight;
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
  bladeKind=-1.;bladeHeight=0.;
  vec3 start=vec3(p.x,y,p.y);
  float dist=distance(camera,start);
  float edge=spacing*(float(side)*.5-1.05);
  float fade=1.-smoothstep(edge*.76,edge,dist);
  bool grass=spacing<1.;
  if(p.x>25250.&&p.x<27900.&&p.y>7730.&&p.y<11000.){
    int fid=p.x<25450.?0:p.x<26100.?1:p.x<27400.?2:3;
    vec2 q=p-lips[fid].xy;
    float along=dot(q,lips[fid].zw),across=dot(q,fallSide(fid))+fallDrift(along,fid);
    float run=sizes[fid].x,w=sizes[fid].y;
    bool inFlow=along>-.5&&along<run&&abs(across)<fallWidth(along,fid)*.83;
    bool inPool=length(vec2(across*.77,along-run))<w*.97;
    if(inFlow||inPool){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  if(fade<=0.||dot(start-camera,basis[2])<-5.||y<2.|| (grass&&y>1480.)){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float rand=hash(grid-23.);
  vec2 q=local(p);
  vec3 surface=mix(textureLod(worldColor,wideUV(p),0.).rgb,textureLod(coastColor,coastUV(q),0.).rgb,weight(q));
  if(grass){
    // V21 wild grasses: seeded short curved ribbons instead of flat broad
    // triangles. All plants remain below 0.43m, no added collision shapes.
    float amount=smoothstep(.038,.19,surface.g-surface.b);
    vec2 habitatCoord=grid*.17,cell=floor(habitatCoord),fr=fract(habitatCoord);fr=fr*fr*(3.-2.*fr);
    float patchiness=mix(mix(hash(cell+81.),hash(cell+vec2(1.,0.)+81.),fr.x),
      mix(hash(cell+vec2(0.,1.)+81.),hash(cell+1.+81.),fr.x),fr.y);
    float density=smoothstep(.10,.50,patchiness+.34*amount);
    if(amount<.065||seed>density*.85+.08){gl_Position=vec4(2.,2.,2.,1.);return;}
    int blade=gl_VertexID/9,corner=gl_VertexID%9;
    float rng=hash(grid+float(blade)*17.3+97.);
    float angle=rand*6.283185+float(blade)*2.399963+.24*(rng-.5);
    vec2 dir=vec2(cos(angle),sin(angle)),across=vec2(-dir.y,dir.x);
    // Two real longitudinal segments, a narrow base, tapered bend and tip.
    float t=corner==0||corner==1||corner==3?0.:corner==8?1.:.54;
    float edgeSide=corner==0||corner==3||corner==5||corner==6?-1.:1.;
    if(corner==8)edgeSide=0.;
    vec2 root=dir*(.027+.063*rng);
    float foot=ridgeHeight(p+root,0.);
    // Reject steep or uneven roots before generating the tiny visual blade.
    // Exact terrain and flight clearance sampling are untouched.
    if(abs(foot-y)>.078||abs(ridgeHeight(p+vec2(-root.y,root.x),0.)-y)>.078){
      gl_Position=vec4(2.,2.,2.,1.);return;
    }
    float mountainDry=smoothstep(850.,1440.,y);
    float dry=smoothstep(.22,.81,patchiness*.63+mountainDry*.44+rand*.24);
    float size=fade*amount*mix(.23,.43,rng);
    float width=(.013+.018*rng)*fade*(1.-t*.73);
    float gust=(.035*sin(time*1.65+dot(p,vec2(.71,.32)))+.014*sin(time*2.17+float(blade)*1.79+rand))*t*t;
    vec2 offset=root+dir*(t*t*(.08+.095*rng))+across*edgeSide*width+vec2(gust,gust*.36);
    position=vec3(p.x+offset.x,foot-.09+size*t,p.y+offset.y);
    shapeNormal=normalize(vec3(dir.x*.45,.86-t*.29,dir.y*.45));
    occlusion=.64+.45*t;
    bladeKind=dry;
    bladeHeight=t;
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
in float bladeKind;
in float bladeHeight;
uniform float spacing;
out vec4 result;
void main(){
  vec3 n=normalize(mix(normalize(cross(dFdx(position),dFdy(position))),normalize(shapeNormal),.48));
  vec2 uv=position.xz+position.y*vec2(.6,.28);
  bool grassy=spacing<1.;
  vec3 col=texture(mats,vec3(uv*.24,grassy?1.:0.)).rgb;
  if(grassy){
    // Normalize photographed meadow grain around the authored blade pigment.
    // Dry straw, shaded roots and translucent green tips vary continuously.
    vec3 greenBlade=mix(vec3(.264,.346,.130),vec3(.46,.52,.23),bladeHeight*.80);
    vec3 strawBlade=mix(vec3(.39,.335,.17),vec3(.59,.50,.28),bladeHeight*.92);
    float grain=clamp(dot(col,vec3(.23,.59,.18))/.355,.62,1.35);
    col=mix(greenBlade,strawBlade,bladeKind*.67)*grain;
    n=normalize(mix(normalize(shapeNormal),n,.28));
  }
  vec3 lit=lightmap(position.xz,n,vec2(1.,contact(position)),position.y);
  result=vec4(col*lit*occlusion,1.);
}`;

// A contiguous, depth-tested waterfall surface. Unlike a painted heightfield,
 // every vertex belongs to the falling stream. The upstream ballistic envelope
 // carries water clear of ledges while gravity brings it back to the bed.
export const fallsVS=precision+projection+cascades+hydraulic+`
uniform int fallId;
uniform int fallRows;
out vec3 waterPosition;
out vec2 flowUV;
out float runFraction;
out float bedRise;
out float travelTime;
flat out int waterfallId;
void main(){
  const int COLS=24;
  int cell=gl_VertexID/6,k=gl_VertexID%6;
  int row=cell/COLS, col=cell%COLS;
  row+=(k==1||k==2||k==4)?1:0;
  col+=(k==2||k==4||k==5)?1:0;
  float t=float(row)/float(fallRows),u=float(col)/float(COLS)*2.-1.;
  int id=fallId;waterfallId=id;
  float run=sizes[id].x,along=mix(-3.,run+3.,t);
  vec2 p=hydraulicPath(along,u,id);
  vec2 ht=hydraulicSample(t,u,id);
  waterPosition=vec3(p.x,ht.x,p.y);
  flowUV=vec2(u,along);
  runFraction=t;travelTime=ht.y;
  // Steeper stretches aerate more, without moving the liquid geometry.
  vec2 next=hydraulicSample(min(1.,t+.008),u,id);
  bedRise=clamp((ht.x-next.x)/max(.03,run*.008),0.,3.)*.40;
  gl_Position=project(waterPosition);
}`;
export const fallsFS=precision+projection+cascades+skySample+`
in vec3 waterPosition;
in vec2 flowUV;
in float runFraction;
in float bedRise;
in float travelTime;
flat in int waterfallId;
out vec4 result;
float flowHash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float flowNoise(vec2 p){
  vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(flowHash(a),flowHash(a+vec2(1,0)),f.x),
             mix(flowHash(a+vec2(0,1)),flowHash(a+1.),f.x),f.y);
}
void main(){
  float lane=flowUV.x,s=flowUV.y;
  int id=waterfallId;
  float w=fallWidth(s,id),x=lane*sizes[id].y*.75;
  float t=clamp(s/sizes[id].x,0.,1.);
  // Accelerating advection, streaks aligned with gravity. Different spatial
  // and temporal frequencies avoid one repeating texture tile.
  // Every moving pattern uses this ONE retarded-time coordinate.
  // d(tau-time)/ds is strictly positive: a feature cannot reverse at
  // long uptime, even if local flow speed changes along the cascade.
  float flow=(travelTime-time)*2.2;
  // A scanned foam texture is stretched by the local velocity gradient,
  // with independent domain warps; no evenly spaced stripes.
  vec2 coarse=vec2(x*.23,flow*.26);
  float f0=flowNoise(coarse*vec2(2.4,1.15)+vec2(.31,-.13));
  float surge=flowNoise(vec2(x*.31,flow*.43)+vec2(f0*.55,.31));
  vec2 uv=vec2(x*.54+.34*(f0-.5)+.16*(surge-.5),flow*.36+.12*(surge-.5));
  vec3 a=texture(mats,vec3(uv,3.)).rgb;
  vec3 b=texture(mats,vec3(uv*vec2(2.38,1.42)+vec2(.37*(f0-.5),-.29),3.)).rgb;
  float stream=smoothstep(.25,.80,f0*.58+a.g*.52+b.g*.22);
  float filament=smoothstep(.22,.76,a.g*.52+b.g*.52+f0*.26);
  float aeration=smoothstep(.18,.68,.36*filament+.38*a.g+.31*b.g+.19*t+.13*bedRise);
  float edge=abs(lane)+.25*(.5-b.g)+.045*sin(flow*.72);
  float cover=(1.-smoothstep(.64,1.00,edge))*smoothstep(0.,.036,runFraction)*(1.-smoothstep(.975,1.,runFraction));
  if(cover<.03)discard;
  vec3 n=normalize(cross(dFdx(waterPosition),dFdy(waterPosition)));
  vec3 view=normalize(camera-waterPosition);
  if(dot(n,view)<0.)n=-n;
  vec3 baseN=normalize(vec3(lips[id].z*.85,.65,lips[id].w*.85));
  if(dot(baseN,view)<0.)baseN=-baseN;
  n=normalize(mix(n,baseN,.25));
  vec3 side=normalize(vec3(lips[id].w,0.,-lips[id].z));
  vec3 tangent=normalize(cross(n,side));
  n=normalize(n+side*(.29*(a.g-b.g)+.12*(stream-.5))+tangent*(.26*(b.g-a.g)));
  float F=.0204+.9796*pow(1.-clamp(dot(n,view),0.,1.),5.);
  vec3 r=reflect(-view,n);
  vec3 reflection=skyColor(normalize(vec3(r.x,max(.012,r.y),r.z)));
  float lambert=max(0.,dot(n,sunDir));
  // Air entrained in the water scatters broadly even in a shaded cliff.
  // No emissive white layer; night intensity still follows sky and sun.
  float weatherSun=fpvCloudDirect(waterPosition);
  vec3 diffuse=ambient*1.58+solar*weatherSun*(.22+.35*lambert);
  vec3 white=vec3(.96,.98,1.)*sqrt(diffuse);
  vec3 waterBase=vec3(.16,.28,.31)*sqrt(ambient+solar*.28*weatherSun);
  vec3 fluid=sqrt(mix(waterBase*waterBase,reflection*reflection,F*.86));
  float bright=pow(max(0.,dot(n,normalize(view+sunDir))),mix(28.,100.,1.-filament));
  fluid+=sqrt(solar*weatherSun)*bright*.45;
  float foam=clamp(.35+.35*aeration+.18*filament+.26*surge-.36*smoothstep(.67,1.,edge),.20,.98);
  vec3 col=mix(fluid,white*(.66+.20*filament+.14*surge),foam);
  result=vec4(aerial(col,waterPosition-camera),cover);
}`;

// V17: fixed small GPU particle batches (no CPU particle arrays).
// Slot IDs interleave stream beads, free-flight splashes and impact mist so
// the same assignments survive adaptive count changes.
export const sprayVS=precision+projection+oceanSurface+plungeGeometry+cascades+hydraulic+`
uniform float pixelScale;
uniform int seaSide;
out float opacity;
out float particleStyle;
out vec3 particleLight;
float randomCell(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
void main(){
  opacity=0.;gl_PointSize=1.;gl_Position=vec4(2.,2.,2.,1.);
  particleStyle=0.;particleLight=vec3(0.);
  if(gl_VertexID<16384){
    int id=gl_VertexID/4096,slot=gl_VertexID%4096,kind=slot%16;
    vec2 seed=vec2(float(slot)+float(id)*7919.,float(id)+17.);
    float a=randomCell(seed),b=randomCell(seed+19.),c=randomCell(seed+47.),d=randomCell(seed+91.);
    vec4 lip=lips[id];
    float run=sizes[id].x,width=sizes[id].y;
    vec2 downhill=lip.zw,side=fallSide(id);
    vec2 p;float y,life,size,alpha;
    if(kind<9){
      if(kind>2)return;
      // Attached beads move down the same measured hydraulic path.
      int lane=clamp(int(4.+c*16.),4,20);
      float duration=hydraulicTexel(256,lane,id).y;
      float elapsed=mod(time+a*duration,duration);
      life=elapsed/duration;
      float station=hydraulicStation(elapsed,lane,id);
      float along=mix(-3.,run+3.,station);
      float lateral=float(lane)/12.-1.;
      p=hydraulicPath(along,lateral,id);
      y=hydraulicSample(station,lateral,id).x+.10;
      size=mix(.018,.075,c*c)*(1.+.22*life);
      alpha=.40*smoothstep(0.,.06,life)*(1.-smoothstep(.91,1.,life));
      particleStyle=.34;
    }else if(kind<13){
      // Ballistic droplets: distributed launch ledges along the same
      // authored corridor, gravitational descent, terrain occlusion.
      float station=run*(.035+.86*c*c);
      float lane=(b-.5)*1.15;
      vec2 base=hydraulicPath(station,lane,id);
      float h=hydraulicSample((station+3.)/(run+6.),lane,id).x+.12;
      life=fract(time*(.64+.36*d)+a);
      float t=life*(.80+.49*b);
      p=base+downhill*t*(2.9+5.*c)+side*(d-.5)*t*6.6;
      y=h+(2.7+4.1*d)*t-4.905*t*t;
      float clearance=y-ridgeHeight(p,1.);
      if(clearance<.06)return;
      size=mix(.038,.24,b*b);
      alpha=.72*smoothstep(0.,.085,life)*(1.-smoothstep(.63,1.,life))*smoothstep(.06,.40,clearance);
      particleStyle=.25;
    }else{
      // Impact plume: dense ballistic splashes around the pool and soft,
      // spatially intermittent mist at the outer edge, never a solid cloud.
      float station=run+(b-.5)*4.;
      float lane=(c-.5)*1.35;
      vec2 base=hydraulicPath(station,lane,id);
      float h=hydraulicSample((station+3.)/(run+6.),lane,id).x+.15;
      bool mist=kind==15;
      life=fract(time*(mist?.45:1.02)+a);
      float t=life*(mist?2.1:1.15);
      vec2 drift=downhill*(3.4+4.3*c)+side*(d-.5)*width*1.32;
      p=base+drift*t;
      y=h+(4.0+5.8*b)*t-(mist?2.2:4.905)*t*t;
      float floorY=ridgeHeight(p,1.);
      if(mist)y=max(y,floorY+.65+1.55*life);
      float clearance=y-floorY;
      if(clearance<.12)return;
      size=mist?(1.6+2.2*d)*(.55+.85*life):mix(.035,.27,c*c);
      alpha=(mist?.26:.78)*sin(life*3.14159)*smoothstep(.12,.58,clearance);
      particleStyle=mist?1.:.15;
    }
    vec3 delta=vec3(p.x,y,p.y)-camera;
    float distanceToEye=length(delta);
    if(distanceToEye>1450.)return;
    gl_Position=project(vec3(p.x,y,p.y));
    if(gl_Position.w<.16){gl_Position=vec4(2.,2.,2.,1.);return;}
    float pixels=size*pixelScale/gl_Position.w;
    float lodFade=1.-smoothstep(850.,1450.,distanceToEye);
    float nearMist=smoothstep(2.,9.,distanceToEye)*(1.-smoothstep(180.,550.,distanceToEye));
    float slotFade=slot<1024?1.:1.-smoothstep(300.,470.,length(camera.xz-lip.xy-lip.zw*run*.5));
    float pointScale=particleStyle>.5?1.:max(1.,min(2.,distanceToEye/170.));
    gl_PointSize=clamp(pixels*pointScale,1.,particleStyle>.5?26.:8.);
    opacity=alpha*lodFade*slotFade*(particleStyle>.5?nearMist:clamp(pixels*.95,.20,1.));
    // Cool sky fill, warm sun tint and forward-scattered spray highlights.
    float scattering=.35+.65*pow(max(0.,dot(normalize(delta),sunDir)),3.);
    vec3 light=sqrt(ambient+solar*(.37+.41*scattering));
    particleLight=aerial(vec3(.91,.96,.99)*light,delta);
    return;
  }
  // V17 sea spray shares the fixed point allocator, but follows V16's
  // physically moving crest packets and the shallow swash band.
  int particle=gl_VertexID-16384;
  float cellSize=1.02;
  vec2 cell=floor(camera.xz/cellSize)+vec2(particle%seaSide-seaSide/2,particle/seaSide-seaSide/2);
  float seed0=randomCell(cell),seed1=randomCell(cell+vec2(-63.,51.));
  bool mist=seed1<.17,shoreSplash=seed1>.77;
  float cycle=mist?.82:shoreSplash?2.75:1.72;
  float phase=time*cycle+seed0;
  float age=fract(phase);
  vec2 seed=vec2(randomCell(cell+floor(phase)),seed1);
  vec2 p=(cell+seed)*cellSize;
  float d=distance(p,camera.xz);
  if(d>52.)return;
  float depth=-heightAt(p);
  if(depth<.12||depth>24.)return;
  float top;vec3 foamState;
  vec3 surface=surfaceAt(p,d,depth,top,foamState);
  float t=age*(mist?1.15:shoreSplash?.42:.70);
  // Sample the phase at launch time so free droplets continue ballistically
  // after the underlying crest begins to break. Shore splash uses the
  // actual shallow run-up zone, not all sea surface.
  float bornPhase=foamState.x-1.21*t;
  // A dedicated portion of the existing pool emits from the 3D lip at
  // launch time, not from the underlying rounded swell.
  if(plungeEnabled>.5 && !shoreSplash && depth>2.2&&depth<11.8&&abs(mod(bornPhase-PEAK+3.14159265,TURN)-3.14159265)<.68){
    float clock=time-t,ageOfCrest,rootHeight;
    vec4 st=plungeState(p,crestIndex(p,clock),clock,ageOfCrest,rootHeight);
    if(st.w>.18){
      bool lipMist=mist||seed.x<.16;
      vec3 lip=plungePoint(st,ageOfCrest,rootHeight,p.y,.84+.125*seed.x,clock);
      lip.y+=.12;
      float horizontal=-7.4-4.0*seed.x;
      bool impact=lipMist&&ageOfCrest>.78;
      if(impact){
        lip.x-=1.1+seed.x*1.7;
        float dep=-heightAt(lip.xz),ww;vec3 dyn;
        lip.y=plungeBore(lip.xz,surfaceAtTime(lip.xz,d,dep,clock,ww,dyn).x,st,rootHeight)+.16;
      }
      float lift=impact?2.6+2.4*seed.x:lipMist?1.8+2.6*seed.x:1.0+2.2*seed.x;
      vec3 wpos=lip+vec3(horizontal*t,lift*t-(lipMist?1.6:4.905)*t*t,(seed.x-.5)*3.2*t);
      // After impingement the existing swash and residual surface foam
      // take over, rather than leave droplets penetrating the surface.
      float seaDepth=-heightAt(wpos.xz),ct;vec3 sh;
      float under=surfaceAt(wpos.xz,d,seaDepth,ct,sh).x;
      float currentLife,currentRoot;
      vec4 currentState=plungeState(wpos.xz,crestIndex(wpos.xz,time),time,currentLife,currentRoot);
      if(currentState.w>.005)under=plungeBore(wpos.xz,under,currentState,currentRoot);
      if(wpos.y<max(-seaDepth+.06,under))return;
      gl_Position=project(wpos);
      if(gl_Position.w<.15){gl_Position=vec4(2.,2.,2.,1.);return;}
      float radius=lipMist?mix(.15,impact?.64:.45,seed.x):mix(.022,.095,seed.x*seed.x);
      float pixels=radius*pixelScale/max(.6,gl_Position.w);
      gl_PointSize=clamp(pixels*(lipMist?1.:2.1),1.,lipMist?16.:5.);
      opacity=st.w*(lipMist?.30:.89)*smoothstep(0.,.08,age)*(1.-smoothstep(.62,1.,age))*(1.-smoothstep(37.,52.,d))*clamp(pixels,.25,1.);
      particleStyle=lipMist?1.:.48;
      particleLight=aerial(vec3(.94,.98,1.)*sqrt(ambient+solar*.70),wpos-camera);
      return;
    }
  }
  float crestPulse=smoothstep(.17,.86,sin(bornPhase))*smoothstep(.37,1.75,surface.x)*(.39+.61*foamState.y);
  float wash=(1.-smoothstep(.8,5.,depth))*smoothstep(-.10,.87,sin(bornPhase+.27));
  float force=shoreSplash?wash:crestPulse;
  if(force<=.025)return;
  float cross=randomCell(cell+floor(phase)+43.)-.5;
  vec2 drift=vec2(-2.3-seed.x*2.9,cross*3.5)*t;
  if(mist)drift+=vec2(-2.2,1.1*cross)*t;
  float lift=shoreSplash?1.35+seed.x*2.0:mist?1.65+seed.x*2.9:2.2+seed.x*2.7;
  float y=surface.x+.075+t*lift-(mist?2.1:4.905)*t*t;
  vec3 worldPos=vec3(p.x+drift.x,y,p.y+drift.y);
  gl_Position=project(worldPos);
  if(gl_Position.w<.15){gl_Position=vec4(2.,2.,2.,1.);return;}
  float radius=mist?mix(.24,1.03,seed.x*seed.x):mix(.024,.19,seed.x*seed.x);
  float pixels=radius*pixelScale/max(.6,gl_Position.w);
  gl_PointSize=clamp(pixels,1.,mist?19.:8.);
  opacity=(mist?.31:.79)*force*(1.-smoothstep(37.,52.,d))*smoothstep(0.,.09,age)*(1.-smoothstep(.37,1.,age));
  opacity*=1.-smoothstep(13.,30.,camera.y);
  opacity*=mist?smoothstep(1.,4.,length(worldPos-camera)):clamp(pixels,.25,1.);
  particleStyle=mist?1.:shoreSplash?.15:.38;
  vec3 delta=worldPos-camera;
  float scatter=.39+.61*pow(max(0.,dot(normalize(delta),sunDir)),3.);
  particleLight=aerial(vec3(.92,.97,1.)*sqrt(ambient+solar*(.36+.43*scatter)),delta);

}`;
export const sprayFS=precision+`
in float opacity;
in float particleStyle;
in vec3 particleLight;
out vec4 result;
void main(){
  vec2 pos=gl_PointCoord*2.-1.;
  float mist=smoothstep(.65,1.,particleStyle);
  float streak=smoothstep(.43,.47,particleStyle)*(1.-smoothstep(.53,.62,particleStyle));
  pos.x*=mix(1.25,1.,mist)+1.05*streak;
  float radius=dot(pos,pos);
  float shape=1.-smoothstep(mix(.11,0.,mist),1.,radius);
  float highlight=(1.-smoothstep(.04,.46,dot(pos-vec2(-.20,.23),pos-vec2(-.20,.23))))*(1.-mist);
  result=vec4(particleLight*(.85+.22*highlight),shape*opacity*.84);
}`;

export const shadowVS=precision+grid+`
void main(){
  vec3 p;
  if(shadeProjection.z>.5){
    // Independent coarse terrain casters use the same fixed-edge morph as
    // visible clipmaps, but not the camera-relative procedural detail.
    vec2 eye=shadeCenter.xz/vertex.z;
    vec2 cell=floor(eye)+vertex.xy;
    vec2 dist=abs(cell-eye);
    float t=smoothstep(.57*vertex.w,vertex.w-2.,max(dist.x,dist.y));
    vec2 a=cell*vertex.z,b=(cell-mod(cell,2.))*vertex.z;
    p=mix(vec3(a.x,heightAt(a),a.y),vec3(b.x,heightAt(b),b.y),t);
  }else p=terrainPoint(shadeCenter.xz);
  gl_Position=vec4(lightCoords(p),1.);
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
 vec3 lighting=lightmap(position.xz,n,vec2(.84+.22*max(n.y,0.),shade),position.y);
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
