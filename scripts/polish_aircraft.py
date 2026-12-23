"""在 Blender 后台运行：blender -b --python scripts/polish_aircraft.py。"""
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector


asset = Path(__file__).resolve().parents[1] / 'public/assets/modern_jet_fighter.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(asset))

# 贴近蒙皮的投影细线在远景发生深度闪烁；保留双尾翼标识，移除这些独立线片。
markings = bpy.data.objects.get('CF | Three Feathers')
if markings:
    mesh = bmesh.new()
    mesh.from_mesh(markings.data)
    seams = [face for face in mesh.faces
             if markings.data.materials[face.material_index].name in ('CF | anodised', 'CF | night blue')]
    bmesh.ops.delete(mesh, geom=seams, context='FACES')
    mesh.to_mesh(markings.data)
    mesh.free()

# 涂装依靠场景光照形成明暗，航行灯继续自发光。
finishes = {
    'CF | pearl ceramic': ((.64, .70, .73, 1), .32, .34),
    'CF | night blue': ((.023, .045, .062, 1), .38, .36),
    'CF | marigold': ((.78, .44, .12, 1), .44, .32),
    'CF | anodised': ((.16, .19, .22, 1), .78, .30),
    'CF | indigo glass': ((.012, .037, .056, 1), .74, .095),
}
for name, (color, metallic, roughness) in finishes.items():
    material = bpy.data.materials.get(name)
    if material is None:
        continue
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Emission Strength'].default_value = 0
    material.diffuse_color = color

# 大面积珍珠灰蒙皮只在翼尖和垂尾保留金色识别带，减少相邻碎色块对轮廓的干扰。
pearl = bpy.data.materials['CF | pearl ceramic']
navy = bpy.data.materials['CF | night blue']
gold = bpy.data.materials['CF | marigold']


def finish_bands(obj, axis, cuts, colors):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    mesh.transform(obj.matrix_world)
    normal = Vector(axis)
    for cut in cuts:
        bmesh.ops.bisect_plane(mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces],
                              dist=.00003, plane_co=normal * cut, plane_no=normal)
    obj.data.materials.clear()
    for material in (pearl, navy, gold):
        obj.data.materials.append(material)
    for face in mesh.faces:
        position = normal.dot(face.calc_center_median())
        face.material_index = colors[sum(position > cut for cut in cuts)]
    mesh.transform(obj.matrix_world.inverted())
    mesh.to_mesh(obj.data)
    mesh.free()


for obj in bpy.context.scene.objects:
    if obj.type != 'MESH':
        continue
    if obj.name.startswith(('Wing_', 'Aileron')):
        finish_bands(obj, (1, 0, 0), [-5.35, -5.10, 5.10, 5.35], [1, 2, 0, 2, 1])
    elif obj.name in ('Tail_H', 'Elevator'):
        finish_bands(obj, (1, 0, 0), [-3.10, -2.92, 2.92, 3.10], [1, 2, 0, 2, 1])
    elif obj.name in ('Tail_V', 'Rudder', 'Rudder_R'):
        finish_bands(obj, (0, 0, 1), [2.65, 2.79], [1, 2, 1])
    elif obj.name == 'Fuselage':
        finish_bands(obj, (0, 0, 1), [-.19, -.14], [1, 2, 0])
    elif obj.name.startswith(('Engine_', 'Strake')):
        finish_bands(obj, (0, 1, 0), [-6.2, -6.05], [1, 2, 0])

bpy.ops.export_scene.gltf(filepath=str(asset), export_format='GLB')
