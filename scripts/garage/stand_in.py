"""The stand-in car: a compact sedan in the proportions of the US 2014 Toyota Corolla LE, made from nothing
but the numbers below. No badge, no letters, nobody else's model.

  Blender -b --factory-startup --python-exit-code 1 -P scripts/garage/stand_in.py -- out.glb [shots-folder shop.hdr]

Then shrink it for the site:  node scripts/garage/shrink.mjs out.glb public/garage/stand-in.glb

Metres. x runs forward, y to the car's left, z up. The ground is z = 0.
The body is a function that is 0 on its skin. Lamps, glass, grilles and door gaps are cut out of that skin.
"""
import math
import os
import sys

import bpy
import numpy as np

OUT, *SHOTS = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402  (after the reset: it keeps hold of the scene)
from kit import *  # noqa: E402,F403

AXLE = {"front": 1.365, "rear": -1.335}
TIRE_R, TRACK = 0.317, 0.780
STEP = 0.038

# Seen from above: half the width along the car.
wide = curve((-2.4, 0.835), (-1.9, 0.862), (-1.3, 0.884), (-0.4, 0.888), (0.6, 0.886), (1.3, 0.880), (1.75, 0.862), (2.1, 0.835), (2.4, 0.80), soft=0.16)
# How far the side sits in at each height: tucked at the sill, out at the hip, in again at the glass.
tuck = curve((0.10, 0.060), (0.20, 0.028), (0.27, 0.018), (0.36, 0.030), (0.50, 0.016), (0.66, 0.002), (0.79, 0.000), (0.86, 0.010), (0.95, 0.034), (1.06, 0.085), soft=0.022)
# The nose and the tail, seen from the side.
nose = curve((0.10, 2.17), (0.20, 2.265), (0.255, 2.318), (0.30, 2.322), (0.42, 2.312), (0.56, 2.305), (0.66, 2.290), (0.73, 2.268), (0.80, 2.225), (1.0, 2.08), soft=0.022)
tail = curve((0.10, -2.12), (0.22, -2.20), (0.34, -2.285), (0.48, -2.314), (0.62, -2.310), (0.78, -2.284), (0.92, -2.262), (1.02, -2.238), (1.2, -2.15), soft=0.05)
# The bonnet, the line under the windows and the boot, along the middle of the car.
top = curve((2.5, 0.62), (2.30, 0.735), (2.20, 0.782), (2.0, 0.842), (1.7, 0.900), (1.35, 0.946), (1.0, 0.978), (0.5, 0.980), (-0.5, 1.002), (-1.3, 1.040), (-1.75, 1.066), (-2.05, 1.066), (-2.20, 1.050), (-2.45, 0.99), soft=0.07)
floor = curve((-2.4, 0.30), (-2.0, 0.24), (-1.5, 0.19), (1.6, 0.18), (2.1, 0.185), (2.4, 0.21), soft=0.1)
# Windscreen, roof, back window.
roof = curve((1.25, 0.845), (1.03, 0.965), (0.22, 1.392), (0.05, 1.432), (-0.35, 1.455), (-0.75, 1.442), (-1.08, 1.392), (-1.30, 1.312), (-1.78, 1.095), (-2.05, 0.96), soft=0.075)
lean = curve((0.90, 0.815), (1.00, 0.782), (1.20, 0.704), (1.38, 0.628), (1.50, 0.572), soft=0.035)
cabin = curve((1.3, -0.12), (0.95, -0.045), (0.5, -0.006), (-0.3, 0.0), (-0.9, -0.012), (-1.5, -0.075), (-2.0, -0.17), soft=0.14)


