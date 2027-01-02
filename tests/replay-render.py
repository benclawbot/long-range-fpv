"""Run a trace_stage.cjs stream through a native EGL GLES3 pbuffer. CPU/Mesa suffices.
This is the actual stage/cockpit draw stream, not Chrome/device/FPS validation.
Usage: python tools/replay_stage.py /tmp/trace-prefix [normal|mask|external-test]
"""
import os,sys,json,mmap,ctypes as C,ctypes.util
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
prefix=sys.argv[1];mode=sys.argv[2] if len(sys.argv)>2 else 'normal';active=False;timings=[]
trace=json.loads(Path(prefix+'.json').read_text());W,H=trace['width'],trace['height']
data=open(prefix+'.bin','rb');stream=mmap.mmap(data.fileno(),0,access=mmap.ACCESS_COPY)
os.environ.setdefault('EGL_PLATFORM','surfaceless');os.environ.setdefault('MESA_SHADER_CACHE_DISABLE','true')
egl=C.CDLL(ctypes.util.find_library('EGL'));gl=C.CDLL(ctypes.util.find_library('GLESv2'))
I=C.c_int;U=C.c_uint;P=C.c_void_p;B=C.c_ubyte;F=C.c_float;L=C.c_ssize_t;S=C.c_char_p;classes={'i':I,'u':U,'p':P,'b':B,'f':F,'l':L,'s':S}
def sig(lib,name,ret,types):
 fn=getattr(lib,name);fn.restype=ret;fn.argtypes=[classes[t] for t in types];return fn
def eg(n,r,args):return sig(egl,'egl'+n,r,args)
ints=lambda a:(I*len(a))(*a)
d=eg('GetPlatformDisplay',P,'upp')(0x31DD,None,None);assert d
assert eg('Initialize',I,'ppp')(d,None,None);assert eg('BindAPI',I,'u')(0x30a0)
cfg=P();ct=I()
assert eg('ChooseConfig',I,'pppip')(d,ints([0x3033,1,0x3040,64,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3025,24,0x3038]),C.byref(cfg),1,C.byref(ct)) and ct.value
surf=eg('CreatePbufferSurface',P,'ppp')(d,cfg,ints([0x3057,W,0x3056,H,0x3038]))
ctx=eg('CreateContext',P,'pppp')(d,cfg,None,ints([0x3098,3,0x3038]))
assert surf and ctx and eg('MakeCurrent',I,'pppp')(d,surf,surf,ctx)
def gf(name,args,ret=None):return sig(gl,'gl'+name,ret,args)
print('Native GLES:',gf('GetString','u',S)(0x1f01).decode(),gf('GetString','u',S)(0x1f02).decode(),flush=True)
desc={'TexStorage2D':'uiuii','TexStorage3D':'uiuiii','TexSubImage2D':'uiiiiiuup','InvalidateFramebuffer':'uip','UniformMatrix3fv':'iibp','DrawElementsInstanced':'uiupi','DrawBuffers':'ip','ReadBuffer':'u','BlendFunc':'uu','DepthMask':'b','DepthFunc':'u','ActiveTexture':'u','AttachShader':'uu','BindBuffer':'uu','BindFramebuffer':'uu','BindRenderbuffer':'uu','BindTexture':'uu','BindVertexArray':'u','BufferData':'ulpu','BufferSubData':'ullp','Clear':'u','ClearColor':'ffff','CompileShader':'u','DeleteShader':'u','Disable':'u','DrawArrays':'uii','DrawArraysInstanced':'uiii','DrawElements':'uiup','Enable':'u','EnableVertexAttribArray':'u','FramebufferRenderbuffer':'uuuu','FramebufferTexture2D':'uuuui','GenerateMipmap':'u','LinkProgram':'u','RenderbufferStorage':'uuii','RenderbufferStorageMultisample':'uiuii','BlitFramebuffer':'iiiiiiiiuu','Scissor':'iiii','TexImage2D':'uiiiiiuup','TexImage3D':'uiiiiiiuup','TexSubImage3D':'uiiiiiiuup','TexParameterf':'uuf','TexParameteri':'uui','Uniform1i':'ii','Uniform1f':'if','Uniform2f':'iff','Uniform3f':'ifff','Uniform3fv':'iip','Uniform4f':'iffff','Uniform4fv':'iip','UniformMatrix4fv':'iibp','UseProgram':'u','VertexAttribDivisor':'uu','VertexAttribPointer':'uiubip','Viewport':'iiii'}
fn={n.lower()[0]+n[1:]:gf(n,t) for n,t in desc.items()};gens={k:gf('Gen'+k+'s','ip') for k in ('Texture','Buffer','VertexArray','Renderbuffer','Framebuffer')}
shaderSource=gf('ShaderSource','uipp');getloc=gf('GetUniformLocation','us',I);geterr=gf('GetError','',U);read=gf('ReadPixels','iiiiuup')
binary=lambda d:P(C.addressof(C.c_char.from_buffer(stream,d['b'])))
handles={};locs={};txref={};fbref={};sizes={};formats={};texture=0;fbo=0;unit=0;links=0
def img_for(x):
 name=x['image']
 if name=='dash':
  im=Image.new('RGB',(384,192),(32,39,47));g=ImageDraw.Draw(im)
  if x.get('draws'):
   import re
   for op in x['draws']:
    if op['kind']=='rect':g.rectangle((op['x'],op['y'],op['x']+op['w']-1,op['y']+op['h']-1),fill=op['color'])
    else:
     size=int(re.search(r'(\d+)px',op['font']).group(1));font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',size);anchor={'left':'ls','right':'rs','center':'ms'}.get(op['align'],'ls');g.text((op['x'],op['y']),op['value'],font=font,anchor=anchor,fill=op['color'],stroke_width=round(op.get('width',0)/2),stroke_fill=op['color'])
  else:g.text((28,44),'1',fill=(190,205,213),font_size=112);g.text((190,18),'H2O  88',font_size=22,fill=(190,205,213));g.text((190,90),'OIL 103',font_size=22,fill=(190,205,213))
 else:im=Image.open(Path(trace['media'])/name)
 return np.ascontiguousarray(np.array(im.convert('RGBA')))
