"""Turns "2014 Toyota Corolla E180 EU (with interior)" by armoredwave (CC BY 4.0,
sketchfab.com/3d-models/36f95efb0585464cae43a25a3b3392e8) toward the US 2014 Toyota Corolla LE, and makes it
light enough for a phone. The download itself is not in this repository.

  node scripts/garage/dials.mjs chromium dials.png
  Blender -b --factory-startup --python-exit-code 1 -P scripts/garage/corolla.py -- source-model dials.png out.glb [shots-folder shop.hdr views]

Then:  node scripts/garage/shrink.mjs out.glb public/garage/corolla-2014-his.glb

What changes: a new front (lamps, slim upper grille, big lower grille, plain vents instead of fog lights),
15 inch wheels with five-spoke covers, US plates, no reflectors or chrome bar behind, silver paint,
the US tail lamps, and an inside like his: three round dials, the plain radio, three air knobs, the four-speed's
gear plate, a black floor and grey seats, with one drawn picture (dials.mjs) instead of 90 MB of them.
HIS adds what his own car has been through: the knock behind, the scraped bumper, the dent in the back door
and the clouded headlamps. The shapes are drawn from his photos; nothing on it names him or the car.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

SOURCE, DIALS, OUT, *SHOTS = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
HIS = True
import kit  # noqa: E402  (after the reset: it keeps hold of the scene)
from kit import *  # noqa: E402,F403

SEAM = 1.725  # where the bumper meets the front wing
AXLE = {"front": 1.330, "rear": -1.375}

bpy.ops.import_scene.fbx(filepath=f"{SOURCE}/source/Corolla_E180.fbx")
bpy.context.view_layer.update()
# The model faces -y and is a little small. Its axles are 2.70 m apart after this, like the real car's.
TURN = Matrix.Scale(1.063, 4) @ Matrix.Rotation(math.pi / 2, 4, "Z")
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for o in meshes:
    m = TURN @ o.matrix_world
    o.data = o.data.copy()
    o.parent = None
    o.data.transform(m)
    o.matrix_world = Matrix()
for o in [o for o in bpy.data.objects if o.type != "MESH"]:
    bpy.data.objects.remove(o)
src = {o.name.replace("corolla_e180_", ""): o for o in meshes}
for gone in ("Cube.002", "Cube.003", "wheels"):
    drop(src.pop(gone))

MAT.update({
    # "inside" at the front of a name tells the page it is under a roof.
    "inside-seat": material("inside-seat", (0.128, 0.147, 0.172), 0, 0.95),
    "inside-seat-light": material("inside-seat-light", (0.290, 0.335, 0.385), 0, 0.95),
    "inside-dark": material("inside-dark", (0.020, 0.021, 0.023), 0, 0.62),
    "inside-floor": material("inside-floor", (0.008, 0.008, 0.009), 0, 1.0),
    "inside-rim": material("inside-rim", (0.052, 0.048, 0.043), 0, 0.72),
    "inside-gloss": material("inside-gloss", (0.006, 0.006, 0.007), 0, 0.10),
    "inside-silver": material("inside-silver", (0.50, 0.52, 0.54), 0.75, 0.36),
    "inside-light": material("inside-light", (0.36, 0.36, 0.345), 0, 0.92),
    "inside-red": material("inside-red", (0.50, 0.012, 0.012), 0, 0.5),
    "window": material("window", (0.02, 0.025, 0.028), 0, 0.05),
    "primer": material("primer", (0.36, 0.37, 0.37), 0, 0.85),
    "odometer": material("odometer", (0.20, 0.23, 0.155), 0, 0.5),
})
if HIS:  # clouded and yellowed by the sun
    for name, colour, metal, rough in (("lamp", (0.52, 0.49, 0.36), 0.25, 0.42), ("lamp-dark", (0.30, 0.275, 0.185), 0.2, 0.42)):
        bpy.data.materials.remove(MAT[name])
        MAT[name] = material(name, colour, metal, rough)
w = next(n for n in MAT["window"].node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
w["Alpha"].default_value = 0.42


def pictured(name, file, rough, size=512):
    m = material(name, (1, 1, 1), 0, rough)
    im = bpy.data.images.load(file if "/" in file else f"{SOURCE}/textures/{file}")
    if size:
        im.scale(size, size)
    im.pack()
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = im
    m.node_tree.links.new(t.outputs[0], next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    MAT[name] = m


pictured("dash", "corollaE180_dashboard_material_Albedo.png", 0.6)
pictured("steering", "CorollaE180_steering_wheel_Albedo.png", 0.6)
pictured("inside-dials", DIALS, 0.16, None)


def islands(bm):
    seen = set()
    for f in bm.faces:
        if f in seen:
            continue
        stack, isle = [f], []
        seen.add(f)
        while stack:
            g = stack.pop()
            isle.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        yield isle


def box_of(isle):
    v = np.array([v.co for f in isle for v in f.verts])
    return v.min(0), v.max(0)


AS_MADE = {}


def load(name):
    # How the model itself is shaded at every corner. Joining its points below would lose that.
    me = src[name].data
    own = AS_MADE[name] = {}
    normals = [n.vector.copy() for n in me.corner_normals]
    for face in me.polygons:
        for l in face.loop_indices:
            own.setdefault(tuple(round(c, 4) for c in me.vertices[me.loops[l].vertex_index].co), []).append((face.normal.copy(), normals[l]))
    bm = bmesh.new()
    bm.from_mesh(src[name].data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return bm, [s.material.name for s in src[name].material_slots]


def save(name, bm, slots, to):
    """Back into the object, with our own materials in place of the model's."""
    ob = src[name]
    kinds = sorted({to(slots[f.material_index], f) for f in bm.faces})
    pick = [kinds.index(to(slots[f.material_index], f)) for f in bm.faces]
    for f, k in zip(bm.faces, pick):
        f.material_index, f.smooth = k, True
    ob.data.materials.clear()
    for k in kinds:
        ob.data.materials.append(MAT[k])
    bm.to_mesh(ob.data)
    bm.free()


