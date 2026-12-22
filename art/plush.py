"""Wingmates plush characters, planes and M1 stills, built entirely in code.

blender -b -P art/plush.py -- <shot|all> [--scale 0.5] [--samples 96]
Shots: lineup, choice, board35, board52, dolly
"""
import argparse, json, math, random, sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

ART = Path(__file__).resolve().parent
LAYOUT = json.loads((ART / 'layout.json').read_text())
C = bpy.context
D = bpy.data


def rgb(h):
    """sRGB hex -> linear RGBA."""
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c < .04045 else ((c + .055) / 1.055) ** 2.4 for c in v) + (1,)


def mix(a, b, t):
    t = max(0, min(1, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


# ---------- materials ----------
def material(name, colour, rough=.9, sheen=0, bump=0, bump_scale=60, coat=0, vcol=False):
    if name in D.materials:
        return D.materials[name]
    m = D.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = colour
    b.inputs['Roughness'].default_value = rough
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Sheen Roughness'].default_value = .45
    b.inputs['Coat Weight'].default_value = coat
    if vcol:
        a = n.new('ShaderNodeVertexColor')
        a.layer_name = 'Col'
        l.new(a.outputs['Color'], b.inputs['Base Color'])
    if bump:
        t = n.new('ShaderNodeTexNoise')
        t.inputs['Scale'].default_value = bump_scale
        t.inputs['Detail'].default_value = 8
        co = n.new('ShaderNodeTexCoord')
        l.new(co.outputs['Object'], t.inputs['Vector'])
        bp = n.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = .012
        l.new(t.outputs['Fac'], bp.inputs['Height'])
        l.new(bp.outputs['Normal'], b.inputs['Normal'])
    return m


def felt(name, h):
    return material('felt_' + name, rgb(h), .95, .5, .9, 45)


# ---------- geometry ----------
class Part:
    """Collects objects into one collection so a finished toy can be instanced."""

    def __init__(self, name):
        self.col = D.collections.new(name)
        C.scene.collection.children.link(self.col)

    def take(self, o, mat=None):
        for c in list(o.users_collection):
            c.objects.unlink(o)
        self.col.objects.link(o)
        if mat:
            o.data.materials.clear()
            o.data.materials.append(mat)
        return o


def ball(loc, r, rot=(0, 0, 0), seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=loc, rotation=rot)
    o = C.object
    o.scale = r if hasattr(r, '__len__') else (r, r, r)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.shade_smooth()
    return o


def fuse(parts, voxel=.014, smooth=12):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    C.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = C.object
    o.data.remesh_voxel_size = voxel
    bpy.ops.object.voxel_remesh()
    m = o.modifiers.new('s', 'SMOOTH')
    m.factor, m.iterations = .6, smooth
    bpy.ops.object.modifier_apply(modifier='s')
    bpy.ops.object.shade_smooth()
    return o


def paint(o, fn):
    a = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    cols = [fn(v.co) for v in o.data.vertices]
    for loop in o.data.loops:
        a.data[loop.index].color = cols[loop.vertex_index]
    o.data.color_attributes.active_color = a
    o.data.color_attributes.render_color_index = 0


def fur(o, length=.03, density=2600, seed=1):
    """Short dense pile, like minky plush."""
    area = sum(p.area for p in o.data.polygons)
    o.modifiers.new('fur', 'PARTICLE_SYSTEM')
    s = o.particle_systems[0].settings
    o.particle_systems[0].seed = seed
    s.type = 'HAIR'
    s.count = int(area * density)
    s.hair_length = length
    s.hair_step = 3
    s.render_step = s.display_step = 3
    s.use_advanced_hair = False  # advanced mode scales length by launch velocity
    s.child_type = 'INTERPOLATED'
    s.rendered_child_count = 45
    s.child_length = 1
    s.clump_factor = .1
    s.roughness_1 = .004
    s.roughness_endpoint = .008
    s.root_radius, s.tip_radius, s.radius_scale = .9, .35, .0022
    s.use_close_tip = False


def strand(points, r, mat, part, cyclic=False):
    cu = D.curves.new('thread', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = r, 4, True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    sp.use_endpoint_u, sp.use_cyclic_u, sp.order_u = True, cyclic, min(4, len(points))
    o = D.objects.new('thread', cu)
    part.col.objects.link(o)
    cu.materials.append(mat)
    return o


def stitches(path, part, mat, gap=.05, r=.0055, lift=0):
    """Running stitch along a polyline of points."""
    walk, acc = [path[0]], 0
    for a, b in zip(path, path[1:]):
        acc += (b - a).length
        if acc >= gap / 2:
            walk.append(b)
            acc = 0
    for a, b in zip(walk[::2], walk[1::2]):
        m = (a + b) / 2 + Vector((0, 0, lift))
        strand([a, m, b], r, mat, part)


def slab(outline, z, thick, part, mat, name='slab'):
    """A stuffed felt shape: rounded outline, soft bevelled edge."""
    cu = D.curves.new(name, 'CURVE')
    cu.dimensions, cu.fill_mode = '2D', 'BOTH'
    cu.extrude, cu.bevel_depth, cu.bevel_resolution = thick * .2, thick * .5, 5
    sp = cu.splines.new('NURBS')
    sp.points.add(len(outline) - 1)
    for p, q in zip(sp.points, outline):
        p.co = (q[0], q[1], 0, 1)
    sp.use_cyclic_u, sp.order_u, sp.resolution_u = True, 3, 12
    o = D.objects.new(name, cu)
    o.location.z = z
    cu.materials.append(mat)
    part.col.objects.link(o)
    return o


# ---------- characters ----------
SPECIES = ['duck', 'frog', 'bunny', 'axolotl']
FUR = {  # base, belly/face light, accent
    'duck': ('#f7d98c', '#fdf0cf', '#dd8437'),
    'frog': ('#a9cba0', '#f3f4e0', '#5f8f63'),
    'bunny': ('#bcc1e4', '#f3f2fa', '#e2a7b4'),
    'axolotl': ('#f3bfb7', '#fdeee8', '#cc5f63'),
}
INK = rgb('#2a1d18')


def character(kind, flying=False):
    """One plush, about 1 unit tall, facing -Y, standing (or lying, if flying) at the origin."""
    part = Part(f'{kind}_{"fly" if flying else "sit"}')
    base, light, accent = (rgb(h) for h in FUR[kind])
    bits = [ball((0, 0, .66), (.375, .325, .315)), ball((0, .01, .27), (.262, .232, .27)),
            ball((-.265, -.07, .335), (.115, .075, .075), (0, .55, .3)), ball((.265, -.07, .335), (.115, .075, .075), (0, -.55, -.3)),
            ball((-.13, -.16, .075), (.095, .125, .075)), ball((.13, -.16, .075), (.095, .125, .075))]
    if kind == 'duck':
        bits += [ball((0, .25, .24), (.07, .1, .06), (.6, 0, 0)), ball((0, -.02, .985), (.035, .05, .06), (.5, 0, 0)),
                 ball((.035, .0, .975), (.028, .04, .045), (.2, .7, 0))]
    if kind == 'frog':
        bits += [ball((-.2, -.09, .915), .125), ball((.2, -.09, .915), .125)]
    if kind == 'bunny':
        bits += [ball((0, .25, .2), .085),
                 ball((-.4, .0, .66), (.095, .075, .27), (0, .3, 0)), ball((.4, .0, .66), (.095, .075, .27), (0, -.3, 0)),
                 ball((-.27, .0, .9), (.13, .075, .085), (0, .6, 0)), ball((.27, .0, .9), (.13, .075, .085), (0, -.6, 0))]
    if kind == 'axolotl':
        bits += [ball((0, .28, .17), (.07, .2, .1), (.35, 0, 0))]
    body = part.take(fuse(bits), material('plush', (1, 1, 1, 1), .85, .6, vcol=True))
    body.name = f'{kind}_body'

    ex, ez = (.2, .925) if kind == 'frog' else (.155, .655)
    blush = rgb('#e88f86')

    def colour(p):
        col = base
        belly = 1 - math.hypot(p.x / .175, (p.z - .26) / .19)
        if p.y < -.05 and p.z < .5:
            col = mix(col, light, belly * 7)
        if kind == 'frog' and p.y < -.1:
            col = mix(col, light, (1 - math.hypot(p.x / .3, (p.z - .53) / .115)) * 7)
        if kind in ('bunny', 'axolotl') and p.y < -.2:
            col = mix(col, light, (1 - math.hypot(p.x / .125, (p.z - .57) / .085)) * 6)
        if kind == 'bunny' and abs(p.x) > .345 and p.y < -.03 and p.z < .8:
            col = mix(col, rgb('#f0ccd2'), (1 - math.hypot((abs(p.x) - .43) / .055, (p.z - .6) / .17)) * 5)
        if p.y < -.1:
            col = mix(col, blush, .75 * min(1, 2.2 * (1 - math.hypot((abs(p.x) - .25) / .075, (p.z - .565) / .05))))
        return col

    paint(body, colour)
    tree = BVHTree.FromObject(body, C.evaluated_depsgraph_get())
    fur(body, .026)

    def front(x, z, out=.02):
        """Point on the front surface at (x, z), raised above the pile."""
        hit, normal, *_ = tree.ray_cast(Vector((x, -2, z)), Vector((0, 1, 0)))
        return hit + normal * out

    thread = material('thread_dark', INK, .6)
    bead = material('bead', (.006, .005, .005, 1), .08, coat=1)
    for sx in (-1, 1):
        ball_o = part.take(ball(front(sx * ex, ez, .008), (.04, .03, .046)), bead)
        ball_o.name = 'eye'
    if kind == 'duck':
        orange = felt('beak', FUR['duck'][2])
        c = front(0, .585, 0)
        part.take(ball(c + Vector((0, -.045, .012)), (.105, .085, .032), (.12, 0, 0)), orange)
        part.take(ball(c + Vector((0, -.03, -.022)), (.08, .065, .024), (-.12, 0, 0)), orange)
    elif kind == 'frog':
        strand([front(x, .585 - .05 * math.cos(x * 7), .027) for x in [i * .02 for i in range(-8, 9)]], .0075, thread, part)
    else:
        if kind == 'bunny':
            part.take(ball(front(0, .607, .02), (.026, .018, .018)), felt('nose', '#c76f7f'))
        top = .592
        for sx in (-1, 1):  # the omega mouth: two little scoops
            strand([front(sx * (.032 - .032 * math.cos(t)), top - .034 * math.sin(t), .028)
                    for t in [i * math.pi / 8 for i in range(0, 8)]], .0075, thread, part)
    if kind == 'axolotl':
        gill = part.take(ball((0, 0, -5), .01), felt('gill', FUR['axolotl'][2]))
        D.objects.remove(gill)
        for sx in (-1, 1):
            for i, (z, tilt) in enumerate(((.83, .95), (.7, .35), (.57, -.25))):
                root = Vector((sx * (.3 + .035 * (i == 1)), .03, z))
                d = Vector((sx * math.cos(tilt), .12, math.sin(tilt)))
                g = fuse([ball(root + d * t, r) for t, r in ((0, .045), (.05, .052), (.1, .05), (.15, .043), (.195, .034))], .009, 6)
                part.take(g)
                paint(g, lambda p: mix(rgb(FUR['axolotl'][2]), (1, 1, 1, 1), .25))
                g.data.materials.append(D.materials['plush'])
                fur(g, .034, 2600, 3 + i)
    # Centre-back seam up the head: hand-sewn look from the game camera
    seam = []
    for i in range(0, 60):
        a = math.radians(80 + i * 1.6)
        o = Vector((0, 0, .66))
        d = Vector((0, -math.cos(a), math.sin(a)))
        hit, normal, *_ = tree.ray_cast(o + d * 2, -d)
        seam.append(hit + normal * .019)
    if kind != 'duck':
        stitches(seam, part, material('thread_' + kind, mix(base, INK, .45), .8), .06, .005)
    return part


def propeller_cap(part, seat, z=.95, y=0, tilt=0):
    s = LAYOUT['seats'][seat]
    main, cream = felt(f'main{seat}', s['main']), felt('cream', '#f3ead9')
    made = []
    dome = part.take(ball((0, y, z), (.2, .2, .12)), main)
    brim = part.take(ball((0, y - .12, z - .02), (.15, .15, .022)), cream)
    knob = part.take(ball((0, y, z + .13), .026), cream)
    made += [dome, brim, knob]
    for a in (0, math.pi):
        made.append(part.take(ball((.085 * math.cos(a + .5), y + .085 * math.sin(a + .5), z + .15), (.085, .032, .01), (.25, 0, a + .5)), cream))
    if tilt:
        for o in made:
            o.rotation_euler.x = tilt
    return made


# ---------- planes ----------
def plane(seat):
    """Felt plane facing -Y; the rider sits at SEAT_AT."""
    s = LAYOUT['seats'][seat]
    part = Part(f'plane{seat}')
    main, cream, deep = felt(f'main{seat}', s['main']), felt('cream', '#f3ead9'), felt(f'deep{seat}', s['deep'])
    thread = material(f'pthread{seat}', rgb('#fff6e4'), .8)
    hull = fuse([ball((0, -.2, .21), (.24, .3, .2)), ball((0, .15, .21), (.2, .42, .165)), ball((0, .48, .24), (.09, .2, .09))], .016, 14)
    cut = ball((0, .0, .42), (.2, .2, .16))
    b = hull.modifiers.new('cockpit', 'BOOLEAN')
    b.operation, b.object = 'DIFFERENCE', cut
    C.view_layer.objects.active = hull
    bpy.ops.object.modifier_apply(modifier='cockpit')
    D.objects.remove(cut)
    part.take(hull, main)
    paint(hull, lambda p: mix(rgb(s['main']), (1, 1, 1, 1), .1))  # fibres deepen the dye
    hull.data.materials[0] = D.materials['plush']
    fur(hull, .011, 2200, seat + 9)
    ring = [Vector((.185 * math.cos(t), .185 * math.sin(t), .345)) for t in [i * math.pi / 12 for i in range(24)]]
    strand(ring, .026, cream, part, True)
    wing = [(-.72, -.17), (-.72, .09), (-.3, .13), (.3, .13), (.72, .09), (.72, -.17), (.3, -.24), (-.3, -.24)]
    slab(wing, .17, .075, part, cream)
    edge = [Vector((x * .9, (y + .05) * .74 - .05, .222)) for x, y in wing]
    pts = []
    for a, b2 in zip(edge, edge[1:] + edge[:1]):
        pts += [a.lerp(b2, i / 14) for i in range(14)]
    stitches([p for p in pts if abs(p.x) > .25], part, material(f'dthread{seat}', rgb(s['main']), .8), .055, .006)
    for sx in (-1, 1):
        part.take(ball((sx * .5, -.035, .218), (.075, .075, .014)), main)
    tail = [(-.26, .5), (-.26, .62), (.26, .62), (.26, .5), (0, .42)]
    slab(tail, .27, .055, part, cream)
    fin = slab([(0, 0), (.0, .22), (.12, .26), (.22, .24), (.24, 0)], 0, .055, part, main)
    fin.rotation_euler = (math.pi / 2, 0, math.pi / 2)
    fin.location = (0, .4, .28)
    part.take(ball((0, -.5, .21), .055), cream)
    for a in (.5, .5 + math.pi):
        part.take(ball((.12 * math.cos(a), -.515, .21 + .12 * math.sin(a)), (.12, .014, .034), (0, -a, 0)), deep)
    return part


SEAT_AT = Vector((0, .02, .2))


def place(part, loc, rot=(0, 0, 0), scale=1):
    o = D.objects.new('i_' + part.col.name, None)
    o.instance_type, o.instance_collection = 'COLLECTION', part.col
    o.location, o.rotation_euler, o.scale = loc, rot, (scale,) * 3
    C.scene.collection.objects.link(o)
    return o


def rider(kinds, planes, seat, loc, heading, scale=.8, bank=0):
    """Option A: plush in a felt plane."""
    e = Euler((0, bank, heading))
    place(planes[seat], loc, e, scale)
    off = SEAT_AT.copy() * scale
    off.rotate(e)
    place(kinds[seat], Vector(loc) + off, e, scale * .72)


def flyer_kit(seat):
    """Option B: the plush is the plane - propeller cap plus felt wings on its back."""
    part = Part(f'wings{seat}')
    s = LAYOUT['seats'][seat]
    cream = felt('cream', '#f3ead9')
    w = slab([(-.62, -.1), (-.62, .1), (-.2, .13), (.2, .13), (.62, .1), (.62, -.1), (.2, -.14), (-.2, -.14)], 0, .06, part, cream)
    w.rotation_euler.x = math.pi / 2
    w.location = (0, .235, .36)
    part.take(ball((0, .25, .36), (.09, .05, .09)), felt(f'main{seat}', s['main']))
    propeller_cap(part, seat, z={1: .97}.get(seat, .955), y=.03)
    return part


def flyer(kinds, kits, seat, loc, heading, scale=.8, pitch=.95):
    e = Euler((pitch, 0, heading))
    for p in (kinds[seat], kits[seat]):
        place(p, loc, e, scale)


# ---------- set ----------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global C, D
    C, D = bpy.context, bpy.data


def hide_sources():
    for c in C.scene.collection.children:
        lc = C.view_layer.layer_collection.children.get(c.name)
        if lc:
            lc.exclude = True


def table_and_board():
    half = LAYOUT['half']
    bpy.ops.mesh.primitive_cube_add(size=2)
    b = C.object
    b.scale, b.location = (half, half, .13), (0, 0, -.13)
    bpy.ops.object.transform_apply(scale=True)
    bev = b.modifiers.new('b', 'BEVEL')
    bev.width, bev.segments = .05, 4
    m = material('board', (1, 1, 1, 1), .75, bump=.12, bump_scale=30)
    n, l = m.node_tree.nodes, m.node_tree.links
    t = n.new('ShaderNodeTexImage')
    t.image = D.images.load(str(ART / 'board.png'))
    co, mp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (.5 / half, .5 / half, 1)
    mp.inputs['Location'].default_value = (.5, .5, 0)
    l.new(co.outputs['Object'], mp.inputs['Vector'])
    l.new(mp.outputs['Vector'], t.inputs['Vector'])
    l.new(t.outputs['Color'], n['Principled BSDF'].inputs['Base Color'])
    b.data.materials.append(m)

    bpy.ops.mesh.primitive_plane_add(size=90, location=(13, 0, -.265))
    w = material('wood', rgb('#8a5a35'), .42, coat=.12)
    n, l = w.node_tree.nodes, w.node_tree.links
    co, mp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (.06, 1.1, 1)
    grain = n.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value, grain.inputs['Detail'].default_value = 3.2, 12
    grain.inputs['Distortion'].default_value = .6
    ramp = n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = .32, .72
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = rgb('#6d4327'), rgb('#b07c4e')
    brick = n.new('ShaderNodeTexBrick')
    brick.inputs['Color1'].default_value, brick.inputs['Color2'].default_value = (1, 1, 1, 1), (.8, .8, .8, 1)
    brick.inputs['Mortar'].default_value = (.25, .2, .16, 1)
    brick.inputs['Scale'].default_value, brick.inputs['Mortar Size'].default_value = 1, .012
    brick.inputs['Brick Width'].default_value, brick.inputs['Row Height'].default_value = 60, 3.6
    mul = n.new('ShaderNodeMix')
    mul.data_type, mul.blend_type = 'RGBA', 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1
    l.new(co.outputs['Object'], mp.inputs['Vector'])
    l.new(mp.outputs['Vector'], grain.inputs['Vector'])
    l.new(co.outputs['Object'], brick.inputs['Vector'])
    l.new(grain.outputs['Fac'], ramp.inputs['Fac'])
    l.new(ramp.outputs['Color'], mul.inputs[6])
    l.new(brick.outputs['Color'], mul.inputs[7])
    l.new(mul.outputs[2], n['Principled BSDF'].inputs['Base Color'])
    C.object.data.materials.append(w)


def die(loc, rot):
    bpy.ops.mesh.primitive_cube_add(size=.62, location=loc, rotation=rot)
    o = C.object
    b = o.modifiers.new('b', 'BEVEL')
    b.width, b.segments = .11, 6
    bpy.ops.object.shade_smooth()
    o.data.materials.append(material('die', rgb('#f7efe0'), .35, coat=.4))
    faces = {6: (0, 0, 1), 1: (0, 0, -1), 2: (0, -1, 0), 5: (0, 1, 0), 3: (1, 0, 0), 4: (-1, 0, 0)}
    spots = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, 1), (-1, 1), (1, -1)],
             5: [(-1, -1), (1, 1), (-1, 1), (1, -1), (0, 0)], 6: [(-1, i) for i in (-1, 0, 1)] + [(1, i) for i in (-1, 0, 1)]}
    pip = material('pip', rgb('#c9716c'), .4)
    for v, nrm in faces.items():
        nrm = Vector(nrm)
        q = nrm.to_track_quat('Z', 'Y')
        for x, y in spots[v]:
            p = ball((0, 0, 0), (.052, .052, .012), seg=20)
            p.data.materials.append(pip)
            p.parent = o
            p.rotation_mode = 'QUATERNION'
            p.location, p.rotation_quaternion = nrm * .306 + q @ Vector((x * .14, y * .14, 0)), q


