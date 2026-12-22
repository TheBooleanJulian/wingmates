"""Export game-ready models from art/plush.py: client/public/toys.glb and wood.jpg.

blender -b -P art/export.py

Each toy becomes up to three meshes, by how the game shades them:
  <toy>_fur   gets real-time fur, vertex colours
  <toy>_trim  felt and thread, vertex colours
  <toy>_bead  glossy eyes
The plane also has plane_prop, which spins. Its vertex colours are region codes, not colours
(red = main, green = deep, blue = cream), so the game can apply any seat colour or skin.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy
import plush

OUT = plush.ART.parent / 'client' / 'public'
FUR_TRIS = {'plane': 2400}


def flat_colour(o, rgba):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    a = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for d in a.data:
        d.color = rgba
    me.color_attributes.active_color = a


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = o.data.name = name
    return o


def triangles(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def decimate(o, target):
    now = triangles(o)
    if now > target:
        m = o.modifiers.new('d', 'DECIMATE')
        m.ratio = target / now
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='d')


def export_toy(part, name, region=None):
    groups = {'fur': [], 'trim': [], 'bead': [], 'prop': []}
    for o in list(part.col.objects):
        mat = o.data.materials[0].name
        furry = bool(o.particle_systems) if o.type == 'MESH' else False
        colour = tuple(o.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value)
        if o.type == 'CURVE':
            o.data.bevel_resolution = 1
            for s in o.data.splines:
                s.resolution_u = 4 if s.point_count_u > 4 else 2
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.convert(target='MESH')
            o = bpy.context.object
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        if region:
            flat_colour(o, region(mat))
        elif not furry:
            flat_colour(o, colour)
        ys = [(o.matrix_world @ v.co).y for v in o.data.vertices]
        key = 'fur' if furry else 'bead' if mat == 'bead' else 'trim'
        if region and key == 'trim' and (min(ys) + max(ys)) / 2 < -.49:
            key = 'prop'
        if key != 'fur':
            decimate(o, 500 if key in ('trim', 'prop') else 260)
        groups[key].append(o)
    done = []
    for key, objs in groups.items():
        if not objs:
            continue
        o = join(objs, f'{name}_{key}')
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if key == 'fur':
            decimate(o, FUR_TRIS.get(name, 7000))
        o.data.materials.clear()
        bpy.ops.object.shade_smooth()
        done.append(o)
        print(o.name, triangles(o), 'triangles', flush=True)
    return done


def bake_wood():
    """Straight-down render of the table's colour only."""
    plush.reset()
    sc = bpy.context.scene
    plush.table_and_board()
    mat = bpy.data.materials['wood']
    n, l = mat.node_tree.nodes, mat.node_tree.links
    em = n.new('ShaderNodeEmission')
    l.new(n['Principled BSDF'].inputs['Base Color'].links[0].from_socket, em.inputs['Color'])
    l.new(em.outputs['Emission'], n['Material Output'].inputs['Surface'])
    for o in sc.objects:
        o.hide_render = not (o.data.materials and o.data.materials[0].name == 'wood')
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    cam.data.type, cam.data.ortho_scale, cam.location = 'ORTHO', 56, (0, 0, 20)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 16
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x = sc.render.resolution_y = 2048
    sc.render.image_settings.file_format, sc.render.image_settings.quality = 'JPEG', 88
    sc.render.filepath = str(OUT / 'wood.jpg')
    bpy.ops.render.render(write_still=True)


plush.reset()
names = dict(zip(plush.SPECIES, ('char_a', 'char_b', 'char_c', 'char_d')))
objs = []
for kind, slot in names.items():
    objs += export_toy(plush.character(kind), slot)


def region(mat):
    if mat == 'felt_cream' or mat.startswith('pthread'):
        return (0, 0, 1, 1)
    return (0, 1, 0, 1) if mat.startswith('felt_deep') else (1, 0, 0, 1)


objs += export_toy(plush.plane(0), 'plane', region)
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT / 'toys.glb'), use_selection=True, export_yup=True, export_materials='NONE',
                          export_vertex_color='ACTIVE', export_animations=False)
bake_wood()
print('EXPORTED', flush=True)