def face_out(bm):
    """Every panel's outside away from the middle of the car."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for isle in list(islands(bm)):
        s = 0
        for f in isle:
            c = f.calc_center_median()
            s += f.calc_area() * f.normal.dot(c - Vector((max(-1.1, min(1.1, c.x * 0.8)), 0, 0.62)))
        if s < 0:
            bmesh.ops.reverse_faces(bm, faces=isle)


def as_made(name):
    me, own = src[name].data, AS_MADE[name]
    plain = [n.vector.copy() for n in me.corner_normals]
    out = []
    for face in me.polygons:
        for l in face.loop_indices:
            co = me.vertices[me.loops[l].vertex_index].co
            was = PUSHED.get(tuple(round(c, 5) for c in co)) if name == "body" else None
            if was is not None:
                out.append(tuple(pushed_normal(was, face.normal)))
                continue
            near = own.get(tuple(round(c, 4) for c in co))
            if not near:
                out.append(tuple(plain[l]))
                continue
            was, n = max(near, key=lambda k: abs(k[0].dot(face.normal)))
            out.append(tuple(n if n.dot(face.normal) > 0 else -n))
    me.normals_split_custom_set(out)


# ── The front ────────────────────────────────────────────────────────────────
# Its shape is measured on the model: how far out the skin is, all round, from a line inside the engine bay.

body, slots = load("body")
main = max(islands(body), key=len)
hood = next(i for i in islands(body) if len(i) == 222)
lights, light_slots = load("frontlights")
lens = [f for f in lights.faces if light_slots[f.material_index] == "klosz" and f.calc_area() > 1e-4 and abs(f.calc_center_median().x) < 2.2]

AT = 1.12
verts, tris, owner = [], [], []
for faces, who in ((main, "main"), (hood, "hood"), (lens, "lens")):
    for f in faces:
        if who == "main" and slots[f.material_index] != "main_paint.001":
            continue
        k = len(verts)
        verts += [v.co.copy() for v in f.verts]
        tris.append(tuple(range(k, k + len(f.verts))))
        owner.append(who)
tree = BVHTree.FromPolygons(verts, tris)

inside = lambda y, z, box: box[0] < y < box[1] and box[2] < z < box[3]
OPENINGS = [(-1, 0.47, 0.555, 0.835), (-1, 0.66, 0.225, 0.440), (0.55, 0.90, 0.20, 0.505)]  # EU grilles and fog lights
angles, heights = np.radians(np.arange(0, 104, 2.0)), np.arange(0.17, 0.975, 0.0175)
known, covered = [], np.zeros((len(angles), len(heights)))
for i, a in enumerate(angles):
    for j, z in enumerate(heights):
        out = Vector((math.cos(a), math.sin(a), 0))
        hit, _, face, _ = tree.ray_cast(Vector((AT, 0, z)) + out * 2, -out)
        if hit is None or (hit - Vector((AT, 0, z))).length < 0.45:
            continue
        if any(inside(hit.y, hit.z, b) for b in OPENINGS) or hit.x < 1.35:
            continue
        if owner[face] == "hood" or (owner[face] == "main" and hit.x < SEAM):
            covered[i, j] = 1
        if z > 0.215:
            known.append((a, z, (hit - Vector((AT, 0, z))).length))
# Below the wings the skirt drops nearly straight from the skin above it.
for a in angles:
    here = [d for b, z, d in known if b == a and 0.50 < z < 0.60]
    if here and (a > 0.62):
        known = [k for k in known if not (k[0] == a and k[1] < 0.50)]
        known += [(a, z, np.mean(here) - tuck) for z, tuck in ((0.18, 0.030), (0.24, 0.014), (0.31, 0.010), (0.38, 0.006), (0.45, 0.001))]
known = np.array(known)
print("@@ measured", len(known), "of", covered.size)

# A smooth sheet through what was measured, across the openings too.
spread = lambda a, z: np.stack([np.asarray(a, float), np.asarray(z, float) * 1.7], -1)


def bend(d2):
    return 0.5 * d2 * np.log(np.maximum(d2, 1e-12))


near = known[known[:, 0] < 0.5] * [-1, 1, 1]
data = np.concatenate([known, near])
q = spread(data[:, 0], data[:, 1])
n = len(q)
K = bend(((q[:, None] - q[None]) ** 2).sum(-1)) + np.eye(n) * 2.5e-4
P = np.concatenate([np.ones((n, 1)), q], 1)
full = np.block([[K, P], [P.T, np.zeros((3, 3))]])
weights = np.linalg.solve(full, np.concatenate([data[:, 2], np.zeros(3)]))
A, Z = np.linspace(-0.1, 1.85, 240), np.linspace(0.13, 1.0, 180)
g = spread(*np.meshgrid(A, Z, indexing="ij")).reshape(-1, 2)
sheet = np.concatenate([bend(((part[:, None] - q[None]) ** 2).sum(-1)) @ weights[:n] + weights[n] + part @ weights[n + 1:] for part in np.array_split(g, 40)]).reshape(240, 180)


def soften(m, times):
    for _ in range(times):
        for ax in (0, 1):
            m = (np.take(m, np.r_[0, 0:m.shape[ax] - 1], ax) + 2 * m + np.take(m, np.r_[1:m.shape[ax], m.shape[ax] - 1], ax)) / 4
    return m


def read(grid, a, z, ga=A, gz=Z):
    u, v = np.clip((a - ga[0]) / (ga[1] - ga[0]), 0, len(ga) - 1.001), np.clip((z - gz[0]) / (gz[1] - gz[0]), 0, len(gz) - 1.001)
    i, j = u.astype(int), v.astype(int)
    u, v = u - i, v - j
    return (grid[i, j] * (1 - u) + grid[i + 1, j] * u) * (1 - v) + (grid[i, j + 1] * (1 - u) + grid[i + 1, j + 1] * u) * v


sheet = soften(sheet, 6)
# It slips a few millimetres under the bonnet and the wings.
under = soften(np.array([[read(covered, np.array(abs(a)), np.array(z), angles, heights) for z in Z] for a in A]), 3)
LOW, HIGH, BACK = 0.185, 0.955, 1.30


def front(p, us=True):
    x, y, z = p
    a = np.arctan2(np.abs(y), x - AT)
    out = read(sheet, a, z) - 0.0045 * read(under, a, z)
    if us:
        s = np.abs(y)
        # The US bumper: a firm lip under the big grille, and a fold running out from its upper corners.
        out = out + 0.020 * bump(z, 0.232, 0.026) * np.exp(-((s / 0.70) ** 6))
        out = out - 0.010 * bump(z, 0.300, 0.030) * bump(s, 0.74, 0.07)
        out = out + 0.012 * bump(z, 0.545, 0.050) * np.exp(-((s / 0.62) ** 4))
    skin = np.hypot(x - AT, y) - out
    return np.maximum(np.maximum(skin, z - HIGH), np.maximum(LOW - z, BACK - x))


skin = solid("front", front, (1.2, -1.05, 0.12), (2.45, 1.05, 1.02), 0.022, "paint")
fewer(skin, 0.6)
onto(skin, front)
new = Skin(hollow(skin, front))
new.gap([prism([(1.0, 0.0), (2.7, 0.0), (2.7, LOW + 0.012), (1.0, LOW + 0.012)], "y", -1.3, 1.3)])
new.gap([prism([(1.0, 0.0), (SEAM, 0.0), (SEAM, 0.715), (1.0, 0.715)], "y", -1.2, 1.2)])  # the wheel's room

both = lambda shape, axis, lo, hi: [prism(shape, axis, lo, hi), prism(mirrored(shape), axis, lo, hi)]
LAMP = rounded([(0.400, 0.742, 1), (0.47, 0.706), (0.545, 0.666), (0.63, 0.655), (0.72, 0.700), (0.800, 0.772), (0.868, 0.868, 1), (0.80, 0.884), (0.62, 0.850), (0.48, 0.805)], 2)
BOWL = rounded([(0.600, 0.672), (0.660, 0.676), (0.735, 0.730), (0.798, 0.800), (0.796, 0.846), (0.640, 0.822), (0.530, 0.785), (0.556, 0.716)], 2)
for s in (1, -1):
    box = lambda: prism([(s * u, v) for u, v in LAMP], "x", 1.50, 2.6)
    for name, mat, shape in (("amber", "amber", [(0.785, 0.55), (0.98, 0.55), (0.98, 1.0), (0.822, 1.0)]), ("bowl", "lamp-dark", BOWL)):
        t, k = box(), prism([(s * u, v) for u, v in shape], "x", 1.4, 2.7)
        cut(t, k, "INTERSECT")
        drop(k)
        new.take(name, [t], mat, 0.002)
    new.take("lamp", [box()], "lamp", 0.003)
GRILLE = [(0.398, 0.740, 1), (0.392, 0.800), (0.20, 0.822), (0, 0.826), (-0.20, 0.822), (-0.392, 0.800), (-0.398, 0.740, 1), (-0.17, 0.716), (-0.09, 0.672), (0, 0.656), (0.09, 0.672), (0.17, 0.716)]
new.take("grille", [prism(rounded(GRILLE, 2), "x", 1.9, 2.6)], "trim", 0.010)
new.take("plate-bar", [prism(rounded([(0.455, 0.560), (0.535, 0.462, 1), (-0.535, 0.462, 1), (-0.455, 0.560)], 2, 0.12), "x", 1.9, 2.6)], "trim", 0.004)
MOUTH = rounded([(0.535, 0.460, 1), (0.622, 0.322), (0.560, 0.286), (0, 0.270), (-0.560, 0.286), (-0.622, 0.322), (-0.535, 0.460, 1)], 2, 0.15)
new.take("mouth", [prism(MOUTH, "x", 1.9, 2.6)], "under", 0.012)
new.take("vent", both(rounded([(0.690, 0.425), (0.846, 0.455), (0.838, 0.362), (0.755, 0.332)], 2, 0.16), "x", 1.6, 2.6), "under", 0.010)
new.parts.append(new.shell)
for ob in new.parts:
    finish(ob, front)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        a = math.atan2(abs(c.y), c.x - AT)
        if c.z < LOW + 0.004 or c.z > HIGH - 0.004 or c.x < BACK + 0.004 or read(under, np.array(a), np.array(c.z)) > 0.985:
            kill.append(f)
    # Deleting keeps the shading of what is left.
    bm.faces.index_update()
    lost = {f.index for f in kill}
    normals = [tuple(n.vector) for n in ob.data.corner_normals]
    loops = [normals[l] for face in ob.data.polygons if face.index not in lost for l in face.loop_indices]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    if len(ob.data.loops):
        ob.data.normals_split_custom_set(loops)



def reach(y, z):
    """How far forward the new front is here."""
    lo, hi = AT, 2.6
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if front(np.array([[mid], [y], [z]], float))[0] < 0 else (lo, mid)
    return lo


bits = []


def slat(z, a, b, mat, h=0.005, out=0.0):
    ys = np.linspace(a, b, 13)
    bits.append(bar("slat", [((reach(y, z) + out - 0.010, y, z), (1, 0, 0), (0, 0, 1)) for y in ys], 0.007, h, mat))


for z, half in ((0.426, 0.550), (0.391, 0.574), (0.356, 0.596), (0.321, 0.606)):
    slat(z, -half, half, "trim")
slat(0.776, -0.375, 0.375, "trim", 0.006, 0.004)
slat(0.748, -0.330, 0.330, "trim", 0.004, 0.003)
for s in (1, -1):
    for z, a, b in ((0.427, 0.706, 0.838), (0.402, 0.716, 0.836), (0.377, 0.730, 0.834)):
        slat(z, s * a, s * b, "trim", 0.004)
    for y, z, r in ((0.700, 0.758, 0.036), (0.515, 0.738, 0.027)):
        x = reach(y, z)
        g, _ = slope(front, np.array([[x], [s * y], [z]]))
        face = (g / np.linalg.norm(g)).ravel()
        depth = lambda p, n=face: p[0] * n[0] + p[1] * n[1] + p[2] * n[2]
        away = lambda p, n=face: np.sqrt(np.maximum((p * p).sum(0) - depth(p) ** 2, 0))
        c = np.array([x, s * y, z]) + face * 0.0015
        bits.append(blob("ring", lambda p, r=r, d=depth, w=away: np.sqrt((w(p) - r) ** 2 + d(p) ** 2) - 0.004, c, (0.05, 0.05, 0.05), 0.0055, "chrome"))
        bits.append(blob("eye", lambda p, r=r, d=depth, w=away: (np.sqrt((w(p) / r) ** 2 + (d(p) / 0.008) ** 2) - 1) * 0.008, c, (0.05, 0.05, 0.05), 0.0065, "glass"))
    path = smooth([(0.415, 0.741), (0.47, 0.715), (0.545, 0.676), (0.63, 0.665), (0.715, 0.707), (0.775, 0.762)], 18)
    bits.append(bar("lamp-edge", [((reach(y, z) - 0.001, s * y, z), (1, 0, 0), (0, 0, 1)) for y, z in path], 0.004, 0.005, "chrome"))
for ob in bits:
    if ob.name.split(".")[0] in ("slat", "lamp-edge"):
        shade(ob, 20)
drop(src.pop("frontlights"))
lights.free()

# ── The rest of the body ─────────────────────────────────────────────────────

cutting = bmesh.ops.bisect_plane(body, geom=main + list({e for f in main for e in f.edges}) + list({v for f in main for v in f.verts}), plane_co=(SEAM, 0, 0), plane_no=(1, 0, 0))
# The black strip along the bottom of the back bumper.
VALANCE = [((0, 0, 0.375), (0, 0, 1)), ((0, 0.70, 0.375), (0, 0.80, 0.6)), ((0, -0.70, 0.375), (0, -0.80, 0.6))]
for co, no in VALANCE:
    near = [f for f in body.faces if f.calc_center_median().x < -1.95 and f.calc_center_median().z < 0.60]
    bmesh.ops.bisect_plane(body, geom=near + list({e for f in near for e in f.edges}) + list({v for f in near for v in f.verts}), plane_co=co, plane_no=no)
gone = []
for isle in list(islands(body)):
    lo, hi = box_of(isle)
    if len(isle) > 1500:
        for f in isle:
            c = f.calc_center_median()
            if c.x > SEAM and c.z < 0.98 and slots[f.material_index] != "invisible_dark":
                gone.append(f)
    elif lo[0] > 1.8 and hi[2] < 0.86 and not (len(isle) == 136):
        gone += isle  # EU grilles, fog lights and their frames
    elif hi[0] < -2.06 and lo[2] > 0.97 and hi[1] - lo[1] < 0.045:
        gone += isle  # the letters on the boot
bmesh.ops.delete(body, geom=gone, context="FACES")
for isle in list(islands(body)):
    if len(isle) == 136:  # the badge that is part of the model, a size down, in the dip of the new grille
        lo, hi = box_of(isle)
        c = Vector((lo + hi) / 2)
        to = Vector((reach(0, 0.728) + 0.006, 0, 0.728))
        for v in {v for f in isle for v in f.verts}:
            v.co = to + (v.co - c) * 0.72
face_out(body)


# ── Behind: the US lamps ─────────────────────────────────────────────────────
# Seen from straight behind, as heights over the distance from the middle of the car. A red edge along the top,
# clear glass under it that narrows toward the middle, red below, and a thin black seal all round.

line = lambda *pts: (lambda y, p=np.array(sorted(pts), float): float(np.interp(y, p[:, 0], p[:, 1])))
SEAM_BACK = 0.655  # where the lamp on the boot meets the one on the wing
TOP = line((0.325, 0.876), (0.375, 0.892), (0.45, 0.916), (0.55, 0.941), (0.655, 0.962), (0.78, 0.974), (0.95, 0.978))
LOW_EDGE = line((0.325, 0.868), (0.375, 0.872), (0.45, 0.862), (0.52, 0.838), (0.58, 0.808), (0.655, 0.768), (0.72, 0.778), (0.80, 0.796), (0.95, 0.830))
GLASS_TOP = lambda y: TOP(y) - 0.019
GLASS_LOW = line((0.375, 0.890), (0.43, 0.884), (0.54, 0.884), (0.655, 0.882), (0.656, 0.872), (0.80, 0.876), (0.95, 0.884))
REAR = lambda c: c.x < -1.72 and 0.28 < abs(c.y) and 0.74 < c.z < 1.0


def finer(bm, where, size):
    """Splits what is there until no edge is longer than this."""
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if where(f.calc_center_median())])
    for _ in range(7):
        long = [e for e in bm.edges if e.calc_length() > size and any(where(f.calc_center_median()) for f in e.link_faces)]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])


def score(bm, where, curve, stops):
    """Cuts the panels along a line, so a colour can end on it cleanly."""
    for s in (1, -1):
        for a, b in zip(stops, stops[1:]):
            p, q = Vector((0, s * a, curve(a))), Vector((0, s * b, curve(b)))
            no = Vector((1, 0, 0)).cross(q - p).normalized()
            near = [f for f in bm.faces if where(f.calc_center_median()) and min(v.co.y * s for v in f.verts) < b and max(v.co.y * s for v in f.verts) > a]
            bmesh.ops.bisect_plane(bm, geom=near + list({e for f in near for e in f.edges}) + list({v for f in near for v in f.verts}), plane_co=p, plane_no=no, dist=2e-4)


STOPS = [0.32, 0.345, 0.37, 0.41, 0.45, 0.485, 0.52, 0.55, 0.58, 0.615, 0.655, 0.69, 0.72, 0.76, 0.80, 0.87, 0.95]
SEAL = 0.0065
for shape in (TOP, lambda y: TOP(y) - SEAL, GLASS_TOP, GLASS_LOW, LOW_EDGE, lambda y: LOW_EDGE(y) + SEAL):
    score(body, REAR, shape, STOPS)


def lamp_kind(c):
    y = abs(c.y)
    if y < 0.33 or c.z > TOP(y) or c.z < LOW_EDGE(y):
        return "paint"
    if c.z > TOP(y) - SEAL or c.z < LOW_EDGE(y) + SEAL:
        return "trim"
    return "clear" if GLASS_LOW(y) < c.z < GLASS_TOP(y) else "red"


# ── What his has been through ────────────────────────────────────────────────

BUMPER = lambda c: c.x < -1.95 and 0.42 < c.z < 0.80 and abs(c.y) < 0.86
BOOT = lambda c: c.x < -1.80 and 0.80 <= c.z < 1.12 and -0.56 < c.y < 0.30
DOOR = lambda c: -0.85 < c.x < -0.24 and c.y > 0.70 and 0.36 < c.z < 0.82


def noise(p, size, seed=0):
    from mathutils import noise as n
    return n.noise(Vector((p.x / size + seed, p.y / size, p.z / size)))


def knocks(p):
    """How far each point is pushed in, in metres."""
    y, z, d = p.y, p.z, 0.0
    if DOOR(p):
        d += 0.020 * bump(p.x, -0.46, 0.15) * bump(z, 0.60, 0.085)
        return Vector((0, -d, 0))
    if p.x > -1.80:
        return Vector()
    # The boot: one hollow beside the badge, with a hard crease under it.
    r = math.hypot((y + 0.235) / 0.155, (z - 0.985) / 0.062)
    d += 0.046 * math.exp(-r ** 3)
    d += 0.012 * bump(y, -0.06, 0.10) * bump(z, 0.925, 0.020)
    d += 0.018 * bump(y, -0.16, 0.10) * bump(z, 0.890, 0.013)
    # The bumper: its shelf crushed in from the left to past the middle, and two buckles below.
    across = 1 / (1 + math.exp((abs(y - 0.06) - 0.47) / 0.055))
    d += 0.050 * across * bump(z, 0.628, 0.032) * (1 + 0.55 * noise(p, 0.10))
    d += 0.030 * bump(y, 0.02, 0.055) * bump(z, 0.545, 0.045) + 0.020 * bump(y, -0.27, 0.07) * bump(z, 0.550, 0.045) + 0.018 * bump(y, 0.42, 0.06) * bump(z, 0.560, 0.050)
    d -= 0.014 * bump(y, 0.21, 0.075) * bump(z, 0.540, 0.045) + 0.012 * bump(y, -0.13, 0.065) * bump(z, 0.540, 0.045)
    return Vector((d, 0, -0.35 * d if 0.57 < z < 0.70 else 0))


def bare(c):
    """Where the paint has come off, down to the grey under it."""
    if c.x > -1.95 or not 0.50 < c.z < 0.76:
        return False
    rough = noise(c, 0.055, 3) + 0.55 * noise(c, 0.021, 9)
    shelf = bump(c.y, 0.10, 0.36) * bump(c.z, 0.612, 0.020)
    corner = 1.05 * bump(c.y, 0.60, 0.060) * bump(c.z, 0.640, 0.036)
    low = 0.95 * bump(c.y, 0.40, 0.13) * bump(c.z, 0.572, 0.012)
    chip = 0.9 * bump(c.y, 0.78, 0.022) * bump(c.z, 0.700, 0.012)
    return max(shelf, corner, low, chip) + 0.50 * rough > 0.60


PUSHED = {}  # where each point of the damaged panels ended up: where it was
if HIS:
    skin = src["body"].data
    skin.calc_loop_triangles()
    corner = [n.vector.copy() for n in skin.corner_normals]
    skin_tris = [(tuple(t.vertices), tuple(t.loops)) for t in skin.loop_triangles]
    skin_tree = BVHTree.FromPolygons([v.co.copy() for v in skin.vertices], [t[0] for t in skin_tris])
    skin_at = [v.co.copy() for v in skin.vertices]
    finer(body, BUMPER, 0.020)
    finer(body, lambda c: c.x < -1.95 and 0.54 < c.z < 0.69 and -0.45 < c.y < 0.72, 0.011)
    finer(body, BOOT, 0.026)
    finer(body, DOOR, 0.060)
    for v in body.verts:
        if BUMPER(v.co) or BOOT(v.co) or DOOR(v.co):
            was = v.co.copy()
            v.co += knocks(was)
            PUSHED[tuple(round(c, 5) for c in v.co)] = was


def pushed_normal(p, facing):
    """The panel's own smooth shading at p, turned by the dent. Cutting it finer would leave it faceted."""
    best = None
    for at, _, i, _ in skin_tree.find_nearest_range(p, 0.004) or [skin_tree.find_nearest(p)]:
        vs, ls = skin_tris[i]
        a, b, c = (skin_at[k] for k in vs)
        flat = (b - a).cross(c - a)
        if flat.length < 1e-12:
            continue
        s = np.linalg.lstsq(np.array([[*a, 1], [*b, 1], [*c, 1]]).T, np.array([*at, 1]), rcond=None)[0]
        n = sum((corner[l] * float(k) for l, k in zip(ls, s)), Vector())
        fit = abs(flat.normalized().dot(facing)) - (at - p).length * 60
        if n.length > 1e-6 and (best is None or fit > best[0]):
            best = fit, n.normalized()
    if best is None:
        return facing
    n = best[1] if best[1].dot(facing) > 0 else -best[1]
    here, e = knocks(p), 0.003
    turn = np.eye(3)
    for k in range(3):
        step = Vector([e * (j == k) for j in range(3)])
        turn[:, k] += np.array((knocks(p + step) - knocks(p - step)) / (2 * e))
    out = Vector(np.linalg.solve(turn.T, np.array(n))).normalized() if abs(np.linalg.det(turn)) > 0.1 else n
    return out if out.dot(facing) > 0 else facing


