#!/usr/bin/env python3
"""Rebuild the real sky texture from a CC0 Poly Haven unclipped HDRI.
Use the original float radiance to derive upper hemisphere and sky irradiance.
"""
import hashlib, pathlib, sys
import numpy as np
from PIL import Image

SOURCE_MD5='816340c969d2e60d659051d13ac3c4dc'

def read_hdr(path):
    with open(path,'rb') as f:
        assert f.readline().strip() == b'#?RADIANCE'
        line=f.readline()
        while line.strip(): line=f.readline()
        _,h,_,w=f.readline().split(); h,w=int(h),int(w)
        assert 8<=w<=32767
        im=np.empty((h,w,4),dtype=np.uint8)
        for y in range(h):
            hdr=f.read(4)
            if len(hdr)!=4 or hdr[:2]!=b'\x02\x02' or hdr[2]*256+hdr[3]!=w:
                raise ValueError('Not a supported modern RLE RGBE scanline')
            for c in range(4):
                x=0
                while x<w:
                    n=f.read(1)[0]
                    if n>128:
                        n-=128
                        im[y,x:x+n,c]=f.read(1)[0]
                    else:
                        im[y,x:x+n,c]=np.frombuffer(f.read(n),np.uint8)
                    x+=n
                assert x==w
        return np.ldexp(im[:,:,:3].astype(np.float32), im[:,:,3:4].astype(np.int32)-136)*np.where(im[:,:,3:4]>0,1.,0.).astype(np.float32)

def main():
    p=pathlib.Path(sys.argv[1])
    if hashlib.md5(p.read_bytes()).hexdigest()!=SOURCE_MD5:
        raise ValueError('HDRI source hash mismatch')
    hdr=read_hdr(p)
    h,w,_=hdr.shape; hdr=hdr[:h//2]
    luma=hdr @ np.array([.2126,.7152,.0722],dtype=np.float32)
    y,x=np.unravel_index(luma.argmax(),luma.shape)
    print('sun coordinate',x,y,'uv',(x+.5)/w,(y+.5)/(h/2),'elevation',90*(1-(y+.5)/(h/2)))
    print('radiance percentiles', np.percentile(luma,[0,1,10,25,50,75,90,95,99,99.9,99.99,100]))
    # Remove only the captured solar disk/halo. The renderer supplies a
    # separate sun and its own directional illumination at all times of day.
    elev=(1.-(np.arange(h//2)+.5)/(h/2))*np.pi/2
    lat0=elev[y]
    az=(np.arange(w)-x)*(2*np.pi/w)
    c=np.sin(elev)[:,None]*np.sin(lat0)+np.cos(elev)[:,None]*np.cos(lat0)*np.cos(az)[None,:]
    theta=np.arccos(np.clip(c,-1.,1.))*180/np.pi
    ring=(theta>=4.)&(theta<=8.)
    around=np.median(hdr[ring],axis=0)
    # A soft radial fill suppresses clipped highlights but retains adjacent cloud structure.
    blend=np.clip((theta-2.8)/4.2,0,1)
    blend=blend*blend*(3-2*blend)
    hdr=hdr*blend[:,:,None]+around[None,None,:]*(1-blend[:,:,None])
    luminance=hdr @ np.array([.2126,.7152,.0722],dtype=np.float32)
    weights=np.sin(elev)*np.cos(elev)
    irrad=(hdr*weights[:,None,None]).sum(axis=(0,1))/weights.sum()/w
    print('sky-only irradiance RGB',irrad,'relative to red',irrad/irrad[0])
    # Chroma-preserving filmic compression for a single 8-bit sky texture.
    # Exposure is calibrated on measured sky and cloud radiance, not a clipped
    # source JPEG; keep source-highlight detail even on ordinary WebGL2 RGBA8.
    scaled=2.4*hdr/(1.+2.4*luminance[:,:,None])
    scaled/=np.maximum(1.,scaled.max(axis=2))[:,:,None]
    display=np.sqrt(np.clip(scaled,0,1))
    img=Image.fromarray(np.round(display*255).astype(np.uint8),'RGB')
    out=pathlib.Path(sys.argv[2] if len(sys.argv)>2 else 'dist/media/sky.webp')
    img.resize((3072,768),Image.Resampling.LANCZOS).save(out,quality=93,method=6)
    print(out,'bytes',out.stat().st_size)
if __name__=='__main__': main()
