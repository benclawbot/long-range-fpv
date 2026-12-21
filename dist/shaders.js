import {spectrum,waveScale,shore} from './ocean.js';
const precision=`#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler2DArray;
uniform vec3 camera;
uniform mat3 basis;
uniform vec2 lens;
uniform float time;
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
uniform sampler2DArray mats;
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
  return sqrt(ambient*localLight.x+solar*shade*lambert*localLight.y);
}
`;
const projection=`
vec4 project(vec3 pos){
  vec3 v=(pos-camera)*basis;
  return vec4(v.xy/lens, v.z*1.000008-.24,v.z);
}
vec3 aerial(vec3 rgb,vec3 delta){
  float d=length(delta);
  float glow=max(0.,dot(normalize(delta),sunDir));
  float fog=1.-exp(-d*.000114*exp(-max(0.,camera.y+delta.y*.5)*.00026));
  vec3 lit=mix(rgb,haze+solar*vec3(.34,.21,.09)*pow(glow,4.),fog);
  return mix(lit,haze,smoothstep(13500.,24000.,d));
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
  float x=lateral+sin(along*.115)*1.6+sin(along*.24)*.49;
  float width=sizes[id].y*(.49+.7*t+.16*sin(along*.14));
  float flow=along-position.y*.48;
  vec2 stream=vec2(x*.098,flow*.018-time*.34);
  float ribbons=textureLod(mats,vec3(stream,3.),1.).r;
  float foam=textureLod(mats,vec3(stream*vec2(2.37,1.64)+vec2(.02*time,-.25*time),3.),2.).g;
  float edge=abs(x)/width+.46*(ribbons-.45);
  float ends=smoothstep(-7.,4.,along)*(1.-smoothstep(run-6.,run+6.,along));
  float pool=length(vec2(lateral*.76,along-run))/sizes[id].y;
  float basin=1.-smoothstep(.6,1.53,pool+foam*.35);
  float water=(1.-smoothstep(.52,1.12,edge))*ends;
  float wet=(1.-smoothstep(.8,1.85,edge))*ends;
  col*=1.-.42*wet;
  vec3 froth=mix(vec3(.36,.63,.67),vec3(.98,.995,1.),clamp(.32+ribbons*.87+foam*.49-.29*edge,0.,1.));
  vec3 plunge=mix(vec3(.065,.32,.35),vec3(.85,.95,.97),smoothstep(.1,.96,foam+ribbons*.43+.47-pool*.65));
  return mix(col,mix(plunge,froth,water)*illumination,max(basin,water));
}
// Tangent gradients from the same scans as the color layers. Mirrored
// repeats reverse the appropriate component of each normal.
vec2 detailNormal(vec2 uv,float layer){
  vec2 signs=1.-2.*mod(floor(uv),2.);
  return (texture(mats,vec3(uv,layer),.15).rg*2.-1.)*signs*vec2(1.,-1.);
}
void main(){
  vec3 delta=position-camera;
  float d=length(delta);
  vec2 p=position.xz;
  if(position.y< -9.)discard;
  vec3 base=terrain(p);
  // A stable local projection follows the rock face, including near vertical cuts.
  vec3 anchor=position-vec3(16384.,1024.,8192.);
  vec3 triWeight=normal*normal;triWeight*=triWeight;
  triWeight/=max(.0001,dot(triWeight,vec3(1.)));
  float shelf=smoothstep(.46,.83,normal.y)*smoothstep(80.,245.,position.y)*(1.-smoothstep(970.,1330.,position.y));
  base+=vec3(.009,.028,-.023)*shelf;
  float green=smoothstep(.03,.167,base.g-base.b);
  float ice=smoothstep(.47,.77,base.b+.2*(base.b-base.r));
  float shore=(1.-smoothstep(3.,10.,position.y))*smoothstep(.038,.166,base.r-base.b);
  // Project cliff strata along elevation and break up repetition with crossed scales.
  vec2 uv=p+position.y*vec2(-.48,.38);
  // All texture projections stay affine. Vary layer weights, never UVs.
  vec2 uv2=mat2(.6,.8,-.8,.6)*uv;
  vec3 color=base;
  // Break up the coarser snow line and exposed faces on the outer ranges.
  float outer=horizonWeight(p)*(1.-smoothstep(7400.,16500.,d));
  if(outer>0.){
    // Project on all three axes to avoid elongated streaks on steep cliffs.
    vec3 w=normal*normal;
    w/=max(dot(w,vec3(1.)),.0001);
    float sideX=sampleMat(position.zy*.00093,4.).g;
    float sideZ=sampleMat(position.xy*.00078,4.).g;
    float top=sampleMat(p*.00117,4.).g;
    float vein=dot(vec3(sideX,top,sideZ),w)-.413;
    float slope=1.-smoothstep(.32,.84,normal.y);
    float snowline=clamp(1.-abs(base.b-.65)*3.,0.,1.);
    float face=clamp(slope*.76+snowline,0.,1.);
    color*=1.+outer*vein*(.76+1.23*face);
    color=mix(color,vec3(.42,.41,.40),outer*ice*slope*smoothstep(.02,.22,-vein));
  }
  // Broad color patches are anchored to the landscape. Cross the strata
  // with aerial rock, alpine turf, drifted snow, tidal stones and exposed scree.
  if(d<9000.){
    vec2 region=uv2*.00039+vec2(.38,.17);
    float patchiness=sampleMat(region,8.).g;
    float bare=1.-smoothstep(.40,.84,normal.y);
    vec3 ledge=sampleMat(uv*.00153+vec2(.22,.36),8.)/vec3(.431,.364,.205);
    vec3 shale=sampleMat(uv2*.0042,13.)/vec3(.308,.250,.122);
    vec2 faceUV=vec2(dot(p,vec2(.75,.66)),position.y+p.x*.11);
    vec3 face=sampleMat(faceUV*.0038,12.)/vec3(.513,.412,.315);
    vec3 stone=mix(ledge,shale,smoothstep(.26,.52,patchiness));
    float seams=smoothstep(.24,.47,sampleMat(uv2*.00116,13.).g);
    stone=mix(stone,face,bare*(.45+.55*seams));
    float exposed=bare*(1.-ice)*(1.-shore);
    vec3 tint=mix(vec3(.79,.88,.99),vec3(1.18,1.02,.84),smoothstep(.24,.49,patchiness));
    color*=mix(vec3(1.),tint,exposed*.82);
    float moss=smoothstep(.23,.67,normal.y)*smoothstep(.34,.55,patchiness);
    color=mix(color,vec3(.29,.365,.145),moss*shelf*.58*(1.-ice));
    vec3 turf=sampleMat(uv2*.00215,9.)/vec3(.446,.382,.142);
    vec3 drift=sampleMat(uv*.0033,10.)/vec3(.528,.528,.578);
    vec3 beach=sampleMat(p*.037,11.)/vec3(.294,.269,.176);
    float grassCover=clamp(green*1.25+.4*(patchiness-.36),0.,1.)*(1.-bare);
    vec3 mineral=mix(stone,turf,grassCover);
    mineral=mix(mineral,mix(vec3(1.),drift,.60),ice);
    mineral=mix(mineral,beach,shore*smoothstep(.24,.54,patchiness));
    vec3 relative=clamp(mineral,.40,1.72);
    relative=mix(vec3(relative.g),relative,.41);
    color*=mix(vec3(1.),relative,.56*(1.-smoothstep(4200.,9000.,d)));
    color+=vec3(.03,.008,-.025)*(patchiness-.36)*4.*(1.-ice)*(1.-smoothstep(5000.,9000.,d));
  }
  if(d<4000.){
    vec3 axes=abs(normal);
    // Tri-planar detail keeps the fractured grain visible on near-vertical slopes.
    float steep=1.-smoothstep(.48,.87,axes.y);
    float vertical=mix(sampleMat(anchor.zy*.0127,4.).g,sampleMat(anchor.xy*.0093,4.).g,axes.z/(.01+axes.x+axes.z));
    float macro=mix(sampleMat(uv*.009,4.).g,vertical,steep);
    float facets=sampleMat(uv2*.0038,4.).g;
    float grass=sampleMat(uv2*.011,5.).g;
    float crust=sampleMat(p*.01,6.).r;
    float weightGrass=clamp(green*1.28+(grass-.42)*.7,0.,1.)*(1.-steep*.9);
    float fleck=mix((macro-.413)*2.0,(grass-.39)*1.68,weightGrass)+(facets-.42)*.56;
    fleck=mix(fleck,(crust-.77)*1.19+(macro-.41)*.48,ice);
    color*=1.+fleck*(1.-shore)*(1.-smoothstep(1300.,4000.,d));
    color+=green*vec3(.012,.024,-.006);
    if(d<380.){
      vec3 rock=sampleMat(anchor.zy*.11,0.)*triWeight.x+
                sampleMat(anchor.xz*.11,0.)*triWeight.y+
                sampleMat(anchor.xy*.11,0.)*triWeight.z;
      vec3 sod=sampleMat(anchor.xz*.17,1.);
      vec3 frost=sampleMat(uv2*.115,2.);
      vec3 sand=sampleMat(p*.083,7.);
      float closeUp=1.-smoothstep(12.,65.,d);
      if(closeUp>0.){
        // Smaller grain remains locked to the face as the camera skims it.
        mat2 turn=mat2(.8,.6,-.6,.8);
        vec3 micro=sampleMat(turn*anchor.zy*.39,12.)*triWeight.x+
                   sampleMat(turn*anchor.xz*.39,12.)*triWeight.y+
                   sampleMat(turn*anchor.xy*.39,12.)*triWeight.z;
        // A second, oblique scan breaks mirror symmetry without bending grain.
        vec2 plane=axes.x>axes.z?anchor.zy:anchor.xy;
        vec3 crossGrain=sampleMat(mat2(.6,-.8,.8,.6)*plane*.267+vec2(.23,.17),0.);
        vec3 grainA=clamp(micro/vec3(.513,.412,.315),.5,1.64);
        vec3 grainB=clamp(crossGrain/vec3(.421,.40,.368),.5,1.64);
        float sideMask=smoothstep(.08,.48,abs(axes.x-axes.z))*steep;
        rock*=mix(vec3(1.),mix(grainA,grainB,.49*sideMask),closeUp*.88);
        sod*=1.+(sampleMat(p*.67,9.).g-.38)*closeUp*1.14;
        frost*=1.+(sampleMat(p*.58,10.).g-.53)*closeUp*.87;
        sand*=1.+(sampleMat(p*.53,11.).g-.27)*closeUp*.92;
      }
      vec3 grain=mix(rock/vec3(.421,.40,.368),sod/vec3(.4,.4,.238),weightGrass);
      grain=mix(grain,frost/vec3(.81,.845,.89),ice);
      grain=mix(grain,sand/vec3(.73,.625,.5),shore);
      vec3 bump=texture(mats,vec3(uv2*.024,4.)).rgb;
      float chisel=(bump.g-.40)*(.82-.4*weightGrass)*(1.-ice*.69)*(1.-shore);
      color*=mix(vec3(1.),.36+.64*grain+chisel,1.-smoothstep(120.,380.,d));
    }
  }
  if(position.y<6.){
    float swash=.36+.26*sin(time*1.07+p.y*.058+.09*p.x)+.11*sin(p.y*.164-time*.76);
    float wet=1.-smoothstep(swash,swash+1.35,position.y);
    vec3 beach=vec3(.79,.672,.572)*(.79+.36*color.g);
    color=mix(color,beach,shore*.78);
    color=mix(color,color*vec3(.53,.59,.66)+vec3(.076,.09,.11),wet);
  }
  vec3 n=normalize(normal);
  if(d<2200.){
    // Use a separate projection along the vertical for escarpments.
    vec2 top=detailNormal(uv*.0044+vec2(.22,.36),14.);
    vec2 flank=detailNormal(vec2(dot(p,vec2(.75,.66)),position.y+p.x*.11)*.011,15.);
    vec2 pasture=detailNormal(uv2*.0073,16.);
    vec2 snow=detailNormal(uv*.009,17.);
    float wall=1.-smoothstep(.36,.84,n.y);
    vec3 v=vec3(top.x,-.48*top.x+.38*top.y,top.y);
    vec3 cliff=vec3(.75*flank.x+.11*flank.y,flank.y,.66*flank.x);
    vec3 grass=vec3(.6*pasture.x+.8*pasture.y,0.,-.8*pasture.x+.6*pasture.y);
    v=mix(v,cliff,wall);
    v=mix(v,grass,green*(1.-wall));
    v=mix(v,vec3(snow.x,0.,snow.y)*1.4,ice);
    if(position.y<11.)v=mix(v,vec3(detailNormal(p*.037,18.),0.).xzy*.65,shore);
    float fade=1.-smoothstep(650.,2200.,d);
    n=normalize(n+(v-n*dot(v,n))*fade*.84);
    if(d<125.){
      float faceMask=(1.-shore)*(1.-ice*.85)*(1.-green*(1.-wall)*.9);
      float sharpness=(1.-smoothstep(40.,125.,d))*faceMask;
      vec2 dx=detailNormal(anchor.zy*.078,15.);
      vec2 dy=detailNormal(anchor.xz*.078,15.);
      vec2 dz=detailNormal(anchor.xy*.078,15.);
      vec3 micro=triWeight.x*vec3(0.,dx.y,dx.x)+triWeight.y*vec3(dy.x,0.,dy.y)+triWeight.z*vec3(dz.x,dz.y,0.);
      n=normalize(n+.57*sharpness*(micro-n*dot(micro,n)));
    }
    // Break up snow deposits according to bare rock exposure.
    float fracture=smoothstep(.16,.49,.72-n.y);
    color=mix(color,color*vec3(.48,.46,.44),fracture*ice*.9*fade);
  }
  float highFreq=sampleMat(uv*.017,4.).r;
  color*=1.+(highFreq-.443)*.6*(1.-smoothstep(300.,1900.,d))*(1.-shore);
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  color+=(grain-.5)*.006;
  vec3 surface=lightmap(p,n,localLight*vec2(1.,contact(position)));
  color=max(color,.025)*surface;
  vec3 viewDir=-normalize(delta);
  float glint=clamp(dot(reflect(-viewDir,n),sunDir),0.,1.);
  float wetness=1.-smoothstep(.2,2.4,position.y);
  color=mix(color,haze*sqrt(ambient+solar*.48),wetness*.52*pow(max(0.,1.-max(0.,dot(n,viewDir))),3.));
  color+=solar*localLight.y*(wetness*.43+ice*.13)*pow(glint,32.);
  if(d<3200.&&p.x>25250.&&p.x<27900.&&p.y>7730.&&p.y<11000.)
    color=mix(color,cascade(color,p,sqrt(ambient+solar*.63)),1.-smoothstep(2200.,3200.,d));
  color-=max(color-.81,vec3(0.))*.58;
  result=vec4(aerial(color,delta),1.);
}`;
const skySample=`
vec3 skyColor(vec3 ray){
  // Overlap neutral clouds across north-west. At the wrap both sides
  // sample the same texel with the same slope, even when the drone rolls.
  float turn=fract(atan(ray.x,-ray.z)/6.2831853+.35);
  float u=.31+.68*turn;
  float v=1.-asin(clamp(ray.y,0.,1.))*.63661977;
  vec3 col=textureLod(sky,vec2(u,v),0.).rgb;
  if(turn>.79){
    vec3 overlap=textureLod(sky,vec2(u-.68,v),0.).rgb;
    col=mix(col,overlap,smoothstep(.79,1.,turn));
  }
  if(ray.y>.88)col=mix(col,textureLod(sky,vec2(.55,0.),0.).rgb,smoothstep(.88,1.,ray.y));
  col=mix(haze,col*sqrt(ambient+solar*.55),smoothstep(0.,.085,ray.y));
  return col;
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
  float closeup=1.-smoothstep(170.,950.,dist);
  float phase=breakerPhase(p);
  float floorDepth=mix(depth,-heightAt(p),smoothstep(55.,280.,dist));
  float crest=(sin(phase)+.24*sin(phase*2.-.84))*groupHeight(p);
  float swellA=texture(mats,vec3(p*.045+vec2(.041,.003)*time,3.)).r;
  float swellB=texture(mats,vec3(p.yx*.12+vec2(.023,.068)*time,3.)).r;
  float noise=swellA+.52*swellB;
  float whitecaps=texture(mats,vec3(p*vec2(.00135,.0041)+vec2(.004,-.002)*time,3.)).g;
  float patches=texture(mats,vec3(p*.008+vec2(.017,.003)*time,3.)).r;
  vec2 ripple=texture(mats,vec3(p*.027+time*vec2(.024,-.011),17.)).rg*2.-1.;
  vec2 chop=texture(mats,vec3(p*.0032+time*vec2(.011,.005),14.)).rg*2.-1.;
  vec2 slope=waveSlope+vec2(.14*(swellA-.4),.17*(swellB-.4))*closeup;
  slope+=.58*ripple*closeup+.14*chop*(1.-smoothstep(700.,5400.,dist));
  vec3 normal=normalize(vec3(slope.x,1.,slope.y));
  float fresnel=pow(1.-max(0.,dot(view,normal)),4.);
  float shallows=1.-smoothstep(1.,26.,floorDepth);
  float nearshore=1.-smoothstep(3.,10.,floorDepth);
  vec3 col=mix(vec3(.025,.205,.303),vec3(.024,.395,.422),shallows);
  float visibility=1.-smoothstep(.9,3.2,fwidth(phase));
  col+=vec3(.025,.093,.09)*crest*shallows*nearshore*visibility;
  col+=vec3(.045,.083,.09)*(noise-.55);
  vec3 reflected=reflect(-view,normal);
  vec3 skyLight=haze;
  if(dist<1500.){
    skyLight=mix(haze,skyColor(reflected),1.-smoothstep(700.,1500.,dist));
  }
  col=mix(col,skyLight,.048+fresnel*.57);
  float light=max(0.,dot(reflected,sunDir));
  col+=solar*pow(light,58.)*.78;
  col+=vec3(.012,.052,.055)*waveTop*(1.-.78*smoothstep(45.,310.,dist));
  col+=vec3(.035,.09,.074)*smoothstep(.3,1.2,position.y)*shallows*(1.-.78*smoothstep(45.,310.,dist));
  float froth=texture(mats,vec3(p*.016+vec2(.031,.012)*time,3.)).r;
  float roll=crest+.48*(froth-.38)+.61*(patches-.34)+.23*waveTop;
  float breaker=smoothstep(.42,1.04,roll+.51*(noise-.57))*visibility;
  float wash=1.-smoothstep(.15,2.6,floorDepth);
  float foam=clamp((breaker*.96+smoothstep(.40,1.09,noise)*.92+wash*.55)*nearshore,0.,1.);
  float head=position.y/${waveScale}-.5*waveTop;
  foam+=closeup*smoothstep(.73,1.44,head+.63*(froth-.37))*shallows*.69;
  // White water fractures and trails behind the primary breakers.
  float trail=sin(phase*.84+froth*2.4+whitecaps*3.8+time*.18);
  foam+=nearshore*smoothstep(.35,1.13,trail)*visibility*(.21+.36*patches);
  foam+=wash*smoothstep(.17,.47,froth)*.43;
  // Carry aerated water into the thin wash instead of a hard straight edge.
  float film=max(0.,floorDepth+position.y);
  float fringe=(1.-smoothstep(.06,.48,film))*closeup;
  foam+=fringe*(.22+.48*smoothstep(.14,.57,froth+.34*(noise-.52)));
  foam+=.46*smoothstep(.41,.89,whitecaps)*smoothstep(.12,.62,patches);
  foam+=smoothstep(1.22,2.19,waveTop+.96*(noise-.59))*smoothstep(.22,.72,patches);
  col+=vec3(.18,.2,.23)*(whitecaps-.35)*.59;
  foam+=.31*smoothstep(.71,1.16,noise);
  float aerialBand=smoothstep(250.,830.,dist)*(1.-smoothstep(3600.,8400.,dist));
  float streak=smoothstep(.40,.77,whitecaps+.32*(patches-.4)+.48*chop.r);
  foam+=aerialBand*(streak*.46+.35*(1.-smoothstep(2.,16.,floorDepth)));
  float translucency=smoothstep(.42,2.38,position.y)*max(0.,1.-normal.y+.47);
  col+=vec3(.025,.205,.126)*translucency*closeup;
  vec3 bubbles=vec3(.89,.923,.935)*(.84+.24*froth+.09*chop.x);
  float lip=smoothstep(.58,1.19,roll+.55*(noise-.44))*smoothstep(.43,1.83,position.y);
  foam+=nearshore*closeup*lip*.46;
  col=mix(col,bubbles,min(1.,foam)*clamp(.68+.39*noise,.57,.97));
  col*=sqrt(ambient+.61*solar);
  result=vec4(aerial(col,delta),1.);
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
  vec3 col=skyColor(ray);  float sun=max(0.,dot(ray,sunDir));
  col+=solar*(.25*pow(sun,10.)+1.8*pow(sun,900.)+3.*smoothstep(.99985,.99995,sun));
  result=vec4(col,1.);
}`;
export const postFS=precision+`
in vec2 uv;
uniform sampler2D scene;
uniform float strength;
out vec4 result;
void main(){
  vec2 r=uv-.5;
  float radius=dot(r,r);
  vec2 coord=.5+r*(1.+.074*(.28-radius));
  float amount=strength*smoothstep(.023,.417,radius);
  vec3 color=texture(scene,coord).rgb;
  // Subpixel edge filtering suppresses sparkles on snow against dark crags.
  vec2 px=.62/vec2(textureSize(scene,0));
  vec3 l=texture(scene,coord-vec2(px.x,0.)).rgb;
  vec3 h=texture(scene,coord+vec2(px.x,0.)).rgb;
  vec3 b=texture(scene,coord-vec2(0.,px.y)).rgb;
  vec3 t=texture(scene,coord+vec2(0.,px.y)).rgb;
  float contrast=dot(max(abs(l-h),abs(t-b)),vec3(.25,.6,.15));
  color=mix(color,(l+h+b+t)*.25,.58*smoothstep(.075,.36,contrast));
  if(amount>.001){
    for(int i=1;i<=5;i++)color+=texture(scene,coord-r*float(i)*amount*.0076).rgb;
    color/=6.;
  }
  color=(color-.45)*1.062+.463;
  color*=1.-radius*.32;
  result=vec4(color,1.);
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
    float life=fract(time*.57+randomCell(seed));
    float span=(randomCell(seed.yx)-.5)*sizes[i].y*2.2;
    vec2 pos=foot+vec2(lip.w,-lip.z)*span-lip.zw*randomCell(seed+7.)*6.;
    float y=ridgeHeight(pos,1.)+life*(5.+randomCell(seed+15.)*10.);
    pos+=life*vec2(4.,3.);
    gl_Position=project(vec3(pos.x,y,pos.y));
    gl_PointSize=clamp((2.+life*9.)*pixelScale/max(.6,gl_Position.w),1.,94.);
    opacity=.14*sin(life*3.14159)*(1.-smoothstep(850.,1500.,dist));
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
  gl_PointSize=clamp(mix(.035,.46,seed.y*seed.y)*pixelScale/max(.6,gl_Position.w),1.1,34.);
  opacity=force*(1.-smoothstep(24.,36.,d))*smoothstep(0.,.09,age)*(1.-smoothstep(.28,1.,age));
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