def light(size=7, power=2400, at=(-10, 5, 10), fill=.5):
    a = D.lights.new('window', 'AREA')
    a.shape, a.size, a.size_y = 'RECTANGLE', size, size * .8
    a.energy, a.color = power, (1, .86, .7)
    o = D.objects.new('window', a)
    o.location = at
    o.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    C.scene.collection.objects.link(o)
    w = D.worlds.new('w')
    C.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.8, .87, 1, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = fill


def camera(target, dist, elev, azim=0, lens=50, fstop=4, focus=None):
    e, a = math.radians(elev), math.radians(azim)
    target = Vector(target)
    cam = D.cameras.new('cam')
    cam.lens = lens
    o = D.objects.new('cam', cam)
    o.location = target + dist * Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    o.rotation_euler = (target - o.location).to_track_quat('-Z', 'Y').to_euler()
    cam.dof.use_dof = True
    cam.dof.aperture_fstop = fstop
    cam.dof.focus_distance = (Vector(focus or target) - o.location).length
    C.scene.collection.objects.link(o)
    C.scene.camera = o


def heading(seat, step):
    """Yaw so a toy whose nose is -Y points along its route."""
    st = LAYOUT['seats'][seat]['steps']
    a, b = st[min(step, 55)], st[min(step, 55) + 1]
    return math.atan2(b['y'] - a['y'], b['x'] - a['x']) + math.pi / 2