def body(p):
    x, y, z = p
    a = np.abs(y)
    r_front, r_rear = np.hypot(x - AXLE["front"], z - TIRE_R), np.hypot(x - AXLE["rear"], z - TIRE_R)
    flare = 0.016 * (bump(r_front, 0.375, 0.055) + bump(r_rear, 0.375, 0.055)) * (z > 0.1)
    # A line in the metal from the front wing through the handles to the tail lamp.
    line = 0.007 * bump(z, 0.845 + 0.028 * (0.4 - x) / 2, 0.022) * bump(x, -0.4, 1.0)
    side = a - (wide(x) - tuck(z) + flare + line)
    chin = 0.030 * bump(z, 0.235, 0.035) * bump(a, 0, 0.62)
    front = x - (nose(z) + chin - 0.20 * (a / 0.86) ** 2.3 - 0.13 * (a / 0.86) ** 7)
    back = (tail(z) + 0.11 * (a / 0.86) ** 2.2 + 0.08 * (a / 0.86) ** 7) - x
    lip = 0.006 * bump(x, -2.2, 0.06)
    # The bonnet sits a little proud between two folds, and the wings rise over the wheels.
    fold = 0.012 * bump(a, 0.60, 0.10) * bump(x, 1.5, 0.45)
    above = z - (top(x + 0.10 * (a / 0.86) ** 2 * (x > 1)) + lip + fold - 0.055 * (a / 0.86) ** 3.2)
    low = smax(smax(side, front, 0.30), back, 0.24)
    low = smax(low, above, 0.072)
    low = smax(low, floor(x) - z, 0.06)
    bow = np.where(x > 0, 0.17, -0.14) * (a / 0.75) ** 2 * np.clip(np.abs(x + 0.35) / 0.8, 0, 1)
    glass = smax(a - (lean(z) + cabin(x)), z - (roof(x + bow) - 0.042 * (a / 0.6) ** 2), 0.135)
    glass = smax(smax(glass, 0.75 - z, 0.02), -1.95 - x, 0.02)
    return smin(low, glass, 0.055)


# ── The body ─────────────────────────────────────────────────────────────────

LO, HI = (-2.45, -1.0, 0.08), (2.45, 1.0, 1.56)
outer = solid("body", body, LO, HI, STEP, "paint")
# Fewer triangles where it is flat, then back onto the skin.
fewer(outer, 0.40)
onto(outer, body)
inner = shrunk(outer, body, SKIN, "inside")
inner.data.materials.clear()
inner.data.materials.append(MAT["under"])
outer = hollow(outer, body)

for x in AXLE.values():
    for s in (1, -1):
        well = lathe([(0, 0.50 * s), (0.372, 0.50 * s), (0.372, 1.3 * s), (0, 1.3 * s)], 72, "tool", None)
        bmw = bmesh.new(); bmw.from_mesh(well.data); bmesh.ops.remove_doubles(bmw, verts=bmw.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bmw, faces=bmw.faces); bmw.to_mesh(well.data); bmw.free()
        well.location = (x, 0, TIRE_R)
        bpy.context.view_layer.update()
        cut(outer, well)
        cut(inner, well)
        drop(well)


new = Skin(outer)
take, gap = new.take, new.gap
both = lambda shape, axis, lo, hi: [prism(shape, axis, lo, hi), prism(mirrored(shape), axis, lo, hi)]

# Lamps, seen from the front. The amber corner first, so the lamp is cut round it.
LAMP = rounded([(0.385, 0.712, 1), (0.46, 0.672), (0.540, 0.628), (0.63, 0.622), (0.72, 0.676), (0.800, 0.756), (0.856, 0.846, 1), (0.77, 0.832), (0.62, 0.798), (0.48, 0.752)], 2)
lamp_box = lambda s: prism([(s * u, v) for u, v in LAMP], "x", 1.60, 2.6)
for s in (1, -1):
    # The lamp is one piece of skin, split into its reflector, its dark bowl and its amber corner.
    for name, mat, shape in (
        ("amber", "amber", [(0.775, 0.55), (0.95, 0.55), (0.95, 0.95), (0.812, 0.95)]),
        ("bowl", "lamp-dark", [(0.600, 0.640), (0.660, 0.644), (0.735, 0.705), (0.792, 0.780), (0.790, 0.815), (0.640, 0.780), (0.540, 0.748), (0.560, 0.690)]),
    ):
        t = lamp_box(s)
        k = prism([(s * u, v) for u, v in (rounded(shape, 2) if name == "bowl" else shape)], "x", 1.5, 2.7)
        cut(t, k, "INTERSECT")
        drop(k)
        take(name, [t], mat, 0.002)
    take("lamp", [lamp_box(s)], "lamp", 0.003)

