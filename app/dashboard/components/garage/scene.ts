import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, CircleGeometry, Color, HalfFloatType, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, WebGLRenderer, WebGLRenderTarget,
  type Material, type MeshPhysicalMaterial, type Object3D, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Body, Spot } from "./bodies";

/**
 * The shop: one photographed workshop, one car, one polished floor. It draws a frame when something
 * has changed and never otherwise, so standing still costs nothing.
 *
 * All the light comes from the photo and the lamps over the car, so the paint shows the real room.
 */

const EYE = 1.6; // how high the photo was taken from
const ROOM = 18;
const TURN = 4.5; // which way the photo faces
const FOV = 30;

/** Reads the photo in the direction something is seen from where it was taken. */
const PHOTO = /* glsl */ `
  uniform sampler2D photo;
  uniform float gain, lamps;
  vec3 room(vec3 d, float blur) {
    d = normalize(d);
    vec2 at = vec2(atan(d.z, d.x) * 0.15915494 + ${(TURN / (2 * Math.PI)).toFixed(4)}, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    // The seam where the angle jumps would otherwise pick the smallest copy and leave a line.
    vec2 dx = dFdx(at), dy = dFdy(at);
    dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
    float k = exp2(blur);
    vec3 c = textureGrad(photo, at, dx * k + vec2(k - 1.0) * 0.0004, dy * k).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return mix(vec3(l), c, 0.86) * (gain + lamps * smoothstep(0.62, 0.98, l));
  }`;

/** The photo's own levels: how much of the room is lit, and how bright its tubes are. */
const LIGHT = {
  night: { gain: 0.3, lamps: 2.6, over: 60, side: 3.2, exposure: 1.05, floor: 0.8, tint: new Color(0.88, 0.96, 1.1) },
  day: { gain: 0.95, lamps: 2.4, over: 34, side: 3.4, exposure: 1.0, floor: 0.9, tint: new Color(1, 1, 1) },
};

const still = (v: { value: number; to: number; speed: number }) => Math.abs(v.to - v.value) < 4e-4 && Math.abs(v.speed) < 2e-3;

export interface Shop {
  show(body: Body, paint: string): Promise<void>;
  paint(hex: string): void;
  look(spot: Spot, jump?: boolean): void;
  night(on: boolean): void;
  /** Pixels the page covers on each side, so the car stands in what is left. */
  room(edges: { left: number; right: number; top: number; bottom: number }): void;
  /** A step nearer (above 0) or further back (below 0). The next part starts from its own distance again. */
  zoom(way: number): void;
  pause(on: boolean): void;
  /** What the last frame took. For measuring. */
  info(): { calls: number; triangles: number; frames: number; ratio: number; size: [number, number]; took: number[] };
  close(): void;
}