def body_kind(slot, f):
    c = f.calc_center_median()
    if REAR(c) and slot in ("Material.005", "Material.003", "main_paint.001", "main_paint", "klosz") and f.normal.x < 0.35:
        return lamp_kind(c)
    if slot in ("main_paint.001", "main_paint", "Material.005") and c.x < -2.0 and all((c - Vector(co)).dot(Vector(no)) < 0 for co, no in VALANCE):
        return "trim"
    if HIS and slot == "main_paint.001" and bare(c):
        return "primer"
    if slot == "main_paint.001":
        return "paint"
    if slot == "main_paint":
        return "paint" if c.x < -1.9 and (c.z < 0.93 or abs(c.y) > 0.07) else "chrome"
    if slot == "Material.005":
        return "red" if c.z > 0.5 else "paint"
    return {"Material.003": "clear", "plastic1": "trim", "klosz": "paint", "invisible_dark": "under", "fabric_high": "inside-light", "car_plastic_grainy_gray": "inside-light", "miror": "chrome"}[slot]


save("body", body, slots, body_kind)
shade(src["body"], 38)
as_made("body")

bm, sl = load("windows")
face_out(bm)
save("windows", bm, sl, lambda slot, f: "window")
shade(src["windows"], 60)
as_made("windows")

# ── Inside ───────────────────────────────────────────────────────────────────
# The model's dashboard is the European one: two dials, a screen, automatic air and a start button. Those come
# off, and his go where they were. Pieces are found by the box they sit in: from and to, in x, y and z.