# The slim upper grille between them, dipping in the middle, and the big one below.
take("grille", [prism(rounded([(0.383, 0.708, 1), (0.375, 0.742), (0.20, 0.744), (0, 0.742), (-0.20, 0.744), (-0.375, 0.742), (-0.383, 0.708, 1), (-0.17, 0.680), (-0.09, 0.636), (0, 0.622), (0.09, 0.636), (0.17, 0.680)], 2), "x", 1.9, 2.6)], "trim", 0.008)
take("plate-bar", [prism(rounded([(0.455, 0.548), (0.535, 0.452, 1), (-0.535, 0.452, 1), (-0.455, 0.548)], 2, 0.12), "x", 1.9, 2.6)], "trim", 0.004)
MOUTH = rounded([(0.535, 0.450, 1), (0.622, 0.318), (0.560, 0.290), (0, 0.276), (-0.560, 0.290), (-0.622, 0.318), (-0.535, 0.450, 1)], 2, 0.15)
take("mouth", [prism(MOUTH, "x", 1.9, 2.6)], "under", 0.012)
take("vent", both(rounded([(0.675, 0.418), (0.842, 0.452), (0.832, 0.356), (0.742, 0.330)], 2, 0.16), "x", 1.6, 2.6), "under", 0.010)

# Tail lamps, seen from behind: red, with a clear band, and the dark strip along the bottom.
TAIL = rounded([(0.405, 0.900, 1), (0.52, 0.832), (0.60, 0.772), (0.70, 0.756), (0.805, 0.810), (0.895, 0.948, 1), (0.78, 0.952), (0.58, 0.934)], 2)
for s in (1, -1):
    t = prism([(s * u, v) for u, v in TAIL], "x", -2.6, -1.86)
    k = prism([(s * u, v) for u, v in rounded([(0.56, 0.878), (0.67, 0.872), (0.79, 0.902), (0.82, 0.928), (0.66, 0.918), (0.53, 0.903)], 2)], "x", -2.7, -1.8)
    cut(t, k, "INTERSECT")
    drop(k)
    take("clear", [t], "clear", 0.002)
    take("red", [prism([(s * u, v) for u, v in TAIL], "x", -2.6, -1.86)], "red", 0.002)
take("valance", [prism(rounded([(0.60, 0.395), (0.68, 0.318), (0.60, 0.20), (-0.60, 0.20), (-0.68, 0.318), (-0.60, 0.395)], 2, 0.15), "x", -2.6, -1.9)], "trim", 0.004)

# Glass. A dark frame first, then the panes inside it.
screen = [(0.955 - 0.13 * (y / 0.68) ** 2, y) for y in np.linspace(-0.675, 0.675, 15)] + [(0.235 - 0.085 * (y / 0.53) ** 2, y) for y in np.linspace(0.510, -0.510, 13)]
rear = [(-1.735 + 0.120 * (y / 0.62) ** 2, y) for y in np.linspace(-0.615, 0.615, 15)] + [(-1.185 + 0.050 * (y / 0.52) ** 2, y) for y in np.linspace(0.525, -0.525, 13)]
take("windscreen", [prism(screen, "z", 0.80, 1.7)], "glass", 0.004)
take("back-window", [prism(rear, "z", 0.95, 1.7)], "glass", 0.004)
FRAME = rounded([(0.735, 0.952, 1), (0.10, 0.966), (-0.6, 0.990), (-1.18, 1.012), (-1.400, 1.108, 1), (-1.12, 1.262), (-0.88, 1.352), (-0.55, 1.378), (-0.12, 1.376), (0.10, 1.332), (0.38, 1.180)], 2, 0.2)
PANES = [
    rounded([(0.500, 0.985), (-0.235, 1.004), (-0.212, 1.352), (0.070, 1.318), (0.345, 1.170), (0.525, 1.062)], 2, 0.10),
    rounded([(-0.335, 1.006), (-1.020, 1.030), (-1.020, 1.288), (-0.86, 1.328), (-0.55, 1.355), (-0.318, 1.355)], 2, 0.10),
    rounded([(-1.060, 1.034), (-1.165, 1.040), (-1.335, 1.112), (-1.12, 1.236), (-1.060, 1.264)], 2, 0.10),
]
for pane in PANES:
    take("side-glass", [prism(pane, "y", 0.4, 1.2), prism(pane, "y", -1.2, -0.4)], "glass", 0.005)
take("frame", [prism(FRAME, "y", 0.4, 1.2), prism(FRAME, "y", -1.2, -0.4)], "trim", 0.001)

