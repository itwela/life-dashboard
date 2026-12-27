"""Turns "2014 Toyota Corolla E180 EU (with interior)" by armoredwave (CC BY 4.0,
sketchfab.com/3d-models/36f95efb0585464cae43a25a3b3392e8) toward the US 2014 Toyota Corolla LE, and makes it
light enough for a phone. The download itself is not in this repository.

  Blender -b --factory-startup --python-exit-code 1 -P scripts/garage/corolla.py -- source-model out.glb [shots-folder shop.hdr views]

Then:  node scripts/garage/shrink.mjs out.glb public/garage/corolla-le-2014.glb

What changes: a new front (lamps, slim upper grille, big lower grille, plain vents instead of fog lights),
15 inch wheels with five-spoke covers, US plates, no reflectors or chrome bar behind, silver paint,
and an inside with flat colours instead of 90 MB of pictures.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

SOURCE, OUT, *SHOTS = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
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
    "cloth": material("cloth", (0.115, 0.112, 0.108), 0, 0.95),
    "inside-dark": material("inside-dark", (0.020, 0.020, 0.022), 0, 0.7),
    "inside-light": material("inside-light", (0.30, 0.29, 0.27), 0, 0.9),
    "window": material("window", (0.02, 0.025, 0.028), 0, 0.05),
})
w = next(n for n in MAT["window"].node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
w["Alpha"].default_value = 0.42


def pictured(name, file, rough):
    m = material(name, (1, 1, 1), 0, rough)
    im = bpy.data.images.load(f"{SOURCE}/textures/{file}")
    im.scale(512, 512)
    im.pack()
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = im
    m.node_tree.links.new(t.outputs[0], next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    MAT[name] = m


pictured("dash", "corollaE180_dashboard_material_Albedo.png", 0.6)
pictured("steering", "CorollaE180_steering_wheel_Albedo.png", 0.6)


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
            near = own.get(tuple(round(c, 4) for c in me.vertices[me.loops[l].vertex_index].co))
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


def body_kind(slot, f):
    c = f.calc_center_median()
    if slot in ("main_paint.001", "main_paint", "Material.005") and c.x < -2.0 and all((c - Vector(co)).dot(Vector(no)) < 0 for co, no in VALANCE):
        return "trim"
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

# ── Inside: plain colours, and far fewer triangles. It is seen through tinted glass. ──

INSIDE = {"leather": "inside-dark", "seat_fabric": "cloth", "dark_plastic_grainy": "inside-dark", "main_paint": "inside-dark", "Material.019": "red", "M_dashboard": "dash", "M_dashboard.001": "under", "M_Steering_wheel": "steering",
          "screen": "glass", "smal_screen": "glass", "fabric_high": "cloth", "car_plastic_grainy_gray": "inside-light", "miror": "chrome", "klosz": "lamp", "carpet.002": "cloth", "belts": "inside-dark"}
for name, ratio in (("dashboard", 0.22), ("dashboard.001", 0.34), ("furniture", 0.24), ("interior1", 0.20), ("interior_front", 0.16), ("steering_wheel", 0.42)):
    bm, sl = load(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    save(name, bm, sl, lambda slot, f: INSIDE.get(slot, "inside-dark"))
    fewer(src[name], ratio)
    shade(src[name], 45)
drop(src.pop("dashboard.002"))

# ── Plates and wheels ────────────────────────────────────────────────────────

bits.append(bar("plate", [((-2.225, y, 0.800), (1, 0, 0), (0.10, 0, 1)) for y in (-0.152, 0.152)], 0.004, 0.076, "plate"))
shade(bits[-1], 20)
on_axles(wheel(), AXLE, 0.795, 1.025)

car = join([o for o in [*src.values(), *new.parts, *bits] if len(o.data.polygons)])
car.name = "car"
bpy.context.view_layer.update()
size = verts_of(car)
print("@@", {"car": count(car), "wheel": count(bpy.data.objects["wheel-front-left"]), "all": sum(count(o) for o in kit.scene.objects if o.type == "MESH"), "materials": len(car.data.materials), "from": size.min(1).round(3).tolist(), "to": size.max(1).round(3).tolist()})
bpy.ops.export_scene.gltf(filepath=OUT, export_yup=True, export_apply=False, export_image_format="JPEG")
if SHOTS:
    pictures(SHOTS[0], SHOTS[1], SHOTS[2].split(",") if len(SHOTS) > 2 else None)