INSIDE = {"leather": "inside-seat", "seat_fabric": "inside-seat", "dark_plastic_grainy": "inside-dark", "main_paint": "inside-silver", "Material.019": "inside-red", "M_dashboard": "dash", "M_dashboard.001": "inside-dark",
          "M_Steering_wheel": "steering", "screen": "inside-gloss", "smal_screen": "inside-gloss", "fabric_high": "inside-light", "car_plastic_grainy_gray": "inside-light", "miror": "chrome", "klosz": "lamp",
          "carpet.002": "inside-floor", "carpet": "inside-floor", "belts": "inside-dark", "Material.016": "inside-dark", "Material.020": "inside-dark", "Material.021": "inside-dark", "Material.026": "inside-dark"}
HUB = Vector((0.60, 0.38, 0.89))  # the middle of the steering wheel


def within(lo, hi, box):
    return all(lo[i] >= box[i] - 0.004 and hi[i] <= box[i + 3] + 0.004 for i in range(3))


OFF = {
    "dashboard": [(0.835, 0.20, 0.85, 0.90, 0.55, 1.02), (0.49, -0.07, 0.53, 0.66, 0.05, 0.545)],  # dials; old gear plate
    "dashboard.001": [(0.70, -0.24, 0.78, 0.735, 0.08, 0.89), (0.73, 0.15, 0.77, 0.75, 0.22, 0.84), (0.74, -0.35, 0.93, 0.76, -0.25, 0.98),
                      (0.715, -0.19, 0.655, 0.745, 0.08, 0.725), (0.45, -0.08, 0.53, 0.66, 0.07, 0.55), (0.34, -0.07, 0.53, 0.40, 0.01, 0.55), (0.71, 0.07, 0.80, 0.75, 0.13, 0.86)],
}
TO = {  # what a piece is made of, when its own material doesn't say
    "dashboard": [((0.60, -0.03, 0.61, 0.68, 0.02, 0.70), "inside-dark")],
    "dashboard.001": [((0.72, -0.385, 0.765, 0.775, 0.182, 0.935), "inside-gloss"), ((0.73, -0.35, 0.63, 0.845, 0.135, 0.765), "inside-dark")],
    "furniture": [((-0.17, -0.10, 0.52, 0.16, 0.10, 0.71), "inside-dark"), ((-1.13, 0.66, 0.63, 0.27, 0.80, 0.75), "inside-dark"), ((-1.13, -0.80, 0.63, 0.27, -0.66, 0.75), "inside-dark"),
                  ((-0.48, -0.67, 0.22, 0.93, 0.67, 0.31), "inside-floor")],
    "interior1": [((-1.25, 0.66, 0.915, -0.41, 0.76, 1.02), "inside-silver"), ((-1.25, -0.76, 0.915, -0.41, -0.66, 1.02), "inside-silver"), ((-0.14, 0.69, 0.915, 0.53, 0.77, 0.95), "inside-silver"), ((-0.14, -0.77, 0.915, 0.53, -0.69, 0.95), "inside-silver"),
                  ((-0.66, 0.66, 0.60, 0.63, 0.80, 0.975), "inside-dark"), ((-0.66, -0.80, 0.60, 0.63, -0.66, 0.975), "inside-dark"), ((-0.33, -0.81, 0.93, 0.05, 0.81, 1.39), "inside-light")],
}
# The pale part of each seat: the cushion, and the lower two thirds of the back.
PALE = [(-0.18, 0.17, 0.39, 0.45, 0.58, 0.58), (-0.18, -0.58, 0.39, 0.45, -0.17, 0.58), (-0.34, 0.23, 0.50, -0.05, 0.54, 1.07), (-0.34, -0.54, 0.50, -0.05, -0.23, 1.07)]
KEEP = {"dashboard": 0.6, "dashboard.001": 0.6, "furniture": 0.42, "interior1": 0.30, "interior_front": 0.42, "steering_wheel": 0.62}

