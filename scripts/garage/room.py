"""The shop the cars stand in: modelled here, lit in Cycles, and baked into two pictures so that the page
only has to show them. Once for the day, with the sun in the open bay, and once for the night.

  blender -b --factory-startup -P room.py -- <signs folder> <street .hdr> <a car .glb for the lift> <out folder> [quick]

Metres, x toward the car's nose, y to its left, z up, in the room's own frame: the page turns the whole
room a little round the car. Out: room.glb (parts "room", "street", "glow", "parked"), room-day/night.png and
floor-day/night.png. The floor's emblem is laid on by the page, so it stays sharp.
"""
import math
import random
import sys

import bpy
import numpy as np

SIGNS, SKY, PARKED, OUT, *REST = sys.argv[sys.argv.index("--") + 1:]
QUICK = bool(REST)
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# The shop's inside, and the piece of ground that is lit with it (the drive outside the bay as well).
X0, X1, Y0, Y1, TOP = -7.2, 8.2, -14.2, 7.6, 5.0
FLOOR = (-13.0, 8.2, -14.2, 7.6)

# ── Materials ──
mats = {}


def paint(name, colour=None, image=None, glow=0.0):
    if name in mats:
        return mats[name]
    m = mats[name] = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    end = n.new("ShaderNodeOutputMaterial")
    if glow:
        s = n.new("ShaderNodeEmission")
        s.inputs["Color"].default_value, s.inputs["Strength"].default_value = (*colour, 1), glow
    else:
        s = n.new("ShaderNodeBsdfDiffuse")
        if image:
            t, uv = n.new("ShaderNodeTexImage"), n.new("ShaderNodeUVMap")
            t.image, uv.uv_map = bpy.data.images.load(f"{SIGNS}/{image}.png"), "art"
            l.new(uv.outputs[0], t.inputs[0])
            l.new(t.outputs[0], s.inputs["Color"])
        else:
            s.inputs["Color"].default_value = (*colour, 1)
    l.new(s.outputs[0], end.inputs[0])
    return m


grey = lambda v: (v, v, v * 1.02)
WHITE, PALE, DARK, BLACK = paint("white", (0.74, 0.76, 0.76)), paint("pale", (0.52, 0.54, 0.55)), paint("dark", (0.035, 0.037, 0.042)), paint("black", (0.012, 0.012, 0.014))
RED, PIPE, STEEL = paint("red", (0.42, 0.018, 0.026)), paint("pipe", (0.36, 0.02, 0.02)), paint("steel", (0.30, 0.31, 0.33))
RUBBER, CARD, YELLOW, BLUE, RIM = paint("rubber", (0.016, 0.016, 0.018)), paint("card", (0.36, 0.22, 0.11)), paint("yellow", (0.62, 0.5, 0.04)), paint("blue", (0.05, 0.16, 0.45)), paint("rim", (0.20, 0.21, 0.23))
DRIVE, GREEN = paint("drive", (0.42, 0.40, 0.37)), paint("green", (0.05, 0.25, 0.12))

# ── Shapes ── `fine`: how much of the picture it gets, against a wall seen from the car.
things = []