# Gaps: doors, bonnet, boot, bumpers, fuel door.
sides = lambda path, **k: strip(path, "y", 0.45, 1.2, **k) + strip(path, "y", -1.2, -0.45, **k)
gap(sides(smooth([(0.735, 0.952), (0.790, 0.80), (0.800, 0.55), (0.772, 0.32), (0.700, 0.262), (0.20, 0.255), (-0.262, 0.258)], 70)))
gap(sides(smooth([(-0.262, 0.975), (-0.285, 0.80), (-0.285, 0.50), (-0.262, 0.250)], 24)))
gap(sides(smooth([(-0.262, 0.258), (-0.70, 0.262), (-0.850, 0.300), (-0.905, 0.42), (-0.985, 0.56), (-1.115, 0.70), (-1.260, 0.86), (-1.335, 1.04)], 70)))
gap(strip(smooth([(0.78, 0.690), (1.05, 0.752), (1.4, 0.768), (1.72, 0.752), (1.93, 0.700)], 40), "z", 0.7, 1.3) + strip(smooth([(0.78, -0.690), (1.05, -0.752), (1.4, -0.768), (1.72, -0.752), (1.93, -0.700)], 40), "z", 0.7, 1.3))
gap(strip(smooth([(-1.62, 0.665), (-1.95, 0.690), (-2.13, 0.672)], 24), "z", 0.98, 1.3) + strip(smooth([(-1.62, -0.665), (-1.95, -0.690), (-2.13, -0.672)], 24), "z", 0.98, 1.3))
gap(strip(smooth([(-0.605, 0.785), (-0.550, 0.700), (-0.45, 0.667), (0.003, 0.660), (0.452, 0.667), (0.551, 0.700), (0.606, 0.785)], 46), "x", -2.71, -1.93))
gap(sides(smooth([(1.722, 0.45), (1.735, 0.60), (1.79, 0.745)], 16)))
gap(sides(smooth([(-1.655, 0.50), (-1.76, 0.66), (-1.98, 0.735), (-2.14, 0.755)], 20)))
ring = lambda cx, cz, w, h: rounded([(cx - w, cz - h), (cx + w, cz - h), (cx + w, cz + h), (cx - w, cz + h)], 3, 0.16)
gap(strip(ring(-1.60, 0.915, 0.078, 0.075), "y", 0.45, 1.2, 0.004, True))
parts = [*new.parts, new.shell]

for ob in parts:
    finish(ob, body)

# The black inside only has to be seen through the gaps.
fewer(inner, 0.25)
p = verts_of(inner)
g, n = slope(body, p, 6e-3)
set_verts(inner, p - 0.006 * g / n)

# ── Things that stand on the body ────────────────────────────────────────────


def skin_at(x=None, y=None, z=None, side=1):
    """The missing number, so that the point is on the skin."""
    lo, hi = {"x": (0.0, 2.6 * side), "y": (0.3, 1.1), "z": (0.7, 1.6)}["x" if x is None else "y" if y is None else "z"]
    for _ in range(50):
        mid = (lo + hi) / 2
        q = np.array([[mid if x is None else x], [mid if y is None else y], [mid if z is None else z]], float)
        lo, hi = (mid, hi) if body(q)[0] < 0 else (lo, mid)
    return lo


bits = []
for s in (1, -1):
    for x, z in ((-0.145, 0.862), (-1.045, 0.898)):
        y = skin_at(x=x, z=z)
        bits.append(blob("handle", lambda p: oval(p, (0.098, 0.017, 0.016), 2.6), (x, s * (y + 0.016), z), (0.12, 0.04, 0.04), 0.0075, "paint"))
        bits.append(blob("handle-cup", lambda p: oval(p, (0.060, 0.004, 0.030), 2.2), (x + 0.02, s * (y + 0.001), z), (0.08, 0.02, 0.04), 0.006, "trim"))
    # Mirrors: a painted cap, its black face and its foot on the door.
    def cap(p):
        q = np.array([p[0] + 0.10 * np.maximum(p[1] * s, -1) * 0.35, p[1], p[2] + 0.04 * p[1] * s])
        return smax(oval(q, (0.078, 0.120, 0.072), 2.5), -(p[0] + 0.036), 0.012)
    at = (0.545, s * 0.955, 1.008)
    bits.append(blob("mirror", cap, at, (0.13, 0.16, 0.11), 0.011, "paint"))
    bits.append(blob("mirror-face", lambda p: oval(p, (0.006, 0.098, 0.054), 2.8), (at[0] - 0.036, at[1], at[2]), (0.03, 0.13, 0.08), 0.007, "glass"))
    bits.append(blob("mirror-foot", lambda p: oval(p, (0.045, 0.085, 0.020), 2.4), (0.560, s * 0.842, 0.958), (0.07, 0.11, 0.04), 0.008, "trim"))


