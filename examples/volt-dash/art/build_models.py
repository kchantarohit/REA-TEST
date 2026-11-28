# Volt Dash v4 crew models: six original couriers, modelled, rigged and skinned from code.
#
#   blender -b --factory-startup -P art/build_models.py -- src/models/crew.glb
#
# Everything here is authored for Volt Dash (no imported meshes). Each courier is one
# smooth skinned mesh (~2-5k tris) on a shared 24-bone skeleton:
#   body     Skin modifier over a joint graph + one Subdivision level -> one manifold,
#            then Blender's bone-heat automatic weights
#   head     sculpted ellipsoid (jaw taper, brow, cheek) with nose and ears
#   face     eye whites, irises, glints, brows and mouth on their own small bones, so the
#            game can blink, frown and shout by scaling bones (no morph targets)
#   hands    mitten + thumb, shoes with a separate sole, hair, hats, bags, scarf: rigid
#            parts on their bone; hair tails, bags and the scarf get a "swing" bone the
#            game springs for secondary motion
# Colour is not baked: every face carries a palette slot in UV.x (16 slots, see PAL),
# and the game paints slots from the courier's look + worn outfit (one draw call,
# outfits recolour for free). Bones are prefixed "<id>_" so six skeletons can share one
# file; the game strips the prefix.
#
# Axes: Blender Z up, couriers face +Y (-> glTF/three -Z, the run direction). Feet at z=0.
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'crew.glb'
DEBUG = '--debug' in sys.argv

# Palette slots (must match src/crew.js PAL)
SKIN, SKIN2, HAIR, TOP, TOP2, LEGS, SHOES, ACC, SOLE, DARK, WHITE, IRIS, METAL, STRAP, BAG, LIP = range(16)

# Shape briefs (looks/outfits colours live in src/catalog.js; this is silhouette only).
CREW = {
    'rio': dict(build='lean', sex='m', hair='twists', acc='headphones', bag='messenger', top='jacket', legs='joggers', shoe='sneaker', beard=False, glasses=False, height=1.0),
    'mina': dict(build='slim', sex='f', hair='bob', acc='bigphones', bag='none', top='raincoat', legs='leggings', shoe='boot', beard=False, glasses=False, height=0.95),
    'tomas': dict(build='broad', sex='m', hair='shaved', acc='beanie', bag='backpack', top='vest', legs='cargo', shoe='boot', beard=True, glasses=False, height=1.05),
    'esme': dict(build='slim', sex='f', hair='puff', acc='scarf', bag='hip', top='bomber', legs='leggings', shoe='hightop', beard=False, glasses=False, height=0.97),
    'noor': dict(build='slim', sex='f', hair='wrap', acc='none', bag='sling', top='longsleeve', legs='track', shoe='sneaker', beard=False, glasses=False, height=0.99),
    'oskar': dict(build='lean', sex='m', hair='short', acc='flatcap', bag='satchel', top='postal', legs='trousers', shoe='oxford', beard=True, glasses=True, height=1.0),
    # v5: Juno (Route Pass tier 30 courier) and Vex (the Rival Dash NPC, not playable)
    'juno': dict(build='lean', sex='f', hair='twists', acc='none', bag='satchel', top='vest', legs='track', shoe='boot', beard=False, glasses=True, height=1.01),
    'vex': dict(build='lean', sex='m', hair='shaved', acc='scarf', bag='sling', top='bomber', legs='track', shoe='hightop', beard=False, glasses=True, height=1.02),
}
BUILD = {
    'slim': dict(sh=0.165, chest=0.145, waist=0.118, hip=0.15, depth=0.1, arm=0.043, leg=0.072),
    'lean': dict(sh=0.18, chest=0.158, waist=0.128, hip=0.142, depth=0.105, arm=0.047, leg=0.077),
    'broad': dict(sh=0.215, chest=0.19, waist=0.165, hip=0.165, depth=0.13, arm=0.058, leg=0.09),
}


# ---------------------------------------------------------------- helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def activate(ob, others=()):
    bpy.ops.object.select_all(action='DESELECT')
    for o in others:
        o.select_set(True)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def set_region(me, region):
    attr = me.attributes.get('region') or me.attributes.new('region', 'INT', 'FACE')
    for i in range(len(me.polygons)):
        attr.data[i].value = region


class Part:
    """One rigid part built in a bmesh, assigned to one bone and one palette slot per face."""

    def __init__(self, name, bone, region):
        self.name, self.bone, self.region = name, bone, region
        self.bm = bmesh.new()
        self.reg = self.bm.faces.layers.int.new('region')

    def add(self, build, region=None, mat=Matrix()):
        """build(bm) creates geometry in a temp bmesh; it is transformed by mat and merged."""
        tmp = bmesh.new()
        build(tmp)
        bmesh.ops.transform(tmp, matrix=mat, verts=tmp.verts)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)  # outward winding, or the ink hull shows through
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        n = len(self.bm.faces)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        self.bm.faces.ensure_lookup_table()
        r = self.region if region is None else region
        for f in self.bm.faces[n:]:
            f[self.reg] = r
        return self

    def finish(self, smooth=True):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        regs = [f[self.reg] for f in self.bm.faces]
        self.bm.free()
        attr = me.attributes.new('region', 'INT', 'FACE')
        for i, r in enumerate(regs):
            attr.data[i].value = r
        for p in me.polygons:
            p.use_smooth = smooth
        ob = link(bpy.data.objects.new(self.name, me))
        if DEBUG:
            print('   ', self.name, sum(len(p.vertices) - 2 for p in me.polygons))
        vg = ob.vertex_groups.new(name=self.bone)
        vg.add(range(len(me.vertices)), 1.0, 'REPLACE')
        return ob


