// Offline landscape and daylight bake. Coordinates are metres east and south.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <vector>
using namespace std;
using u8 = uint8_t;
float sat(float x){ return clamp(x,0.f,1.f); }
float mix(float a,float b,float t){return a+(b-a)*t;}
float smooth(float a,float b,float x){float t=sat((x-a)/(b-a));return t*t*(3-2*t);}
float sq(float x){return x*x;}
float rnd(int x,int y){
    uint32_t n=x*2280176349u+y*1287654931u;
    n=(n^(n>>16))*0x7feb352dU;
    n=(n^(n>>15))*0x846ca68bU;
    return (n ^ (n>>16))*(2.f/4294967295.f)-1;
}
float noise(float x,float z){
    int i=floor(x),j=floor(z);
    float a=smooth(0,1,x-i),b=smooth(0,1,z-j);
    return mix(mix(rnd(i,j),rnd(i+1,j),a),mix(rnd(i,j+1),rnd(i+1,j+1),a),b);
}
float fbm(float x,float z,float period,int n=5){
    x/=period;z/=period;
    float sum=0,amp=1;
    for(int i=0;i<n;i++){
        sum+=noise(x,z)*amp;
        float t=x*1.78-z*1.02;
        z=x*1.02+z*1.78;x=t;
        amp*=.51;
    }
    return sum;
}
// Connected ridged multifractal. Feed large drainage divides into each finer octave.
float strata(float x,float z,float period,int n){
    x/=period; z/=period;
    float sum=0,amp=1,weight=1;
    for(int i=0;i<n;i++){
        float ridge=1-abs(noise(x,z));
        ridge*=ridge*weight;
        weight=sat(ridge*1.8+.14);
        sum+=amp*ridge;
        float t=x*1.61-z*1.27+11;
        z=x*1.27+z*1.61;x=t;
        amp*=.408;
    }
    return sum;
}
float coast(float z){
    float u=abs(z-7550);
    float cape=27900+.00038*sq(u);
    float outer=28200+smooth(1400,4200,u)*(900+sin(.003*z)*730)+fbm(z,11,950)*325+fbm(z,98,158,3)*24;
    return mix(cape,outer,smooth(940,1730,u))+smooth(640,880,u)*fbm(14,z,158,4)*55;
}
float field(float x,float z){
    float u=abs(z-7550),sand=1-smooth(745,946,u);
    float d=coast(z)-x;
    if(d<-550)return -100;
    float a=x+fbm(x,z,1030,6)*90;
    float b=z+fbm(z,-x,1150,6)*85;
    float tectonics=strata(a,b,3270,9);
    float crag=strata(a+1124,b-351,290,6)-.97;
    float gullies=fbm(a,b,402,6);
    float west=1-smooth(15000,28100,x);
    float h=clamp((tectonics-.25f)*1660+fbm(a+124,b,4100)*433,-270.f,3100.f);
    h=(h+40*gullies+500+90*crag)*(0.42+0.65*west);
    float t=11700-z;
    float line=24900+.732*t+88*sin(.003*t)+24*sin(.011*t);
    float s=x-line+fbm(x,z,166,5)*31;
    float spine=2020-0.473*t-0.12*max(t-2200.f,0.f)-.8*max(-t,0.f);
    spine+=44*sin(t*.006)+16*sin(t*.014)+7*sin(t*.032);
    float ridge=spine-abs(s)*mix(.85,.48,smooth(10,620,abs(s)))+smooth(12,280,abs(s))*(crag*84+gullies*56);
    float mask=(1-smooth(540,1450,abs(s)))*smooth(-1980,-400,t)*(1-smooth(2380,3720,t));
    float foothills=350+0.19*d+450*(tectonics-.8)+70*gullies;
    float valley=max(55.f+0.10f*d,foothills);
    h=mix(h,min(valley,max(90.f,spine-460+.18f*abs(s)+80*crag+120*gullies)),mask);
    h=mix(h,max(h,ridge),smooth(-2900,-1050,t));
    float westRidge=2220-.245f*(t-1350)-abs(s+1760+400*fbm(x,z,1080))*.66f+165*gullies+84*crag;
    h=max(h,westRidge*smooth(-960,450,t)*(1-smooth(3700,6100,t)));
    // The shelf of the east face tapers down to the surf between two rocky headlands.
    float cliff=(max(0.f,d-55)*.62f+5+60*(tectonics-.86f)+34*gullies);
    float bluff=mix(.66f,1.f,smooth(370,1020,u));
    float nearCoast=max(.17f*d,cliff*bluff+bluff*max(0.f,84.f-abs(u-930)*.26f));
    float inland=mix(max(0.f,28150-x),d,smooth(3000,4900,z));
    float nearMix=smooth(385,1590,inland);
    h=mix(nearCoast,h,nearMix);
    h=mix(h,min(h,115+.42f*max(0.f,d)+50*crag+39*gullies),smooth(26000,27600,x));
    h=max(10.f,h+crag*32+gullies*11+11*fbm(x,z,58,4));
    // Glacial cirques cut the western wall into a lower amphitheatre behind the bay.
    float eastern=smooth(21700,23900,x)*(1-smooth(27600,29000,x));
    if(eastern>0 && d>75){
        float mask=eastern*smooth(75,530,d)*smooth(60,1150,t);
        float cut=smooth(-3120,-1400,s)*(1-smooth(-760,-180,s));
        float bowl=1-smooth(0,1400,abs(z-7300+125*gullies));
        float shoulder=1-smooth(0,1220,abs(z-9660-100*gullies));
        float divide=abs(x-25860+.32f*(z-5310)+122.f*fbm(x,z,430));
        float headwall=1990-.61f*divide-.55f*abs(z-5310)+165*crag+104*gullies;
        float mountains=max(headwall,2530-.4f*abs(x-24300)-.48f*abs(z-2550)+230*crag+196*gullies);
        float crest=2180-.60f*abs(x-23200+.3f*(z-8300)+110*fbm(x,z,640))-.41f*abs(z-8300)+116*crag+102*gullies;
        mountains=max(mountains,crest);
        float floorH=77.f+.073f*d+96*gullies+39*crag+.36f*(tectonics-.6)*d*.32f;
        float reduced=max(floorH,h-cut*(480+165*shoulder)-183*bowl);
        h=mix(h,max(reduced,mountains),mask);
        float spur=1-smooth(0,205,abs(s+10));
        h+=spur*(64+39*gullies)*smooth(1060,1850,t)*(1-smooth(2640,3190,t))*smooth(270,610,d);
    }
    float depth=mix(d*.24f,d*.07f,sand);
    float edge=mix(-40,56,sand),slope=mix(105,154,sand);
    float debris=fbm(x,z,54,4)*19+gullies*22;
    h+=debris*(1-smooth(130,350,d));
    h=mix(depth,h,smooth(edge,slope,d+debris*.53));
    return clamp(h,-100.f,3550.f);
}
struct Color{
    float r,g,b;
    Color operator*(float f)const{return {r*f,g*f,b*f};}
    Color operator+(const Color&v)const{return {r+v.r,g+v.g,b+v.b};}
    Color blend(Color v,float f)const{return *this*(1-f)+v*f;}
};
#include "tools/terrain-erosion.hpp"
void bake(const char *name,int w,int h,int step,int ox,int oz){
    HeightGrid baseline;
    if(!baselineFolder.empty())baseline=readHeight(baselineFolder+"/"+name+".bin",w,h,step,ox,oz);
    vector<float> heights(w*h),light(w*h),visibility(w*h);
    vector<u8> rgb(w*h*3),albedo(w*h*3),horizon(w*h*3);
    vector<uint16_t> packed(w*h);
    auto at=[&](int i,int j){return heights[clamp(i,0,w-1)+clamp(j,0,h-1)*w];};
    #pragma omp parallel for
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
        int k=i+j*w;
        float x=ox+i*step,z=oz+j*step;
        float y=baseline.y.empty()?field(x,z):baseline.y[k];
        if(!baseline.y.empty())y+=erosionAt(x,z)*terrainProtection(x,z,y);
        packed[k]=round((clamp(y,-100.f,3550.f)+128)*16);
        heights[k]=baseline.y.empty()?y:packed[k]/16.f-128;
    }
    // Shadow rays toward west-southwest, sky visibility integrated over eight azimuths.
    #pragma omp parallel for
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
        int k=i+j*w;
        float y=heights[k];
        if(y<0)continue;
        float sky=0,shadow=0;
        for(int dir=0;dir<8;dir++){
            int dx[]={1,1,0,-1,-1,-1,0,1},dz[]={0,1,1,1,0,-1,-1,-1};
            float top=0;
            for(int s=1;s<160;s+=1+s/2){
                top=max(top,(at(i+s*dx[dir],j+s*dz[dir])-y)/(step*s));
            }
            top*=dir%2?.707:1;
            sky+=1/(1+sq(top));
            if(dir==0||dir==2||dir==4){
                for(int s=160;s<920;s+=s/5)
                    top=max(top,(at(i+s*dx[dir],j+s*dz[dir])-y)/(step*s));
                horizon[3*k+dir/2]=sat(atanf(top)*.63662f)*255;
            }
        }
        for(int r=1;r<940;r+=1+r/8){
            shadow=max(shadow,(at(i-r,j+int(.37*r+.5))-y)/(step*r));
        }
        visibility[k]=sky/8;
        light[k]=1-smooth(.8,1.02,shadow);
    }
    #pragma omp parallel for
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
        int k=i+j*w;
        float x=ox+i*step,z=oz+j*step,y=heights[k];
        float dx=(at(i+1,j)-at(i-1,j))/(2*step),dz=(at(i,j+1)-at(i,j-1))/(2*step);
        float slope=sqrt(dx*dx+dz*dz);
        float patch=fbm(x,z,223),detail=fbm(x,z,32,4);
        float sun=sat((.93+dx-.37*dz)/sqrt((1+sq(slope))*2));
        float grain=rnd(i,j), sky=visibility[k];
        float grass=(1-smooth(.60,1.29,slope+.17*detail+.085*patch))*(1-smooth(1130,1670,y+130*patch));
        float snow=smooth(1130,1620,y-297*(slope-.75)+165*patch+116*detail-111*sun);
        snow*=1-smooth(1.37,2.56,slope);
        Color rock=Color{96,92,85}.blend({159,151,136},sat(.5+.28*patch+.36*detail+.21*grain));
        Color moss=Color{72,93,44}.blend({168,151,73},sat(.35+.33*patch+.16*detail+.15*grain));
        if(!baseline.y.empty()){
            float change=y-baseline.y[k];
            // Eroded gullies expose coherent strata; alluvial material settles
            // at the foot of steep slopes. Retain original green/snow semantics.
            float bedding=.5f+.5f*sin((y+.108f*x-.063f*z+118*fbm(x,z,930,3))*.039f);
            float mineral=smooth(.21,.76,bedding+.13*detail);
            float incision=smooth(1,13,-change),debris=smooth(1,11,change);
            rock=rock.blend(Color{80,82,82}.blend({159,139,112},mineral),(.18f+.56f*incision)*smooth(.30,1.05,slope));
            rock=rock.blend({155,139,113},debris*.34);
            grass*=1-incision*smooth(.43,.95,slope)*.43;
            snow*=1-incision*smooth(.71,1.22,slope)*.32;
        }
        Color mat=rock.blend(moss,grass).blend({249,251,255},snow);
        if(y<14)mat=mat.blend({226,202,161},(1-smooth(4,11,y))*(1-smooth(.12,.6,slope)));
        // Diffuse one-bounce estimate from visible lit slopes and hemispheric skylight.
        float bounce=0;
        for(int q=0;q<4;q++){
            int n=clamp(i+(q==0?18:q==1?-18:0),0,w-1)+w*clamp(j+(q==2?18:q==3?-18:0),0,h-1);
            bounce+=light[n]*sat((heights[n]-y)/(step*18))*.25;
        }
        float direct=sun*light[k];
        float ao=.43+.57*sky;
        float indirect=sqrtf(ao+.18f*bounce)*(.985+.042*grain);
        albedo[k*3]=min(255.f,mat.r*indirect);
        albedo[k*3+1]=min(255.f,mat.g*indirect);
        albedo[k*3+2]=min(255.f,mat.b*indirect);
        auto shade=[&](float c,float ambient,float solar,float reflected)->float{
            return c*sqrtf(ambient*ao+direct*solar+bounce*reflected)*(.983+.04*grain);
        };
        Color color={shade(mat.r,.34,1.01,.28),shade(mat.g,.415,.89,.22),shade(mat.b,.58,.71,.16)};
        if(y<0)color=Color{63,171,173}.blend({8,55,79},smooth(0,36,-y));
        rgb[3*k]=clamp(color.r,0.f,255.f);
        rgb[3*k+1]=clamp(color.g,0.f,255.f);
        rgb[3*k+2]=clamp(color.b,0.f,255.f);
    }
    char path[128];
    sprintf(path,"%s/%s.rgb",bakeFolder.empty()?"/tmp":bakeFolder.c_str(),name);
    FILE *file=fopen(path,"wb");fwrite(rgb.data(),1,rgb.size(),file);fclose(file);
    sprintf(path,"%s/%sColor.rgb",bakeFolder.empty()?"/tmp":bakeFolder.c_str(),name);
    file=fopen(path,"wb");fwrite(albedo.data(),1,albedo.size(),file);fclose(file);
    sprintf(path,"%s/%sSky.rgb",bakeFolder.empty()?"/tmp":bakeFolder.c_str(),name);
    file=fopen(path,"wb");fwrite(horizon.data(),1,horizon.size(),file);fclose(file);
    sprintf(path,"%s/%s.bin",bakeFolder.empty()?"/tmp":bakeFolder.c_str(),name);
    file=fopen(path,"wb");fwrite(packed.data(),2,w*h,file);fclose(file);
}
int main(int argc,char**argv){
    if(argc==3){baselineFolder=argv[1];bakeFolder=argv[2];prepareErosion();}
    else if(argc!=1)throw runtime_error("Usage: landscape [baseline-raw-directory output-directory]");
    bake("world",4096,2048,8,0,0);
    bake("coast",2048,2048,3,23552,6144);
    // Continue the same terrain beyond every flight boundary, out past the far clip.
    bake("horizon",1280,1024,64,-24576,-24576);
}

