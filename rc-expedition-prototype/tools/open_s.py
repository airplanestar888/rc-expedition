"""Build the Open S trail in Blender. Coordinates below are driving metres."""
import bpy, bmesh, json, random
from math import sin, cos, pi, hypot
from pathlib import Path
root = Path(__file__).resolve().parents[1]
assets = root / 'public/assets'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.image_settings.file_format = 'PNG'
bpy.context.preferences.filepaths.save_version = 0
rng = random.Random(315)
rand = rng.uniform
solid = []
def material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    return mat
earth = material('Woodland earth', (.33,.19,.09))

rock = material('Granite', (.19,.21,.22))
bark = material('Bark', (.15,.083,.04))
water = material('Water creek', (.035,.35,.49))
mud = material('Mud', (.105,.05,.02))
wood = material('Oak', (.44,.23,.094))
def point(x,z,h):
    return (4*x,-4*z,4*h)
def mesh(name,verts,faces,mat,collide=True):
    data=bpy.data.meshes.new(name+'_Geometry')
    data.from_pydata(verts,[],faces)
    data.materials.append(mat)
    obj=bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    if collide: solid.append(name)
    return obj
def ease(t):
    t=max(0,min(1,t))
    return t*t*(3-2*t)
ridge=json.loads((root/'src/ridge.json').read_text())
route=ridge['approach']+ridge['ford']+ridge['exit']
bridge=[ridge['approach'][-1]]+ridge['bridge']+[ridge['exit'][0]]
def stream(x):
    span=(1.68+.18*sin(1.8*x))*ease((x+.5)/1.65)*ease((11.65-x)/1.48)
    return (4.5-span+.1*sin(3*x),4.5+span+.16*sin(2*x),.30)
def height(x,z):
    y=.364+.012*sin(x*3)*cos(z*3)+.004*sin(x*8+z)*sin(z*8)
    # A rolling approach, a wooded divide, then a high shoulder above the creek.
    y+=.52*ease((5-abs(x-3))/4)*ease((-z-5.5)/2.4)
    y+=.77*ease((1.18-abs(z+6.91+.18*sin(x)))/1.1)*ease((7-abs(x))/2)
    y+=1.12*ease((4.4-abs(x+4.85))/3.65)*ease((z-2.5)/2.2)
    y+=.65*ease((2.8-abs(z-3.05))/2.5)*ease((-x-3)/3)
    y-=.04*ease((1.17-abs(x+3))/.4)*ease((1.15-abs(z-.2))/.4)
    if -.7<x<11.9:
        a,b,h=stream(x)
        edge=max(a-z,z-b,-.5-x,x-11.65)
        depth=.043+.105*ease((7.95-x)/1.9)
        y+=(h-depth-y)*ease((.49-edge)/.79)
        if abs(x-4)<1.35 and abs(z-4.5)<3.6:y+=(.364-y)*ease((1.35-abs(x-4))/.4)*ease((abs(z-4.5)-2.28)/.46)
    return y
def grid(name,x0,z0,n,m,step,fn,mat,wet=False):
    verts=[point(x0+i*step,z0+j*step,fn(x0+i*step,z0+j*step)) for j in range(m+1) for i in range(n+1)]
    faces=[]; soft=[]
    for j in range(m):
        for i in range(n):
            k=j*(n+1)+i
            x=x0+(i+.5)*step; z=z0+(j+.5)*step
            dest=soft if not wet and abs(x+3)<1.1 and abs(z-.2)<1.03+.055*sin(x*6) else faces
            dest.append((k,k+n+1,k+n+2,k+1))
    for group,label,paint in [(faces,name,mat),(soft,'Obstacle_Mud_Basin',mud)]:
        if not group: continue
        ids=sorted(set(v for f in group for v in f))
        index={v:i for i,v in enumerate(ids)}
        obj=mesh(label,[verts[i] for i in ids],[tuple(index[v] for v in f) for f in group],paint,not wet)
        for p in obj.data.polygons:p.use_smooth=True
