import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Spot } from "@/convex/bizLogic";
import { along, bend, besideHome, fit, hold, onScreen, placeOn, SIGNS, townOf, type At, type Box, type Pt, type Sheet, type View } from "./logic";

export interface Pin { id: string; code: string; name: string; at: At; live: boolean }
/** The view it is heading for: where a place will be on the screen, and how big the screen is. */
export interface Aim { width: number; height: number; put: (s: Spot) => Pt }
export interface MapHandle { zoom: (by: number) => void; reset: () => void; tidy: () => void }

interface Props {
  sheet: Sheet;
  home: At | null;
  pins: Pin[];
  picked: string | null;
  /** Under the ring of the one picked. */
  caption?: string;
  /** What has to be in view, and the part of the screen nothing else is on. */
  focus: Spot[];
  free: (width: number, height: number) => Box;
  /** Behind something else: no pins, and nothing to press. */
  quiet: boolean;
  onPick: (id: string) => void;
  onAim: (aim: Aim) => void;
  handle: Ref<MapHandle>;
}

type Drawing = { layers: Record<string, Path2D>; states: Record<string, Path2D> };
const drawings: Partial<Record<Sheet, Promise<Drawing>>> = {};
const compile = (of: Record<string, string> = {}) => Object.fromEntries(Object.entries(of).map(([k, d]) => [k, new Path2D(d)]));
/** Fetched the first time it is needed, and kept. */
function drawing(sheet: Sheet): Promise<Drawing> {
  return (drawings[sheet] ??= (sheet === "us" ? import("./us.json") : import("./world.json"))
    .then((m) => m.default as { layers: Record<string, string>; states?: Record<string, string> })
    .then((d) => ({ layers: compile(d.layers), states: compile(d.states) }))
    .catch((e) => { delete drawings[sheet]; throw e; }));
}

const SEA = "#4b3f96";
const COLOURS = { shore: "#6a5cc0", far: "#191536", land: "#222a55", border: "#39437a", green: "#12594e", park: "#1f7a5c", town: "#5470b4", road: "#565c88", highway: "#a9a6c9" };

function paint(ctx: CanvasRenderingContext2D, d: Drawing, sheet: Sheet, v: View, width: number, height: number, dpr: number, lit: string | undefined) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = SEA;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, (width / 2 - v.x * v.k) * dpr, (height / 2 - v.y * v.k) * dpr);
  ctx.lineJoin = ctx.lineCap = "round";
  const px = (n: number) => n / v.k, near = v.k ** 0.6;
  const line = (p: Path2D | undefined, colour: string, w: number) => { if (p) { ctx.strokeStyle = colour; ctx.lineWidth = px(w); ctx.stroke(p); } };
  const area = (p: Path2D | undefined, colour: string) => { if (p) { ctx.fillStyle = colour; ctx.fill(p, "evenodd"); } };
  const { layers: l, states } = d;
  if (sheet === "world") {
    line(l.land, COLOURS.shore, 6);
    area(l.land, COLOURS.land);
    line(l.land, COLOURS.border, 1);
    return;
  }
  line(l.land, COLOURS.shore, 9);
  area(l.land, COLOURS.far);
  for (const s of Object.values(states)) { area(s, COLOURS.land); line(s, COLOURS.border, 1); }
  area(l.green, COLOURS.green);
  area(l.parks, COLOURS.park);
  area(l.lakes, SEA);
  line(l.lakes, COLOURS.shore, 1.5);
  area(l.urb, COLOURS.town);
  line(l.road, COLOURS.road, 1.6 * near);
  line(l.hwy, COLOURS.highway, 3.6 * near);
  if (lit) line(states[lit], "#fff", 3);
}

