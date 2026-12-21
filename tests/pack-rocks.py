import bpy,json
from mathutils.bvhtree import BVHTree
root='/tmp/geo/'
with open('dist/media/outcrops.bin','wb') as out:
 for model in ['boulder_01','rock_face_01','mountainside','coastal_cliff_04']:
  bpy.ops.wm.read_factory_settings(use_empty=True)
  m=json.load(open(root+model+'.gltf'))
  for key in ['materials','textures','images','samplers']:m.pop(key,None)
  m['meshes'][0]['primitives'][0].pop('material',None)
  json.dump(m,open(root+'model.gltf','w'))
  bpy.ops.import_scene.gltf(filepath=root+'model.gltf',merge_vertices=True)
  o=next(q for q in bpy.context.scene.objects if q.type=='MESH')
  bpy.context.view_layer.objects.active=o
  bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
  bpy.ops.object.mode_set(mode="EDIT")
  bpy.ops.mesh.select_all(action="SELECT")
  bpy.ops.mesh.remove_doubles(threshold=0.0001)
  bpy.ops.object.mode_set(mode="OBJECT")
  target=2900
  mod=o.modifiers.new('mobile','DECIMATE')
  mod.ratio=min(1,target/len(o.data.polygons))
  mod.use_collapse_triangulate=True
  bpy.ops.object.modifier_apply(modifier=mod.name)
  mesh=o.data
  lo=[min(v.co[k] for v in mesh.vertices) for k in range(3)]
  dims=[max(v.co[k] for v in mesh.vertices)-lo[k] for k in range(3)]
  coords=[]
  for vertex in mesh.vertices:
   x,y,z=[(vertex.co[k]-lo[k])/dims[k] for k in range(3)]
   a=min(1,8*min(x,y,1-x,1-y))
   coords.append((x-.5,z*a-.32,.5-y))
  tris=[list(face.vertices) for face in mesh.polygons]
  tree=BVHTree.FromPolygons(coords,tris,all_triangles=True)
  top=bytearray(4096)
  for j in range(64):
   for i in range(64):
    hit=tree.ray_cast((i/63-.5,2,j/63-.5),(0,-1,0))[0]
    if hit:top[i+j*64]=max(0,min(255,round(hit.y*375)))
  out.write(top)
