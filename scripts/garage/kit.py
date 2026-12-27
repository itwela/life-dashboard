"""What the two car scripts share: smooth curves, a skin made from a function, clean cuts, and his wheel.
Metres. x runs forward, y to the car's left, z up. The ground is z = 0."""
import math

import bmesh
import bpy
import numpy as np
import openvdb

SKIN = 0.014

# ── Curves ───────────────────────────────────────────────────────────────────


def curve(*points, soft=0.05):
    """A smooth line through these points, rounded so that reflections run over it without a kink."""
    px, py = np.array(sorted(points), float).T
    x = np.linspace(px[0] - 1, px[-1] + 1, 2400)
    y = np.interp(x, px, py)
    lo, hi = (py[1] - py[0]) / (px[1] - px[0]), (py[-1] - py[-2]) / (px[-1] - px[-2])
    y = np.where(x < px[0], py[0] + (x - px[0]) * lo, np.where(x > px[-1], py[-1] + (x - px[-1]) * hi, y))
    dx = x[1] - x[0]
    k = np.exp(-0.5 * (np.arange(-300, 301) * dx / soft) ** 2)
    y = np.convolve(np.pad(y, 300, mode="reflect", reflect_type="odd"), k / k.sum(), "valid")
    return lambda v: np.interp(v, x, y)


def smax(a, b, r):
    """The larger of the two, with a rounded edge of about r where they meet."""
    h = np.maximum(r - np.abs(a - b), 0) / r
    return np.maximum(a, b) + h * h * h * r / 6


smin = lambda a, b, r: -smax(-a, -b, r)
bump = lambda v, at, wide: np.exp(-0.5 * ((v - at) / wide) ** 2)

def slope(f, p, h=1e-3):
    g = np.array([(f(p + d) - f(p - d)) / (2 * h) for d in np.eye(3)[:, :, None] * h])
    return g, np.sqrt((g * g).sum(0))


# ── Meshes ───────────────────────────────────────────────────────────────────

scene = bpy.context.scene


