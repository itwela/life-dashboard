import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, CanvasTexture, Color, DoubleSide, Group, HalfFloatType, InstancedMesh, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer, WebGLRenderTarget,
  type Material, type MeshPhysicalMaterial, type Object3D, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Body, Spot } from "./bodies";

/**
 * The shop: a room modelled and lit ahead of time (scripts/garage/room.py), so showing it is two pictures
 * and no lights at all, with one car standing on a polished floor. It draws a frame when something has
 * changed and never otherwise, so standing still costs nothing.
 */

const FOV = 44;
/** The room is turned a little round the car, so that the shutters and the open bay are behind it. */
const TURN = (20 * Math.PI) / 180;
/** The ground that was lit with the room, in its own frame: from and to, forward and to the right. */
const GROUND = { x: [-13, 8.2], z: [-7.6, 14.2] };
/** Where the light bar stands, in the room's own frame. */
const BAR = [-5, 1.62, 0.55] as const;
const EMBLEM = 4.15;

/** How the same room is shown by day and by night. `lamps`: what the tubes and the bar look like, and what the paint sees of them. */
const LIGHT = {
  day: { room: 2.3, floor: 2.3, street: 4.2, lamps: 6, seen: 16, halo: 0.85, exposure: 1.0 },
  night: { room: 1.35, floor: 1.35, street: 0.035, lamps: 6, seen: 15, halo: 1, exposure: 1.0 },
};

const still = (v: { value: number; to: number; speed: number }) => Math.abs(v.to - v.value) < 4e-4 && Math.abs(v.speed) < 2e-3;

export interface Shop {
  /** Puts a car on the floor in place of the last one, or none. */
  show(body: Body | null, paint: string): Promise<void>;
  paint(hex: string): void;
  /** What the car's own odometer reads. Blank when nobody knows. */
  miles(reading: string): void;
  look(spot: Spot, jump?: boolean): void;
  night(on: boolean): void;
  /** Pixels the page covers on each side, so the car stands in what is left. */
  room(edges: { left: number; right: number; top: number; bottom: number }): void;
  /** A step nearer (above 0) or further back (below 0). The next part starts from its own distance again. */
  zoom(way: number): void;
  /** A small square picture of one place on the car, for a tile. Null while there is no car. */
  snap(spot: Spot): string | null;
  pause(on: boolean): void;
  /** What the last frame took. For measuring. */
  info(): { calls: number; triangles: number; frames: number; ratio: number; size: [number, number]; took: number[] };
  close(): void;
}