def mesh(name, verts, faces, mat, art=None, fine=1.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    me.materials.append(mat)
    uv = me.uv_layers.new(name="art")
    if art:
        for poly in me.polygons:
            for k, i in enumerate(poly.loop_indices):
                uv.data[i].uv = art[k % len(art)]
    o["fine"] = fine
    things.append(o)
    return o


def box(x, y, z, sx, sy, sz, mat, fine=0.6, turn=0.0, skip=""):
    """A box standing on z. `skip`: sides nobody can see, by the way they face: n(orth, -y) s e w t(op) b."""
    c, s = math.cos(turn), math.sin(turn)
    v = [(x + (a * sx * c - b * sy * s) / 2, y + (a * sx * s + b * sy * c) / 2, z + h * sz) for h in (0, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    sides = {"b": (3, 2, 1, 0), "t": (4, 5, 6, 7), "n": (0, 1, 5, 4), "e": (1, 2, 6, 5), "s": (2, 3, 7, 6), "w": (3, 0, 4, 7)}
    return mesh("box", v, [f for k, f in sides.items() if k not in skip], mat, fine=fine)


def panel(a, b, c, d, mat, fine=1.0, art=True):
    """One flat piece, corners as seen from its front: bottom left, bottom right, top right, top left."""
    return mesh("panel", (a, b, c, d), [(0, 1, 2, 3)], mat, ((0, 0), (1, 0), (1, 1), (0, 1)) if art else None, fine)


def back(y, z, w, h, mat, off=0.03, fine=1.6):
    """Something flat on the wall behind the car. y is its middle, seen left to right as he faces it (-y to +y)."""
    x = X0 + off
    return panel((x, y - w / 2, z), (x, y + w / 2, z), (x, y + w / 2, z + h), (x, y - w / 2, z + h), mat, fine)


def tube(p, q, r, mat, sides=8, fine=0.4):
    p, q = np.array(p, float), np.array(q, float)
    d = (q - p) / np.linalg.norm(q - p)
    u = np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0))
    u /= np.linalg.norm(u)
    w = np.cross(d, u)
    ringed = [e + r * (math.cos(a) * u + math.sin(a) * w) for e in (p, q) for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    n = sides
    return mesh("tube", ringed, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], mat, fine=fine)


def tire(x, y, z, flat=True, r=0.33, w=0.21, turn=0.0, rim=None, sides=28):
    """Lying down, or standing with its hole toward +x turned by `turn`."""
    profile = [(r * 0.62, -w / 2), (r * 0.9, -w / 2), (r, -w * 0.36), (r, w * 0.36), (r * 0.9, w / 2), (r * 0.62, w / 2), (r * 0.6, 0)]
    v, f, m = [], [], len(profile)
    for i in range(sides):
        a = 2 * math.pi * i / sides
        for q, h in profile:
            p = np.array((math.cos(a) * q, math.sin(a) * q, h))
            if not flat:
                p = np.array((p[2], p[0], p[1]))
                p = np.array((p[0] * math.cos(turn) - p[1] * math.sin(turn), p[0] * math.sin(turn) + p[1] * math.cos(turn), p[2]))
            v.append(p + (x, y, z + (w / 2 if flat else r)))
    for i in range(sides):
        for k in range(m):
            a, b = i * m + k, i * m + (k + 1) % m
            c, d = ((i + 1) % sides) * m + (k + 1) % m, ((i + 1) % sides) * m + k
            f.append((a, d, c, b))
    o = mesh("tire", v, f, RUBBER, fine=0.7)
    for p in o.data.polygons:
        p.use_smooth = True
    if rim and not flat:
        for i in range(5):
            a = 2 * math.pi * i / 5
            c = np.array((0.0, 0.0, r * 0.6))
            e = np.array((0.0, math.cos(a), math.sin(a)))
            s = np.array((0.0, -math.sin(a), math.cos(a)))
            pts = [e * r * 0.05 + s * 0.035, e * r * 0.05 - s * 0.035, e * r * 0.63 - s * 0.055, e * r * 0.63 + s * 0.055]
            q = [((p[0] + w * 0.3) * math.cos(turn) - p[1] * math.sin(turn) + x, (p[0] + w * 0.3) * math.sin(turn) + p[1] * math.cos(turn) + y, p[2] + z + r) for p in pts]
            mesh("spoke", q, [(0, 1, 2, 3)], rim, fine=0.8)
    return o


# ── The wall behind the car ── from his left: lift, door, tool chest, two shutters, the open bay.
BAY, HIGH = (2.3, 6.3), 4.05
SHUT = ((-2.9, 1.1), (-7.3, -3.9))
walls = [(Y0, SHUT[1][0]), (SHUT[1][1], SHUT[0][0]), (SHUT[0][1], BAY[0]), (BAY[1], Y1)]
for a, b in walls:
    panel((X0, a, 0), (X0, b, 0), (X0, b, HIGH), (X0, a, HIGH), WHITE, art=False)
panel((X0, Y0, HIGH), (X0, Y1, HIGH), (X0, Y1, TOP), (X0, Y0, TOP), WHITE, art=False)
for a, b in SHUT:
    # Slats, set back in the frame.
    n = 34
    for i in range(n):
        z, h = HIGH * i / n, HIGH / n
        x = X0 - 0.22
        mesh("slat", [(x, a, z), (x, b, z), (x + 0.035, b, z + h * 0.55), (x + 0.035, a, z + h * 0.55), (x, b, z + h), (x, a, z + h)], [(0, 1, 2, 3), (3, 2, 4, 5)], DARK, fine=0.7)
for a, b in (*SHUT, BAY):
    for y, s in ((a, 1), (b, -1)):
        mesh("reveal", [(X0 - 0.3, y, 0), (X0, y, 0), (X0, y, HIGH), (X0 - 0.3, y, HIGH)], [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], PALE, fine=0.7)
        box(X0 + 0.05, y - s * 0.12, 0, 0.1, 0.24, HIGH + 0.12, PALE, 0.9, skip="wb")
        box(X0 + 0.13, y - s * 0.05, 0, 0.07, 0.07, HIGH, STEEL, 0.5, skip="wb")
    box(X0 + 0.05, (a + b) / 2, HIGH, 0.1, b - a + 0.48, 0.16, PALE, 0.7, skip="w")
    mesh("head", [(X0 - 0.3, a, HIGH), (X0 - 0.3, b, HIGH), (X0, b, HIGH), (X0, a, HIGH)], [(3, 2, 1, 0)], PALE, fine=0.4)
    tube((X0 + 0.24, a - 0.1, HIGH + 0.42), (X0 + 0.24, b + 0.1, HIGH + 0.42), 0.17, DARK, 12)
# Block courses, only just there.
for z in np.arange(0.6, TOP, 0.6):
    for a, b in walls:
        if z < HIGH:
            panel((X0 + 0.004, a, z), (X0 + 0.004, b, z), (X0 + 0.004, b, z + 0.012), (X0 + 0.004, a, z + 0.012), PALE, 0.5, False)
door = -8.85
back(door, 0, 0.98, 2.12, BLACK, 0.05)
for y in (-0.53, 0.53):
    box(X0 + 0.05, door + y, 0, 0.1, 0.09, 2.2, PALE, 0.8, skip="wb")
box(X0 + 0.05, door, 2.12, 0.1, 1.15, 0.1, PALE, 0.8, skip="w")
box(X0 + 0.1, door - 0.36, 1.0, 0.08, 0.12, 0.03, STEEL, 0.6)
back(door + 0.1, 2.42, 0.5, 0.35, paint("notice", image="notice-red"), fine=3)
back(-10.6, 3.2, 2.5, 0.78, paint("plate", image="plate"), fine=2.2)
tube((X0, -7.75, 2.95), (X0 + 0.1, -7.75, 2.95), 0.19, DARK, 20, 1.0)
tube((X0 + 0.1, -7.75, 2.95), (X0 + 0.13, -7.75, 2.95), 0.1, RED, 16, 1.0)
box(X0 + 0.08, -7.75, 0.9, 0.16, 0.2, 0.55, RED, 0.8)
tube((X0 + 0.03, 1.65, 0.9), (X0 + 0.03, 1.65, TOP), 0.025, STEEL, 6)
box(X0 + 0.06, 1.65, 1.2, 0.1, 0.16, 0.24, STEEL, 0.8)
box(X0 + 0.06, 1.72, 3.6, 0.1, 0.17, 0.17, RED, 0.8)
tube((X0 + 0.03, -3.4, 1.4), (X0 + 0.03, -3.4, TOP), 0.025, STEEL, 6)
box(X0 + 0.06, -3.4, 1.3, 0.1, 0.14, 0.2, DARK, 0.8)


def chest(x, y, w, h, turn=0.0, mat=DARK, rows=6):
    """A roller tool chest with its drawers toward +x."""
    box(x, y, 0.12, 0.62, w, h, mat, 0.9, turn, "b")
    c, s = math.cos(turn), math.sin(turn)
    at = lambda a, b, z: (x + a * c - b * s, y + a * s + b * c, z)
    for i in range(rows):
        z = 0.2 + (h - 0.12) * i / rows
        mesh("drawer", [at(0.325, -w / 2 + 0.04, z), at(0.325, w / 2 - 0.04, z), at(0.325, w / 2 - 0.04, z + (h - 0.12) / rows - 0.03), at(0.325, -w / 2 + 0.04, z + (h - 0.12) / rows - 0.03)], [(0, 1, 2, 3)], BLACK, fine=1.0)
        mesh("pull", [at(0.345, -w / 2 + 0.1, z + 0.085), at(0.345, w / 2 - 0.1, z + 0.085), at(0.345, w / 2 - 0.1, z + 0.115), at(0.345, -w / 2 + 0.1, z + 0.115)], [(0, 1, 2, 3)], STEEL, fine=1.0)
    for a in (-0.24, 0.24):
        for b in (-w / 2 + 0.1, w / 2 - 0.1):
            p = at(a, b, 0)
            box(p[0], p[1], 0, 0.1, 0.05, 0.12, BLACK, 0.4)


chest(X0 + 0.42, -6.55, 1.45, 1.15)
box(X0 + 0.36, -6.55, 1.3, 0.45, 1.45, 0.62, DARK, 0.9, skip="b")

# ── The lift, with a dark car on it ──
LY, LX = -11.0, -4.7


def lift(x, y, high=3.6):
    for s in (-1, 1):
        yy = y
        xx = x + s * 1.45
        box(xx, yy, 0, 0.32, 0.36, high, paint("post", (0.03, 0.034, 0.042)), 1.0, skip="b")
        box(xx, yy, 0, 0.75, 0.62, 0.05, DARK, 0.6)
        for d in (-0.75, 0.75):
            box(xx - s * 0.45, yy + d * 0.7, 0.34, 0.85, 0.1, 0.09, DARK, 0.5, turn=s * d * -0.9)
    box(x, y, high - 0.14, 3.2, 0.3, 0.18, DARK, 0.6)
    f = y + 0.185
    for z, m, w, h in ((2.55, "notice-yellow", 0.26, 0.36), (1.35, "notice-blue", 0.2, 0.34)):
        xx = x + 1.45
        # On the side of the post that looks at the car.
        mesh("label", [(xx + 0.1, f, z), (xx - 0.1, f, z), (xx - 0.1, f, z + h), (xx + 0.1, f, z + h)], [(0, 1, 2, 3)], paint(m, image=m), ((0, 0), (1, 0), (1, 1), (0, 1)), 3)
        mesh("label", [(xx + 0.165, f - 0.32, z), (xx + 0.165, f - 0.06, z), (xx + 0.165, f - 0.06, z + h), (xx + 0.165, f - 0.32, z + h)], [(0, 1, 2, 3)], paint(m, image=m), ((0, 0), (1, 0), (1, 1), (0, 1)), 3)


lift(LX, LY)
# The stand-in sedan, thinned out and all in black. It keeps its shine: the page lights it, not the bake.
bpy.ops.import_scene.gltf(filepath=PARKED)
pieces = [o for o in bpy.context.selected_objects if o.type == "MESH"]
SHADES = {"paint": 0.014, "rubber": 0.006, "cover": 0.16, "steel": 0.08, "chrome": 0.2, "clear": 0.25, "red": 0.03}
bpy.ops.object.select_all(action="DESELECT")
for o in pieces:
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world.identity()
    names = [m.name.lower() if m else "" for m in o.data.materials]
    print("@@ parked", o.name, names, len(o.data.polygons))
    tone = [next((v for k, v in SHADES.items() if k in n), 0.008) for n in names] or [0.01]
    at = np.empty(len(o.data.polygons), np.int32)
    o.data.polygons.foreach_get("material_index", at)
    for a in list(o.data.color_attributes):
        o.data.color_attributes.remove(a)
    ink = o.data.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
    for p in o.data.polygons:
        for i in p.loop_indices:
            ink.data[i].color = (*[tone[at[p.index]]] * 3, 1)
    thin = o.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1, max(0.12, 500 / max(1, len(o.data.polygons))))
    o.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.convert(target="MESH")
