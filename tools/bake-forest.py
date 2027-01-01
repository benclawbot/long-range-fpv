#!/usr/bin/env python3
"""Offline, deterministic vegetation from the existing landscape's height and colour.
Reuse original Rally World MIT procedural geometry and CC0 photographs; no new external downloads.
Usage: python tools/bake-forest.py ../rally-audit
"""
from pathlib import Path
from PIL import Image
import numpy as np, scipy.ndimage as ndi, gzip, json, re, hashlib, struct, sys, zlib, subprocess
root=Path(__file__).resolve().parents[1];m=root/'dist/media';rr=Path(sys.argv[1]).resolve();r=rr/'dist';source=(r/'rally.js').read_text();meta=json.loads(re.search(r'const PROC_META=(\{.*?\});',source).group(1))
a=np.frombuffer(gzip.decompress((r/'assets/ph-mesh-v110-7d78b01792fdfa5c.raw.gz').read_bytes()),dtype='<i2').reshape(-1,12)/np.array(meta['scale']);
models=[];blocks=[];offset=0
for name in ['norway-spruce','scots-pine','mountain-pine']:
 q=next(x for x in meta['models'] if x['id']==name);h=q['lods']['near']['bounds'][1][2];row={'id':name,'height':h,'lods':{}}
 for lod in ['near','medium']:
  l=q['lods'][lod];v=a[l['first']:l['first']+l['count']].copy();v[:,:3]=v[:,[0,2,1]]/h;v[:,3:6]=v[:,[3,5,4]];v[:,[2,5]]*=-1 # right handed Y-up
  # Pack 12 float attributes: position, normal, source UV, source albedo modifier and original tag.
  v=np.asarray(v,dtype='<f4');blocks.append(v);row['lods'][lod]={'first':offset,'count':len(v)};offset+=len(v)
 models.append(row)
raw=np.concatenate(blocks).tobytes();(m/'forest-mesh.dat').write_bytes(zlib.compress(raw,8));(m/'forest-atlas.webp').write_bytes((r/'assets'/meta['atlas']).read_bytes());
# Two source conifer views from the authored exact atlas. Distant trees are
# only a few pixels wide, so use the original views, not synthetic blobs.
far=Image.open(r/'assets/ph-forest-warm-ferns-v110-bc87c65931a9554a.webp').convert('RGBA');fw,fh=far.size;cards=Image.new('RGBA',(1024,512));
# Atlas source cell 0,2 for spruce and pine; mountain pine uses the spruce
# card only when distant, and always has actual mountain-pine 3D geometry nearby.
for j,idx in enumerate([0,2,1,3]):
 im=far.crop((idx*240,0,(idx+1)*240,336)).transpose(Image.Transpose.FLIP_TOP_BOTTOM).resize((236,496),Image.Resampling.LANCZOS);cards.alpha_composite(im,(j*256+10,8))
cards.save(m/'forest-far.webp',quality=89,method=6)
# Bake one 32m ecology lattice. Existing actual colour + elevations; preserve
# the high alpine snowline and beaches and reject cliffs.
def height(name,w,h):
 b=np.frombuffer(zlib.decompress((m/(name+'.dat')).read_bytes()),np.uint8);return (b[:w*h].astype('u2')+256*b[w*h:].astype('u2')).cumsum(dtype='u8').astype('u2').reshape(h,w).astype('f4')/16-128
W,H=1024,512
wh=height('world',4096,2048);ch=height('coast',2048,2048);xx,zz=np.meshgrid(np.arange(W)*32+16,np.arange(H)*32+16);u=xx-23552;v=zz-6144;edge=np.minimum(np.minimum(u,v),np.minimum(6141-u,6141-v));b=np.clip(edge/96,0,1)
h=ndi.map_coordinates(wh,[zz/8,xx/8],order=1,mode='nearest');hc=ndi.map_coordinates(ch,[v/3,u/3],order=1,mode='nearest');h=h*(1-b)+hc*b
wc=np.asarray(Image.open(m/'worldColor.jpg').convert('RGB').resize((W,H),Image.Resampling.BILINEAR),dtype='f4')/255
cc=np.asarray(Image.open(m/'coastColor.jpg').convert('RGB'),dtype='f4')/255
c=np.stack([ndi.map_coordinates(cc[:,:,i],[v/3,u/3],order=1,mode='nearest') for i in range(3)],axis=2);color=wc*(1-b[:,:,None])+c*b[:,:,None]
zgrad,xgrad=np.gradient(h,32);grade=np.hypot(zgrad,xgrad)
def smooth(a,b,x):
 t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