grid('Terrain_S_Trail',-13,-11,312,264,1/12,height,earth)
grid('Water_Stream_Surface',-.5,2.375,195,68,1/16,lambda x,z:.30,water,True)
# Irregular granite clusters and low rounded stones share the contact mesh.
bm=bmesh.new()
bmesh.ops.create_icosphere(bm,subdivisions=2,radius=1)
bm.verts.index_update()
base=[tuple(v.co) for v in bm.verts]
tris=[tuple(v.index for v in f.verts) for f in bm.faces]
bm.free()
def stones(name,spec):
    verts=[];faces=[]
    for x,z,w,d,h,top in spec:
        off=len(verts)
        for i,j,k in base:
            r=rand(.85,1.12)
            verts.append(point(x+w*i*r,z-d*j*r,top-h+h*k*r))
        faces.extend(tuple(off+i for i in f) for f in tris)
    mesh(name,verts,faces,rock)
# Keep the original random sequence for the rock garden and trees.
for _ in range(130*(5+len(base))): rng.random()
gravel=[]
for i in range(156):
    x=rand(.45,2.9);z=rand(-10.02,-8.01);r=rand(.032,.12)
    gravel.append((x,z,r,r*.85,r*.65,height(x,z)+rand(.009,.032)))
stones('Obstacle_Rocky_Climbs_and_Slabs',gravel)
# Keep a clear view along the lane and across the fork.
samples=[]
for line in [route,bridge]:
    for (a,b),(c,d) in zip(line,line[1:]):
        samples.extend((a+(c-a)*j/24,b+(d-b)*j/24) for j in range(25))
trees=[]
for _ in range(1000):
    x=rand(-11.85,11.85);z=rand(-9.95,9.95)
    if -.6<x<11.7 and 1.25<z<7.5:continue
    if min(hypot(x-a,z-b) for a,b in samples)<1.55:continue
    if any(hypot(x-a,z-b)<1.75 for a,b in trees):continue
    trees.append((x,z))
    if len(trees)>=68:break
for i,(x,z) in enumerate(trees):
    rad=rand(.126,.245);v=[];f=[];lean=rand(-.17,.17)
    for j,(h,r) in enumerate([(-.09,1.5),(.24,1.08),(1,.93),(6,.72),(10,.43)]):
        for k in range(12):
            a=k*pi/6; w=r*rad*rand(.93,1.07)
            v.append(point(x+cos(a)*w+h*lean*.32,z-sin(a)*w,height(x,z)+h))
            if j:
                n=12*(j-1);l=(k+1)%12
                f.append((n+k,n+l,n+l+12,n+k+12))
    f.extend([tuple(reversed(range(12))),tuple(range(48,60))])
    mesh('Forest_Proxy_Trunk_%02d'%i,v,f,bark)
v=[];f=[]
def plank(x,z,y,w,d,h):
    off=len(v)
    for dy in [-h/2,h/2]:
        for a,b in [(-1,1),(1,1),(1,-1),(-1,-1)]:v.append(point(x+a*w/2,z+b*d/2,y+dy))
    for face in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        f.append(tuple(off+i for i in face))
# Red Ridge suspension bridge. Individual boards meet on a smooth grade.
def deck(z):
    return .364+.79*sin(pi*max(0,min(1,(z-1.6)/5.8)))**2
def graded(x,z,w,d,offset,h):
    start=len(v)
    plank(x,z,offset,w,d,h)
    for k in range(start,len(v)):
        a,b,c=v[k]
        v[k]=(a,b,c+4*deck(-b/4))
for i in range(58):
    z=1.65+i*.1
    graded(4,z,1.86,.098,-.038,.076)
    for x in [3.09,4.91]:graded(x,z,.062,.101,.062,.124)
# Keep a clean drive surface under eased plank edges.
collision_deck=mesh('Woodland_Footbridge',v,f,wood)
collision_deck.display_type='WIRE'
collision_deck.hide_render=True
boards=mesh('Ridge_Boards',v,f,wood,False)
def round_edges(obj,r):
    bevel=obj.modifiers.new('Rolled edges','BEVEL')
    bevel.width=r*4
    bevel.segments=3
    bevel.harden_normals=True
    obj.modifiers.new('Face normals','WEIGHTED_NORMAL')
round_edges(boards,.005)
v=[];f=[]
for z in [2.45,6.55]:
    for x in [3.02,4.98]:
        plank(x,z,1.49,.164,.21,2.94)
        plank(x,z,.42,.3,.4,.62)
        plank(x,z,2.72,.22,.26,.14)
    plank(4,z,2.59,2.14,.17,.19)
    plank(4,z,2.86,2.14,.17,.07)