def M(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    from mathutils import Euler
    return Matrix.LocRotScale(Vector(loc), Euler(rot, 'XYZ'), Vector(scale))


def sphere(seg=12, rings=8, r=1.0):
    return lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)


def cone(seg=8, r1=1.0, r2=1.0, depth=1.0, cap=True):
    return lambda bm: bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth)


def torus(R=1.0, r=0.2, seg=16, sides=6, arc=math.tau):
    """Torus in the XY plane (axis Z); arc < tau gives an open, end-capped bend."""
    def build(bm):
        closed = arc >= math.tau - 1e-6
        n = seg if closed else seg + 1
        rings = []
        for i in range(n):
            a = arc * i / seg
            c = Vector((math.cos(a), math.sin(a), 0))
            ring = []
            for j in range(sides):
                b = math.tau * j / sides
                ring.append(bm.verts.new(c * (R + r * math.cos(b)) + Vector((0, 0, r * math.sin(b)))))
            rings.append(ring)
        for i in range(seg):
            a, b = rings[i], rings[(i + 1) % n]
            for j in range(sides):
                bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
        if not closed:
            bm.faces.new(rings[0][::-1])
            bm.faces.new(rings[-1])
    return build


def rbox(sx, sy, sz, bevel=0.3, seg=1):
    """Rounded box: a cube with a smooth bevel on every edge."""
    def build(bm):
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=min(sx, sy, sz) * bevel, segments=seg, affect='EDGES', profile=0.5)
    return build


def shell(center, radii, keep, seg=16, rings=12, thick=0.01, warp=None):
    """A cap/hood: an ellipsoid with every vertex failing keep(local unit vec) removed, then solidified.
    warp(unit vec) -> unit vec reshapes it first (e.g. a flared bob)."""
    def build(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
        kill = [v for v in bm.verts if not keep(v.co.copy())]
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
        for _ in range(10):  # relax the cut edge along the sphere: smooth curves, no stair steps
            moved = {}
            for v in bm.verts:
                if not v.is_boundary:
                    continue
                nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                if len(nb) == 2:
                    moved[v] = (v.co * 0.4 + (nb[0].co + nb[1].co) * 0.3).normalized()
            for v, c in moved.items():
                v.co = c
        if warp:
            for v in bm.verts:
                v.co = warp(v.co.copy())
        bmesh.ops.scale(bm, vec=radii, verts=bm.verts)
        if thick:
            r = bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=thick)
        bmesh.ops.translate(bm, vec=center, verts=bm.verts)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return build


def tube(points, radii, sides=6, cap=True):
    """A swept tube through points (Vectors) with per-point radius."""
    def build(bm):
        rings = []
        for i, p in enumerate(points):
            t = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
            up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            u = t.cross(up).normalized()
            w = t.cross(u).normalized()
            rings.append([bm.verts.new(p + (u * math.cos(math.tau * j / sides) + w * math.sin(math.tau * j / sides)) * radii[i]) for j in range(sides)])
        for a, b in zip(rings, rings[1:]):
            for j in range(sides):
                bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
        if cap:
            bm.faces.new(rings[0][::-1])
            tip = bm.verts.new(points[-1] + (points[-1] - points[-2]).normalized() * radii[-1] * 0.8)
            last = rings[-1]
            for j in range(sides):
                bm.faces.new((last[j], last[(j + 1) % sides], tip))
    return build


def apply_mods(ob):
    activate(ob)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