frames=[];env_key=[];current_program=0;sampler_locations={};used_samplers={};active_attachments={};feedback_checks=0
def registered_samplers(pr):
 n=I();gf('GetProgramiv','uup')(pr,0x8b86,C.byref(n))
 result={}
 for j in range(n.value):
  name=C.create_string_buffer(192);length=I();number=I();typ=U()
  gf('GetActiveUniform','uuipppp')(pr,j,192,C.byref(length),C.byref(number),C.byref(typ),name)
  if typ.value in (0x8B5E,0x8B60,0x8DC1,0x8B62):
   loc=getloc(pr,name.value);result[loc]=0
 return result
# Optional renderer timings: real completed GLES work in an isolated EGL
# pbuffer, with per-command Python dispatch/validation. Not handset/display FPS.
import time
finish=gf('Finish','');perf=[];perfLast=None
for step,cmd in enumerate(trace['commands']):
 name,*aa=cmd
 if name=='isContextLost':
  assert geterr()==0;continue  # WebGL context query; native EGL context is validated.

 if name=='qaFBStatus':
  # A forced JS fallback may report failure even though native hardware can
  # actually allocate. Every requested real complete target must link.
  status=gf('CheckFramebufferStatus','u',U)(0x8d40);assert status==0x8cd5,hex(status);continue
 if name=='qaHDR':
  candidates=[t for t,fmt in formats.items() if fmt==0x881a and t in fbref]
  if candidates:
   tex=candidates[-1];w,h=sizes[tex];px=np.empty((h,w,4),'f4');fn['bindFramebuffer'](0x8d40,fbref[tex]);read(0,0,w,h,0x1908,0x1406,px.ctypes.data);assert geterr()==0;assert np.all(np.isfinite(px));peak=px[:,:,:3].max(axis=2)
   value={'name':aa[0],'maxRadiance':float(peak.max()),'pixelsAbove1':int(np.sum(peak>1)),'pixels':w*h,'dimensions':[w,h],'p999':float(np.quantile(peak,.999))}
   Path(prefix+'-'+aa[0]+'-hdr.json').write_text(json.dumps(value));print('HDR',value,flush=True);fn['bindFramebuffer'](0x8d40,fbo)
  continue
 if name=='qaDamageWarm':
  finish();continue
 if name=='qaDamageStart':
  finish();perfLast=time.perf_counter();active=True;counts={"draws":0,"triangles":0,"uploaded":0,"uniforms":0};continue
 if name=='qaDamageEnd':
  finish();stamp=time.perf_counter();timings.append(dict(i=aa[0],impact=bool(aa[1]),trial=aa[2] if len(aa)>2 else 'single',block=aa[3] if len(aa)>3 else 0,ms=1000*(stamp-perfLast),**counts));active=False;continue
 if name=='qaDamageShot':
  finish();pixels=np.empty((H,W,4),'u1')
  fn['bindFramebuffer'](0x8d40,0);read(0,0,W,H,0x1908,0x1401,pixels.ctypes.data)
  Image.fromarray(pixels[::-1].copy()).save(prefix+'-'+str(aa[0])+'.png')
  fn['bindFramebuffer'](0x8d40,fbo);assert geterr()==0;continue
 if active:
  if name.startswith('draw'):
   counts['draws']+=1
   if name in ('drawElements','drawElementsInstanced'):n=aa[1]
   else:n=aa[2]
   counts['triangles']+=(n//3 if aa[0]==4 else max(0,n-2) if aa[0]==5 else 0)*(aa[-1] if 'Instanced' in name else 1)
  if name.startswith('uniform'):counts['uniforms']+=1
  if name=='bufferSubData':counts['uploaded']+=aa[2]['n']
  if name=='bufferData':counts['uploaded']+=aa[1] if isinstance(aa[1],int) else aa[1]['n']
 if name in ('qaPerfStart','qaPerfEnd'):
  finish();stamp=time.perf_counter()
  if name=='qaPerfEnd':perf.append(1000*(stamp-perfLast))
  perfLast=stamp
  continue
 if name=='qaLakeFrame':
  d,label=aa;pixels=np.empty((H,W,4),'u1');fn['bindFramebuffer'](0x8d40,0);read(0,0,W,H,0x1908,0x1401,pixels.ctypes.data);Image.fromarray(pixels[::-1].copy()).save(f'{prefix}-{label}.png');fn['bindFramebuffer'](0x8d40,fbo);assert geterr()==0;continue
 if name=='qaStageFrame':
  d,label=aa;canvasTex=txref[13];w,h=(W,H) if formats.get(canvasTex)==0x881a else sizes[canvasTex];pixels=np.empty((h,w,4),'u1')
  # The HDR game has already presented a tone-mapped default framebuffer.
  # Read that output, not the unexposed half-float render target.
  fn['bindFramebuffer'](0x8d40,0 if formats.get(canvasTex)==0x881a else fbref[canvasTex]);read(0,0,w,h,0x1908,0x1401,pixels.ctypes.data)
  Image.fromarray(pixels[::-1].copy()).convert('RGB').save(f'{prefix}-{d:04d}-{label}.jpg',quality=89)
  fn['bindFramebuffer'](0x8d40,fbo);assert geterr()==0
  continue
 if name=='qaFrame':
  idx,label,samplers=aa;canvasTex=txref[13];w,h=(W,H) if formats.get(canvasTex)==0x881a else sizes[canvasTex];pixels=np.empty((h,w,4),'u1')
  fn['bindFramebuffer'](0x8d40,0 if formats.get(canvasTex)==0x881a else fbref[canvasTex]);read(0,0,w,h,0x1908,0x1401,pixels.ctypes.data)
  # Parked chase camera is constant in body space throughout this fixture.
  # Include entire projected helmet and a small windshield/road reference area.
  frames.append(pixels[::-1, :int(.65*w), :3].copy())
  # A capture's checksum cannot change while serving as a completed display source.
  for key in ('curr','prev'):
   slot=samplers.get(key,12);tex=txref[slot];w,h=sizes[tex];pixels=np.empty((h,w,4),'u1')
   linear=formats.get(tex)==0x881a
   if linear:pixels=np.empty((h,w,4),'f4')
   fn['bindFramebuffer'](0x8d40,fbref[tex]);read(0,0,w,h,0x1908,0x1406 if linear else 0x1401,pixels.ctypes.data)
   import zlib;env_key.append((idx,key,slot,zlib.crc32(pixels)))
  fn['bindFramebuffer'](0x8d40,fbo)
  assert geterr()==0
  continue
 def unwrap(x):
  if x is None:return 0
  if isinstance(x,dict) and 'i' in x:return handles[x['i']]
  if isinstance(x,dict) and 'loc' in x:
   key=(x['loc'],x['s'])
   if key not in locs:locs[key]=getloc(handles[key[0]],key[1].encode())
   return locs[key]
  return x
 a=[unwrap(x) for x in aa]
 if name in ('deleteBuffer','deleteVertexArray'):
  # Moving across world tiles retires the original renderer's VAO/VBO
  # resources. Replay the genuine native call, not a skipped/mock deletion.
  resource=U(a[0]);fn_name='DeleteBuffers' if name=='deleteBuffer' else 'DeleteVertexArrays'
  gf(fn_name,'ip')(1,C.byref(resource));assert geterr()==0;continue
 if name.startswith('create'):
  kind=name[6:];idx=a.pop(0)
  if kind=='Shader':h=gf('CreateShader','u',U)(a[0])
  elif kind=='Program':h=gf('CreateProgram','',U)()
  else:q=U();gens[kind](1,C.byref(q));h=q.value
  handles[idx]=h;continue
 if name=='shaderSource':
  shader,text=a
  if 'float enamelSeed' in text and 'out vec4 pixel' in text:
   if mode=='mask':
    text=text.replace('pixel=vec4(c,1.);','pixel=(groupID==2 && tag==3)?vec4(1.,0.,1.,1.):vec4(c,1.);')
   if mode=='external-test':
    needle='textureLod(probe,location,level).rgb';assert needle in text;text=text.replace(needle,'vec3(.98,.02,.85)')
  content=S(text.encode());shaderSource(shader,1,C.byref(content),None);continue
 if name in ('compileShader','linkProgram'):
  ret=fn[name](*a);typ='Shader' if name=='compileShader' else 'Program';key=0x8b81 if typ=='Shader' else 0x8b82
  ok=I();gf('Get'+typ+'iv','uup')(a[0],key,C.byref(ok))
  if not ok.value:
   msg=C.create_string_buffer(4096);gf('Get'+typ+'InfoLog','uipp')(a[0],4096,None,msg);raise RuntimeError((name,msg.value))
  if typ=='Program':
   links+=1;used_samplers[a[0]]=registered_samplers(a[0])
  continue
 if name=='useProgram':current_program=a[0]
 if name=='uniform1i' and a[0] in used_samplers.get(current_program,{}):used_samplers[current_program][a[0]]=a[1]
 # drawBuffers configures outputs. Only primitive draws sample textures.
 if name in ('drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced') and fbo and current_program:
  sampler_units=set(used_samplers[current_program].values())
  readings={txref.get(i) for i in sampler_units}
  assert not (readings & active_attachments.get(fbo,set())),('framebuffer sampler feedback',step,name,fbo,sampler_units)
  feedback_checks+=1
 if name=='activeTexture':unit=a[0]-0x84c0
 if name=='bindTexture':texture=a[1];txref[unit]=texture
 if name=='bindFramebuffer' and a[0] in (0x8d40,0x8ca9):fbo=a[1]
 if name=='framebufferTexture2D':fbref[a[3]]=fbo;active_attachments.setdefault(fbo,set()).add(a[3])
 if name=='texImage2D':
  if len(a)==6:
   target,lev,internal,fmt,typ,x=a;img=img_for(x);a=[target,lev,internal,img.shape[1],img.shape[0],0,fmt,typ,img.ctypes.data]
  if isinstance(a[-1],dict):a[-1]=binary(a[-1])
  sizes[txref[unit]]=(a[3],a[4]);formats[txref[unit]]=a[2]
 if name in ('texImage3D','texSubImage3D','texSubImage2D') and isinstance(a[-1],dict):a[-1]=binary(a[-1])
 if name=='bufferData':
  target,value,usage=a;a=[target,value['n'],binary(value),usage] if isinstance(value,dict) else [target,value,None,usage]
 if name=='bufferSubData':
  target,pos,value=a;a=[target,pos,value['n'],binary(value)]
 if name=='drawBuffers':v=np.asarray(a[0],'<u4');a=[len(v),v.ctypes.data]
 if name=='invalidateFramebuffer':v=np.asarray(a[1],'<u4');a=[a[0],len(v),v.ctypes.data]
 if name in ('uniformMatrix4fv','uniformMatrix3fv'):v=np.asarray(a[2],'<f4');a=[a[0],1,a[1],v.ctypes.data]
 if name in ('uniform4fv','uniform3fv'):v=np.asarray(a[1],'<f4');a=[a[0],len(v)//(4 if name=='uniform4fv' else 3),v.ctypes.data]
 fn[name](*a)
 er=geterr()
 if er:raise AssertionError(('native GL error',hex(er),step,name,aa[:2]))

print("linked",links,"programs;",step+1,"actual GLES commands without GL errors",flush=True)
if timings: Path(prefix+"-timing.json").write_text(json.dumps(timings,indent=2))