const STATES: Record<string, string> = { AL: "Alabama", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
/** A whole state gets its outline lit. For a town, it is the one home is in. */
const litOf = (to: At | undefined, home: At | null) => (to && !to.place.includes(",") ? to.place : home ? STATES[home.place.split(", ")[1]] ?? home.place : undefined);

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => 1 - (1 - t) ** 3;

/** The map: painted on a canvas, with the line and the pins laid over it. It moves by hand, by wheel and by itself. */
export default function BizMap({ sheet, home, pins, picked, caption, focus, free, quiet, onPick, onAim, handle }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), route = useRef<SVGSVGElement>(null);
  const spots = useRef(new Map<string, HTMLElement>());
  const [failed, setFailed] = useState(false);
  const to = pins.find((p) => p.id === picked);
  const lit = sheet === "us" ? litOf(to?.at, home) : undefined;

  // What the drawing needs, kept where a frame can read it without a render.
  const now = useRef({ view: null as View | null, art: null as Drawing | null, width: 0, height: 0, frame: 0, drawn: 1, slow: 0 });
  const props = useRef({ sheet, home, pins, to, lit, focus, free, onAim, quiet });
  useEffect(() => { props.current = { sheet, home, pins, to, lit, focus, free, onAim, quiet }; });

  const tools = useRef<{ go: (v: View, ms: number) => void; draw: () => void; aim: (ms: number) => void; line: (afresh?: boolean) => void } | null>(null);

  useEffect(() => {
    const el = box.current!, cv = canvas.current!, ctx = cv.getContext("2d", { alpha: false })!, s = now.current;
    /** The view the canvas holds. Between paints it is only slid and stretched. */
    let painted: View | null = null, idle = 0;

    const repaint = () => {
      const { sheet, lit } = props.current;
      if (!s.view || !s.art || !s.width) return;
      const dpr = Math.min(2, devicePixelRatio || 1), t = performance.now();
      const [w, h] = [Math.round(s.width * dpr), Math.round(s.height * dpr)];
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      paint(ctx, s.art, sheet, s.view, s.width, s.height, dpr, lit);
      cv.style.transform = "";
      painted = s.view;
      s.slow = performance.now() - t;
    };

    const place = () => {
      const { sheet, home, pins, to } = props.current, v = s.view;
      if (!v) return;
      const put = (a: Spot) => onScreen(placeOn(sheet, a), v, s.width, s.height);
      const move = (id: string, [x, y]: Pt) => { const n = spots.current.get(id); if (n) n.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; };
      const a = home && put(home), size = spots.current.get(pins[0]?.id ?? "")?.offsetWidth ?? 0;
      // Pins on top of each other step apart. The one picked stays where it is.
      const beside = besideHome(pins, home), at = pins.map((p) => { const [x, y] = put(p.at), [dx, dy] = beside.get(p.id) ?? [0, 0]; return { p, x: x + dx * size, y: y + dy * size }; });
      for (let round = 0; round < 6; round++) for (const [i, m] of at.entries()) for (const n of at.slice(i + 1)) {
        const [dx, dy] = [n.x - m.x || 0.01, n.y - m.y || 0.01], far = Math.hypot(dx, dy), by = size + 2 - far;
        if (by <= 0) continue;
        const [mine, its] = m.p === to ? [0, 1] : n.p === to ? [1, 0] : [0.5, 0.5];
        m.x -= (dx / far) * by * mine; m.y -= (dy / far) * by * mine; n.x += (dx / far) * by * its; n.y += (dy / far) * by * its;
      }
      for (const m of at) move(m.p.id, [m.x, m.y]);
      if (a) { move("home", a); move("home-name", a); }
      const picked = at.find((m) => m.p === to), line = !!a && !!to && !beside.has(to.id);
      if (picked) move("ring", [picked.x, picked.y]);
      const busy = [...at.map((m): Pt => [m.x, m.y]), ...(a ? [a, [a[0] - size * 1.2, a[1]] as Pt] : [])];
      if (line) { const b = put(to.at), c = bend(a, b); for (let i = 1; i < 16; i++) busy.push(along(a, c, b, i / 16)); }
      // A town whose name would end up half under something isn't named.
      const mine = el.getBoundingClientRect(), covers = [...(el.closest(".biz")?.querySelectorAll(".biz-top, .biz-menu, .biz-who, .biz-mini, .biz-hints, .biz-zoom") ?? [])].map((n) => n.getBoundingClientRect());
      const clear = ([x, y]: Pt) => covers.every((r) => x + mine.left + size * 1.5 < r.left || x + mine.left - size * 1.5 > r.right || y + mine.top + size * 0.5 < r.top || y + mine.top - size * 0.5 > r.bottom);
      const signs = sheet === "us" && v.k > 0.42;
      for (const [name, lng, lat] of SIGNS) {
        const n = spots.current.get(`sign ${name}`);
        if (!n) continue;
        const p = put({ lng, lat }), show = signs && p[0] > 0 && p[0] < s.width && p[1] > 0 && p[1] < s.height && clear(p) && busy.every((b) => Math.abs(b[0] - p[0]) > size * 2.1 || Math.abs(b[1] - p[1]) > size * 1.3);
        n.hidden = !show;
        if (show) { move(`sign ${name}`, p); busy.push(p); }
      }
      const svg = route.current!;
      svg.toggleAttribute("hidden", !line);
      if (!line) return;
      const b = put(to.at), c = bend(a, b);
      // It draws itself: as much of the curve as `drawn` says, from home on.
      const points = Array.from({ length: 41 }, (_, i) => along(a, c, b, (i / 40) * s.drawn).map((n) => n.toFixed(1)).join(" ")).join("L");
      for (const path of svg.children) path.setAttribute("d", `M${points}`);
    };

    const draw = () => {
      if (!s.view) return;
      place();
      window.clearTimeout(idle);
      // A quick machine paints every step. A slow one stretches the last picture and paints once it is still.
      if (s.slow < 14 || !painted) return repaint();
      const z = s.view.k / painted.k;
      cv.style.transform = `translate(${s.width / 2 - s.view.x * s.view.k - z * (s.width / 2 - painted.x * painted.k)}px, ${s.height / 2 - s.view.y * s.view.k - z * (s.height / 2 - painted.y * painted.k)}px) scale(${z})`;
      idle = window.setTimeout(repaint, 90);
    };

    const go = (target: View, ms: number) => {
      cancelAnimationFrame(s.frame);
      const v = hold(target, props.current.sheet, s.width, s.height), from = s.view;
      if (!from || ms === 0 || calm()) { s.view = v; return draw(); }
      if (Math.abs(from.k / v.k - 1) < 0.001 && Math.hypot(from.x - v.x, from.y - v.y) * v.k < 0.5) return draw();
      const start = performance.now();
      const step = (t: number) => {
        const e = ease(Math.min(1, Math.max(0, (t - start) / ms))), k = from.k * (v.k / from.k) ** e;
        // The point moves with the zoom, so it glides and doesn't swing.
        const m = Math.abs(v.k / from.k - 1) < 0.01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / v.k);
        s.view = { k, x: from.x + (v.x - from.x) * m, y: from.y + (v.y - from.y) * m };
        draw();
        if (e < 1) s.frame = requestAnimationFrame(step);
      };
      s.frame = requestAnimationFrame(step);
    };

    const aim = (ms: number) => {
      const { sheet, home, focus, free, onAim, quiet } = props.current;
      if (!s.width || !s.height) return;
      const points = (focus.length ? focus : [{ lng: -124, lat: 47 }, { lng: -68, lat: 46 }, { lng: -81, lat: 25.5 }, ...(home ? [home] : [])]).map((p) => placeOn(sheet, p));
      const v = hold(fit(points, free(s.width, s.height), s.width, s.height, sheet === "us" ? 0.95 : 1.3), sheet, s.width, s.height);
      if (!quiet) onAim({ width: s.width, height: s.height, put: (p) => onScreen(placeOn(sheet, p), v, s.width, s.height) });
      go(v, ms);
    };

    let drawing = 0;
    const line = (afresh = true) => {
      if (!afresh) return place();
      cancelAnimationFrame(drawing);
      if (calm()) { s.drawn = 1; return place(); }
      const start = performance.now();
      const step = (t: number) => { s.drawn = ease(Math.min(1, Math.max(0, (t - start) / 700))); place(); if (s.drawn < 1) drawing = requestAnimationFrame(step); };
      drawing = requestAnimationFrame(step);
    };
    tools.current = { go, draw, aim, line };

    const size = new ResizeObserver(() => {
      if (el.clientWidth === s.width && el.clientHeight === s.height) return;
      [s.width, s.height] = [el.clientWidth, el.clientHeight];
      painted = null;
      aim(0);
    });
    size.observe(el);

    // ── By hand ── one finger or the mouse slides it, two fingers or the wheel zoom.
    const down = new Map<number, Pt>();
    let moved = false;
    const spot = (e: { clientX: number; clientY: number }): Pt => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const zoomAt = ([x, y]: Pt, by: number, slide: Pt = [0, 0]) => {
      const v = s.view;
      if (!v) return;
      cancelAnimationFrame(s.frame);
      const k = hold({ ...v, k: v.k * by }, props.current.sheet, s.width, s.height).k;
      const [px, py] = [v.x + (x - s.width / 2) / v.k, v.y + (y - s.height / 2) / v.k];
      s.view = hold({ k, x: px - (x + slide[0] - s.width / 2) / k, y: py - (y + slide[1] - s.height / 2) / k }, props.current.sheet, s.width, s.height);
      draw();
    };
    const press = (e: PointerEvent) => { if (props.current.quiet || (e.pointerType === "mouse" && e.button)) return; down.set(e.pointerId, spot(e)); if (down.size === 1) moved = false; };
    const drag = (e: PointerEvent) => {
      const was = down.get(e.pointerId);
      if (!was) return;
      const at = spot(e);
      if (!moved && down.size === 1 && Math.hypot(at[0] - was[0], at[1] - was[1]) < 5) return;
      if (!moved) { moved = true; el.setPointerCapture(e.pointerId); }
      const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
      down.set(e.pointerId, at);
      if (!other) return zoomAt(was, 1, [at[0] - was[0], at[1] - was[1]]);
      const far = (p: Pt) => Math.max(20, Math.hypot(p[0] - other[0], p[1] - other[1])), mid = (p: Pt): Pt => [(p[0] + other[0]) / 2, (p[1] + other[1]) / 2];
      zoomAt(mid(was), far(at) / far(was), [mid(at)[0] - mid(was)[0], mid(at)[1] - mid(was)[1]]);
    };
    const lift = (e: PointerEvent) => { down.delete(e.pointerId); };
    // Letting go of the map over a pin is not a press on the pin.
    const click = (e: MouseEvent) => { if (moved && e.detail) { e.stopPropagation(); e.preventDefault(); } moved = false; };
    const wheel = (e: WheelEvent) => { if (props.current.quiet) return; e.preventDefault(); zoomAt(spot(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022) * (e.deltaMode ? 20 : 1))); };
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointermove", drag);
    el.addEventListener("pointerup", lift);
    el.addEventListener("pointercancel", lift);
    el.addEventListener("click", click, true);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      size.disconnect();
      cancelAnimationFrame(s.frame);
      cancelAnimationFrame(drawing);
      window.clearTimeout(idle);
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("pointermove", drag);
      el.removeEventListener("pointerup", lift);
      el.removeEventListener("pointercancel", lift);
      el.removeEventListener("click", click, true);
      el.removeEventListener("wheel", wheel);
      [s.width, s.height, s.view] = [0, 0, null];
    };
  }, []);

  // Another map: fetch it, and start on it without sliding over from the old one.
  useEffect(() => {
    let live = true;
    const s = now.current;
    s.art = null;
    drawing(sheet).then((d) => { if (!live) return; s.art = d; s.slow = 0; s.view = null; setFailed(false); tools.current?.aim(0); }, () => live && setFailed(true));
    return () => { live = false; };
  }, [sheet]);

  const looking = JSON.stringify([focus, quiet]);
  useEffect(() => { if (now.current.art) tools.current?.aim(650); }, [looking]);
  useEffect(() => { tools.current?.line(); }, [picked, sheet, home?.place]);
  // A name, a pin or a lit state changed, with the map where it was.
  const marks = JSON.stringify([pins, lit, home]);
  useEffect(() => { now.current.slow = 0; if (now.current.art) tools.current?.draw(); }, [marks]);

  useImperativeHandle(handle, () => ({
    zoom: (by) => { const v = now.current.view; if (v) tools.current?.go({ ...v, k: v.k * by }, 220); },
    reset: () => tools.current?.aim(450),
    tidy: () => tools.current?.line(false),
  }), []);

  const keep = (id: string) => (n: HTMLElement | null) => { if (n) spots.current.set(id, n); else spots.current.delete(id); };
  return (
    <div className="biz-map" ref={box} data-quiet={quiet || undefined}>
      <canvas ref={canvas} aria-hidden />
      {failed && <p className="biz-lost" role="alert">The map didn&apos;t load. Check your connection and open this again.</p>}
      <div className="biz-over" inert={quiet}>
        {SIGNS.map(([name]) => <span className="biz-sign" key={name} ref={keep(`sign ${name}`)} hidden aria-hidden><i>{name}</i></span>)}
        <svg ref={route} className="biz-route" aria-hidden><path /><path /></svg>
        {home && (
          <>
            <span className="biz-sign" data-home ref={keep("home-name")}><i>{townOf(home.place)}</i></span>
            <span className="biz-home" ref={keep("home")} aria-hidden><svg viewBox="-2 -2 34 37"><path d="M15 0L29 33L15 25L1 33Z" /></svg></span>
          </>
        )}
        {to && <span className="biz-ring" ref={keep("ring")}><b />{caption && <i>{caption}</i>}</span>}
        {pins.map((p) => (
          <button type="button" key={p.id} className="biz-pin" data-live={p.live || p.id === picked || undefined} data-on={p.id === picked || undefined} ref={keep(p.id)} onClick={() => onPick(p.id)} aria-label={`${p.name}, ${p.at.place}`} aria-pressed={p.id === picked}><b>{p.code}</b></button>
        ))}
      </div>
    </div>
  );
}