bpy.ops.object.join()
parked = bpy.context.object
parked.name = parked.data.name = "parked"
turn = -math.pi / 2 + 0.06
parked.data.transform(__import__("mathutils").Matrix.Translation((LX, LY, 0.3)) @ __import__("mathutils").Matrix.Rotation(turn, 4, "Z"))
parked.data.materials.clear()
parked.data.materials.append(BLACK)
print("@@ parked car", len(parked.data.polygons))

# Loose on the floor in front of it.
tire(-3.5, -7.6, 0)
tire(-4.6, -8.5, 0)
tire(-4.6, -8.5, 0.22)
box(-6.0, -13.4, 0, 1.0, 0.7, 0.9, DARK, 0.6)

# ── The far end, on his left: red with wheels hung on it, then the arrows ──
panel((X1 * 0.25, Y0, 0), (X0, Y0, 0), (X0, Y0, TOP), (X1 * 0.25, Y0, TOP), RED, 0.6, False)
panel((X1, Y0, 0), (X1 * 0.25, Y0, 0), (X1 * 0.25, Y0, TOP), (X1, Y0, TOP), WHITE, 0.5, False)
for i, (a, b) in enumerate(((0, 0), (0.8, 0.45), (0.8, -0.45), (-0.8, 0.45), (-0.8, -0.45), (0, 0.95), (0, -0.95))):
    tire(-2.6 + a, Y0 + 0.14, 2.1 + b, False, 0.3, 0.14, math.pi / 2, [RIM, YELLOW, STEEL][i % 3])

