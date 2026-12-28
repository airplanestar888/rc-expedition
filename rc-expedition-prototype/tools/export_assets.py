
"""Export either source .blend in background mode. Source files are read only."""
import bmesh
import bpy
import hashlib
import json
import math
import sys
from pathlib import Path
from mathutils import Vector

mode, folder = sys.argv[sys.argv.index('--')+1:]
destination = Path(folder)
destination.mkdir(parents=True, exist_ok=True)
source = Path(bpy.data.filepath)
scene = bpy.context.scene
assert scene.unit_settings.system == 'METRIC' and scene.unit_settings.scale_length == 1
axis = lambda p: [p[0],p[2],-p[1]]
expected_hash = 'F88814D3081EEBDFF1C50A68E063FEB1BB3F82B5A60CB95C469FCD034F360028'

def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.hide_set(False)
        obj.select_set(True)

def export(name):
    status = bpy.ops.export_scene.gltf(
        filepath=str(destination/name), export_format='GLB', use_selection=True,
        export_meshopt_compression_enable=True, export_extras=True,
        export_animations=False, export_cameras=False, export_lights=False,
        export_texcoords=False, export_all_vertex_colors=False,
    )
    assert status == {'FINISHED'}

if mode=='vehicle':
    # These islands are the existing axle and damper assemblies in Crawler V01.
    assert hashlib.sha256(source.read_bytes()).hexdigest().upper() == expected_hash
    collection=scene.collection.children['RC Crawler']
    chassis=collection.objects['Chassis']
    original=chassis.data
    parents=list(range(len(original.vertices)))
    def find(x):
        while parents[x]!=x:
            x=parents[x]
        return x
    for edge in original.edges:
        a,b=(find(x) for x in edge.vertices)
        if a!=b:
            parents[b]=a
    by_root={}
    for vert in original.vertices:
        by_root.setdefault(find(vert.index),[]).append(vert.index)
    islands=list(by_root.values())
    assert len(islands)==195 and len(islands[94])==len(islands[182])==318

    def piece(ids, name):
        chosen={i for group in ids for i in islands[group]}
        bm=bmesh.new()
        bm.from_mesh(original)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in chosen], context='VERTS')
        data=bpy.data.meshes.new(name+' Geometry')
        for mat in original.materials:
            data.materials.append(mat)
        bm.to_mesh(data)
        bm.free()
        # Remove unused material slots without altering face assignment.
        live=sorted({f.material_index for f in data.polygons})
        for i in range(len(data.materials)-1,-1,-1):
            if i not in live:
                data.materials.pop(index=i)
        return data

    meta={'coordinateSystem':{'units':'meters','up':'+Y','forward':'+Z','left':'+X',
                              'wheelSpinAxis':'local X'},
          'wheelRadius':.05864,'wheels':{},'shocks':{},'axles':{}}
    all_used=set()
    for label,y,ids in [
        ('F',-.145,[*range(71,81),*range(83,89),95,96,100,*range(107,113),119,120,124,131,133,134]),
        ('R',.150,[*range(135,145),*range(147,153),159,160,164,*range(171,177),183,184,188])
    ]:
        name='Axle_'+label
        origin=Vector((0,y,.05865))
        data=piece(ids,name)
        for v in data.vertices:
            v.co-=origin
        obj=bpy.data.objects.new(name,data)
        collection.objects.link(obj)
        obj.parent=chassis
        obj.location=origin
        meta['axles'][label]=axis(origin)
        all_used.update(ids)

    for name,first,upper,lower in [
        ('FR',89,(-.049,-.171,.1105),(-.068,-.159,.0568)),
        ('FL',113,(.049,-.171,.1105),(.068,-.159,.0568)),
        ('RR',153,(-.045,.180,.1105),(-.061,.168,.0568)),
        ('RL',177,(.045,.180,.1105),(.061,.168,.0568))
    ]:
        bl_upper,bl_lower=Vector(upper),Vector(lower)
        neutral=(bl_lower-bl_upper).normalized()
        q=neutral.to_track_quat('Z','Y')
        ids=range(first,first+6)
        data=piece(ids,'Shock_'+name)
        for v in data.vertices:
            v.co=q.inverted()@(v.co-bl_upper)
        obj=bpy.data.objects.new('Shock_'+name,data)
        collection.objects.link(obj)
        obj.parent=chassis
        obj.location=bl_upper
        obj.rotation_mode='QUATERNION'
        obj.rotation_quaternion=q
        meta['shocks'][name]={'upper':axis(bl_upper),'lower':axis(bl_lower)}
        all_used.update(ids)
    chassis.data=piece(set(range(len(islands)))-all_used,'Chassis')
    for name in ('FL','FR','RL','RR'):
        obj=collection.objects['Wheel_'+name]
        center=axis(obj.location)
        assert abs(abs(center[0])-.091)<.00001 and abs(center[1]-.05865)<.00001
        assert abs(center[2]-(.145 if name[0]=='F' else -.150))<.00001
        assert all(abs(v-1)<.00001 for v in obj.scale)
        meta['wheels'][name]=center
    total=0
    for obj in collection.objects:
        obj.data.calc_loop_triangles()
        total+=len(obj.data.loop_triangles)
    assert total==57054
    meta['sourceTriangles']=total
    select(collection.objects)
    export('rc-crawler-v01.glb')
    (destination/'vehicle.json').write_text(json.dumps(meta,indent=2),encoding='utf8')

