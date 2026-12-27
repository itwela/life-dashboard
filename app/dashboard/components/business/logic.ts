import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { GRADES, milesApart, type Price, type Spot } from "@/convex/bizLogic";

export type All = FunctionReturnType<typeof api.biz.getAll>;
export type Business = All["businesses"][number];
export type Person = All["people"][number];
export type Paper = All["papers"][number];
export type Fact = All["facts"][number];
export type Move = All["moves"][number];
export type Phone = All["phones"][number];

export type Screen = "map" | "papers" | "facts" | "moves" | "prices" | "phones" | "money";
export const SCREENS: Record<Business["kind"], { id: Screen; name: string }[]> = {
  work: [{ id: "map", name: "Clients" }, { id: "papers", name: "Papers" }, { id: "facts", name: "Facts" }, { id: "moves", name: "Next moves" }],
  flip: [{ id: "map", name: "Buyers" }, { id: "prices", name: "Prices" }, { id: "phones", name: "Your phones" }, { id: "money", name: "Money" }],
};

// ── Where things go on the maps ── the same sums scripts/business/map.mjs drew them with.

export type Sheet = "us" | "world";
export type Pt = readonly [number, number];
export const SHEET = { us: { width: 6600, height: 4000 }, world: { width: 3600, height: 1500 } };

const rad = Math.PI / 180;
const S0 = Math.sin(29.5 * rad), N = (S0 + Math.sin(45.5 * rad)) / 2, C = 1 + S0 * (2 * N - S0), R0 = Math.sqrt(C) / N;
const cone = (lng: number, lat: number): Pt => {
  const r = Math.sqrt(C - 2 * N * Math.sin(lat * rad)) / N, a = N * lng * rad;
  return [r * Math.sin(a), R0 - r * Math.cos(a)];
};
const MIDDLE = cone(-0.6, 38.7);

export function placeOn(sheet: Sheet, { lng, lat }: Spot): Pt {
  if (sheet === "world") return [1800 + lng * 10, 850 - lat * 10];
  const [x, y] = cone(lng + 96, lat);
  return [3500 + 4280 * (x - MIDDLE[0]), 1800 - 4280 * (y - MIDDLE[1])];
}

/** The map of the country covers the states below Canada, and a bit around them. */
export const inCountry = ({ lng, lat }: Spot) => lng > -127 && lng < -64 && lat > 23 && lat < 50;

export type At = Spot & { place: string };
export function spotOf(p: Pick<Person, "place" | "lng" | "lat">): At | null {
  return p.place && p.lng !== undefined && p.lat !== undefined ? { place: p.place, lng: p.lng, lat: p.lat } : null;
}
export function homeOf(b: Business): At | null {
  return b.homePlace && b.homeLng !== undefined && b.homeLat !== undefined ? { place: b.homePlace, lng: b.homeLng, lat: b.homeLat } : null;
}
/** "Dayton" out of "Dayton, OH". */
export const townOf = (place: string) => place.split(",")[0];

// ── What part of a map shows ── `x` and `y` are the middle, in the map's units, and `k` is pixels to a unit.

export interface View { x: number; y: number; k: number }
export interface Box { left: number; top: number; right: number; bottom: number }

/** The view that puts every point inside `free`, a part of the screen, no closer than `most`. */
export function fit(points: Pt[], free: Box, width: number, height: number, most: number): View {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(most, Math.max(40, free.right - free.left) / Math.max(1, x1 - x0), Math.max(40, free.bottom - free.top) / Math.max(1, y1 - y0));
  return { k, x: (x0 + x1) / 2 - ((free.left + free.right) / 2 - width / 2) / k, y: (y0 + y1) / 2 - ((free.top + free.bottom) / 2 - height / 2) / k };
}

/** Never past the edge of the map, and never smaller than the screen. */
export function hold({ x, y, k }: View, sheet: Sheet, width: number, height: number): View {
  const s = SHEET[sheet], z = Math.min(sheet === "us" ? 2.4 : 3, Math.max(k, width / s.width, height / s.height));
  const inside = (at: number, screen: number, all: number) => Math.min(all - screen / z / 2, Math.max(screen / z / 2, at));
  return { k: z, x: inside(x, width, s.width), y: inside(y, height, s.height) };
}

export const onScreen = ([x, y]: Pt, v: View, width: number, height: number): Pt => [(x - v.x) * v.k + width / 2, (y - v.y) * v.k + height / 2];