/** The world in the corner, with a box round the part that shows. */
export function MiniMap({ world, pins, toggle }: { world: boolean; pins: At[]; toggle: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    drawing("world").then((d) => {
      const c = cv.current, ctx = c?.getContext("2d");
      if (!live || !c || !ctx) return;
      const z = c.width / 3600;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = SEA;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.setTransform(z, 0, 0, z, 0, 0);
      ctx.fillStyle = COLOURS.land;
      ctx.fill(d.layers.land, "evenodd");
      ctx.strokeStyle = "#ff83b3";
      ctx.lineWidth = 5 / z;
      if (!world) { const [[l, t], [r, b]] = [placeOn("world", { lng: -126, lat: 51 }), placeOn("world", { lng: -66, lat: 23 })]; ctx.strokeRect(l, t, r - l, b - t); }
      ctx.fillStyle = "#5fe08a";
      for (const p of pins) { const [x, y] = placeOn("world", p); ctx.beginPath(); ctx.arc(x, y, 4 / z, 0, 7); ctx.fill(); }
    }, () => {});
    return () => { live = false; };
  }, [world, pins]);
  return (
    <button type="button" className="biz-mini" onClick={toggle} aria-label={world ? "Back to the country" : "See the whole world"}>
      <canvas ref={cv} width={460} height={192} aria-hidden />
      <span>{world ? "Country" : "World"}<em>M</em></span>
    </button>
  );
}
