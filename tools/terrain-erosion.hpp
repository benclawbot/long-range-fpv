// Offline, conservative sediment transport on a shared world-coordinate grid.
// This is deliberately not a frame-time effect. All three elevation packs
// receive the same continuous delta in their overlapping regions.
#pragma once
#include <string>
#include <numeric>
#include <stdexcept>
#include <fstream>
struct HeightGrid {
    int w=0,h=0,step=1,ox=0,oz=0;
    vector<float> y;
    float sample(float x,float z)const{
        float a=clamp((x-ox)/step,0.f,w-1.0001f), b=clamp((z-oz)/step,0.f,h-1.0001f);
        int i=min(w-2,int(a)),j=min(h-2,int(b)),k=i+j*w;
        return mix(mix(y[k],y[k+1],a-i),mix(y[k+w],y[k+w+1],a-i),b-j);
    }
};
HeightGrid readHeight(const string& path,int w,int h,int step,int ox,int oz){
    HeightGrid g{w,h,step,ox,oz,vector<float>(size_t(w)*h)};
    vector<uint16_t> p(g.y.size());
    ifstream f(path,ios::binary);
    if(!f.read(reinterpret_cast<char*>(p.data()),p.size()*sizeof(uint16_t)))throw runtime_error("incomplete input height: "+path);
    #pragma omp parallel for
    for(size_t k=0;k<p.size();k++)g.y[k]=p[k]/16.f-128;
    return g;
}
// Guard the five authored launch clearings and four waterfall channels, plus
// the entire lower coastline/seabed (the original hydrodynamic boundary).
float terrainProtection(float x,float z,float y){
    float mask=smooth(24,135,y);
    if(mask==0)return 0;
    static const float launch[5][2]={{25146,11484},{25734,10515},{26794,9110},{27933,8340},{27952,7570}};
    for(const auto& p:launch)mask*=smooth(78,260,hypotf(x-p[0],z-p[1]));
    static const float falls[4][5]={{25336,10814,-.27,.96,132},{25534,9745,.25,.97,109},{26794,8860,0,1,51},{27763,7790,.3,.95,98}};
    for(const auto& f:falls){
        float u=x-f[0],v=z-f[1];
        float t=clamp(u*f[2]+v*f[3],-30.f,f[4]+30);
        mask*=smooth(30,126,hypotf(u-t*f[2],v-t*f[3]));
    }
    return mask;
}
HeightGrid erode(HeightGrid g){
    int w=g.w,h=g.h,n=w*h;
    const float step=g.step;
    auto old=g.y;
    vector<float> permit(n),flow(n),sed(n),delta(n),tmp(n);
    vector<int> order(n);iota(order.begin(),order.end(),0);
    #pragma omp parallel for
    for(int k=0;k<n;k++)permit[k]=terrainProtection(g.ox+(k%w)*step,g.oz+(k/w)*step,old[k]);
    const int dx[8]={1,1,0,-1,-1,-1,0,1},dz[8]={0,1,1,1,0,-1,-1,-1};
    const float metric[8]={1,1.41421356,1,1.41421356,1,1.41421356,1,1.41421356};
    // Hydraulic erosion: apply distributed rainfall, route water/sediment
    // downhill in topological height order, dissolve bedrock where transport
    // capacity exceeds sediment, deposit excess where flow slows. Equal cell
    // area means the sediment variable can be expressed as equivalent metres.
    for(int pass=0;pass<9;pass++){
        sort(order.begin(),order.end(),[&](int a,int b){return g.y[a]>g.y[b]||(g.y[a]==g.y[b]&&a<b);});
        fill(flow.begin(),flow.end(),1.f);fill(sed.begin(),sed.end(),0.f);fill(delta.begin(),delta.end(),0.f);
        double removed=0,placed=0,exported=0;
        for(int k:order){
            int i=k%w,j=k/w;
            float z=g.y[k];
            if(z<=0){exported+=sed[k];continue;}
            int nei[8],count=0;float wt[8],slope[8],total=0,meanSlope=0;
            for(int d=0;d<8;d++){
                int ii=i+dx[d],jj=j+dz[d];if(ii<0||ii>=w||jj<0||jj>=h)continue;
                int a=ii+jj*w;float s=(z-g.y[a])/(step*metric[d]);
                if(s<=.00003f)continue;
                nei[count]=a;slope[count]=s;wt[count]=s*s;total+=wt[count];meanSlope+=s*wt[count];count++;
            }
            float incoming=sed[k];
            if(count==0){
                float deposit=min(incoming,5.f*(step/16.f))*permit[k];delta[k]+=deposit;placed+=deposit;exported+=incoming-deposit;continue;
            }
            float grade=meanSlope/total;
            // The area exponent is sub-linear. Smooth flatter valley bottoms
            // retain alluvium instead of acquiring steep artificial canyons.
            float water=flow[k]*step*step/(16.f*16.f);
            float cap=2.7f*powf(max(1.f,water),.48f)*min(2.8f,grade)*sqrtf(max(.015f,grade));
            float erodibility=.60f+.40f*(1-smooth(1480,2200,z));
            float take=min(max(cap-incoming,0.f)*.24f,7.5f*(step/16.f))*permit[k]*erodibility;
            float give=min(max(incoming-cap,0.f)*.34f,6.f*(step/16.f))*permit[k];
            delta[k]+=give-take;removed+=take;placed+=give;
            float carry=max(0.f,incoming+take-give);
            for(int d=0;d<count;d++){int a=nei[d];float v=wt[d]/total;sed[a]+=carry*v;flow[a]+=flow[k]*v;}
        }
        #pragma omp parallel for
        for(int k=0;k<n;k++)g.y[k]+=delta[k];
        fprintf(stderr,"hydraulic %dm pass %d eroded %.0f deposited %.0f exported %.0f cell-metres\n",g.step,pass+1,removed,placed,exported);
    }
    // Thermal weathering/freeze-thaw: loosen steep exposed slopes and move
    // debris downward until the local angle approaches a talus repose angle.
    // Gather using an explicit double-buffer so sediment is not erased.
    for(int pass=0;pass<8;pass++){
        fill(delta.begin(),delta.end(),0.f);
        for(int j=1;j<h-1;j++)for(int i=1;i<w-1;i++){
            int k=i+j*w;
            if(permit[k]<=0)continue;
            float talus=mix(.64f,.83f,smooth(400,1550,g.y[k]));
            for(int d=0;d<8;d++){
                int a=k+dx[d]+dz[d]*w;
                float excess=g.y[k]-g.y[a]-talus*metric[d]*step;
                if(excess<=0)continue;
                float move=min(1.9f*step/16.f,excess*.042f)*min(permit[k],permit[a]);
                delta[k]-=move;delta[a]+=move;
            }
        }
        #pragma omp parallel for
        for(int k=0;k<n;k++)g.y[k]+=delta[k];
    }
    // Aeolian erosion: an exposed crest loses fines to prevailing WSW wind;
    // a lee-side slope catches them. Transport is conservative between cells,
    // and is inhibited by wet lowland vegetation and protected watercourses.
    for(int pass=0;pass<5;pass++){
        fill(delta.begin(),delta.end(),0.f);
        for(int j=2;j<h-2;j++)for(int i=2;i<w-2;i++){
            int k=i+j*w,up=k-1+w,down=k+1-w,far=k+2-2*w;
            float z=g.y[k];
            float exposed=smooth(.01f,.38f,(z-g.y[up])/step)*smooth(.025f,.42f,(z-g.y[far])/step);
            float dry=.24f+.76f*smooth(1150,1920,z);
            float take=exposed*dry*.67f*step/16.f*min(permit[k],min(permit[down],permit[far]));
            delta[k]-=take;delta[down]+=take*.62f;delta[far]+=take*.38f;
        }
        #pragma omp parallel for
        for(int k=0;k<n;k++)g.y[k]+=delta[k];
    }
    // A light conservative low-pass on the delta, not the original height,
    // removes voxel-shaped channels while preserving the terrain's ridges.
    #pragma omp parallel for
    for(int k=0;k<n;k++)tmp[k]=g.y[k]-old[k];
    #pragma omp parallel for
    for(int j=0;j<h;j++)for(int i=0;i<w;i++){
        int k=i+j*w;const float neighbors=tmp[max(0,i-1)+j*w]+tmp[min(w-1,i+1)+j*w]+tmp[i+max(0,j-1)*w]+tmp[i+min(h-1,j+1)*w];
        g.y[k]=clamp(.76f*tmp[k]+.06f*neighbors,-105.f,82.f)*permit[k];
    }
    double totalAbs=0;float lo=0,hi=0;int changed=0;
    for(float d:g.y){totalAbs+=abs(d);lo=min(lo,d);hi=max(hi,d);changed+=abs(d)>=.0625f;}
    fprintf(stderr,"erosion grid %dm %dx%d changed %d mean abs %.3fm range %.2f/%.2fm\n",g.step,w,h,changed,totalAbs/n,lo,hi);
    return g;
}
HeightGrid nearErosion,farErosion;
string baselineFolder,bakeFolder;
float erosionAt(float x,float z){
    if(nearErosion.y.empty())return 0;
    float border=min(min(x,z),min(32768-x,16384-z));
    float w=smooth(0,640,border);
    if(w>=1)return nearErosion.sample(x,z);
    if(w<=0)return farErosion.sample(x,z);
    return mix(farErosion.sample(x,z),nearErosion.sample(x,z),w);
}
void prepareErosion(){
    auto world=readHeight(baselineFolder+"/world.bin",4096,2048,8,0,0);
    auto coast=readHeight(baselineFolder+"/coast.bin",2048,2048,3,23552,6144);
    auto horizon=readHeight(baselineFolder+"/horizon.bin",1280,1024,64,-24576,-24576);
    HeightGrid common{2048,1024,16,0,0,vector<float>(2048*1024)};
    #pragma omp parallel for
    for(int j=0;j<common.h;j++)for(int i=0;i<common.w;i++){
        float x=i*16,z=j*16,u=x-23552,v=z-6144;
        float edge=min(min(u,v),min(6141-u,6141-v));
        common.y[i+j*common.w]=mix(world.sample(x,z),coast.sample(x,z),sat(edge/96));
    }
    nearErosion=erode(std::move(common));
    farErosion=erode(std::move(horizon));
}