/** The bend of the line from home to somebody: it sags a little, more the longer it is. */
export function bend([ax, ay]: Pt, [bx, by]: Pt): Pt {
  const far = Math.hypot(bx - ax, by - ay), sag = far > 260 ? 0.17 : 0;
  const [nx, ny] = [(by - ay) * sag, (ax - bx) * sag];
  const down = ny < 0 ? -1 : 1;
  return [(ax + bx) / 2 + nx * down, (ay + by) / 2 + ny * down];
}
export function along(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

/** Everybody in the same town as home stands round its arrow, not on it. How far each one moves, in pins. The left is for the town's name. */
const ROUND = [-45, 45, 0, 90, -90, 135, -135];
export function besideHome(pins: { id: string; at: Spot }[], home: Spot | null): Map<string, Pt> {
  const near = pins.filter((p) => home && milesApart(p.at, home) < 5);
  return new Map(near.map((p, i) => { const turn = (ROUND[i % ROUND.length] * Math.PI) / 180, far = 1.35 + Math.floor(i / ROUND.length); return [p.id, [Math.cos(turn) * far, Math.sin(turn) * far]]; }));
}

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** Where the card goes: over as few pins and as little of the line as it can, and then nearest to `wish`. */
export function cardSpot(card: { width: number; height: number }, free: Box, wish: Pt, busy: { box: Box; costs: number }[]): Pt {
  let best: Pt = [free.left, free.top], least = Infinity;
  const [right, bottom] = [Math.max(free.left, free.right - card.width), Math.max(free.top, free.bottom - card.height)];
  const steps = (from: number, to: number) => Array.from({ length: 17 }, (_, i) => from + ((to - from) * i) / 16);
  for (const left of steps(free.left, right)) for (const top of steps(free.top, bottom)) {
    const at = { left, top, right: left + card.width, bottom: top + card.height };
    const cost = busy.reduce((n, b) => n + (overlaps(at, b.box) ? b.costs : 0), 0) + Math.hypot(left - wish[0], top - wish[1]) / 1000;
    if (cost < least) [best, least] = [[left, top], cost];
  }
  return best;
}

// ── Typing ──

/** A price list as text, one line each: "Item, excellent, good, fair, broken". */
export function writePrices(prices: Price[] | undefined): string {
  return (prices ?? []).map((p) => [p.item, ...GRADES.map((g) => p[g] ?? "-")].join(", ").replace(/(, -)+$/, "")).join("\n");
}
/** The other way, from typing or a table pasted in. Text back is what is wrong with it. */
export function readPrices(text: string): Price[] | string {
  const out: Price[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [item, ...cells] = line.split(line.includes("\t") ? "\t" : ",").map((c) => c.trim());
    const price: Price = { item };
    if (!item || !cells.length || cells.length > GRADES.length) return `“${line.trim()}” needs a name and one to four prices, with commas between.`;
    for (const [i, cell] of cells.entries()) {
      if (cell === "" || cell === "-") continue;
      const n = Number(cell.replace(/[$,]/g, ""));
      if (!Number.isFinite(n) || n < 0) return `“${cell}” isn't a price.`;
      price[GRADES[i]] = n;
    }
    if (Object.keys(price).length === 1) return `${item} has no price.`;
    if (out.some((p) => p.item.toLowerCase() === item.toLowerCase())) return `${item} is on the list twice.`;
    out.push(price);
  }
  return out;
}

type Line = NonNullable<Person["lines"]>[number];
const MARK = { good: " +", wait: " !" };
/** The lines on a client's card, one each: "You need: The logo !". */
export const writeLines = (lines: Line[] | undefined) => (lines ?? []).map((l) => `${l.label}: ${l.value}${l.tone ? MARK[l.tone] : ""}`).join("\n");
export function readLines(text: string): Line[] | string {
  const out: Line[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [, label, value, mark] = /^([^:]+):\s*(.*?)\s*([+!]?)\s*$/.exec(line.trim()) ?? [];
    if (!label?.trim() || !value) return `“${line.trim()}” needs a colon, like “Ask: Dana”.`;
    out.push({ label: label.trim(), value, ...(mark && { tone: mark === "+" ? ("good" as const) : ("wait" as const) }) });
  }
  return out;
}

/** The towns that match what he typed: the ones that start with it, biggest first. */
export function findTowns(towns: string, typed: string, most = 6): At[] {
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = plain(typed.trim()).replace(/\s*,\s*/g, ", ");
  if (q.length < 2) return [];
  const out: At[] = [];
  for (const row of towns.split("\n")) {
    if (!plain(row).startsWith(q)) continue;
    const [place, lng, lat] = row.split("|");
    out.push({ place, lng: Number(lng) / 100, lat: Number(lat) / 100 });
    if (out.length === most) break;
  }
  return out;
}

/** A number he typed. Null when it is empty, undefined when it isn't one. */
export function money(text: string): number | null | undefined {
  const t = text.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
export const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** Towns named on the map to find your way by. Shown once it is close enough to have room. */
export const SIGNS: [string, number, number][] = [
  ["Seattle", -122.33, 47.61], ["Portland", -122.68, 45.52], ["San Francisco", -122.42, 37.77], ["Los Angeles", -118.24, 34.05], ["San Diego", -117.16, 32.72], ["Las Vegas", -115.14, 36.17],
  ["Phoenix", -112.07, 33.45], ["Salt Lake City", -111.89, 40.76], ["Boise", -116.2, 43.62], ["Denver", -104.99, 39.74], ["Albuquerque", -106.65, 35.08], ["Dallas", -96.8, 32.78], ["Houston", -95.37, 29.76],
  ["San Antonio", -98.49, 29.42], ["Oklahoma City", -97.52, 35.47], ["Kansas City", -94.58, 39.1], ["Omaha", -95.93, 41.26], ["Minneapolis", -93.27, 44.98], ["St. Louis", -90.2, 38.63], ["Memphis", -90.05, 35.15],
  ["New Orleans", -90.07, 29.95], ["Chicago", -87.63, 41.88], ["Nashville", -86.78, 36.16], ["Birmingham", -86.8, 33.52], ["Atlanta", -84.39, 33.75], ["Cincinnati", -84.51, 39.1], ["Detroit", -83.05, 42.33],
  ["Charlotte", -80.84, 35.23], ["Savannah", -81.09, 32.08], ["Jacksonville", -81.66, 30.33], ["Orlando", -81.38, 28.54], ["Miami", -80.19, 25.76], ["Raleigh", -78.64, 35.78], ["Richmond", -77.44, 37.54],
  ["Pittsburgh", -80, 40.44], ["Baltimore", -76.61, 39.29], ["Philadelphia", -75.17, 39.95], ["New York", -74.01, 40.71], ["Boston", -71.06, 42.36], ["Buffalo", -78.88, 42.89],
];