rng=np.random.default_rng(5102027)
patch=ndi.zoom(rng.random((32,64)),16,order=3)[:H,:W];clump=ndi.zoom(rng.random((128,256)),4,order=1)[:H,:W]
green=smooth(.037,.135,color[:,:,1]-color[:,:,2]);slope=1-smooth(.37,.75,grade);alt=smooth(30,105,h)*(1-smooth(1120,1480,h));
density=np.clip(green*slope*alt*smooth(.29,.70,patch)*(.60+.40*clump)*1.22,0,1)
for x,z in [(25146,11484),(25734,10515),(26794,9110),(27933,8340),(27952,7570)]:density*=smooth(45,110,np.hypot(xx-x,zz-z))
(m/'forest-density.bin').write_bytes(np.rint(density*255).astype('u1').tobytes())
# Sparse, deterministic jittered world cells; 16m grids in productive stands.
# 8-byte records: x,z half-metre coordinates, seed, and species, height in 1/8m.
step=16;gx,gz=np.meshgrid(np.arange(int(32768/step)),np.arange(int(16384/step)));rng=np.random.default_rng(4857027);x=(gx+.12+.76*rng.random(gx.shape))*step;z=(gz+.12+.76*rng.random(gz.shape))*step
prob=ndi.map_coordinates(density,[z/32-.5,x/32-.5],order=1,mode='nearest');sel=rng.random(prob.shape)<prob
x=np.rint(x[sel]*2).astype('u2');z=np.rint(z[sel]*2).astype('u2');altitude=ndi.map_coordinates(h,[z/64-.5,x/64-.5],order=1,mode='nearest');seed=rng.integers(0,65536,len(x),dtype='u2');f=rng.random(len(x));species=np.where(altitude>1060,2,np.where(f<.63,0,1)).astype('u1');size=np.where(species==2,2.3+3.3*rng.random(len(x)),7+8*rng.random(len(x)))*(1-.20*smooth(800,1200,altitude));size=np.where(altitude<140,size*.78,size);size=np.rint(np.clip(size*8,8,255)).astype('u1');
rec=np.zeros(len(x),dtype=[('x','<u2'),('z','<u2'),('seed','<u2'),('species','u1'),('size','u1')]);rec['x']=x;rec['z']=z;rec['seed']=seed;rec['species']=species;rec['size']=size;order=np.argsort((z.astype('u4')//512)*128+x.astype('u4')//512);rec=rec[order];(m/'forest-points.dat').write_bytes(zlib.compress(rec.tobytes(),8))
info={'models':models,'vertices':offset,'trees':len(rec),'rects':meta['rects'],'geometrySHA256':hashlib.sha256(raw).hexdigest(),'source':{'repo':'benclawbot/rally-world','commit':'2486da5276fd587a633ddc0d7be4c1f689fe4565','geometry':'MIT ProcThreeTree','texture':'Poly Haven CC0 1.0'}};(m/'forest-meta.json').write_text(json.dumps(info,separators=(',',':'))+'\n');print('trees',len(rec),'source vertices',offset,'density mean',density.mean())
# Near terrain scans: retain genuine scanned frequency at 1024px, not an
# upscaled original FPV 512px map. Three layers fit the integrated-GPU budget.
for name,file in [('near-rock','rock_ground_02-ground-2k.jpg'),('near-moss','mossy_rock-ground-2k.jpg'),('near-snow','snow_03-ground-2k.jpg')]:
 im=Image.open(r/'assets/full-v119'/file).convert('RGB').resize((1024,1024),Image.Resampling.LANCZOS);im.save(m/(name+'.webp'),quality=94,method=6)

# Upgrade to the final packed ecology/3D hierarchy and source-derived cards.
subprocess.run([sys.executable,str(root/'tools/bake-forest-ecology.py'),'--source-atlas='+str(r/'assets'/meta['atlas'])],check=True)