def slat(z, half, mat, h=0.005, out=0.0, start=None):
    ys = np.linspace(-half if start is None else start, half, 13)
    return bar("slat", [((skin_at(y=abs(y), z=z) + out - 0.010, y, z), (1, 0, 0), (0, 0, 1)) for y in ys], 0.007, h, mat)


for z, half in ((0.418, 0.550), (0.384, 0.572), (0.350, 0.594), (0.318, 0.606)):
    bits.append(slat(z, half, "trim"))
bits.append(slat(0.716, 0.350, "chrome", 0.0035, 0.004))
for s in (1, -1):
    for z, a, b in ((0.420, 0.690, 0.835), (0.396, 0.700, 0.833), (0.372, 0.715, 0.830)):
        ys = np.linspace(a, b, 5)
        bits.append(bar("vent-slat", [((skin_at(y=y, z=z) - 0.010, s * y, z), (1, 0, 0), (0, 0, 1)) for y in ys], 0.007, 0.004, "trim"))
    # A projector and a bright edge along the bottom of each lamp.
    for y, z, r in ((0.690, 0.722, 0.034), (0.505, 0.690, 0.026)):
        x = skin_at(y=y, z=z)
        ring_of = lambda p, r=r: np.sqrt((np.hypot(p[1], p[2]) - r) ** 2 + (p[0] + 0.35 * np.abs(p[1]) * np.sign(p[1]) * s) ** 2) - 0.0045
        bits.append(blob("projector-ring", ring_of, (x - 0.002, s * y, z), (0.03, 0.05, 0.05), 0.005, "chrome"))
        bits.append(blob("projector", lambda p, r=r: oval(p, (0.010, r, r)), (x - 0.004, s * y, z), (0.02, 0.05, 0.05), 0.006, "glass"))
    path = smooth([(0.40, 0.711), (0.46, 0.680), (0.540, 0.637), (0.63, 0.631), (0.715, 0.683), (0.77, 0.736)], 18)
    bits.append(bar("lamp-edge", [((skin_at(y=y, z=z) - 0.001, s * y, z), (1, 0, 0), (0, 0, 1)) for y, z in path], 0.004, 0.005, "chrome"))
    # Wipers.
    a, b = (0.900, 0.28), (0.800, -0.34)
    if s == -1:
        a, b = (0.870, -0.10), (0.735, -0.62)
    pts = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in np.linspace(0, 1, 8)]
    bits.append(bar("wiper", [((x, y, skin_at(x=x, y=abs(y)) + 0.008), (0.98, 0.16, 0), (0, 0, 1)) for x, y in pts], 0.007, 0.006, "trim"))
x = -skin_at(y=0.0, z=0.80, side=-1)
bits.append(bar("plate", [((-x - 0.004, y, 0.800), (1, 0, 0), (0.05, 0, 1)) for y in (-0.152, 0.152)], 0.004, 0.076, "plate"))

for ob in bits:
    if ob.name.split(".")[0] in ("slat", "vent-slat", "lamp-edge", "wiper", "plate"):
        shade(ob, 20)
on_axles(wheel(), AXLE, TRACK)

car = join([*parts, inner, *bits])
car.name = "body"
bpy.context.view_layer.update()
size = verts_of(car)
print("@@", {"body": count(car), "wheel": count(bpy.data.objects["wheel-front-left"]), "all": sum(count(o) for o in kit.scene.objects), "size": (size.max(1) - size.min(1)).round(3).tolist()})
bpy.ops.export_scene.gltf(filepath=OUT, export_yup=True, export_apply=False, export_texcoords=False)

if SHOTS:
    pictures(SHOTS[0], SHOTS[1], SHOTS[2].split(",") if len(SHOTS) > 2 else None)