rays = []  # what the new pieces are laid against, before anything is taken off
for name in KEEP:
    me = src[name].data
    k = len(rays) and sum(len(v) for v, _ in rays)
    rays.append(([v.co.copy() for v in me.vertices], [tuple(i + k for i in p.vertices) for p in me.polygons]))
felt = BVHTree.FromPolygons([v for vs, _ in rays for v in vs], [f for _, fs in rays for f in fs])

for name, ratio in KEEP.items():
    bm, sl = load(name)
    if name == "furniture":
        for co, no in (((-0.2, 0, 0.900), (0.25, 0, 1)), ((-1.1, 0, 0.900), (0.25, 0, 1))):
            near = [f for f in bm.faces if abs(f.calc_center_median().x - co[0]) < 0.2 and 0.6 < f.calc_center_median().z < 1.1]
            bmesh.ops.bisect_plane(bm, geom=near + list({e for f in near for e in f.edges}) + list({v for f in near for v in f.verts}), plane_co=co, plane_no=no)
    said, gone = {}, []
    for isle in list(islands(bm)):
        lo, hi = box_of(isle)
        if any(within(lo, hi, b) for b in OFF.get(name, [])):
            gone += isle
            continue
        kind = next((k for b, k in TO.get(name, []) if within(lo, hi, b)), None)
        pale = name == "furniture" and any(within(lo, hi, b) for b in PALE)
        for f in isle:
            c = f.calc_center_median()
            if kind:
                said[f] = kind
            elif pale and c.z < 0.900 - 0.25 * (c.x + 0.2) or name == "furniture" and sl[f.material_index] == "seat_fabric" and c.x < -0.42 and c.z < 0.900 - 0.25 * (c.x + 1.1):
                said[f] = "inside-seat-light"
            elif name == "steering_wheel" and len(isle) > 1500 and sl[f.material_index] == "M_Steering_wheel" and (c - HUB).length > 0.158:
                said[f] = "inside-rim"
            elif name == "steering_wheel" and sl[f.material_index] == "main_paint" and hi[2] - lo[2] < 0.06:
                said[f] = "chrome"  # the badge
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Cut along the seams between two cloths, or making it lighter would pull them crooked.
    seam = [e for e in bm.edges if len(e.link_faces) == 2 and said.get(e.link_faces[0]) != said.get(e.link_faces[1])]
    said = {f.index: k for f, k in said.items() if f.is_valid} if not bm.faces.index_update() else {}
    bmesh.ops.split_edges(bm, edges=seam)
    save(name, bm, sl, lambda slot, f: said.get(f.index) or INSIDE.get(slot, "inside-dark"))
    fewer(src[name], ratio)
    shade(src[name], 45)