round_edges(mesh('Ridge_Towers',v,f,material('Vermilion',(.51,.022,.007))),.012)
v=[];f=[]
for z in [2.45,6.55]:
    for x in [3.02,4.98]:
        plank(x,z,2.98,.23,.28,.066)
        plank(x,z,2.43,.173,.22,.07)
mesh('Ridge_Caps',v,f,material('Ochre',(.82,.41,.06)),False)
v=[];f=[]
from mathutils import Vector
def cable(x,z1,h1,z2,h2,r):
    off=len(v)
    tangent=Vector((0,-(z2-z1),h2-h1)).normalized()
    side=Vector((1,0,0));up=tangent.cross(side)
    for z,h in [(z1,h1),(z2,h2)]:
        for k in range(8):
            a=k*pi/4
            v.append(tuple(Vector(point(x,z,h))+4*r*(side*cos(a)+up*sin(a))))
    for k in range(8):
        l=(k+1)%8
        f.append((off+k,off+l,off+l+8,off+k+8))
def sag(z):return 1.78+1.12*((z-4.5)/2.05)**2
for x in [3.02,4.98]:
    cable(x,1.58,.36,2.45,2.9,.033)
    cable(x,6.55,2.9,7.42,.36,.033)
    for i in range(24):
        a=2.45+4.1*i/24;b=a+4.1/24
        cable(x,a,sag(a),b,sag(b),.033)
        if i and i%2==0:cable(x,a,deck(a),a,sag(a),.014)
        cable(x,a,deck(a)+.32,b,deck(b)+.32,.018)
mesh('Ridge_Cables',v,f,material('Iron',(.027,.022,.017)),False)
round_edges(bpy.data.objects['Ridge_Caps'],.005)
for face in bpy.data.objects['Ridge_Cables'].data.polygons:face.use_smooth=True
# Clamp plates, footings, tension bands, through-bolts and deck fasteners.
v=[];f=[]
def stud(x,z,y,r,length,horizontal=False):
    off=len(v)
    for d in [-length/2,length/2]:
        for k in range(8):
            a=k*pi/4
            v.append(point(x+r*cos(a),z+d,y+r*sin(a)) if horizontal else point(x+r*cos(a),z-r*sin(a),y+d))
    for k in range(8):
        l=(k+1)%8
        f.append((off+k,off+l,off+l+8,off+k+8))
    f.extend([tuple(range(off+7,off-1,-1)),tuple(range(off+8,off+16))])
for x in [3.02,4.98]:
    for z in [2.45,6.55]:
        for y in [.71,1.04,2.31,2.61]:
            plank(x,z,y,.197,.24,.126)
            for sign in [-1,1]:
                for dx in [-.055,.055]:
                    for dy in [-.031,.031]:
                        stud(x+dx,z+sign*.126,y+dy,.013,.02,True)
        for dx in [-.066,.066]:
            for dz in [-.106,.106]:plank(x+dx,z+dz,1.65,.021,.022,1.97)
    for z in [1.61,7.39]:
        plank(x,z,.42,.17,.19,.19)
    for i in range(58):
        z=1.65+i*.1
        bx=4+(x-4)*.806
        stud(bx,z,deck(z)+.001,.016,.005)
        stud(bx,z,deck(z)+.005,.009,.006)
    for i in range(12):
        z=1.75+i*.5
        graded(4+(x-4)*.928,z,.077,.036,.063,.135)
    for i in range(11):
        z=2.45+(i+1)*4.1/12
        stud(x,z,sag(z),.046,.097)
        stud(x,z,deck(z)+.12,.034,.16)
metal=mesh('Ridge_Fittings',v,f,material('Forged steel',(.09,.068,.046)),False)
round_edges(metal,.0018)
# Linked worn tires, laid flat. Ring profile includes two tread grooves
# and a rolled sidewall bead. One closed collision hull per stack.
rubber=material('Dusty rubber',(.033,.031,.027))
rubber.roughness=.93
rubber.use_nodes=True
bsdf=rubber.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value=(.011,.009,.007,1)
bsdf.inputs['Roughness'].default_value=.96
profile=[(.127,.015),(.14,.004),(.184,.002),(.209,.013),(.217,.029),
         (.217,.046),(.211,.048),(.211,.054),(.217,.056),(.217,.081),
         (.211,.083),(.211,.089),(.217,.091),(.217,.109),(.209,.124),
         (.191,.133),(.159,.136),(.154,.138),(.15,.136),(.134,.133),(.127,.124)]
