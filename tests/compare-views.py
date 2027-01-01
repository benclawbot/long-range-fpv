#!/usr/bin/env python3
"""Assemble matched native game-render captures; never alter source pixels.
Usage: compare-views.py BASE_PREFIX CAND_PREFIX OUTPUT_DIR
"""
import json, sys, statistics
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np
before, after, dst = sys.argv[1:4]
dst=Path(dst);dst.mkdir(parents=True,exist_ok=True)
def trace(prefix):return json.loads(Path(prefix+'.json').read_text())
def timing(prefix):return json.loads(Path(prefix+'-timing.json').read_text())
def benchmark(frame, name):
    data=[d for d in frame if d['trial']==name]
    ms=[d['ms'] for d in data]
    return {'samples':len(ms),'median_ms':round(statistics.median(ms),2),
      'p95_ms':round(float(np.percentile(ms,95)),2),'median_draws':statistics.median(d['draws'] for d in data),
      'median_triangles':statistics.median(d['triangles'] for d in data)}
b,a=trace(before),trace(after);bt,at=timing(before),timing(after)
assert (b['width'],b['height'])==(a['width'],a['height'])
assert [v['name'] for v in b['stats']]==[v['name'] for v in a['stats']]
font='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
title=ImageFont.truetype(font,28);label=ImageFont.truetype(font,19)
results=[]
for v,w in zip(b['stats'],a['stats']):
    name=v['name'];assert np.max(np.abs(np.array(v['pos'])-np.array(w['pos'])))<1e-7, (name,v['pos'],w['pos'])
    x,y=[Image.open(f'{p}-{name}.png').convert('RGB') for p in (before,after)]
    assert x.size==y.size
    width,height=x.size
    plate=Image.new('RGB',(2*width+16,height+84),(19,25,31))
    d=ImageDraw.Draw(plate)
    d.text((20,8),name.replace('-',' ').title()+' | matched in-engine perspective',font=title,fill=(237,242,246))
    d.text((20,48),'BEFORE  /  LIVE V11',font=label,fill=(197,205,211))
    d.text((width+30,48),'AFTER  /  V12 CANDIDATE',font=label,fill=(143,234,199))
    plate.paste(x,(0,84));plate.paste(y,(width+16,84))
    plate.save(dst/f'{name}-before-after.jpg',quality=94,subsampling=0)
    mobile=Image.new('RGB',(width,2*height+112),(19,25,31));md=ImageDraw.Draw(mobile)
    md.text((18,8),name.replace('-',' ').title()+' | matched in-engine perspective',font=title,fill=(237,242,246))
    md.text((18,43),'BEFORE  /  LIVE V11',font=label,fill=(197,205,211))
    mobile.paste(x,(0,76));md.text((18,76+height+7),'AFTER  /  V12 CANDIDATE',font=label,fill=(143,234,199))
    mobile.paste(y,(0,height+112));mobile.save(dst/f'{name}-mobile.jpg',quality=94,subsampling=0)
    diff=np.abs(np.asarray(x,'f')-np.asarray(y,'f'))
    results.append({'name':name,'camera_position':v['pos'],'before':benchmark(bt,name),'after':benchmark(at,name),'mean_absolute_RGB_delta_0_255':round(float(diff.mean()),2),'changed_pixels_gt_10_percent':round(float((diff.max(axis=2)>10).mean()*100),2)})
report={'renderer':'Native OpenGL ES draw-stream replay, software Mesa llvmpipe; not a hardware FPS benchmark','resolution':[b['width'],b['height']],'scenes':results}
(dst/'benchmark.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