drop(src.pop("dashboard.002"))

PICTURE = (1440, 960)


def laid(name, corners, px, mat="inside-dials", lift=0.003, look=Vector((1, 0, 0)), most=0.6):
    """A flat piece laid on what is there. corners: from and to across, then up, as he sees it. px: its part of the drawing."""
    (u0, u1), (v0, v1) = corners
    down = abs(look.z) > 0.5
    hits = []
    for u in np.linspace(u0, u1, 9):
        for v in np.linspace(v0, v1, 7):
            at = Vector((v, u, 1.0)) if down else Vector((0.45, u, v))
            hit, *_ = felt.ray_cast(at, look, most)
            if hit:
                hits.append(hit)
    h = np.array(hits)
    # A plane through what was hit, moved out to the nearest of it.
    if down:
        fit = np.linalg.lstsq(np.c_[h[:, 0], h[:, 1], np.ones(len(h))], h[:, 2], rcond=None)[0]
        rest = np.percentile(h[:, 2] - h @ np.array([fit[0], fit[1], 0]), 90) + lift
        spot = lambda u, v: (v, u, fit[0] * v + fit[1] * u + rest)
    else:
        fit = np.linalg.lstsq(np.c_[h[:, 1], h[:, 2], np.ones(len(h))], h[:, 0], rcond=None)[0]
        rest = np.percentile(h[:, 0] - h @ np.array([0, fit[0], fit[1]]), 10) - lift
        spot = lambda u, v: (fit[0] * u + fit[1] * v + rest, u, v)
    print("@@ laid", name, len(h), np.round(fit, 3), round(float(rest), 3))
    return flat_piece(name, [spot(u0, v0), spot(u1, v0), spot(u1, v1), spot(u0, v1)], px, mat)