elif mode=='terrain':
    included=['Terrain','Rock Obstacles','Roots and Fallen Wood','Water','Tree Trunk Proxies']
    objects=[obj for name in included for obj in scene.collection.children[name].objects]
    assert all(obj.type=='MESH' for obj in objects)
    assert 'Terrain_Gravel_Streambed' in {o.name for o in objects}
    source_vehicle=scene.objects['Chassis']
    forward=axis(source_vehicle.matrix_world.to_quaternion()@Vector((0,-1,0)))
    origin=axis(source_vehicle.matrix_world.translation)
    heading=math.atan2(forward[0],forward[2])
    water=scene.objects['Water_Stream_Surface']
    # Each exported x slice is shared by a cross section of the actual water mesh.
    slices={}
    for v in water.data.vertices:
        x,y,z=axis(water.matrix_world@v.co)
        slices.setdefault(round(x,6),[]).append((z,y))
    assert len(slices)==185
    stations=[]
    sorted_x=sorted(slices)
    for i,x in enumerate(sorted_x):
        if i%4 and i!=len(sorted_x)-1:
            continue
        cross=slices[x]
        stations.append([x,min(p[0] for p in cross),max(p[0] for p in cross),
                         sum(p[1] for p in cross)/len(cross)])
    meta={
        'defaultSpawn':{'x':origin[0],'z':origin[2],'yaw':heading},
        'bounds':{'minX':-6.15,'maxX':6.20,'minZ':-7.09,'maxZ':5.43},
        'waterStations':stations,
        'solidNames':sorted(o.name for o in objects if o.get('Collision')),
    }
    select(objects)
    export('rc-forest-terrain-v01.glb')
    (destination/'terrain.json').write_text(json.dumps(meta,separators=(',',':')),encoding='utf8')
elif mode=='track':
    # Forest Track V01: a point-to-point road with a bridge, mud and five gates.
    included=['Terrain','Obstacles','Course Markers','Forest Proxies','Collision Overlays']
    objects=[obj for name in included for obj in scene.collection.children[name].objects
             if obj.type in ('MESH','FONT') and obj.name!='Terrain_Cutaway_Walls']
    # The road pieces are grids of 11 columns. Column 5 is the centre of the road.
    line=[]
    def follow(name):
        obj=scene.objects[name]
        assert len(obj.data.vertices)%11==0
        for i in range(5,len(obj.data.vertices),11):
            p=axis(obj.matrix_world@obj.data.vertices[i].co)
            if not line or math.dist(p,line[-1])>.02:
                line.append(p)
    for name in ('Terrain_Trail_01','Terrain_Trail_02','Obstacle_Mud_Basin','Terrain_Trail_03'):
        follow(name)
    gates=[]
    for label,prefix in [('Start','Start'),*((str(i),f'CP{i:02}') for i in range(1,6)),('Finish','Finish')]:
        feet=[]
        for side in 'LR':
            foot=scene.objects[f'{prefix}_{side}_Foot']
            corners=[foot.matrix_world@Vector(c) for c in foot.bound_box]
            feet.append(axis(sum(corners,Vector())/8))
        gates.append({'name':label,'x':(feet[0][0]+feet[1][0])/2,'z':(feet[0][2]+feet[1][2])/2})
    bank=scene.objects['Terrain_Forest_Banks']
    corners=[axis(bank.matrix_world@v.co) for v in bank.data.vertices]
    solids=[]
    for obj in objects:
        if obj.name.startswith('Forest_Proxy_Rock_'):
            obj.name=obj.name.replace('Forest_Proxy_Rock_','Obstacle_Rock_')
            solids.append(obj.name)
        elif obj.get('Collision') or obj.name.startswith(('Forest_Proxy_','Bridge_Rail')):
            solids.append(obj.name)
    meta={
        'bounds':{'minX':min(p[0] for p in corners),'maxX':max(p[0] for p in corners),
                  'minZ':min(p[2] for p in corners),'maxZ':max(p[2] for p in corners)},
        'waterStations':[],'solidNames':sorted(solids),
        'centerline':[[round(v,4) for v in p] for p in line],'gates':gates,
    }
    select(objects)
    status=bpy.ops.export_scene.gltf(
        filepath=str(destination/'rc-forest-track-v01.glb'),export_format='GLB',use_selection=True,
        export_meshopt_compression_enable=True,export_apply=True,export_animations=False,
        export_cameras=False,export_lights=False,export_texcoords=False,export_all_vertex_colors=False)
    assert status=={'FINISHED'}
    (destination/'track.json').write_text(json.dumps(meta,separators=(',',':')),encoding='utf8')
else:
    raise ValueError(mode)