# ── The wall ahead of the car: charcoal with the roundel, and a red run of arrows ──
panel((X1, -1.0, 0), (X1, Y0, 0), (X1, Y0, TOP), (X1, -1.0, TOP), paint("arrows", image="arrows"), 0.5)
panel((X1, Y1, 0), (X1, -1.0, 0), (X1, -1.0, TOP), (X1, Y1, TOP), paint("charcoal", (0.022, 0.024, 0.029)), 0.6, False)
panel((X1 - 0.03, 4.9, 0.85), (X1 - 0.03, 1.5, 0.85), (X1 - 0.03, 1.5, 4.25), (X1 - 0.03, 4.9, 4.25), paint("roundel", image="roundel"), 1.3)

# ── The wall on his right as he faces the bay ──
panel((X0, Y1, 0), (X1, Y1, 0), (X1, Y1, TOP), (X0, Y1, TOP), WHITE, 0.6, False)
for x in (-3.4, -1.6, 0.2):
    for z in (0.12, 0.82, 1.52, 2.22):
        box(x, Y1 - 0.32, z, 1.75, 0.5, 0.04, DARK, 0.3)
        for k in range(3):
            if random.random() < 0.85:
                h = random.uniform(0.25, 0.48)
                box(x - 0.55 + k * 0.55, Y1 - 0.32, z + 0.04, random.uniform(0.34, 0.5), 0.4, h, random.choice([CARD, CARD, CARD, PALE, DARK]), 0.5, skip="b")