# ---------------------------------------------------------------- one courier
def build_courier(cid, d):
    b = dict(BUILD[d['build']])
    fem = d['sex'] == 'f'
    hs = d['height']
    Z = lambda z: z * hs  # noqa: E731  (vertical joint scale)
    if fem:
        b['sh'] *= 0.94
        b['hip'] *= 1.08
        b['waist'] *= 0.93
    sh, arm, leg = b['sh'], b['arm'], b['leg']
    cl = 0.0  # clothing thickness added to torso/limbs
    if d['top'] in ('jacket', 'raincoat', 'bomber', 'postal'):
        cl = 0.014
    elif d['top'] == 'vest':
        cl = 0.01
    lc = 0.016 if d['legs'] in ('cargo', 'joggers', 'trousers', 'track') else 0.004

    # ---- joints (Blender coords) ----
    J = {
        'pelvis': Vector((0, 0, Z(0.93))),
        'waist': Vector((0, 0, Z(1.06))),
        'chest': Vector((0, 0.004, Z(1.22))),
        'upper': Vector((0, 0, Z(1.33))),
        'neck0': Vector((0, -0.005, Z(1.42))),
        'neck1': Vector((0, 0.0, Z(1.5))),
        'head0': Vector((0, 0.0, Z(1.51))),
        'headC': Vector((0, 0.012, Z(1.62))),
    }
    a_out = math.radians(9)  # rest A-pose: arms 9 degrees out from vertical
    for s, side in ((1, 'L'), (-1, 'R')):  # L = +X
        sp = Vector((s * sh, -0.005, Z(1.385)))
        down = Vector((s * math.sin(a_out), 0, -math.cos(a_out)))
        J['shoulder' + side] = sp
        J['elbow' + side] = sp + down * Z(0.27)
        J['wrist' + side] = J['elbow' + side] + down * Z(0.245)
        J['handT' + side] = J['wrist' + side] + down * 0.09
        hx = s * b['hip'] * 0.6
        J['hip' + side] = Vector((hx, 0, Z(0.875)))
        J['knee' + side] = Vector((hx, 0.012, Z(0.48)))
        J['ankle' + side] = Vector((hx, -0.005, Z(0.085)))
        J['toe' + side] = Vector((hx, 0.13, Z(0.02)))

    # ---- armature ----
    arm_data = bpy.data.armatures.new(cid + '_rig')
    rig = link(bpy.data.objects.new(cid, arm_data))
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    P = lambda n: cid + '_' + n  # noqa: E731

    def bone(name, head, tail, parent=None, connect=False):
        e = eb.new(P(name))
        e.head, e.tail = head, tail
        e.roll = 0
        if parent:
            e.parent = eb[P(parent)]
            e.use_connect = connect
        return e

    bone('hips', J['pelvis'], J['waist'])
    bone('spine', J['waist'], J['chest'], 'hips', True)
    bone('chest', J['chest'], J['neck0'], 'spine', True)
    bone('neck', J['neck0'], J['head0'], 'chest', True)
    bone('head', J['head0'], J['head0'] + Vector((0, 0, 0.24)), 'neck', True)
    for side in 'LR':
        bone('upperarm' + side, J['shoulder' + side], J['elbow' + side], 'chest')
        bone('forearm' + side, J['elbow' + side], J['wrist' + side], 'upperarm' + side, True)
        bone('hand' + side, J['wrist' + side], J['handT' + side], 'forearm' + side, True)
        bone('thigh' + side, J['hip' + side], J['knee' + side], 'hips')
        bone('shin' + side, J['knee' + side], J['ankle' + side], 'thigh' + side, True)
        bone('foot' + side, J['ankle' + side], J['toe' + side], 'shin' + side, True)
    hc = J['headC']
    # face bones point forward (+Y) from the face surface; the game scales them
    bone('eyeL', hc + Vector((0.04, 0.09, 0.015)), hc + Vector((0.04, 0.13, 0.015)), 'head')
    bone('eyeR', hc + Vector((-0.04, 0.09, 0.015)), hc + Vector((-0.04, 0.13, 0.015)), 'head')
    bone('brows', hc + Vector((0, 0.09, 0.05)), hc + Vector((0, 0.13, 0.05)), 'head')
    bone('mouth', hc + Vector((0, 0.08, -0.045)), hc + Vector((0, 0.12, -0.045)), 'head')
    # swing bones (secondary motion): hair/tail, bag, scarf
    bone('swing', hc + Vector((0, -0.06, 0.06)), hc + Vector((0, -0.14, -0.04)), 'head')
    bone('bag', J['chest'] + Vector((0, 0, 0.05)), J['chest'] + Vector((0, -0.05, -0.15)), 'chest')
    bone('scarf', J['neck0'] + Vector((0, -0.06, 0)), J['neck0'] + Vector((0, -0.1, -0.2)), 'chest')
    bpy.ops.object.mode_set(mode='OBJECT')

    # ---- body: Skin modifier over the joint graph ----
    verts, edges, radii = [], [], []

    def sv(p, rx, ry=None):
        verts.append(tuple(p))
        radii.append((rx, ry if ry is not None else rx))
        return len(verts) - 1

    def se(a, c):
        edges.append((a, c))

    dep = b['depth']
    v_pel = sv(J['pelvis'], b['hip'] + lc * 0.5, dep * 1.02 + lc * 0.4)
    v_wai = sv(J['waist'], b['waist'] + cl, dep * 0.92 + cl)
    v_che = sv(J['chest'], b['chest'] + cl, dep * (1.12 if fem else 1.05) + cl)
    v_up = sv(J['upper'], b['chest'] * 0.96 + cl, dep * 0.98 + cl)
    v_n0 = sv(J['neck0'], 0.05 * (1.25 if d['build'] == 'broad' else 1), 0.05)
    v_n1 = sv(J['neck1'], 0.043, 0.045)
    for a_, c_ in ((v_pel, v_wai), (v_wai, v_che), (v_che, v_up), (v_up, v_n0), (v_n0, v_n1)):
        se(a_, c_)
    for side in 'LR':
        s = 1 if side == 'L' else -1
        v_s = sv(J['shoulder' + side], arm * 1.25 + cl, arm * 1.3 + cl)
        se(v_up, v_s)
        v_bi = sv(J['shoulder' + side].lerp(J['elbow' + side], 0.45), arm * 1.05 + cl)
        v_e = sv(J['elbow' + side], arm * 0.86 + cl)
        v_fa = sv(J['elbow' + side].lerp(J['wrist' + side], 0.35), arm * 0.9 + cl * 0.9)
        v_w = sv(J['wrist' + side], arm * 0.66 + cl * 0.6)
        se(v_s, v_bi), se(v_bi, v_e), se(v_e, v_fa), se(v_fa, v_w)
        v_h = sv(J['hip' + side] + Vector((0, 0, 0.02)), leg * 1.12 + lc, leg * 1.15 + lc)
        se(v_pel, v_h)
        v_th = sv(J['hip' + side].lerp(J['knee' + side], 0.45), leg * 1.0 + lc)
        v_k = sv(J['knee' + side], leg * 0.78 + lc * 0.8)
        v_ca = sv(J['knee' + side].lerp(J['ankle' + side], 0.3) + Vector((0, -0.012, 0)), leg * 0.8 + lc * 0.7, leg * 0.86 + lc * 0.7)
        v_a = sv(J['ankle' + side] + Vector((0, 0, 0.03)), leg * 0.5 + lc * 0.5)
        se(v_h, v_th), se(v_th, v_k), se(v_k, v_ca), se(v_ca, v_a)

    me = bpy.data.meshes.new(cid + '_body')
    me.from_pydata(verts, edges, [])
    body = link(bpy.data.objects.new(cid + '_body', me))
    skin = body.modifiers.new('skin', 'SKIN')
    skin.branch_smoothing = 0.6
    for i, r in enumerate(radii):
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[v_che].use_root = True
    sub = body.modifiers.new('sub', 'SUBSURF')
    sub.levels = 1
    sub.render_levels = 1
    apply_mods(body)
    # Smooth the lumpy branch points a little.
    sm = body.modifiers.new('smooth', 'LAPLACIANSMOOTH')
    sm.lambda_factor = 0.4
    sm.iterations = 2
    apply_mods(body)
    for p in body.data.polygons:
        p.use_smooth = True
    if DEBUG:
        print('    body', sum(len(p.vertices) - 2 for p in body.data.polygons))

    # ---- body regions (clothes) by nearest skeleton segment ----
    segs = {
        'torso': (J['pelvis'], J['neck0']), 'neck': (J['neck0'], J['neck1'] + Vector((0, 0, 0.05))),
        'uaL': (J['shoulderL'], J['elbowL']), 'faL': (J['elbowL'], J['wristL']),
        'uaR': (J['shoulderR'], J['elbowR']), 'faR': (J['elbowR'], J['wristR']),
        'thL': (J['hipL'], J['kneeL']), 'shL': (J['kneeL'], J['ankleL']),
        'thR': (J['hipR'], J['kneeR']), 'shR': (J['kneeR'], J['ankleR']),
    }

    def seg_t(p, a, c):
        ab = c - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        return t, (a + ab * t - p).length

    hem = Z({'raincoat': 0.86, 'postal': 0.9, 'jacket': 0.95, 'bomber': 1.0, 'vest': 0.93, 'longsleeve': 0.95}[d['top']])
    sleeve_end = {'vest': 0.0, 'bomber': 0.92, 'jacket': 0.9, 'raincoat': 0.96, 'postal': 0.93, 'longsleeve': 0.96}[d['top']]
    def classify(c):
        best, bt, bd = None, 0, 9
        for k, (a_, c_) in segs.items():
            t, dist = seg_t(c, a_, c_)
            if dist < bd:
                best, bd, bt = k, dist, t
        return best, bt

    # Surface bands and straps are cut into the body itself (bisect along their edges), so
    # they hug it exactly and every colour boundary is a clean line, not a face staircase.
    bands = []  # (z0, z1, region): horizontal, torso only
    straps = []  # (point, normal, half width, region, zmin)
    if d['top'] == 'vest':
        bands += [(Z(1.10), Z(1.15), TOP2), (Z(1.235), Z(1.285), TOP2)]
    if d['top'] == 'jacket':
        bands += [(Z(1.245), Z(1.29), TOP2)]
    if d['top'] == 'bomber':
        bands += [(hem, hem + 0.045, TOP2)]
    if d['top'] in ('raincoat', 'postal'):
        straps.append((Vector((0, 0, 0)), Vector((1, 0, 0)), 0.011, TOP2, hem))  # placket (front only, see below)
    if d['bag'] == 'hip':
        bands += [(Z(0.94), Z(0.975), STRAP)]

    def diag(sx, low):  # cross-body strap: over the sx shoulder, down to the other hip
        top = Vector((sx * sh * 0.62, 0, Z(1.43)))
        bot = Vector((-sx * b['hip'] * 0.95, 0, Z(low)))
        n = (bot - top).normalized().cross(Vector((0, 1, 0))).normalized()
        straps.append(((top + bot) / 2, n, 0.018, STRAP, 0.0))
    if d['bag'] == 'messenger':
        diag(1, 0.98)
    elif d['bag'] in ('sling', 'satchel'):
        diag(-1, 1.04 if d['bag'] == 'sling' else 0.96)
    elif d['bag'] == 'backpack':
        for sx in (1, -1):
            straps.append((Vector((sx * b['chest'] * 0.5, 0, 0)), Vector((1, 0, 0)), 0.024, STRAP, Z(1.05)))

    bm = bmesh.new()
    bm.from_mesh(body.data)

    def cut(co, no, kinds):
        fs = [f for f in bm.faces if classify(f.calc_center_median())[0] in kinds]
        geom = list({v for f in fs for v in f.verts}) + list({e for f in fs for e in f.edges}) + fs
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)
    TORSO = ('torso',)
    cut(Vector((0, 0, hem)), Vector((0, 0, 1)), TORSO + ('thL', 'thR'))
    for z0, z1, _ in bands:
        cut(Vector((0, 0, z0)), Vector((0, 0, 1)), TORSO)
        cut(Vector((0, 0, z1)), Vector((0, 0, 1)), TORSO)
    for pt, n, hw, _, _ in straps:
        kinds = TORSO + ('uaL', 'uaR') if n.z != 0 else TORSO
        cut(pt + n * hw, n, kinds)
        cut(pt - n * hw, n, kinds)
    for side in 'LR':  # clean cuffs: planes across the forearm
        ax = (J['wrist' + side] - J['elbow' + side])
        for t_ in (sleeve_end, sleeve_end - 0.12):
            if 0 < t_ < 1:
                cut(J['elbow' + side] + ax * t_, ax.normalized(), ('fa' + side,))
        if d['shoe'] == 'boot':
            ax = (J['ankle' + side] - J['knee' + side])
            cut(J['knee' + side] + ax * 0.55, ax.normalized(), ('sh' + side,))
        if d['legs'] == 'track':  # side stripe planes
            hx = J['hip' + side].x
            sx = 1 if side == 'L' else -1
            for off in (leg * 0.55, leg * 0.95):
                cut(Vector((hx + sx * off, 0, 0)), Vector((1, 0, 0)), ('th' + side, 'sh' + side))

    reg = bm.faces.layers.int.new('region')
    for f in bm.faces:
        c = f.calc_center_median()
        best, bt = classify(c)
        r = SKIN
        if best == 'torso':
            r = TOP if c.z > hem else LEGS
            for z0, z1, br_ in bands:
                if z0 < c.z < z1:
                    r = br_
        elif best == 'neck':
            r = TOP if d['top'] == 'longsleeve' or d['hair'] == 'wrap' else SKIN
        elif best in ('uaL', 'uaR'):
            r = (LEGS if bt < 0.5 else SKIN) if d['top'] == 'vest' else TOP  # vest: dark tee sleeve, bare forearm
        elif best in ('faL', 'faR'):
            if d['top'] == 'vest' or bt > sleeve_end:
                r = SKIN
            elif bt > sleeve_end - 0.12:
                r = TOP2  # cuff
            else:
                r = TOP
        elif best in ('thL', 'thR'):
            r = TOP if d['top'] == 'raincoat' and c.z > hem else LEGS
        elif best in ('shL', 'shR'):
            r = SHOES if d['shoe'] == 'boot' and bt > 0.55 else LEGS
        if d['legs'] == 'track' and best in ('thL', 'thR', 'shL', 'shR'):
            hx = abs(J['hipL'].x)
            if leg * 0.55 < abs(abs(c.x) - hx) < leg * 0.95 and abs(c.x) > hx and r == LEGS:
                r = TOP2  # outer side stripe
        for pt, n, hw, sr, zmin in straps:
            if c.z < zmin or best not in ('torso', 'uaL', 'uaR'):
                continue
            if best != 'torso' and bt > 0.2:
                continue
            if sr == TOP2 and (c.y < 0 or c.z < hem):
                continue  # plackets only on the front of the coat
            if abs((c - pt).dot(n)) < hw:
                r = sr
        f[reg] = r
    # raise band/strap interiors a few mm so they read as sewn-on material
    for v in bm.verts:
        if v.link_faces and all(f[reg] in (STRAP,) or (f[reg] == TOP2 and classify(f.calc_center_median())[0] == 'torso') for f in v.link_faces):
            v.co += v.normal * 0.0035
    bm.to_mesh(body.data)
    bm.free()
    for p in body.data.polygons:
        p.use_smooth = True

    # ---- armature + automatic (bone heat) weights for the body ----
    body_bones = ['hips', 'spine', 'chest', 'neck', 'head'] + [n + s for s in 'LR' for n in ('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot')]
    # Only body bones deform the body: temporarily mark face/swing bones non-deforming.
    for bn in arm_data.bones:
        bn.use_deform = bn.name[len(cid) + 1:] in body_bones
    activate(rig, [body])
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for bn in arm_data.bones:
        bn.use_deform = True
    if not body.vertex_groups or max((len(vg.name) for vg in body.vertex_groups), default=0) == 0:
        raise RuntimeError('bone heat weighting failed for ' + cid)

    parts = []

    # ---- head ----
    hr = Vector((0.097, 0.108, 0.118)) * (0.98 if fem else 1.0)

    def sculpt_head(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=1.0)
        for v in bm.verts:
            x, y, z = v.co
            if z < 0:  # jaw: narrower and a touch forward (rounder chin for the men)
                k = -z
                x *= 1 - (0.2 if not fem else 0.26) * k * k - (0.05 if fem else 0.0) * k
                y = y * (1 - 0.18 * k) + 0.12 * k * max(0.0, y)
            if y < 0 and z > -0.2:  # rounder back of the skull
                y *= 1.08
            if y > 0.6 and -0.1 < z < 0.35:  # cheekbones flatten the face plane slightly
                y -= 0.05 * (y - 0.6)
            v.co = Vector((x * hr.x, y * hr.y, z * hr.z))
    hp = Part(cid + '_head', P('head'), SKIN).add(sculpt_head, mat=M(hc))
    # neck stub hidden inside the head keeps the seam closed when the head turns
    hp.add(cone(10, 0.044, 0.05, 0.1), mat=M(hc + Vector((0, -0.01, -0.105))))
    # nose and ears
    hp.add(sphere(7, 5, 1.0), region=SKIN, mat=M(hc + Vector((0, hr.y * 0.97, -0.01)), (0.3, 0, 0), (0.016, 0.018, 0.024)))
    for s in (1, -1):
        hp.add(sphere(6, 5, 1.0), region=SKIN, mat=M(hc + Vector((s * hr.x * 0.98, -0.005, -0.005)), (0, 0, 0), (0.014, 0.022, 0.03)))
    head_ob = hp.finish()
    parts.append(head_ob)

    # ray-cast helper to sit features on the head surface
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(head_ob, dg)

    def surf(x, z, push=0.0):
        o = Vector((hc.x + x, hc.y + 0.4, hc.z + z))
        loc, nrm, _, _ = bvh.ray_cast(o, Vector((0, -1, 0)))
        if loc is None:
            return Vector((hc.x + x, hc.y + hr.y, hc.z + z)), Vector((0, 1, 0))
        return loc + nrm * push, nrm

    def face_rot(nrm):
        return (math.atan2(nrm.z, nrm.y) * -1.0 * 0.6, 0, math.atan2(nrm.x, nrm.y) * -1.0)

    # ---- face: eyes on their own bones ----
    ex, ez = 0.039 * (1.0 if not fem else 1.02), 0.012
    for s, side in ((1, 'L'), (-1, 'R')):
        p, n = surf(s * ex, ez, -0.006)
        rot = face_rot(n)
        e = Part(cid + '_eye' + side, P('eye' + side), WHITE)
        e.add(sphere(9, 6, 1.0), region=WHITE, mat=M(p, rot, (0.019, 0.011, 0.024 if fem else 0.022)))
        pi_, _ = surf(s * (ex - 0.003), ez - 0.003, 0.0025)
        e.add(sphere(7, 5, 1.0), region=IRIS, mat=M(pi_, rot, (0.0125, 0.007, 0.0155)))
        gl, _ = surf(s * (ex - 0.007) + 0.004, ez + 0.004, 0.0072)
        e.add(sphere(4, 3, 1.0), region=WHITE, mat=M(gl, rot, (0.0042, 0.003, 0.0042)))
        if fem:  # upper lash line
            lp, _ = surf(s * ex, ez + 0.019, 0.0)
            e.add(rbox(0.044, 0.008, 0.007, 0.45), region=DARK, mat=M(lp, (rot[0], 0, rot[2] + s * 0.14)))
        parts.append(e.finish())
    br = Part(cid + '_brows', P('brows'), HAIR)
    for s in (1, -1):
        p, n = surf(s * 0.04, 0.05, 0.0)
        br.add(rbox(0.038, 0.012, 0.0085 if not fem else 0.0065, 0.45), mat=M(p, (face_rot(n)[0], 0, face_rot(n)[2] - s * 0.1)))
    parts.append(br.finish())
    mo = Part(cid + '_mouth', P('mouth'), DARK)
    mw = 0.021 if not fem else 0.019
    pts = [surf(x * mw, -0.052 + 0.007 * x * x, 0.0015)[0] for x in (-1, -0.5, 0, 0.5, 1)]
    mo.add(tube(pts, [0.0035, 0.0045, 0.0048, 0.0045, 0.0035], 5))
    if fem:
        mo.add(tube([surf(x * 0.012, -0.061, 0.0005)[0] for x in (-1, 0, 1)], [0.003, 0.0042, 0.003], 5), region=LIP)
    parts.append(mo.finish())

    # ---- hair / hats / beard (head bone; long bits on the swing bone) ----
    H = Part(cid + '_hair', P('head'), HAIR)
    SW = Part(cid + '_swing', P('swing'), HAIR)
    cap_r = (hr.x * 1.07, hr.y * 1.07, hr.z * 1.07)

    def hairline(front, back):
        # keep vertices above a hairline that is high at the front and low at the back
        return lambda v: v.z > (front if v.y > 0.3 else back if v.y < -0.2 else (front + back) / 2) or (v.y < -0.3 and v.z > back)
    style = d['hair']
    if style == 'twists':
        H.add(shell(hc + Vector((0, -0.004, 0.008)), cap_r, lambda v: v.z > 0.18 + 0.32 * max(0, v.y) - 0.5 * max(0, -v.y), thick=0.012))
        import random
        rnd = random.Random(7)
        for i in range(18):
            a = (i / 18) * math.tau + rnd.uniform(-0.15, 0.15)
            el = rnd.uniform(0.45, 1.0) if i % 2 else rnd.uniform(0.25, 0.7)
            dirv = Vector((math.cos(a) * math.cos(el * 1.2), math.sin(a) * math.cos(el * 1.2) - 0.25, math.sin(el * 1.2) + 0.25)).normalized()
            base = hc + Vector((dirv.x * hr.x * 0.9, dirv.y * hr.y * 0.9, abs(dirv.z) * hr.z * 0.85 + 0.02))
            ln = rnd.uniform(0.07, 0.11)
            pts = [base, base + dirv * ln * 0.5 + Vector((0, -0.01, 0.01)), base + dirv * ln + Vector((0, -0.03, 0.0))]
            target = SW if dirv.y < -0.2 else H
            target.add(tube(pts, [0.017, 0.014, 0.01], 6))
    elif style == 'bob':
        def flare(v):
            k = max(0.0, -v.z)  # wider towards the chin line
            return Vector((v.x * (1 + 0.32 * k), v.y * (1 + 0.22 * k) - 0.08 * k, v.z))
        H.add(shell(hc + Vector((0, -0.008, 0.004)), (hr.x * 1.12, hr.y * 1.12, hr.z * 1.12),
                    lambda v: not (v.y > 0.25 and v.z < 0.4 - 0.25 * abs(v.x) and abs(v.x) < 0.82) and v.z > -0.78, seg=20, rings=14, thick=0.018, warp=flare))
    elif style == 'puff':
        H.add(shell(hc + Vector((0, -0.004, 0.006)), cap_r, lambda v: v.z > 0.12 + 0.3 * max(0, v.y) - 0.6 * max(0, -v.y), thick=0.012))
        SW.add(sphere(14, 10, 1.0), mat=M(hc + Vector((0, -0.045, 0.135)), (0.3, 0, 0), (0.088, 0.082, 0.078)))
        H.add(torus(0.05, 0.011, 14, 6), region=ACC, mat=M(hc + Vector((0, -0.035, 0.085)), (-0.95, 0, 0)))
    elif style == 'wrap':
        # sport head wrap: hood around head + neck, face left open
        H.add(shell(hc + Vector((0, -0.006, 0.004)), (hr.x * 1.14, hr.y * 1.12, hr.z * 1.12),
                    lambda v: not (v.y > 0.2 and (v.x / 0.66) ** 2 + ((v.z + 0.05) / 0.6) ** 2 < 1.0),
                    seg=20, rings=14, thick=0.013, warp=lambda v: Vector((v.x * (1 + 0.12 * max(0, -v.z)), v.y, v.z))), region=ACC)
        H.add(cone(16, 0.072, 0.118, 0.12), region=ACC, mat=M(hc + Vector((0, -0.01, -0.16))))
        n0 = J['neck0']
        SW.add(tube([hc + Vector((0.02, -0.1, -0.02)), hc + Vector((0.03, -0.125, -0.1)), n0 + Vector((0.035, -0.13, -0.08))], [0.04, 0.036, 0.03], 6), region=ACC)
    elif style == 'shaved':
        H.add(shell(hc + Vector((0, -0.002, 0.004)), (hr.x * 1.02, hr.y * 1.02, hr.z * 1.02), lambda v: v.z > 0.05 + 0.3 * max(0, v.y) - 0.55 * max(0, -v.y), thick=0.004))
    else:  # short, side-parted
        H.add(shell(hc + Vector((0.002, -0.006, 0.006)), (hr.x * 1.07, hr.y * 1.07, hr.z * 1.05),
                    lambda v: v.z > 0.28 + 0.15 * max(0, v.y) - 0.85 * max(0, -v.y) - 0.25 * abs(v.x), thick=0.012))

    if d['beard']:
        full = d['build'] == 'broad'
        # sideburns at the ears, dipping under the lower lip at the front
        top = (lambda v: 0.08 - 0.62 * max(0.0, v.y)) if full else (lambda v: 0.0 - 0.58 * max(0.0, v.y))
        H.add(shell(hc + Vector((0, 0.006, -0.003)), (hr.x * 1.05, hr.y * 1.07, hr.z * 1.06),
                    lambda v: v.y > -0.25 and v.z < top(v), seg=18, rings=13, thick=0.014 if full else 0.01))
        mp = [surf(x * 0.03, -0.034 - 0.004 * x * x, 0.004)[0] for x in (-1, -0.5, 0, 0.5, 1)]
        H.add(tube(mp, [0.006, 0.009, 0.01, 0.009, 0.006], 6))  # moustache

    acc = d['acc']
    if acc in ('headphones', 'bigphones'):
        big = 1.22 if acc == 'bigphones' else 1.0
        H.add(torus(hr.x * 1.2 * big, 0.011 * big, 18, 6, math.pi), region=ACC, mat=M(hc + Vector((0, -0.012, 0.0)), (math.pi / 2, 0, 0), (1, 1.25, 1)))
        for s in (1, -1):
            H.add(cone(14, 0.036 * big, 0.034 * big, 0.026 * big), region=ACC, mat=M(hc + Vector((s * hr.x * 1.14 * big, -0.006, -0.005)), (0, math.pi / 2, 0)))
            H.add(cone(14, 0.03 * big, 0.026 * big, 0.012), region=DARK, mat=M(hc + Vector((s * hr.x * (1.14 * big - 0.12), -0.006, -0.005)), (0, math.pi / 2, 0)))
    elif acc == 'beanie':
        H.add(shell(hc + Vector((0, -0.01, 0.012)), (hr.x * 1.16, hr.y * 1.16, hr.z * 1.22), lambda v: v.z > 0.12, thick=0.02), region=ACC)
        H.add(torus(1.0, 0.18, 22, 8), region=ACC, mat=M(hc + Vector((0, -0.01, 0.036)), (0.12, 0, 0), (hr.x * 1.08, hr.y * 1.1, 0.13)))
        H.add(sphere(10, 8, 0.03), region=ACC, mat=M(hc + Vector((0, -0.02, 0.152))))
    elif acc == 'flatcap':
        H.add(shell(hc + Vector((0, 0.012, 0.038)), (hr.x * 1.2, hr.y * 1.3, hr.z * 0.72), lambda v: v.z > -0.08, thick=0.02,
                    warp=lambda v: Vector((v.x, v.y + 0.12 * max(0, v.y) * (1 - v.z), v.z * (1 - 0.25 * max(0, v.y))))), region=ACC)
        H.add(rbox(0.19, 0.085, 0.016, 0.45), region=ACC, mat=M(hc + Vector((0, hr.y * 1.18, 0.05)), (-0.2, 0, 0)))
    elif acc == 'scarf':
        H.add(torus(1.0, 0.33, 18, 8), region=ACC, mat=M(J['neck0'] + Vector((0, 0.005, 0.03)), (0.12, 0, 0), (0.078, 0.074, 0.11)))
    if d['glasses']:
        for s in (1, -1):
            p, n = surf(s * ex, ez, 0.012)
            H.add(torus(0.024, 0.0032, 16, 4), region=METAL, mat=M(p, (math.pi / 2 + face_rot(n)[0], 0, face_rot(n)[2])))
        H.add(rbox(0.026, 0.004, 0.004, 0.4), region=METAL, mat=M(surf(0, ez + 0.004, 0.016)[0]))
        for s in (1, -1):
            H.add(rbox(0.004, 0.09, 0.004, 0.4), region=METAL, mat=M(hc + Vector((s * hr.x * 1.03, 0.04, ez + 0.002))))
    parts.append(H.finish())
    if len(SW.bm.faces):
        parts.append(SW.finish())
    else:
        SW.bm.free()

    # ---- hands: mitten + thumb ----
    for s, side in ((1, 'L'), (-1, 'R')):
        hpart = Part(cid + '_hand' + side, P('hand' + side), SKIN)
        w = J['wrist' + side]
        down = (J['handT' + side] - w).normalized()
        c = w + down * 0.045
        tilt = (0, s * a_out, 0)
        hs_ = 1.12 if d['build'] == 'broad' else 1.0
        hpart.add(rbox(0.052 * hs_, 0.034 * hs_, 0.085 * hs_, 0.45, 2), mat=M(c, tilt))
        hpart.add(tube([c + Vector((-s * 0.012, 0.02, 0.02)), c + Vector((-s * 0.004, 0.034, -0.0)), c + Vector((-s * 0.0, 0.036, -0.02))], [0.012 * hs_, 0.011 * hs_, 0.009 * hs_], 6))
        parts.append(hpart.finish())

    # ---- shoes: upper + sole ----
    for s, side in ((1, 'L'), (-1, 'R')):
        f = Part(cid + '_shoe' + side, P('foot' + side), SHOES)
        a_ = J['ankle' + side]
        big = {'sneaker': 1.08, 'hightop': 1.06, 'boot': 1.1, 'oxford': 0.98}[d['shoe']]
        L_ = 0.25 * big
        cen = Vector((a_.x, a_.y + 0.05, 0.05))
        f.add(rbox(0.092 * big, L_, 0.085, 0.5, 2), mat=M(cen + Vector((0, 0, 0.012))))
        if d['shoe'] in ('hightop', 'boot'):
            f.add(cone(12, 0.052 * big, 0.056 * big, 0.12), mat=M(Vector((a_.x, a_.y - 0.005, 0.12))))
        f.add(rbox(0.1 * big, L_ * 1.04, 0.03, 0.4, 2), region=SOLE, mat=M(cen + Vector((0, 0.002, -0.026))))
        if d['shoe'] in ('sneaker', 'hightop'):
            f.add(rbox(0.04, 0.07, 0.012, 0.4), region=SOLE, mat=M(cen + Vector((0, L_ * 0.18, 0.058)), (0.25, 0, 0)))  # laces
        parts.append(f.finish())

    # ---- clothing details on the torso (chest bone) ----
    T = Part(cid + '_wear', P('chest'), TOP2)
    torso_rx, torso_ry = b['chest'] + cl, b['depth'] * 1.05 + cl
    if d['top'] in ('jacket', 'bomber', 'postal', 'raincoat'):
        # collar: a raised ring at the neck base
        T.add(torus(1.0, 0.3, 16, 6), region=TOP if d['top'] in ('postal', 'raincoat') else TOP2, mat=M(J['neck0'] + Vector((0, -0.002, -0.006)), (0.15, 0, 0), (0.075 + (0.012 if d['build'] == 'broad' else 0), 0.07, 0.05)))

    if d['top'] == 'raincoat':
        SWB = Part(cid + '_hood', P('chest'), TOP)
        SWB.add(shell(J['neck0'] + Vector((0, -0.075, 0.03)), (0.11, 0.07, 0.1), lambda v: v.y < 0.2 and v.z > -0.6, thick=0.014))
        parts.append(SWB.finish())
    if d['top'] == 'postal':
        for z in (1.08, 1.17, 1.26):  # buttons
            T.add(sphere(6, 4, 0.0075), region=METAL, mat=M(Vector((0, torso_ry * 0.99 + 0.002, Z(z)))))
    if len(T.bm.faces):
        parts.append(T.finish())
    else:
        T.bm.free()

    # ---- bags (bag bone) and straps (chest) ----
    bag = d['bag']
    BG = Part(cid + '_bag', P('bag'), BAG)
    ST = Part(cid + '_strap', P('chest'), STRAP)

    if bag == 'messenger':
        BG.add(rbox(0.07, 0.22, 0.19, 0.25), mat=M(Vector((-(b['hip'] + 0.05), -0.03, Z(0.98)))))
        BG.add(rbox(0.076, 0.226, 0.08, 0.3), region=ACC, mat=M(Vector((-(b['hip'] + 0.052), -0.03, Z(1.045)))))
    elif bag == 'backpack':
        BG.add(rbox(b['chest'] * 1.45, 0.16, 0.36, 0.25), mat=M(Vector((0, -(torso_ry + 0.08), Z(1.2)))))
        BG.add(rbox(b['chest'] * 1.05, 0.05, 0.14, 0.3), region=TOP2, mat=M(Vector((0, -(torso_ry + 0.17), Z(1.12)))))
    elif bag == 'sling':
        BG.add(rbox(0.12, 0.07, 0.2, 0.35), mat=M(Vector((0.03, -(torso_ry + 0.05), Z(1.22))), (0, 0.65, 0)))
    elif bag == 'hip':
        BG.add(rbox(0.16, 0.065, 0.08, 0.4), mat=M(Vector((0.03, b['depth'] + lc + 0.05, Z(0.95))), (0, 0, -0.2)))
    elif bag == 'satchel':
        BG.add(rbox(0.06, 0.24, 0.2, 0.2), mat=M(Vector((b['hip'] + 0.05, -0.0, Z(0.97)))))
        BG.add(rbox(0.066, 0.246, 0.09, 0.25), region=ACC, mat=M(Vector((b['hip'] + 0.052, -0.0, Z(1.04)))))
        BG.add(rbox(0.07, 0.03, 0.03, 0.3), region=METAL, mat=M(Vector((b['hip'] + 0.088, -0.0, Z(1.0)))))
    for part in (BG, ST):
        if len(part.bm.faces):
            parts.append(part.finish())
        else:
            part.bm.free()
    if acc == 'scarf':
        sc = Part(cid + '_scarftail', P('scarf'), ACC)
        n0 = J['neck0']
        sc.add(tube([n0 + Vector((0.03, -0.07, 0.0)), n0 + Vector((0.035, -0.1, -0.08)), n0 + Vector((0.04, -0.11, -0.2))], [0.03, 0.028, 0.026], 6))
        parts.append(sc.finish())

    # ---- join everything into the body ----
    activate(body, parts)
    bpy.ops.object.join()
    body.name = cid + '_body'
    body.data.name = cid + '_body'
    # remove empty groups for bones that weigh nothing
    # palette UVs: u = (slot + 0.5) / 16
    me = body.data
    uv = me.uv_layers.new(name='UVMap')
    reg = me.attributes['region'].data
    for p in me.polygons:
        u = (reg[p.index].value + 0.5) / 16.0
        for li in p.loop_indices:
            uv.data[li].uv = (u, 0.5)
    me.attributes.remove(me.attributes['region'])
    me.materials.append(MAT)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    print(f'{cid}: {len(me.vertices)} verts, {tris} tris, {len(rig.data.bones)} bones')
    return rig, body


# ---------------------------------------------------------------- main
reset()
MAT = bpy.data.materials.new('crew')
x = 0.0
for cid, d in CREW.items():
    rig, body = build_courier(cid, d)
    rig.location.x = 0  # all at the origin; the game places them
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False, export_skins=True, export_animations=False,
    export_morph=False, export_materials='EXPORT', export_texcoords=True, export_normals=True, export_colors=False,
    export_attributes=False, export_extras=False, export_cameras=False, export_lights=False, export_image_format='NONE',
    export_influence_nb=4, export_def_bones=False, export_rest_position_armature=True, export_tangents=False,
)
print('wrote', OUT)