def flat_piece(name, four, px, mat="inside-dials"):
    ob = put(name, four, [(0, 1, 2, 3)], mat)
    x, y, w, h = px or (0, 0, *PICTURE)
    uv = ob.data.uv_layers.new(name="UVMap")
    for loop, (a, b) in zip(uv.data, ((0, 1), (1, 1), (1, 0), (0, 0))):
        loop.uv = ((x + a * w) / PICTURE[0], 1 - (y + b * h) / PICTURE[1])
    return ob


def ring(name, centre, across, up, r, thick, mat, n=40):
    """A round hoop facing the driver."""
    c, a, b = Vector(centre), Vector(across).normalized(), Vector(up).normalized()
    out = a.cross(b)
    v, f, k = [], [], 6
    for i in range(n):
        t = 2 * math.pi * i / n
        d = a * math.cos(t) + b * math.sin(t)
        v += [c + d * (r + thick * math.cos(s)) + out * thick * math.sin(s) for s in np.linspace(0, 2 * math.pi, k, endpoint=False)]
        f += [(i * k + j, i * k + (j + 1) % k, (i + 1) % n * k + (j + 1) % k, (i + 1) % n * k + j) for j in range(k)]
    ob = put(name, v, f, mat)
    outward(ob)
    shade(ob, 80)
    return ob


