#!/usr/bin/env python3
"""Validate packed elevation changes against the V11 original asset directory.
Usage: python tests/terrain-erosion.py /path/to/v11/dist/media
"""
import argparse, importlib.util, pathlib, numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('erosion',ROOT/'tools/bake-erosion.py'); mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('source',type=pathlib.Path);parser.add_argument('--candidate',type=pathlib.Path,default=ROOT/'dist/media');args=parser.parse_args()
fields={};changes={}
for k,(w,h) in mod.SPECS.items():
  original=mod.decode(args.source/(k+'.dat'),w,h)
  updated=mod.decode(args.candidate/(k+'.dat'),w,h)
  d=(updated.astype('f4')-original)/16
  assert np.max(np.abs(d[original<=(24+128)*16]))==0
  assert np.isfinite(d).all() and d.min()>=-105 and d.max()<=82
  assert np.count_nonzero(d>0)>10000 and np.count_nonzero(d<0)>10000
  fields[k]=original.astype('f4')/16-128; changes[k]=d

def sample(arr,x,z,step,ox=0,oz=0):
  u=np.clip((x-ox)/step,0,arr.shape[1]-1.00001);v=np.clip((z-oz)/step,0,arr.shape[0]-1.00001)
  i=u.astype(int); j=v.astype(int);a=u-i;b=v-j
  return (arr[j,i]*(1-a)+arr[j,i+1]*a)*(1-b)+(arr[j+1,i]*(1-a)+arr[j+1,i+1]*a)*b

def smooth(t):
  t=np.clip(t,0,1);return t*t*(3-2*t)

def blended(arrays,x,z):
  edge=np.minimum(np.minimum(x-23552,z-6144),np.minimum(29693-x,12285-z))
  w=np.clip(edge/96,0,1)
  outer=sample(arrays['world'],x,z,8)
  coast=sample(arrays['coast'],x,z,3,23552,6144)
  h=outer*(1-w)+coast*w
  far=smooth(np.maximum(np.maximum(-x,-z),np.maximum(x-32768,z-16384))/64)
  horizon=sample(arrays['horizon'],x,z,64,-24576,-24576)
  return h*(1-far)+horizon*far

# Preserve the original detailed surface exactly throughout a 56m launch circle.
launches=[(25146,11484),(25734,10515),(26794,9110),(27933,8340),(27952,7570)]
dx,dz=np.meshgrid(np.arange(-56,57,2),np.arange(-56,57,2));circ=dx*dx+dz*dz<=56*56;launch_count=0
for x,z in launches:
  d=blended(changes,x+dx[circ],z+dz[circ]);assert np.max(np.abs(d))<1e-6
  launch_count+=len(d)
# Preserve the waterfall lip, run, and adjacent 12m channel exactly (the
# protection radius has room for all native-grid bilinear filter taps).
falls=[(25336,10814,-.27,.96,132),(25534,9745,.25,.97,109),(26794,8860,0,1,51),(27763,7790,.3,.95,98)]
fall_count=0
for x,z,ux,uz,run in falls:
  along,across=np.meshgrid(np.arange(0,run+1,1),np.arange(-12,13,1))
  d=blended(changes,(x+ux*along-uz*across).ravel(),(z+uz*along+ux*across).ravel())
  assert np.max(np.abs(d))<1e-6
  fall_count+=len(d)
# Sampling delta agreement in the blend collar tests the common erosion field
# at the independently quantized 8m and 3m grids. Endpoints and seam
# derivatives should remain smooth, without a newly introduced height crack.
xx=[];zz=[]
for e in [0,3,48,93,96]:
  a=np.arange(0,6142,3)
  xx.extend([a+23552,a+23552,np.full_like(a,23552+e),np.full_like(a,29693-e)])
  zz.extend([np.full_like(a,6144+e),np.full_like(a,12285-e),a+6144,a+6144])
x=np.concatenate(xx);z=np.concatenate(zz)
a=sample(changes['world'],x,z,8);b=sample(changes['coast'],x,z,3,23552,6144)
err=np.abs(a-b);assert np.percentile(err,99)<2.5
print('Coast-world overlap:',len(err),'samples; p99 delta disagreement',round(float(np.percentile(err,99)),3),'m, max',round(float(err.max()),3),'m')
# Blended function has no discontinuity when crossing either grid's blend
# endpoints. Measure the actual height-delta jump 1cm to each side.
maxjump=0
for e in [0,96]:
  a=np.arange(0,6142,4)
  for x,z,u,v in [(a+23552,6144+e,0,1),(a+23552,12285-e,0,1),(23552+e,a+6144,1,0),(29693-e,a+6144,1,0)]:
    p=blended(changes,x-u*.01,z-v*.01);q=blended(changes,x+u*.01,z+v*.01);maxjump=max(maxjump,float(np.abs(p-q).max()))
assert maxjump<.20
# Ensure the native world/horizon transition remains continuous at the
# playable bounds, regardless of the coarse height resolution.
outerjump=0
for x,z,dx,dz in [(0,np.arange(1,16384,8),1,0),(32768,np.arange(1,16384,8),1,0),(np.arange(1,32768,8),0,0,1),(np.arange(1,32768,8),16384,0,1)]:
  for offset in [0,64]:
    x1=x+(offset if np.isscalar(x) and x>0 else -offset)*dx;z1=z+(offset if np.isscalar(z) and z>0 else -offset)*dz
    p=blended(changes,x1-dx*.01,z1-dz*.01);q=blended(changes,x1+dx*.01,z1+dz*.01);outerjump=max(outerjump,float(np.abs(p-q).max()))
assert outerjump<.20
print(launch_count,'launch guard and',fall_count,'waterfall corridor interpolated samples exactly unchanged')
print('Max new delta change across 2cm at coast/world seam',round(maxjump,4),'m; at world/horizon seam',round(outerjump,4),'m')
