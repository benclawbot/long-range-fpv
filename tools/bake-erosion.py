#!/usr/bin/env python3
"""Rebuild terrain using the original packed assets and offline erosion.

Usage: python tools/bake-erosion.py /path/to/v11/dist/media
Specify --destination to render into a separate output directory if desired.
Requires Python/NumPy/Pillow and g++ with OpenMP; no runtime dependencies.
"""
import argparse, json, os, pathlib, subprocess, tempfile, time, zlib
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
SPECS = {'world': (4096, 2048), 'coast': (2048, 2048), 'horizon': (1280, 1024)}

def decode(path, w, h):
    n = w * h
    b = np.frombuffer(zlib.decompress(path.read_bytes()), dtype=np.uint8)
    if len(b) != n * 2:
        raise ValueError(path)
    return np.cumsum(b[:n].astype(np.uint16) + 256 * b[n:].astype(np.uint16), dtype=np.uint16).astype('<u2').reshape((h, w))

def encode(arr):
    d = np.diff(arr.ravel(), prepend=np.uint16(0)).astype(np.uint16)
    return zlib.compress((d & 255).astype('u1').tobytes() + (d >> 8).astype('u1').tobytes(), level=7)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('source', type=pathlib.Path)
    ap.add_argument('--destination', type=pathlib.Path, default=ROOT/'dist/media')
    ap.add_argument('--threads', type=int, default=5)
    ns = ap.parse_args()
    ns.destination.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    stats = {}
    with tempfile.TemporaryDirectory(prefix='terrain-erosion-') as name:
        tmp = pathlib.Path(name)
        base, out = tmp/'base', tmp/'out'
        base.mkdir(); out.mkdir()
        for k, (w,h) in SPECS.items():
            decode(ns.source/(k+'.dat'),w,h).tofile(base/(k+'.bin'))
        subprocess.run(['g++','-O3','-fopenmp','-std=c++17',str(ROOT/'landscape.cpp'),'-o',str(tmp/'landscape')],check=True)
        subprocess.run([str(tmp/'landscape'),str(base),str(out)],env={**os.environ,'OMP_NUM_THREADS':str(ns.threads)},check=True)
        for k,(w,h) in SPECS.items():
            original=np.fromfile(base/(k+'.bin'),dtype='<u2').reshape((h,w))
            new=np.fromfile(out/(k+'.bin'),dtype='<u2').reshape((h,w))
            diff=(new.astype('f4')-original)/16
            sea=original <= (24+128)*16
            assert np.max(np.abs(diff[sea])) == 0, f'{k}: shoreline changed'
            stats[k]=dict(samples=int(diff.size),changed=int(np.count_nonzero(diff)),minMeters=float(diff.min()),maxMeters=float(diff.max()),meanAbsMeters=float(np.abs(diff).mean()),protectedShore=int(sea.sum()))
            (out/(k+'.dat')).write_bytes(encode(new))
            assert np.array_equal(new,decode(out/(k+'.dat'),w,h))
            for suffix in ('Color','Sky'):
                Image.frombytes('RGB',(w,h),(out/(k+suffix+'.rgb')).read_bytes()).save(out/(k+suffix+'.jpg'),quality=80 if suffix=='Sky' else 91, subsampling=2 if suffix=='Sky' else 0)
        Image.frombytes('RGB',SPECS['world'],(out/'world.rgb').read_bytes()).resize((1900,950),Image.Resampling.LANCZOS).save(out/'map.webp',quality=88,method=6)
        for file in out.iterdir():
            if file.suffix in ('.dat','.jpg','.webp'):
                # Preserve a valid old asset until the new complete file is ready.
                target=ns.destination/file.name
                stage=ns.destination/(file.name+'.new')
                stage.write_bytes(file.read_bytes()); stage.replace(target)
    stats['elapsedSeconds']=round(time.time()-t0,2)
    print(json.dumps(stats,indent=2));return stats

if __name__=='__main__':main()