v=[];f=[]
for j in range(32):
    for k,(r,h) in enumerate(profile):
        a=j*pi/16
        v.append(point(r*cos(a),-r*sin(a),h))
        b=j*len(profile);c=((j+1)%32)*len(profile);l=(k+1)%len(profile)
        f.append((b+k,c+k,c+l,b+l))
smooth_count=len(f)
for j in range(36):
    for side in [-1,1]:
        off=len(v)
        for r in [.215,.222]:
            for da,dh in [(-.065,-.019),(.065,-.019),(.065,.019),(-.065,.019)]:
                a=j*pi/18+da+side*dh*1.2
                v.append(point(r*cos(a),-r*sin(a),.069+.043*side+dh))
        for face in [(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
            f.append(tuple(off+i for i in face))
tire=mesh('Used_Tire_000',v,f,rubber,False)
for poly in tire.data.polygons:poly.use_smooth=poly.index<smooth_count
stacks=[(i*.45,z) for z in [-10.65,10.65] for i in range(-28,29)]
stacks+=[(x,i*.444) for x in [-12.6,12.6] for i in range(-23,24)]
v=[];f=[];count=0
for x,z in stacks:
    base_y=height(x,z)-.027
    layers=rng.choice([2,3,3])
    for layer in range(layers):
        obj=tire if not count else tire.copy()
        if count:scene.collection.objects.link(obj)
        obj.name='Used_Tire_%03d'%count
        obj.location=point(x+rand(-.01,.01),z+rand(-.01,.01),base_y+.136*layer)
        obj.rotation_euler.z=rand(0,pi)
        count+=1
    off=len(v)
    for h in [-.09,.136*layers]:
        for j in range(12):
            a=j*pi/6
            v.append(point(x+.221*cos(a),z-.221*sin(a),base_y+h))
    for j in range(12):
        k=(j+1)%12
        f.append((off+j,off+k,off+k+12,off+j+12))
    f.extend([tuple(range(off+11,off-1,-1)),tuple(range(off+12,off+24))])
hulls=mesh('Tire_Barrier_Collision',v,f,rubber)
hulls.display_type='WIRE'
hulls.hide_render=True
info=dict(bounds=dict(minX=-13,maxX=13,minZ=-11,maxZ=11),solidNames=solid,
          waterStations=[[x,*stream(x)] for x in [-.5+i*12.15/80 for i in range(81)]])
(assets/'open-s.json').write_text(json.dumps(info,indent=2))
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.overlay.show_overlays=False
        area.spaces.active.shading.color_type='MATERIAL'
        rv=area.spaces.active.region_3d
        rv.view_rotation=(1,0,0,0);rv.view_perspective='ORTHO';rv.view_distance=81
bpy.ops.export_scene.gltf(filepath=str(assets/'rc-open-s.glb'),export_format='GLB',export_yup=True)


hulls.hide_set(True)
collision_deck.hide_set(True)
# Editable planning overlay kept out of the exported gameplay geometry.
guides=bpy.data.collections.new('Route guides - viewport only')
scene.collection.children.link(guides)
guides.hide_render=True
lime=material('Route lime',(.44,.96,.05))
orange=material('Checkpoint', (1,.44,.015))
def guide(label,data,paint):
    ob=bpy.data.objects.new(label,data)
    guides.objects.link(ob)
    ob.data.materials.append(paint)
    return ob
line=bpy.data.curves.new('Driving line','CURVE')
line.dimensions='3D'
line.bevel_depth=.094
spline=line.splines.new('POLY')
for points in [route,bridge]:
    spline.points.add(len(points)-1)
    for pt,(x,z) in zip(spline.points,points):
        pt.co=(*point(x,z,1.93),1)
    if points is route:spline=line.splines.new('POLY')
guide('Red Ridge route',line,lime)
for label,x,z in [('START',-10,-9),('CP 1',9,-5.8),('CP 2',-10,-1),('CP 3',2,9.6),('FINISH',-10,9.7)]:
    data=bpy.data.curves.new(label,'FONT')
    data.body=label
    data.align_x='CENTER'
    data.size=1.24
    guide(label,data,orange if label.startswith('CP') else lime).location=point(x,z,1.65)
bpy.ops.wm.save_as_mainfile(filepath=str(root.parent/'RC-Open-S-Trail.blend'))