def material(name, colour, metal=0.0, rough=0.5, coat=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
    s["Base Color"].default_value = (*colour, 1)
    s["Metallic"].default_value, s["Roughness"].default_value, s["Coat Weight"].default_value = metal, rough, coat
    s["Coat Roughness"].default_value = 0.04
    if glow:
        s["Emission Color"].default_value = (*colour, 1)
        s["Emission Strength"].default_value = glow
    return m


# The names are what app/dashboard/components/garage/bodies.ts looks for.
MAT = {
    "paint": material("paint", (0.62, 0.64, 0.66), 0.72, 0.34, 1.0),
    "glass": material("glass", (0.006, 0.008, 0.010), 0.0, 0.04),
    "trim": material("trim", (0.010, 0.011, 0.012), 0.0, 0.42),
    "under": material("under", (0.004, 0.004, 0.005), 0.0, 0.9),
    "lamp": material("lamp", (0.50, 0.53, 0.56), 0.85, 0.12),
    "lamp-dark": material("lamp-dark", (0.03, 0.033, 0.038), 0.6, 0.12),
    "amber": material("amber", (0.75, 0.16, 0.015), 0.1, 0.18),
    "red": material("red", (0.36, 0.006, 0.010), 0.15, 0.12),
    "clear": material("clear", (0.52, 0.40, 0.40), 0.4, 0.16),
    "chrome": material("chrome", (0.70, 0.72, 0.74), 1.0, 0.12),
    "cover": material("cover", (0.56, 0.58, 0.60), 0.75, 0.32),
    "steel": material("steel", (0.018, 0.018, 0.020), 0.5, 0.55),
    "rubber": material("rubber", (0.014, 0.014, 0.015), 0.0, 0.82),
    "plate": material("plate", (0.66, 0.67, 0.68), 0.0, 0.45),
}


def put(name, verts, faces, mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if mat:
        me.materials.append(MAT[mat])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def verts_of(ob):
    v = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", v)
    return v.reshape(-1, 3).T


def set_verts(ob, v):
    ob.data.vertices.foreach_set("co", v.T.ravel())
    ob.data.update()


def outward(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()


def solid(name, f, lo, hi, step, mat=None):
    """The skin of f as a mesh, every point moved exactly onto it."""
    axes = [np.arange(l, h + step, step) for l, h in zip(lo, hi)]
    grid = np.array(np.meshgrid(*axes, indexing="ij"))
    v = openvdb.FloatGrid(1.0)
    v.copyFromArray(f(grid.reshape(3, -1)).reshape(grid.shape[1:]).astype(np.float32))
    pts, quads = v.convertToQuads(0.0)
    p = np.array(pts, float).T * step + np.array(lo)[:, None]
    for _ in range(12):
        g, n = slope(f, p)
        p -= np.clip(f(p) / np.maximum(n, 0.2), -step / 2, step / 2) * g / np.maximum(n, 1e-6)
    ob = put(name, p.T, quads, mat)
    outward(ob)
    return ob


def shrunk(ob, f, by, name):
    c = ob.copy()
    c.data = ob.data.copy()
    c.name = name
    scene.collection.objects.link(c)
    p = verts_of(c)
    g, n = slope(f, p, 6e-3)
    set_verts(c, p - by * g / n)
    return c


def join(obs):
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs, object=obs[0]):
        bpy.ops.object.join()
    return obs[0]


def drop(ob):
    me = ob.data
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


def cut(ob, tool, how="DIFFERENCE"):
    m = ob.modifiers.new("cut", "BOOLEAN")
    m.operation, m.object = how, tool
    v = verts_of(ob)
    lo, hi, before = v.min(1) - 1e-4, v.max(1) + 1e-4, len(ob.data.polygons)
    for m.solver in ("MANIFOLD", "EXACT", "FLOAT"):
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        got = np.array([p.co for p in me.vertices]).reshape(-1, 3)
        # A bad cut loses most of the shape, or leaves some of the tool sticking out of it.
        if len(got) and (got >= lo).all() and (got <= hi).all() and (how != "DIFFERENCE" or len(me.polygons) > before / 2):
            break
        bpy.data.meshes.remove(me)
    else:
        raise RuntimeError(f"no clean cut in {ob.name}")
    ob.modifiers.clear()
    old, ob.data = ob.data, me
    bpy.data.meshes.remove(old)


def rounded(points, times=3, keep=0.22):
    """Softens the corners of a shape. A point with a third number keeps its corner that sharp."""
    pts = [np.array(p[:2], float) for p in points]
    sharp = [len(p) > 2 for p in points]
    for _ in range(times):
        out, sh = [], []
        for i, p in enumerate(pts):
            a, b = pts[i - 1], pts[(i + 1) % len(pts)]
            if sharp[i]:
                out.append(p); sh.append(True)
            else:
                out += [p + (a - p) * keep, p + (b - p) * keep]; sh += [False, False]
        pts, sharp = out, sh
    return pts


def prism(shape, axis, lo, hi, name="tool"):
    """A flat shape pushed along an axis. The shape is (x,z) for y, (y,z) for x and (x,y) for z."""
    order = {"x": lambda u, v, w: (w, u, v), "y": lambda u, v, w: (u, w, v), "z": lambda u, v, w: (u, v, w)}[axis]
    n = len(shape)
    v = [order(*p, lo) for p in shape] + [order(*p, hi) for p in shape]
    ob = put(name, v, [range(n), range(2 * n - 1, n - 1, -1)] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    outward(ob)
    return ob


mirrored = lambda shape: [(-u, v) for u, v in shape]


def ribbon(path, width, closed=False):
    """A thin strip along a line, for the gaps between panels."""
    p = np.array(path, float)
    d = np.gradient(p, axis=0) if not closed else np.roll(p, -1, 0) - np.roll(p, 1, 0)
    n = np.stack([-d[:, 1], d[:, 0]], 1) / np.linalg.norm(d, axis=1)[:, None] * width / 2
    return p + n, p - n


def strip(path, axis, lo, hi, width=0.0055, closed=False):
    a, b = ribbon(path, width, closed)
    if not closed:
        return [prism(list(a) + list(b[::-1]), axis, lo, hi)]
    n = len(a)
    order = {"x": lambda u, v, w: (w, u, v), "y": lambda u, v, w: (u, w, v), "z": lambda u, v, w: (u, v, w)}[axis]
    v = [order(*q, w) for ring in (a, b) for w in (lo, hi) for q in ring]
    f = []
    for i in range(n):
        j = (i + 1) % n
        f += [(i, j, n + j, n + i), (2 * n + j, 2 * n + i, 3 * n + i, 3 * n + j), (j, i, 2 * n + i, 2 * n + j), (n + i, n + j, 3 * n + j, 3 * n + i)]
    ob = put("tool", v, f)
    outward(ob)
    return [ob]


def smooth(path, n=60):
    """An open line through these points, without corners."""
    p = np.array(path, float)
    t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    s = np.linspace(0, t[-1], n)
    q = np.stack([np.interp(s, t, p[:, i]) for i in (0, 1)], 1)
    for _ in range(int(n / 12)):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    return q


def lathe(profile, n, name, mat, closed=False):
    """Turns a profile of (radius, y) round the axle."""
    k = len(profile)
    v = [(r * math.cos(a), y, r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False) for r, y in profile]
    rows = range(k if closed else k - 1)
    f = [(i * k + j, i * k + (j + 1) % k, ((i + 1) % n) * k + (j + 1) % k, ((i + 1) % n) * k + j) for i in range(n) for j in rows]
    ob = put(name, v, f, mat)
    outward(ob)
    return ob


oval = lambda p, a, e=2.0: (sum(np.abs(p[i] / a[i]) ** e for i in range(3)) ** (1 / e) - 1) * min(a)


def blob(name, f, centre, size, step, mat):
    c = np.array(centre)[:, None]
    ob = solid(name, lambda p: f(p - c), np.array(centre) - size, np.array(centre) + size, step, mat)
    p = verts_of(ob)
    g, n = slope(lambda q: f(q - c), p)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    ob.data.normals_split_custom_set_from_vertices([tuple(v) for v in (g / n).T])
    return ob


def bar(name, points, w, h, mat):
    """A bar with square ends through these points, w wide along the third axis given and h tall."""
    v, f = [], []
    for i, (q, side, up) in enumerate(points):
        q, side, up = map(np.array, (q, side, up))
        v += [q - side * w - up * h, q + side * w - up * h, q + side * w + up * h, q - side * w + up * h]
        if i:
            a, b = (i - 1) * 4, i * 4
            f += [(a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k) for k in range(4)]
    f += [(3, 2, 1, 0), tuple(range(len(v) - 4, len(v)))]
    ob = put(name, v, f, mat)
    outward(ob)
    return ob


def shade(ob, angle=32):
    for poly in ob.data.polygons:
        poly.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(angle))


def hollow(ob, f, skin=SKIN):
    """The same shape again, a little smaller and inside out, as the other side of a thin skin."""
    lining = shrunk(ob, f, skin, "lining")
    bm = bmesh.new()
    bm.from_mesh(lining.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(lining.data)
    bm.free()
    return join([ob, lining])


def fewer(ob, ratio):
    m = ob.modifiers.new("less", "DECIMATE")
    m.ratio = ratio
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    ob.modifiers.clear()
    old, ob.data = ob.data, me
    bpy.data.meshes.remove(old)


def onto(ob, f, times=6, most=0.01):
    """Moves every point back onto the skin of f."""
    for _ in range(times):
        p = verts_of(ob)
        g, n = slope(f, p)
        set_verts(ob, p - np.clip(f(p) / np.maximum(n, 0.2), -most, most) * g / np.maximum(n, 1e-6))


class Skin:
    """A thin shell that pieces are lifted out of."""

    def __init__(self, shell):
        self.shell, self.parts = shell, []

    def take(self, name, tools, mat, sink=0.0):
        for t in tools:
            piece = self.shell.copy()
            piece.data = self.shell.data.copy()
            scene.collection.objects.link(piece)
            cut(piece, t, "INTERSECT")
            piece.data.materials.clear()
            piece.data.materials.append(MAT[mat])
            for poly in piece.data.polygons:
                poly.material_index = 0
            piece.name, piece["sink"] = name, sink
            self.parts.append(piece)
            cut(self.shell, t)
            drop(t)

    def gap(self, tools):
        for t in tools:
            cut(self.shell, t)
            drop(t)


def finish(ob, body, skin=SKIN):
    p = verts_of(ob)
    g, n = slope(body, p, 2.5e-3)
    depth, g = body(p) / n, (g / n).T
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(depth[v.index] < -skin * 0.7 for v in f.verts)], context="FACES")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    p = verts_of(ob)
    g, n = slope(body, p, 2.5e-3)
    depth, g = body(p) / n, (g / n).T
    me = ob.data
    normals = []
    for poly in me.polygons:
        flat = np.array(poly.normal)
        on = all(depth[i] > -skin * 0.3 for i in poly.vertices) and flat @ g[list(poly.vertices)].mean(0) > 0.6
        poly.use_smooth = True
        for i in poly.vertices:
            normals.append(tuple(g[i] if on else flat))
    if ob.get("sink"):
        set_verts(ob, p - ob["sink"] * g.T)
    me.normals_split_custom_set(normals)


def wheel():
    """195/65R15 on a black steel wheel, under a silver cover with five broad spokes. Made from a photo of his."""
    R, W = 0.317, 0.0975
    half = [(0.193, W * 0.80), (0.198, W * 0.93), (0.214, W * 0.985), (0.246, W * 1.0), (0.276, W * 0.985), (0.297, W * 0.93), (0.3085, W * 0.84), (0.3135, W * 0.76)]
    tread = [(R - 0.0025, 0.066), (R - 0.0010, 0.050), (R - 0.0080, 0.0485), (R - 0.0080, 0.0415), (R - 0.0004, 0.040), (R, 0.0125), (R - 0.0080, 0.0110), (R - 0.0080, 0.0040), (R, 0.0025)]
    tire = lathe(half + tread + [(r, -y) for r, y in reversed(half + tread)], 64, "wheel", "rubber")
    steel = lathe([(0.194, 0.076), (0.187, 0.070), (0.178, 0.034), (0.150, 0.026), (0.105, 0.034), (0.070, 0.024), (0.0, 0.024)], 48, "steel", "steel")
    dish = [(0.0003, 0.0635), (0.026, 0.0635), (0.029, 0.0600), (0.034, 0.0595), (0.060, 0.0640), (0.100, 0.0700), (0.150, 0.0775), (0.180, 0.0820), (0.1925, 0.0830), (0.1965, 0.0790), (0.188, 0.0660), (0.150, 0.0560), (0.060, 0.0440), (0.0003, 0.0440)]
    cover = lathe(dish, 90, "cover", "cover", closed=True)
    # Each spoke is a flat face that falls away to both sides.
    p = verts_of(cover)
    r, a = np.hypot(p[0], p[2]), np.arctan2(p[2], p[0]) - math.pi / 2
    off = np.abs((a + math.pi / 5) % (2 * math.pi / 5) - math.pi / 5)
    p[1] -= 0.015 * np.clip((off - 0.13) / 0.26, 0, 1) * np.clip((r - 0.036) / 0.05, 0, 1) * np.clip((0.190 - r) / 0.022, 0, 1) * (p[1] > 0.0578)
    set_verts(cover, p)
    for i in range(5):
        c = math.pi / 2 + (i + 0.5) * 2 * math.pi / 5
        window = [(0.071, 0.0), (0.088, -0.23), (0.163, -0.350), (0.1680, 0.0), (0.163, 0.350), (0.088, 0.23)]
        t = prism(rounded([(q * math.cos(c + t), q * math.sin(c + t)) for q, t in window], 2, 0.09), "y", -0.1, 0.2)
        cut(cover, t)
        drop(t)
    holes = []
    for a in np.arange(10) * math.pi / 5 + 0.12:
        holes.append(lathe([(0.0145, 0.0345), (0.0, 0.0345)], 14, "hole", "under"))
        holes[-1].data.transform(__import__("mathutils").Matrix.Translation((0.134 * math.cos(a), 0, 0.134 * math.sin(a))))
    for ob in (tire, steel, cover, *holes):
        shade(ob, 24 if ob is cover else 32)
    return join([tire, steel, cover, *holes])


def on_axles(w, axles, track, size=1.0):
    from mathutils import Matrix

    w.data.transform(Matrix.Scale(size, 4))
    for which, x in axles.items():
        for s, side in ((1, "left"), (-1, "right")):
            one = w.copy()
            one.name = f"wheel-{which}-{side}"
            one.location = (x, s * track, 0.317 * size)
            one.rotation_euler = (0, 0, 0 if s == 1 else math.pi)
            scene.collection.objects.link(one)
    bpy.data.objects.remove(w)


count = lambda ob: sum(len(p.vertices) - 2 for p in ob.data.polygons)


def pictures(folder, hdr, only=None):
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = "GPU"
    except Exception as e:
        print("cpu", e)
    scene.cycles.samples, scene.cycles.use_denoising = 40, True
    scene.render.resolution_x, scene.render.resolution_y = 960, 560
    world = scene.world = bpy.data.worlds.new("w")
    world.use_nodes = True
    nt = world.node_tree
    tex = nt.nodes.new("ShaderNodeTexEnvironment")
    tex.image = bpy.data.images.load(hdr)
    nt.links.new(tex.outputs[0], next(n for n in nt.nodes if n.type == "BACKGROUND").inputs[0])
    ground = put("ground", [(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [(0, 1, 2, 3)], "steel")
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    from mathutils import Vector
    VIEWS = {"front-left": ((5.0, 3.6, 1.55), (0.1, 0, 0.6), 50), "rear-left": ((-5.2, 3.5, 1.5), (-0.1, 0, 0.62), 50), "side": ((0, 9, 0.9), (0, 0, 0.68), 62), "front": ((8, 0, 0.85), (0, 0, 0.66), 75),
             "rear": ((-8, 0, 0.95), (0, 0, 0.7), 75), "nose": ((3.9, 1.5, 0.95), (1.9, 0.35, 0.6), 50), "wheel": ((2.2, 2.6, 0.55), (1.365, 0.85, 0.34), 60), "above": ((3.6, 2.6, 3.4), (0, 0, 0.7), 45)}
    for name, (at, to, lens) in VIEWS.items():
        if only and name not in only:
            continue
        cam.location, cam.data.lens = at, lens
        cam.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{folder}/{name}.png"
        bpy.ops.render.render(write_still=True)