export function openShop(host: HTMLElement, options: { night: boolean; calm: boolean; small: boolean; lost: () => void }): Shop {
  const gl = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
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

  // ── The room ──
  const shared = { photo: { value: null as Texture | null }, gain: { value: light.gain }, lamps: { value: light.lamps } };
  const walls = new Mesh(
    new SphereGeometry(ROOM, 48, 24),
    new ShaderMaterial({
      side: BackSide, depthWrite: false,
      uniforms: { ...shared, tint: { value: light.tint } },
      vertexShader: `varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${PHOTO} varying vec3 at; uniform vec3 tint;
        void main() {
          gl_FragColor = vec4(room(at - vec3(0.0, ${EYE.toFixed(1)}, 0.0), 1.4) * tint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  walls.renderOrder = -2;

  // ── The floor: the photo's own concrete, polished, with the car's reflection and its shadow ──
  const mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType, minFilter: LinearFilter, generateMipmaps: false, samples: options.small ? 0 : 2 });
  const mirrorCamera = new PerspectiveCamera(), mirrorAt = new Matrix4();
  const floorUniforms = { ...shared, tint: { value: light.tint }, mirror: { value: mirror.texture }, mirrorAt: { value: mirrorAt }, shine: { value: light.floor }, car: { value: 0 }, texel: { value: 1 / 512 } };
  const floor = new Mesh(
    new CircleGeometry(ROOM * 0.985, 64).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      uniforms: floorUniforms, depthWrite: false,
      vertexShader: `uniform mat4 mirrorAt; varying vec3 at; varying vec4 seen; void main() { at = position; seen = mirrorAt * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${PHOTO} varying vec3 at; varying vec4 seen; uniform vec3 tint; uniform sampler2D mirror; uniform float shine, car, texel;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        void main() {
          vec3 look = normalize(at - cameraPosition);
          float far = length(at.xz), near = smoothstep(11.0, 2.0, far);
          vec3 stone = room(at - vec3(0.0, ${EYE.toFixed(1)}, 0.0), 1.6);
          // Grain the photo is too coarse to have, fading before it could shimmer.
          float fine = smoothstep(9.0, 2.5, distance(at, cameraPosition));
          float wear = noise(at.xz * 1.3) * 0.55 + noise(at.xz * 4.1) * 0.3 + noise(at.xz * 11.0) * 0.15;
          float grain = mix(0.5, noise(at.xz * 90.0) * 0.6 + noise(at.xz * 210.0) * 0.4, fine);
          vec2 slab = abs(fract((at.xz + vec2(1.4, 2.1)) / vec2(4.2)) - 0.5) * 4.2;
          float edge = 2.1 - max(slab.x, slab.y), soft = max(0.008, fwidth(at.x) + fwidth(at.z));
          float joint = smoothstep(0.006 + soft, 0.0, edge) * near * min(1.0, 0.012 / soft);
          stone *= mix(1.0, 0.72 + 0.36 * wear + 0.22 * (grain - 0.5), near) * (1.0 - 0.6 * joint);
          // Shade under the car, soft at its edges and dark where the tires touch.
          // The pool of light the lamps throw round it.
          stone *= 1.0 + 1.1 * exp(-dot(at.xz * vec2(0.30, 0.42), at.xz * vec2(0.30, 0.42)));
          float under = box(at.xz, vec2(2.12, 0.80), 0.35);
          float shade = mix(1.0, 0.03 + 0.97 * smoothstep(-0.42, 0.85, under), car);
          vec2 foot = vec2(abs(at.x + 0.015) - 1.35, abs(at.z) - 0.79);
          shade *= 1.0 - 0.85 * car * exp(-dot(foot * vec2(5.0, 8.0), foot * vec2(5.0, 8.0)));
          float graze = pow(1.0 - clamp(-look.y, 0.0, 1.0), 4.0);
          float polish = shine * (0.05 + 0.75 * graze) * (0.55 + 0.6 * wear) * (1.0 - 0.7 * joint);
          vec3 up = reflect(look, vec3(0.0, 1.0, 0.0));
          vec3 lit = room(up, 3.6) * 0.8;
          vec3 colour = stone * shade * 0.8 + lit * polish * mix(1.0, 0.35, 1.0 - shade);
          vec2 uv = seen.xy / seen.w;
          vec4 other = vec4(0.0);
          float blur = 0.7 + 1.6 * wear;
          for (int i = -3; i <= 3; i++) other += texture2D(mirror, uv + vec2((grain - 0.5) * 2.0, (float(i) + (hash(at.xz * 731.0) - 0.5) * 1.4) * 1.7) * texel * blur) * (1.0 - abs(float(i)) * 0.18);
          other /= 4.84;
          colour = mix(colour, other.rgb / max(other.a, 0.001), other.a * clamp(polish * 1.5 + 0.05, 0.0, 0.6) * car);
          gl_FragColor = vec4(colour * tint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  floor.renderOrder = -1;

  // ── The lamps over the car ── seen by the camera, and much brighter in what the paint reflects.
  const tube = new BoxGeometry(3.4, 0.05, 0.09), glow = new MeshBasicMaterial({ color: new Color(5, 5.4, 5.8) }), metal = new MeshBasicMaterial({ color: 0x0b0d10 });
  const shade = new BoxGeometry(3.56, 0.07, 0.3);
  for (const z of [-1.15, 1.15]) {
    const t = new Mesh(tube, glow), s = new Mesh(shade, metal);
    t.position.set(0, 2.86, z);
    s.position.set(0, 2.92, z);
    scene.add(t, s);
  }
  scene.add(walls, floor);

  // What the car reflects. Made once for day and once for night, not once a frame.
  let around: WebGLRenderTarget | null = null;
  function reflectRoom() {
    if (!shared.photo.value) return;
    const all = new Scene(), pmrem = new PMREMGenerator(gl);
    const inside = new Mesh(walls.geometry, walls.material);
    all.add(inside);
    const over = new MeshBasicMaterial({ color: new Color(1, 1.05, 1.12).multiplyScalar(light.over) }), side = new MeshBasicMaterial({ color: new Color(1, 1.03, 1.08).multiplyScalar(light.side) });
    for (const z of [-1.15, 1.15]) { const t = new Mesh(new BoxGeometry(3.4, 0.05, 0.16), over); t.position.set(0, 2.2, z); all.add(t); }
    // Two long, dim panels low on either side draw one clean line down the doors.
    for (const z of [-7, 7]) { const p = new Mesh(new BoxGeometry(11, 0.9, 0.05), side); p.position.set(0, 1.9, z); all.add(p); }
    const dark = new Mesh(new CircleGeometry(14, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(0.055, 0.058, 0.062).multiplyScalar(options.night ? 0.5 : 2.2) }));
    dark.position.y = -0.9;
    all.add(dark);
    const next = pmrem.fromScene(all, 0, 0.1, 60, { size: options.small ? 256 : 512 });
    scene.environment = next.texture;
    around?.dispose();
    around = next;
    pmrem.dispose();
    all.traverse((o) => { if (o instanceof Mesh && o !== inside) { o.geometry.dispose(); (o.material as Material).dispose(); } });
  }

  // ── The camera ── springs, so it leaves gently and arrives gently wherever it was going.
  const spring = (value: number) => ({ value, to: value, speed: 0 });
  const cam = { yaw: spring(-0.65), pitch: spring(0.14), far: spring(9), x: spring(0), y: spring(0.66), z: spring(0) };
  const moving = Object.values(cam);
  let spot: Spot | null = null, zoom = 1, held = false, edges = { left: 0, right: 0, top: 0, bottom: 0 }, w = 1, h = 1;

  /** Far enough back that what the spot asks for fits in the part of the screen that is free. */
  function distance(s: Spot) {
    const wide = Math.max(80, w - edges.left - edges.right), tall = Math.max(80, h - edges.top - edges.bottom);
    return Math.min(15, Math.max((s.fit[0] * h) / wide, (s.fit[1] * h) / tall) / (2 * Math.tan((FOV * Math.PI) / 360)));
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
  const full = () => Math.min(devicePixelRatio || 1, 2, Math.sqrt((options.small ? 1.6e6 : 5e6) / (w * h)));
  let ratio = 0;
  function sharp(to: number) {
    if (Math.abs(to - ratio) < 0.01) return;
    ratio = to;
    gl.setPixelRatio(ratio);
    gl.setSize(w, h, false);
    const mw = Math.max(16, Math.min(1024, Math.round((w * ratio) / 2))), mh = Math.max(16, Math.round((mw * h) / w));
    mirror.setSize(mw, mh);
    floorUniforms.texel.value = 1 / mh;
  }
  const HALF = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), clear = new Color();
  mirrorCamera.matrixAutoUpdate = false;
  mirrorCamera.up.set(0, -1, 0);
  mirrorCamera.layers.set(1);
  function draw() {
    gl.info.reset();
    if (car) {
      // From under the floor, looking up at the same point: what a mirror there would show, turned left to right.
      mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
      mirrorCamera.projectionMatrix.elements[8] *= -1;
      mirrorCamera.projectionMatrixInverse.copy(mirrorCamera.projectionMatrix).invert();
      mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
      mirrorCamera.lookAt(cam.x.value, -cam.y.value, cam.z.value);
      mirrorCamera.updateMatrix();
      mirrorCamera.updateMatrixWorld(true);
      mirrorAt.copy(HALF).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
      const back = gl.getClearColor(clear).clone(), alpha = gl.getClearAlpha();
      gl.setRenderTarget(mirror);
      gl.setClearColor(0, 0);
      gl.clear();
      gl.render(scene, mirrorCamera);
      gl.setRenderTarget(null);
      gl.setClearColor(back, alpha);
    }
    gl.render(scene, camera);
  }

  function wake() {
    if (frame || shut || paused || broken || !w) return;
    before = 0;
    frame = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    frame = 0;
    if (shut || paused || broken) return;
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
  let car: Object3D | null = null, coat: MeshPhysicalMaterial | null = null, asked = 0, colour = "";
  function empty(o: Object3D) {
    o.traverse((m) => {
      if (!(m instanceof Mesh)) return;
      m.geometry.dispose();
      for (const one of [m.material].flat() as MeshPhysicalMaterial[]) { one.map?.dispose(); one.dispose(); }
      if (m instanceof InstancedMesh) m.dispose();
    });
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

  const shop: Shop = {
    async show(body, paint) {
      const mine = ++asked;
      const { scene: next } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(body.file);
      if (shut || mine !== asked) return empty(next);
      together(next);
      coat = null;
      next.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const m = o.material as MeshPhysicalMaterial;
        if (m.name === "paint") coat = m;
        if (m.transparent) m.forceSinglePass = true;
        // The floor only mirrors what is on the outside.
        const inside = /^(inside|cloth|dash|steering)/.test(m.name);
        if (inside) m.envMapIntensity = 0.28; // under a roof
        else if (m.name !== "window") o.layers.enable(1);
      });
      if (car) { scene.remove(car); empty(car); }
      car = next;
      floorUniforms.car.value = 1;
      scene.add(next);
      colour = "";
      shop.paint(paint);
      await gl.compileAsync(scene, camera);
      wake();
    },
    paint(hex) {
      if (!coat || hex === colour) return;
      colour = hex;
      coat.color.set(hex);
      wake();
    },
    look(next, jump) { spot = next; zoom = 1; aim(jump); },
    night(on) {
      options.night = on;
      light = on ? LIGHT.night : LIGHT.day;
      shared.gain.value = light.gain;
      shared.lamps.value = light.lamps;
      floorUniforms.shine.value = light.floor;
      floorUniforms.tint.value = light.tint;
      (walls.material as ShaderMaterial).uniforms.tint.value = light.tint;
      gl.toneMappingExposure = light.exposure;
      reflectRoom();
      wake();
    },
    room(next) { edges = next; aim(frames === 0); },
    zoom(way) { zoomTo(zoom * (way > 0 ? 0.85 : 1 / 0.85)); },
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
      for (const thing of [walls.geometry, walls.material as Material, floor.geometry, floor.material as Material, tube, shade, glow, metal, mirror, around, shared.photo.value]) thing?.dispose();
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
    if (!paused && !broken && shared.photo.value) { place(); draw(); }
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

  new TextureLoader().loadAsync(options.small ? "/garage/shop-2048.webp" : "/garage/shop-4096.webp").then((photo) => {
    if (shut) return photo.dispose();
    photo.colorSpace = SRGBColorSpace;
    photo.wrapS = RepeatWrapping;
    photo.minFilter = LinearMipmapLinearFilter;
    photo.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    shared.photo.value = photo;
    shop.night(options.night);
  }, options.lost);
  return shop;
}