def drum(name, centre, across, up, r, deep, px, side="inside-silver"):
    """A round knob with a drawn face."""
    c, a, b = Vector(centre), Vector(across).normalized(), Vector(up).normalized()
    out, n = a.cross(b), 28
    rim = [a * math.cos(2 * math.pi * i / n) + b * math.sin(2 * math.pi * i / n) for i in range(n)]
    wall = put(name, [c + d * r * 1.06 for d in rim] + [c + d * r + out * deep for d in rim], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], side)
    shade(wall, 60)
    if out.dot(wall.data.polygons[0].normal) < -0.9:
        wall.data.flip_normals()
    face = put(name, [c + d * r + out * deep for d in rim], [tuple(range(n))], "inside-dials")
    if face.data.polygons[0].normal.dot(out) < 0:
        face.data.flip_normals()
    x, y, w, h = px
    uv = face.data.uv_layers.new(name="UVMap")
    for loop in face.data.loops:
        d = rim[loop.vertex_index]
        uv.data[loop.index].uv = ((x + w * (0.5 + 0.5 * d.dot(a))) / PICTURE[0], 1 - (y + h * (0.5 - 0.5 * d.dot(b))) / PICTURE[1])
    return [wall, face]


# He looks forward, so across, left to right, is toward -y.
RIGHT = Vector((0, -1, 0))
within_dash = []
UP = Vector((0.28, 0, 1)).normalized()  # the dials lean back this much
MID = Vector((0.862, 0.375, 0.946))
wide, tall = 0.345, 0.345 * 480 / 1080
dial = lambda px, py, out=0.0: MID + RIGHT * (px / 1080 - 0.5) * wide + UP * (0.5 - py / 480) * tall + RIGHT.cross(UP) * out
within_dash.append(flat_piece("dials", [dial(0, 480), dial(1080, 480), dial(1080, 0), dial(0, 0)], (0, 0, 1080, 480)))
for px, py, r, out in ((236, 262, 150, 0.003), (846, 300, 150, 0.003), (540, 236, 214, 0.006)):
    within_dash.append(ring("hoop", dial(px, py, out), RIGHT, UP, r / 1080 * wide, 0.0028, "chrome"))
# The page writes his mileage on this one.
odometer = flat_piece("odometer", [dial(486, 402, 0.002), dial(656, 402, 0.002), dial(656, 334, 0.002), dial(486, 334, 0.002)], None, "odometer")
within_dash.append(odometer)
within_dash.append(laid("radio", ((0.165, -0.262), (0.776, 0.926)), (0, 490, 1080, 400)))
within_dash.append(laid("gate", ((0.040, -0.058), (0.488, 0.640)), (1110, 0, 300, 440), look=Vector((0, 0, -1))))
within_dash.append(laid("clock", ((0.000, -0.098), (0.952, 0.994)), (1110, 450, 300, 130), lift=0.002))
for y, px in ((0.047, (1100, 590, 176, 176)), (-0.053, (1100, 775, 176, 176)), (-0.153, (1282, 775, 158.4, 158.4))):
    hit, no, *_ = felt.ray_cast(Vector((0.45, y, 0.69)), Vector((1, 0, 0)), 0.6)
    lean = Vector((0.30, 0, 1)).normalized()
    within_dash += drum("knob", Vector((hit.x + 0.010, y, 0.690)), RIGHT, lean, 0.034, 0.026, px)

# ── Plates and wheels ────────────────────────────────────────────────────────

bits.append(bar("plate", [((-2.238, y, 0.800), (1, 0, 0), (0.10, 0, 1)) for y in (-0.152, 0.152)], 0.004, 0.076, "plate"))
shade(bits[-1], 20)

# The name on the left of the boot and the lock on its right, laid on the panel.
tail = BVHTree.FromObject(src["body"], bpy.context.evaluated_depsgraph_get())


def behind(y, z):
    hit, no, *_ = tail.ray_cast(Vector((-3, y, z)), Vector((1, 0, 0)), 2)
    return hit, no


curve = bpy.data.curves.new("name", "FONT")
curve.body, curve.size, curve.extrude, curve.align_x, curve.align_y = "COROLLA", 0.034, 0.0015, "CENTER", "CENTER"
curve.resolution_u, curve.space_character = 2, 1.12
text = bpy.data.objects.new("name", curve)
flat = bpy.data.meshes.new_from_object(text)
wide_as = max(v.co.x for v in flat.vertices) - min(v.co.x for v in flat.vertices)
badge = []
# One flat plane through the panel there, so the letters stand straight.
feel = np.array([behind(y, z)[0] for y in np.linspace(0.32, 0.48, 7) for z in np.linspace(0.785, 0.815, 4)])
lean = np.linalg.lstsq(np.c_[feel[:, 1], feel[:, 2], np.ones(len(feel))], feel[:, 0], rcond=None)[0]
for v in flat.vertices:
    y, z = 0.40 - v.co.x * 0.165 / wide_as, 0.800 + v.co.y
    badge.append((lean[0] * y + lean[1] * z + lean[2] - 0.003 - v.co.z, y, z))
bits.append(put("name", badge, [tuple(f.vertices) for f in flat.polygons], "chrome"))
at, no = behind(-0.326, 0.822)
no = no if no.x < 0 else -no
side = Vector((0, -1, 0))
bits.append(ring("lock", at + no * 0.001, side, no.cross(side), 0.012, 0.0035, "chrome", 24))
bits.append(ring("lock", at + no * 0.001, side, no.cross(side), 0.004, 0.0035, "trim", 16))
on_axles(wheel(), AXLE, 0.795, 1.025)

car = join([o for o in [*src.values(), *new.parts, *bits, *within_dash] if len(o.data.polygons)])
car.name = "car"
bpy.context.view_layer.update()
size = verts_of(car)
print("@@", {"car": count(car), "wheel": count(bpy.data.objects["wheel-front-left"]), "all": sum(count(o) for o in kit.scene.objects if o.type == "MESH"), "materials": len(car.data.materials), "from": size.min(1).round(3).tolist(), "to": size.max(1).round(3).tolist()})
bpy.ops.export_scene.gltf(filepath=OUT, export_yup=True, export_apply=False, export_image_format="JPEG")
if SHOTS:
    pictures(SHOTS[0], SHOTS[1], SHOTS[2].split(",") if len(SHOTS) > 2 else None)