for x in (-4.28, -2.5, -0.7, 1.08):
    for y in (Y1 - 0.08, Y1 - 0.56):
        tube((x, y, 0), (x, y, 2.6), 0.025, DARK, 4, 0.3)
for r in range(3):
    for k in range(6):
        tire(2.6 + k * 0.26, Y1 - 0.4, 0.12 + r * 0.78, False, 0.33, 0.21, 0)
for z in (0.12, 0.9, 1.68):
    for y in (Y1 - 0.18, Y1 - 0.62):
        tube((2.3, y, z), (4.2, y, z), 0.025, RED, 6, 0.3)
for x in (2.3, 4.2):
    for y in (Y1 - 0.12, Y1 - 0.68):
        tube((x, y, 0), (x, y, 2.5), 0.03, RED, 6, 0.3)
chest(6.2, Y1 - 0.4, 1.5, 1.0, -math.pi / 2)

# A steel cart, and a bin.
for z in (0.25, 0.85):
    box(-5.9, 1.35, z, 0.5, 0.85, 0.04, STEEL, 0.7)
for a in (-0.23, 0.23):
    for b in (-0.4, 0.4):
        tube((-5.9 + a, 1.35 + b, 0.04), (-5.9 + a, 1.35 + b, 0.92), 0.016, STEEL, 5, 0.4)