def game_in_progress(kinds, planes, skip=()):
    """A mid-game position; -1 means parked in the hangar."""
    pos = {0: [-1, 9, 27, 53], 1: [-1, -1, 21, 4], 2: [-1, 33, 0, 12], 3: [-1, -1, 41, 8]}
    for seat, steps in pos.items():
        s = LAYOUT['seats'][seat]
        for i, step in enumerate(steps):
            if (seat, step) in skip:
                continue
            p = s['hangar'][i] if step < 0 else s['steps'][step]
            yaw = heading(seat, step) if step >= 0 else math.radians(-12 + 9 * i)
            rider(kinds, planes, seat, (p['x'], p['y'], 0), yaw, .86)


def shot(name, a):
    reset()
    sc = C.scene
    kinds = [character(k) for k in SPECIES]
    planes = [plane(i) for i in range(4)] if name != 'lineup' else []
    kits = [flyer_kit(i) for i in range(4)] if name == 'choice' else []
    hide_sources()
    table_and_board()
    if name == 'lineup':
        for i, (x, y, r) in enumerate(((-1.72, 0, .16), (-.62, -.1, .05), (.62, -.1, -.05), (1.75, 0, -.16))):
            place(kinds[i], (x, y - 4.95, 0), (0, 0, r))
        light(5, 900, (-5, -10, 7), .55)
        camera((0, -4.95, .5), 8.3, 14, 0, 58, 2.8, (0, -5.25, .6))
    elif name == 'choice':
        for i, x in ((0, -2.75), (3, -1.05)):
            rider(kinds, planes, i, (x, -5, 0), .3, 1)
        for i, x in ((0, 1.15), (3, 2.75)):
            flyer(kinds, kits, i, (x, -4.8, .16), -.25, .9, .42)
        light(5, 950, (-5, -10, 7), .55)
        camera((0, -4.95, .5), 11.2, 22, 0, 54, 3.2, (0, -5.3, .5))
    elif name in ('board35', 'board52'):
        game_in_progress(kinds, planes)
        die((1.55, -2.5, .31), (0, 0, .5))
        light(7, 2300, (-11, -5, 12), .5)
        if name == 'board35':
            camera((0, -.6, 0), 29, 35, 0, 52, 1.0, (0, -2, .4))
        else:
            camera((0, -.55, 0), 36, 52, 0, 50, 1.2, (0, -1, .4))
    elif name == 'dolly':
        game_in_progress(kinds, planes, skip={(0, 27), (1, 21), (2, -1), (3, 8)})
        # Butter bonks Lychee: seat 0 lands on step 34, which is seat 3's step 47
        p = LAYOUT['seats'][0]['steps'][34]
        yaw = heading(0, 34)
        rider(kinds, planes, 0, (p['x'], p['y'], .28), yaw, .95, .12)
        place(planes[3], (p['x'] - 1.3, p['y'] - .75, .4), (.35, .6, -1.1), .92)
        place(kinds[3], (p['x'] - 1.35, p['y'] + .5, 1.0), (-.25, .5, -.45), .68)
        light(6, 1900, (-7, -8, 10), .5)
        camera((p['x'] - .55, p['y'], .7), 7.4, 22, -32, 50, 1.4, (p['x'], p['y'], .7))
    r = sc.render
    r.engine = 'CYCLES'
    prefs = C.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = a.samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    r.hair_type = 'STRIP'
    r.resolution_x, r.resolution_y = 1920, 1080
    r.resolution_percentage = int(a.scale * 100)
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = a.exposure
    r.filepath = str(Path(a.out) / f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('DONE', name, flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('shot')
    p.add_argument('--scale', type=float, default=1)
    p.add_argument('--samples', type=int, default=160)
    p.add_argument('--exposure', type=float, default=.45)
    p.add_argument('--out', default=str(ART / 'stills'))
    a = p.parse_args(sys.argv[sys.argv.index('--') + 1:])
    random.seed(39)
    for n in (['lineup', 'choice', 'board35', 'board52', 'dolly'] if a.shot == 'all' else a.shot.split(',')):
        shot(n, a)
