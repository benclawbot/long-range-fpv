# Compile the game programs in a surfaceless EGL ES3 context on Linux.
from ctypes import *
import os,json,subprocess
os.environ["EGL_PLATFORM"]="surfaceless"
e=CDLL("libEGL.so.1")
g=CDLL("libGLESv2.so.2")
for fn in ['eglGetDisplay','eglCreateContext','eglCreatePbufferSurface']:getattr(e,fn).restype=c_void_p
d=c_void_p(e.eglGetDisplay(0))
assert e.eglInitialize(d,None,None)
def ints(*x):return (c_int * len(x))(*x)
config=c_void_p()
assert e.eglChooseConfig(d,ints(0x3033,1,0x3040,0x40,0x3025,24,0x3038),byref(config),1,byref(c_int()))
ctx=c_void_p(e.eglCreateContext(d,config,None,ints(0x3098,3,0x3038)))
surf=c_void_p(e.eglCreatePbufferSurface(d,config,ints(0x3057,32,0x3056,32,0x3038)))
assert e.eglMakeCurrent(d,surf,surf,ctx)
src=json.loads(subprocess.check_output(['node','--input-type=module','-e','import * as s from "./dist/shaders.js";console.log(JSON.stringify(s))']))
for key in ['land','sea','post','sky','scatter','shadow','spray','falls','forest','forestShadow']:
 prog=g.glCreateProgram()
 for name,type in [(('screen' if key in ['post','sky'] else 'forest' if key=='forestShadow' else key)+'VS',35633),(('depth' if key.startswith('shadow') else key)+'FS',35632)]:
  shader=g.glCreateShader(type)
  code=c_char_p(src[name].encode());g.glShaderSource(shader,1,byref(code),None);g.glCompileShader(shader)
  ok=c_int()
  g.glGetShaderiv(shader,35713,byref(ok))
  log=create_string_buffer(4096)
  if not ok.value:
   g.glGetShaderInfoLog(shader,4096,None,log);raise Exception(name,log.value)
  g.glAttachShader(prog,shader)
 g.glLinkProgram(prog);g.glGetProgramiv(prog,35714,byref(ok))
 if not ok.value:
  g.glGetProgramInfoLog(prog,4096,None,log);raise Exception(key,log.value)
 print(key,'OK')