for i, m in enumerate((RED, YELLOW, BLUE, PALE)):
    tube((-5.95 + 0.1 * (i % 2), 1.08 + i * 0.15, 0.89), (-5.95 + 0.1 * (i % 2), 1.08 + i * 0.15, 1.08), 0.035, m, 8, 0.8)
tube((6.6, -3.0, 0), (6.6, -3.0, 0.95), 0.33, DARK, 18)

# ── Overhead: black, with its joists, red pipes and long tubes ──
panel((X0, Y1, TOP), (X1, Y1, TOP), (X1, Y0, TOP), (X0, Y0, TOP), BLACK, 0.2, False)
for y in np.arange(Y0 + 1, Y1, 1.55):
    box((X0 + X1) / 2, y, TOP - 0.34, X1 - X0, 0.09, 0.34, BLACK, 0.25, skip="te w")
for x in (-4.4, 1.0, 5.5):
    box(x, (Y0 + Y1) / 2, TOP - 0.5, 0.16, Y1 - Y0, 0.16, BLACK, 0.25, skip="t")
for x, r in ((-6.2, 0.05), (-3.1, 0.035), (3.4, 0.05)):
    tube((x, Y0, TOP - 0.6), (x, Y1, TOP - 0.6), r, PIPE, 8, 0.4)
for y in (-9.4, 3.1):
    tube((X0, y, TOP - 0.68), (X1, y, TOP - 0.68), 0.035, PIPE, 8, 0.4)

glows = []


def lamp(o):
    things.remove(o)
    glows.append(o)
    return o


LAMP = paint("lamp", (0.9, 0.97, 1.0), glow=1.0)
TUBES = [(-4.9, -2.6), (-4.9, 1.6), (-1.6, -4.6), (-1.6, 4.0), (1.7, -2.6), (1.7, 1.6), (4.9, -4.6), (4.9, 3.0), (-3.6, -8.2), (0.6, -8.2), (-3.6, -12.0), (2.6, -12.0)]
for x, y in TUBES:
    box(x, y, TOP - 0.66, 0.14, 2.5, 0.05, BLACK, 0.2)
    lamp(box(x, y, TOP - 0.71, 0.07, 2.4, 0.05, LAMP))
# The bar that stands behind the car.
BAR = (-5.0, -0.55)
lamp(tube((*BAR, 0.62), (*BAR, 2.62), 0.035, LAMP, 10))
tube((*BAR, 0.0), (*BAR, 0.66), 0.018, BLACK, 6)
tube((BAR[0] - 0.05, BAR[1], 0.5), (BAR[0] - 0.05, BAR[1], 2.7), 0.022, BLACK, 6)
for a in (0.4, 2.5, 4.6):
    tube((*BAR, 0.42), (BAR[0] + 0.42 * math.cos(a), BAR[1] + 0.42 * math.sin(a), 0.02), 0.012, BLACK, 5)

# ── Outside ── a drive in the sun, and past it the street on a curved screen.
fence = [box(-10.4, 7.9, 0, 6.2, 0.2, 2.6, PALE, 0.3), box(-9.4, 0.6, 0, 3.6, 0.25, 4.6, paint("side", (0.6, 0.62, 0.62)), 0.3)]