export function openShop(host: HTMLElement, options: { night: boolean; calm: boolean; small: boolean; lost: () => void }): Shop {
  const gl = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  // Asking whether each shader compiled makes the browser stop and wait for it.
  gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  gl.toneMapping = ACESFilmicToneMapping;
  gl.info.autoReset = false;
  const canvas = gl.domElement;
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);

  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, 0.1, 60);
  let light = options.night ? LIGHT.night : LIGHT.day;
  let shut = false, paused = false, frame = 0, before = 0, frames = 0, broken = false;
  const took: number[] = [];
  /** 1 is full detail. It steps down only while the camera moves, and only on a device that can't keep up. */
  let pace = 1;

  // ── The room ── everything in it is on layer 1 too, which is what the floor mirrors.
  const pictures = new TextureLoader(), kept: Texture[] = [];
  async function picture(name: string, upright = false) {
    const t = await pictures.loadAsync(`/garage/${name}.webp`);
    if (shut) { t.dispose(); throw new Error("closed"); }
    t.colorSpace = SRGBColorSpace;
    t.flipY = upright;
    t.anisotropy = Math.min(options.small ? 4 : 16, gl.capabilities.getMaxAnisotropy());
    kept.push(t);
    return t;
  }
  const room = new Group();
  room.rotation.y = TURN;
  const flat = { room: new MeshBasicMaterial(), street: new MeshBasicMaterial({ side: DoubleSide }), glow: new MeshBasicMaterial(), parked: new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 }) };
  const haze = document.createElement("canvas");
  haze.width = 128;
  haze.height = 256;
  {
    // Many soft dots down a line, so the glow is as long as the bar is.
    const g = haze.getContext("2d")!;
    g.globalCompositeOperation = "lighter";
    for (let y = 74; y <= 182; y += 4) {
      const f = g.createRadialGradient(64, y, 0, 64, y, 62);
      f.addColorStop(0, "rgba(215,235,255,0.13)");
      f.addColorStop(0.12, "rgba(205,228,255,0.045)");
      f.addColorStop(0.45, "rgba(195,220,255,0.012)");
      f.addColorStop(1, "rgba(190,215,255,0)");
      g.fillStyle = f;
      g.fillRect(0, y - 62, 128, 124);
    }
  }
  const halo = new Sprite(new SpriteMaterial({ map: new CanvasTexture(haze), blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  halo.position.set(BAR[0] + 0.1, BAR[1], BAR[2]);
  halo.scale.set(2.4, 4.8, 1);
  halo.layers.enable(1);
  room.add(halo);
  /** Day and night are two pictures each. The other pair is only fetched when he changes over. */
  const lit = new Map<boolean, Promise<{ walls: Texture; ground: Texture }>>();
  const pair = (night: boolean) => {
    const name = night ? "night" : "day";
    if (!lit.has(night)) lit.set(night, Promise.all([picture(`room-${name}${options.small ? "-small" : ""}`), picture(`floor-${name}`, true)]).then(([walls, ground]) => ({ walls, ground })));
    return lit.get(night)!;
  };

  // ── The floor: pale epoxy with the emblem on it, the car's shade, and a mirror of the shop ──
  const mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType, minFilter: LinearFilter, generateMipmaps: false, samples: options.small ? 0 : 2 });
  const mirrorCamera = new PerspectiveCamera(), mirrorAt = new Matrix4();
  const floorUniforms = { ground: { value: null as Texture | null }, emblem: { value: null as Texture | null }, gain: { value: light.floor }, mirror: { value: mirror.texture }, mirrorAt: { value: mirrorAt }, car: { value: 0 }, plain: { value: 0 }, texel: { value: 1 / 512 } };
  const wide = GROUND.x[1] - GROUND.x[0], deep = GROUND.z[1] - GROUND.z[0];
  const floor = new Mesh(
    new PlaneGeometry(wide, deep).rotateX(-Math.PI / 2).translate((GROUND.x[0] + GROUND.x[1]) / 2, 0, (GROUND.z[0] + GROUND.z[1]) / 2),
    new ShaderMaterial({
      uniforms: floorUniforms,
      vertexShader: `uniform mat4 mirrorAt; varying vec3 at; varying vec2 spot; varying vec4 seen; void main() { spot = uv; vec4 p = modelMatrix * vec4(position, 1.0); at = p.xyz; seen = mirrorAt * p; gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: `varying vec3 at; varying vec2 spot; varying vec4 seen; uniform sampler2D ground, emblem, mirror; uniform float gain, car, plain, texel;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        void main() {
          vec3 look = normalize(at - cameraPosition);
          vec2 on = at.zx / ${(EMBLEM * 2).toFixed(2)} + 0.5;
          vec4 sign = texture2D(emblem, on);
          sign.a *= step(length(at.xz), ${(EMBLEM * 0.997).toFixed(3)}) * (1.0 - plain);
          float scuff = noise(at.xz * 2.3) * 0.6 + noise(at.xz * 9.0) * 0.4;
          vec3 stone = mix(vec3(0.60, 0.62, 0.62), sign.rgb / max(sign.a, 0.01), sign.a) * (0.94 + 0.1 * scuff);
          // Shade under the car: soft at its edges, dark where the tires touch.
          float under = box(at.xz, vec2(2.12, 0.80), 0.35);
          float shade = mix(1.0, 0.03 + 0.97 * pow(smoothstep(-0.25, 1.25, under), 0.8), car);
          vec2 foot = vec2(abs(at.x + 0.015) - 1.35, abs(at.z) - 0.79);
          shade *= 1.0 - 0.9 * car * exp(-dot(foot * vec2(3.6, 5.5), foot * vec2(3.6, 5.5)));
          vec3 colour = stone * texture2D(ground, spot).rgb * 2.0 * gain * shade;
          vec2 uv = seen.xy / seen.w;
          vec3 other = vec3(0.0);
          float blur = 2.2 + 0.8 * scuff, jitter = hash(at.xz * 731.0) - 0.5;
          // Held to what a screen can show, or the lamps would leave single white dots.
          ${options.small
            ? "for (int i = -2; i <= 2; i++) other += min(texture2D(mirror, uv + vec2(jitter * 0.5, float(i) * 1.35 + jitter) * texel * blur).rgb, vec3(1.6)) * (1.0 - abs(float(i)) * 0.26) * 1.516;"
            : "for (int i = -4; i <= 4; i++) other += min(texture2D(mirror, uv + vec2(jitter * 0.5, float(i) + jitter * 0.8) * texel * blur).rgb, vec3(1.6)) * (1.0 - abs(float(i)) * 0.19);"}
          float graze = pow(1.0 - clamp(-look.y, 0.0, 1.0), 3.0);
          colour = mix(colour, other / 5.2, clamp(0.05 + 0.62 * graze, 0.0, 0.7) * (0.85 + 0.15 * scuff));
          gl_FragColor = vec4(colour, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  room.add(floor);
  scene.add(room);

  // What the car reflects: the shop itself, with its lamps as bright as lamps are. Made once for day and once for night, not once a frame.
  let around: WebGLRenderTarget | null = null;
  function reflectRoom() {
    const pmrem = new PMREMGenerator(gl), was = car?.visible;
    if (car) car.visible = false;
    halo.visible = false;
    // The paint sees a plain pale floor, or the emblem would stain a silver car red and yellow.
    floorUniforms.car.value = floorUniforms.plain.value = 1;
    flat.glow.color.setRGB(0.92, 0.98, 1.04).multiplyScalar(light.seen);
    // One long soft light over the car draws the clean line along its shoulders.
    const over = new Mesh(new PlaneGeometry(3.6, 0.5).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: new Color(1, 1.03, 1.08).multiplyScalar(options.night ? 9 : 12) }));
    over.position.set(0, 3.4, -1.2);
    scene.add(over);
    const next = pmrem.fromScene(scene, 0, 0.1, 60, { size: options.small ? 128 : 512, position: new Vector3(0, 1.1, 0) });
    scene.remove(over);
    over.geometry.dispose();
    over.material.dispose();
    scene.environment = next.texture;
    scene.environmentIntensity = options.night ? 1.05 : 1.45;
    around?.dispose();
    around = next;
    pmrem.dispose();
    halo.visible = true;
    floorUniforms.plain.value = 0;
    floorUniforms.car.value = car ? 1 : 0;
    flat.glow.color.setRGB(0.92, 0.98, 1.04).multiplyScalar(light.lamps);
    if (car) car.visible = was!;
  }

  // ── The camera ── springs, so it leaves gently and arrives gently wherever it was going.
  const spring = (value: number) => ({ value, to: value, speed: 0 });
  const cam = { yaw: spring(-0.65), pitch: spring(0.14), far: spring(9), x: spring(0), y: spring(0.66), z: spring(0) };
  const moving = Object.values(cam);
  let spot: Spot | null = null, zoom = 1, held = false, edges = { left: 0, right: 0, top: 0, bottom: 0 }, w = 1, h = 1;

  /** Far enough back that what the spot asks for fits in the part of the screen that is free. */
  function distance(s: Spot) {
    const wide = Math.max(80, w - edges.left - edges.right), tall = Math.max(80, h - edges.top - edges.bottom);
    return Math.min(s.far ?? 15, Math.max((s.fit[0] * h) / wide, (s.fit[1] * h) / tall) / (2 * Math.tan((FOV * Math.PI) / 360)));
  }
  function aim(jump = false) {
    if (!spot) return;
    const turn = 2 * Math.PI, yaw = (spot.yaw * Math.PI) / 180;
    cam.yaw.to = yaw + Math.round((cam.yaw.value - yaw) / turn) * turn;
    cam.pitch.to = (spot.pitch * Math.PI) / 180;
    [cam.x.to, cam.y.to, cam.z.to] = spot.at;
    cam.far.to = distance(spot) * zoom;
    if (jump || options.calm) for (const s of moving) { s.value = s.to; s.speed = 0; }
    wake();
  }
  function step(dt: number) {
    const pull = held ? 16 : 4.6;
    let done = true;
    for (const s of moving) {
      // Solved exactly, so a slow frame can't make it overshoot.
      const gap = s.value - s.to, push = (s.speed + pull * gap) * dt, fade = Math.exp(-pull * dt);
      s.speed = (s.speed - pull * push) * fade;
      s.value = s.to + (gap + push) * fade;
      if (still(s)) { s.value = s.to; s.speed = 0; } else done = false;
    }
    return done;
  }
  function place() {
    const flat = Math.cos(cam.pitch.value) * cam.far.value;
    camera.position.set(cam.x.value + Math.cos(cam.yaw.value) * flat, Math.max(0.16, cam.y.value + Math.sin(cam.pitch.value) * cam.far.value), cam.z.value + Math.sin(cam.yaw.value) * flat);
    camera.lookAt(cam.x.value, cam.y.value, cam.z.value);
    camera.setViewOffset(w, h, (edges.right - edges.left) / 2, (edges.bottom - edges.top) / 2, w, h);
    camera.updateMatrixWorld();
  }

  // ── Drawing ──
  const full = () => Math.min(devicePixelRatio || 1, 2, Math.sqrt((options.small ? 0.95e6 : 5e6) / (w * h)));
  let ratio = 0;
  function sharp(to: number) {
    if (Math.abs(to - ratio) < 0.01) return;
    ratio = to;
    gl.setPixelRatio(ratio);
    gl.setSize(w, h, false);
    const mw = Math.max(16, Math.min(1024, Math.round((w * ratio) / (options.small ? 3 : 2)))), mh = Math.max(16, Math.round((mw * h) / w));
    mirror.setSize(mw, mh);
    floorUniforms.texel.value = 1 / mh;
  }
  const HALF = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), clear = new Color();
  mirrorCamera.matrixAutoUpdate = false;
  mirrorCamera.up.set(0, -1, 0);
  mirrorCamera.layers.set(1);
  function draw() {
    gl.info.reset();
    if (ready) {
      // From under the floor, looking up at the same point: what a mirror there would show, turned left to right.
      mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
      mirrorCamera.projectionMatrix.elements[8] *= -1;
      mirrorCamera.projectionMatrixInverse.copy(mirrorCamera.projectionMatrix).invert();
      mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
      // lookAt aims from where the camera last was in the world, so it has to be moved there first.
      mirrorCamera.updateMatrix();
      mirrorCamera.updateMatrixWorld(true);
      mirrorCamera.lookAt(cam.x.value, -cam.y.value, cam.z.value);
      mirrorCamera.updateMatrix();
      mirrorCamera.updateMatrixWorld(true);
      mirrorAt.copy(HALF).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
      const back = gl.getClearColor(clear).clone(), alpha = gl.getClearAlpha();
      gl.setRenderTarget(mirror);
      gl.setClearColor(0, 1);
      gl.clear();
      gl.render(scene, mirrorCamera);
      gl.setRenderTarget(null);
      gl.setClearColor(back, alpha);
    }
    gl.render(scene, camera);
  }

  function wake() {
    if (frame || shut || paused || broken || fetching || !w) return;
    before = 0;
    frame = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    frame = 0;
    if (shut || paused || broken || fetching) return;
    const gap = before ? now - before : 0;
    before = now;
    if (gap && gap < 250) {
      took.push(gap);
      if (took.length > 240) took.shift();
      const last = took.slice(-12);
      if (last.length === 12 && pace > 0.5 && last.reduce((a, b) => a + b) / 12 > 24) { pace = Math.max(0.5, pace - 0.2); took.length = 0; }
    }
    const done = step(Math.min(0.05, (gap || 16) / 1000));
    place();
    sharp(full() * (done ? 1 : pace));
    draw();
    frames++;
    if (!done) frame = requestAnimationFrame(tick);
  }

  // ── The car ──
  let car: Object3D | null = null, ready = false, fetching = false, coat: MeshPhysicalMaterial | null = null, asked = 0, colour = "", reading = "";
  /** The small green screen on the dash. A model without a part called "odometer" just doesn't have one. */
  let screen: { picture: CanvasTexture; draw: () => void } | null = null;
  function dashScreen(mesh: Mesh) {
    // Its picture is laid on by where each corner is, since the model keeps no map for it.
    const at = mesh.geometry.getAttribute("position"), uv = new Float32Array(at.count * 2);
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    for (let i = 0; i < at.count; i++) uv.set([(at.getZ(i) - min.z) / (max.z - min.z), (at.getY(i) - min.y) / (max.y - min.y)], i * 2);
    mesh.geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    const face = document.createElement("canvas"), g = face.getContext("2d")!;
    face.width = 368;
    face.height = 148;
    const picture = new CanvasTexture(face);
    picture.colorSpace = SRGBColorSpace;
    picture.anisotropy = 4;
    const draw = () => {
      g.fillStyle = "#97a67c";
      g.fillRect(0, 0, 368, 148);
      g.fillStyle = "#1a2114";
      g.font = "600 26px ui-sans-serif, system-ui, sans-serif";
      g.textAlign = "left";
      g.fillText("ODO", 20, 40);
      g.textAlign = "right";
      g.fillText("miles", 348, 134);
      g.font = "600 74px ui-monospace, Menlo, monospace";
      g.fillText(reading || "------", 350, 104);
      picture.needsUpdate = true;
    };
    draw();
    const m = mesh.material as MeshPhysicalMaterial;
    m.map = m.emissiveMap = picture;
    m.color.set(0x333333);
    m.emissive.set(0xffffff); // lit from behind, as the real one is
    m.emissiveIntensity = 0.8;
    m.needsUpdate = true;
    return { picture, draw };
  }
  const load = async (file: string) => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(file)).scene;
  function empty(o: Object3D) {
    o.traverse((m) => {
      if (!(m instanceof Mesh)) return;
      m.geometry.dispose();
      for (const one of [m.material].flat() as MeshPhysicalMaterial[]) { one.map?.dispose(); one.dispose(); }
      if (m instanceof InstancedMesh) m.dispose();
    });
  }
  function picturesOf(o: Object3D) {
    const all = new Set<Texture>();
    o.traverse((m) => { if (m instanceof Mesh) { const { map } = m.material as MeshStandardMaterial; if (map) all.add(map); } });
    return all;
  }
  /** Four wheels are one wheel drawn four times. */
  function together(root: Object3D) {
    root.updateMatrixWorld(true);
    const same = new Map<string, Mesh[]>();
    root.traverse((o) => { if (o instanceof Mesh && (/^wheel/.test(o.name) || /^wheel/.test(o.parent?.name ?? ""))) same.set(o.geometry.uuid, [...(same.get(o.geometry.uuid) ?? []), o]); });
    for (const list of same.values()) {
      if (list.length < 2) continue;
      const all = new InstancedMesh(list[0].geometry, list[0].material, list.length);
      list.forEach((m, i) => { all.setMatrixAt(i, m.matrixWorld); m.removeFromParent(); });
      all.computeBoundingSphere();
      root.add(all);
    }
  }

  /** Gives the browser a frame to draw and to hear a tap between two heavy steps. */
  const breathe = () => new Promise<void>((done) => setTimeout(done, 0));
  /** The shaders for the stage and for the mirror, which are two sets, made without holding up the page. */
  async function prepare() {
    const was = gl.getRenderTarget();
    gl.setRenderTarget(mirror);
    const mirrored = gl.compileAsync(scene, mirrorCamera);
    gl.setRenderTarget(was);
    await Promise.all([mirrored, gl.compileAsync(scene, camera)]);
  }
  /** Settles once the room is lit. Only then is it known what the paint reflects, which its shader depends on. */
  let roomLit = () => {}, roomLost = () => {};
  const lighting = new Promise<void>((done, failed) => { roomLit = done; roomLost = () => failed(new Error("no room")); });
  lighting.catch(() => {});

  const shop: Shop = {
    async show(body, paint) {
      const mine = ++asked;
      // Nothing is drawn while the first car is on its way: the stage is still covered.
      fetching = !!body && !car;
      if (!body) {
        if (car) { scene.remove(car); empty(car); }
        car = coat = screen = null;
        floorUniforms.car.value = 0;
        return wake();
      }
      const [next] = await Promise.all([load(options.small ? body.small ?? body.file : body.file), lighting]);
      if (shut || mine !== asked) return empty(next);
      together(next);
      coat = screen = null;
      next.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const m = o.material as MeshPhysicalMaterial;
        if (m.name === "paint") coat = m;
        if (m.name === "odometer") screen = dashScreen(o);
        if (m.transparent) m.forceSinglePass = true;
        // On a phone only the paint keeps its second, clear coat. On rubber and seats nobody sees it, and it nearly doubles the work.
        if (options.small && m.name !== "paint") m.clearcoat = 0;
        // The floor only mirrors what is on the outside.
        const inside = /^(inside|cloth|dash|steering|odometer)/.test(m.name);
        if (inside) m.envMapIntensity = m.name === "inside-dials" ? 0.35 : 0.75; // under a roof, and what is printed stays black
        else if (m.name !== "window") o.layers.enable(1);
      });
      if (car) { scene.remove(car); empty(car); }
      car = next;
      floorUniforms.car.value = 1;
      scene.add(next);
      colour = "";
      shop.paint(paint);
      next.visible = false;
      for (const picture of picturesOf(next)) { gl.initTexture(picture); await breathe(); }
      next.visible = true;
      if (shut || mine !== asked) return;
      await prepare();
      if (shut || mine !== asked) return;
      fetching = false;
      wake();
    },
    paint(hex) {
      if (!coat || hex === colour) return;
      colour = hex;
      coat.color.set(hex);
      wake();
    },
    miles(next) {
      if (next === reading) return;
      reading = next;
      screen?.draw();
      if (screen) wake();
    },
    look(next, jump) { spot = next; zoom = 1; aim(jump); },
    night(on) {
      options.night = on;
      pair(on).then(({ walls, ground }) => {
        if (shut || options.night !== on) return;
        light = on ? LIGHT.night : LIGHT.day;
        flat.room.map = walls;
        flat.room.color.setScalar(light.room);
        flat.room.needsUpdate = true;
        flat.street.color.set(on ? 0x8fa6ff : 0xffffff).multiplyScalar(light.street);
        (halo.material as SpriteMaterial).opacity = light.halo;
        floorUniforms.ground.value = ground;
        floorUniforms.gain.value = light.floor;
        gl.toneMappingExposure = light.exposure;
        reflectRoom();
        roomLit();
        wake();
      }, () => { if (!shut) options.lost(); });
    },
    room(next) { edges = next; aim(frames === 0); },
    zoom(way) { zoomTo(zoom * (way > 0 ? 0.85 : 1 / 0.85)); },
    snap(at) {
      if (!car || broken || shut) return null;
      const size = 192, flat = Math.cos((at.pitch * Math.PI) / 180), far = at.far ?? Math.min(7, (Math.min(at.fit[0], 3.4) * 0.8) / (2 * Math.tan((FOV * Math.PI) / 360)));
      const eye = new PerspectiveCamera(FOV, 1, 0.1, 60), yaw = (at.yaw * Math.PI) / 180;
      eye.position.set(at.at[0] + Math.cos(yaw) * flat * far, Math.max(0.16, at.at[1] + Math.sin((at.pitch * Math.PI) / 180) * far), at.at[2] + Math.sin(yaw) * flat * far);
      eye.lookAt(...at.at);
      const picture = document.createElement("canvas");
      picture.width = picture.height = size;
      // Drawn in a corner of the stage, copied off it, and drawn over again before anyone sees.
      gl.setViewport(0, 0, size / ratio, size / ratio);
      gl.setScissor(0, 0, size / ratio, size / ratio);
      gl.setScissorTest(true);
      floorUniforms.car.value = 0;
      gl.render(scene, eye);
      floorUniforms.car.value = 1;
      picture.getContext("2d")!.drawImage(canvas, 0, canvas.height - size, size, size, 0, 0, size, size);
      gl.setScissorTest(false);
      gl.setViewport(0, 0, w, h);
      if (!paused) { place(); draw(); }
      return picture.toDataURL(options.small ? "image/jpeg" : "image/webp", 0.8);
    },
    pause(on) {
      paused = on;
      if (on) { cancelAnimationFrame(frame); frame = 0; } else wake();
    },
    info: () => ({ calls: gl.info.render.calls, triangles: gl.info.render.triangles, frames, ratio, size: [canvas.width, canvas.height], took: [...took] }),
    close() {
      shut = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      stop.abort();
      if (car) empty(car);
      room.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      for (const thing of [floor.material as Material, ...Object.values(flat), halo.material, (halo.material as SpriteMaterial).map, mirror, around, ...kept]) thing?.dispose();
      gl.dispose();
      gl.forceContextLoss();
      canvas.remove();
    },
  };

  // ── Size, touch, and a graphics chip that goes away ──
  const watch = new ResizeObserver(() => {
    const [nw, nh] = [host.clientWidth, host.clientHeight];
    if (!nw || !nh || (nw === w && nh === h)) return;
    [w, h] = [nw, nh];
    camera.aspect = w / h;
    ratio = 0;
    sharp(full());
    aim(true);
    // In the same frame, so a resize never shows an empty stage.
    if (!paused && !broken && !fetching && ready) { place(); draw(); }
  });
  watch.observe(host);

  const stop = new AbortController(), on = { signal: stop.signal };
  const fingers = new Map<number, { x: number; y: number }>();
  let apart = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const zoomTo = (to: number) => { if (!spot) return; zoom = Math.min(1.35, Math.max(0.55, to)); cam.far.to = distance(spot) * zoom; wake(); };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    held = true;
    if (fingers.size === 2) apart = spread() * zoom;
  }, on);
  canvas.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) return zoomTo(apart / Math.max(20, spread()));
    cam.yaw.to -= dx * 0.0062;
    cam.pitch.to = Math.min(1.15, Math.max(0.015, cam.pitch.to + dy * 0.0045));
    wake();
  }, on);
  const up = (e: PointerEvent) => { fingers.delete(e.pointerId); held = fingers.size > 0; };
  canvas.addEventListener("pointerup", up, on);
  canvas.addEventListener("pointercancel", up, on);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomTo(zoom * Math.exp(Math.sign(e.deltaY) * Math.min(60, Math.abs(e.deltaY)) * 0.0022)); }, { ...on, passive: false });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (shut) return; broken = true; options.lost(); }, on);

  Promise.all([load("/garage/room.glb"), picture(options.small ? "street-small" : "street"), picture(options.small ? "emblem-phone" : "emblem", true), pair(options.night)]).then(async ([model, street, emblem, { walls, ground }]) => {
    // One at a time, since each one holds up the page while it goes to the graphics chip.
    for (const one of [street, emblem, walls, ground]) { if (shut) break; gl.initTexture(one); await breathe(); }
    if (shut) return empty(model);
    flat.street.map = street;
    floorUniforms.emblem.value = emblem;
    for (const o of [...model.children] as Mesh[]) {
      const kind = o.name as keyof typeof flat;
      (o.material as Material).dispose();
      o.material = flat[kind];
      o.layers.enable(1);
      room.add(o);
    }
    ready = true;
    shop.night(options.night);
  }).catch(() => { roomLost(); if (!shut) options.lost(); });
  return shop;
}

/** Brings what the shop needs onto the device ahead of time, so opening the Garage doesn't wait for it. */
export function fetchShop(body: Body, night: boolean, small: boolean) {
  const time = night ? "night" : "day";
  const files = ["/garage/room.glb", small ? body.small ?? body.file : body.file, `/garage/room-${time}${small ? "-small" : ""}.webp`, `/garage/floor-${time}.webp`, `/garage/${small ? "street-small" : "street"}.webp`, `/garage/${small ? "emblem-phone" : "emblem"}.webp`];
  // As low as it goes: anything he asks for himself comes first.
  for (const file of files) void fetch(file, { priority: "low" }).then((r) => r.arrayBuffer()).catch(() => {});
}