cx, cy = X0 + 1, (BAY[0] + BAY[1]) / 2
v, f, uv = [], [], []
STREET = (0.30, 0.62, 0.36, 0.86)  # the piece of the panorama used: left, right, bottom, top
steps = 28
for i in range(steps + 1):
    t = i / steps
    a = (STREET[0] + (STREET[1] - STREET[0]) * t - 0.5) * 2 * math.pi
    for e in (STREET[2], STREET[3]):
        up = (e - 0.5) * math.pi
        v.append((cx - 17 * math.cos(a), cy + 17 * math.sin(a), 1.5 + 17 * math.tan(up)))
    if i < steps:
        f.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
me = bpy.data.meshes.new("street")
me.from_pydata(v, [], f)
street = bpy.data.objects.new("street", me)
scene.collection.objects.link(street)
me.materials.append(paint("street", (1, 1, 1), glow=1))
layer = me.uv_layers.new(name="bake")
for p in me.polygons:
    for i in p.loop_indices:
        k = me.loops[i].vertex_index
        layer.data[i].uv = (k // 2 / steps, k % 2)
street.visible_diffuse = street.visible_shadow = False
street.hide_render = True

# ── The floor ── its own picture, so nothing on it is blurred by sharing.
fx0, fx1, fy0, fy1 = FLOOR
ground = mesh("floor", [(fx0, fy0, 0), (fx1, fy0, 0), (fx1, fy1, 0), (fx0, fy1, 0)], [(0, 1, 2, 3)], paint("epoxy", (0.60, 0.62, 0.62)))
things.remove(ground)
bake = ground.data.uv_layers.new(name="bake")
for i, c in zip(ground.data.polygons[0].loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
    bake.data[i].uv = c

# ── One mesh, one picture ──
bpy.ops.object.select_all(action="DESELECT")
for o in things:
    o.data.uv_layers.new(name="bake")
    o.data.uv_layers.active = o.data.uv_layers["bake"]
    # Every face laid flat in metres, times how much of the picture it deserves.
    for p in o.data.polygons:
        n = p.normal
        u = np.cross((0, 0, 1), n)
        u = u / np.linalg.norm(u) if np.linalg.norm(u) > 0.05 else np.array((1.0, 0, 0))
        w = np.cross(n, u)
        k = max(range(3), key=lambda a: abs(n[a])) * 2 + (n[max(range(3), key=lambda a: abs(n[a]))] > 0)
        for i in p.loop_indices:
            c = np.array(o.data.vertices[o.data.loops[i].vertex_index].co)
            o.data.uv_layers["bake"].data[i].uv = (float(c @ u) * o["fine"] + k * 40, float(c @ w) * o["fine"])
    o.select_set(True)
bpy.context.view_layer.objects.active = things[0]
bpy.ops.object.join()
room = bpy.context.object
room.name = room.data.name = "room"
room.data.uv_layers.active = room.data.uv_layers["bake"]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.0012, shape_method="AABB")
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
for o in glows:
    o.select_set(True)
bpy.context.view_layer.objects.active = glows[0]
bpy.ops.object.join()
glow = bpy.context.object
glow.name = glow.data.name = "glow"
print("@@ faces", len(room.data.polygons), "lamps", len(glow.data.polygons))

# ── Light ──
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.max_bounces = 7
scene.cycles.diffuse_bounces = 6
scene.cycles.sample_clamp_indirect = 6
world = scene.world = bpy.data.worlds.new("sky")
world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
sky = wn.new("ShaderNodeTexEnvironment")
sky.image = bpy.data.images.load(SKY)
low = wn.new("ShaderNodeMixRGB")
low.blend_type, low.inputs["Fac"].default_value, low.inputs["Color2"].default_value = "DARKEN", 1, (6, 6, 6, 1)
wl.new(sky.outputs[0], low.inputs["Color1"])
wl.new(low.outputs[0], wn["Background"].inputs["Color"])
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.angle = 0.02
scene.collection.objects.link(sun)
# High and from the right, so it lies on the drive and just reaches over the sill.
sun.rotation_euler = (math.radians(-22), math.radians(-38), 0)
strips = []
for x, y in TUBES:
    a = bpy.data.objects.new("strip", bpy.data.lights.new("strip", "AREA"))
    a.data.shape, a.data.size, a.data.size_y = "RECTANGLE", 0.12, 2.4
    a.location = (x, y, TOP - 0.74)
    scene.collection.objects.link(a)
    strips.append(a)
bar = bpy.data.objects.new("bar", bpy.data.lights.new("bar", "AREA"))
bar.data.shape, bar.data.size, bar.data.size_y = "RECTANGLE", 0.07, 2.0
bar.location, bar.rotation_euler = (BAR[0] + 0.05, BAR[1], 1.62), (math.pi / 2, 0, math.pi / 2)
other = bar.copy()
other.data = bar.data.copy()
other.location, other.rotation_euler = (BAR[0] - 0.08, BAR[1], 1.62), (math.pi / 2, 0, -math.pi / 2)
for o in (bar, other):
    o.data.color = (0.9, 0.96, 1.0)
    scene.collection.objects.link(o)
glow.hide_render = True

THEMES = {
    "day": dict(sky=1.5, sun=9.0, tube=46, bar=70),
    "night": dict(sky=0.012, sun=0.0, tube=15, bar=120),
}
SIZE = {"room": 2048 if QUICK else 4096, "floor": 1024 if QUICK else 2048}


def bake_pass(o, size, kind, samples, parts):
    im = bpy.data.images.new("bake", size, size, float_buffer=True, is_data=True)
    for m in o.data.materials:
        t = m.node_tree.nodes.get("bake") or m.node_tree.nodes.new("ShaderNodeTexImage")
        t.name, t.image = "bake", im
        m.node_tree.nodes.active = t
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    o.data.uv_layers.active = o.data.uv_layers["bake"]
    scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind, pass_filter=parts, margin=8, use_clear=True, uv_layer="bake")
    px = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(size, size, 4)[..., :3].copy()


def soft(a, times):
    for _ in range(times):
        for ax in (0, 1):
            a = 0.25 * np.roll(a, 1, ax) + 0.5 * a + 0.25 * np.roll(a, -1, ax)
    return a


def write(a, name):
    h, w, _ = a.shape
    s = np.clip(a, 0, 1)
    s = np.where(s <= 0.0031308, s * 12.92, 1.055 * s ** (1 / 2.4) - 0.055)
    im = bpy.data.images.new(name, w, h)
    im.pixels.foreach_set(np.concatenate([s, np.ones((h, w, 1))], 2).astype(np.float32).ravel())
    im.filepath_raw, im.file_format = f"{OUT}/{name}.png", "PNG"
    im.save()


colour = bake_pass(room, SIZE["room"], "DIFFUSE", 4, {"COLOR"})
for name, t in THEMES.items():
    wn["Background"].inputs["Strength"].default_value = t["sky"]
    sun.data.energy = t["sun"]
    for a in strips:
        a.data.energy, a.data.color = t["tube"], (0.93, 0.98, 1.0)
    bar.data.energy, other.data.energy = t["bar"] * 0.7, t["bar"] * 0.3
    n = 96 if QUICK else 420
    half = SIZE["room"] // 2
    light = soft(bake_pass(room, half, "DIFFUSE", n, {"DIRECT", "INDIRECT"}), 2)
    light = light.repeat(2, 0).repeat(2, 1)
    write(soft(light, 1) * colour, f"room-{name}")
    write(soft(bake_pass(ground, SIZE["floor"], "DIFFUSE", n, {"DIRECT", "INDIRECT"}), 3) * 0.5, f"floor-{name}")
    print("@@ baked", name, "light", float(light.mean()))

# ── Out ── only what the page needs: three parts, their one set of places in the picture.
room.data.uv_layers.remove(room.data.uv_layers["art"])
for o, n in ((room, "room"), (glow, "glow"), (street, "street"), (parked, "parked")):
    m = bpy.data.materials.new(n)
    o.data.materials.clear()
    o.data.materials.append(m)
bpy.ops.object.select_all(action="DESELECT")
street.hide_render = False
for o in (room, glow, street, parked):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f"{OUT}/room.glb", use_selection=True, export_yup=True, export_normals=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="EXPORT")
print("@@ done")
