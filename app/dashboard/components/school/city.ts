/**
 * The degree as a city. Every class is a block, sized by its credits, in a district with
 * classes like it. Pure and repeatable: the same classes always draw the same city.
 */

export type Pt = [number, number];
type Status = "completed" | "in_progress" | "not_started";
interface CourseLike { _id: string; name: string; creditUnits: number; status: Status }

/** 0 to 2 are shades of building, 3 is green. */
export interface Lot { shape: Pt[]; tone: 0 | 1 | 2 | 3 }
export interface Block { id: string; status: Status; shape: Pt[]; middle: Pt; lots: Lot[]; /** What hides it until it is started. */ fog: Pt[] | null }
export interface District { name: string; label: Pt; /** Something here has been started. */ open: boolean; /** Hides all of it, streets and shore too, until then. */ fog: Pt[]; blocks: Block[] }

/** The part that is always in view. Beyond it there is only fog. */
export const MAP = { width: 1200, height: 920, top: 24 };

/** Where each district is: its corners from the top left, clockwise. The first match takes the class. */
const DISTRICTS: { name: string; /** What its finished classes are marked in. Green and pink are for the ones going now. */ color: string; match: RegExp; quad: [Pt, Pt, Pt, Pt]; label: Pt; /** Its edge, for one with a shore. */ edge?: Pt[] }[] = [
  { name: "Capstone Key", color: "#ffe58a", match: /capstone/i, quad: [[976, 752], [1078, 742], [1088, 852], [984, 862]], label: [1034, 806], edge: [[916, 742], [962, 706], [1064, 682], [1150, 720], [1164, 830], [1120, 914], [1010, 926], [914, 880]] },
  { name: "Java Hills", color: "#d9ab7d", match: /\bjava\b|back-?end|mobile|android/i, quad: [[556, 664], [792, 660], [782, 906], [566, 916]], label: [672, 786], edge: [[546, 660], [640, 646], [824, 650], [852, 720], [812, 790], [830, 912], [742, 940], [610, 928], [540, 938], [548, 800]] },
  { name: "Web Beach", color: "#4fd8cf", match: /\bweb\b|front-?end|javascript|interface|user experience/i, quad: [[966, 92], [1080, 98], [1078, 582], [956, 566]], label: [1020, 74] },
  { name: "Data Docks", color: "#b59bff", match: /\bdata\b/i, quad: [[556, 392], [846, 398], [838, 584], [562, 592]], label: [700, 376] },
  { name: "Business Bay", color: "#ff9a3d", match: /business|leadership|project management/i, quad: [[704, 60], [872, 70], [872, 318], [716, 306]], label: [790, 44] },
  { name: "Server City", color: "#ff7a66", match: /network|security|cloud|hardware|operating system|introduction to it\b/i, quad: [[84, 78], [330, 62], [348, 312], [92, 332]], label: [206, 52] },
  { name: "Code Heights", color: "#6db5ff", match: /version control|python|scripting|software|programming/i, quad: [[414, 62], [652, 56], [668, 298], [428, 302]], label: [534, 42] },
  { name: "Gen Ed Gardens", color: "#ffc53d", match: /./, quad: [[78, 400], [470, 378], [482, 676], [94, 704]], label: [272, 372] },
];

const homeOf = (name: string) => DISTRICTS.find((d) => d.match.test(name))!;
export const districtOf = (name: string) => homeOf(name).name;
export const colorOf = (name: string) => homeOf(name).color;

const ORDER: Status[] = ["completed", "in_progress", "not_started"];
/** Half the width of a street, in map units. */
const KERB = 5;

const round = (n: number) => Math.round(n * 10) / 10;
const between = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A point inside four corners, `u` across and `v` down, both 0 to 1. */
function place(q: Pt[], u: number, v: number): Pt {
  const [x, y] = between(between(q[0], q[1], u), between(q[3], q[2], u), v);
  return [round(x), round(y)];
}
const box = (q: Pt[], u0: number, v0: number, u1: number, v1: number): Pt[] => [place(q, u0, v0), place(q, u1, v0), place(q, u1, v1), place(q, u0, v1)];

/** Random numbers that only depend on the words they start from. */
function dice(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lotsIn(shape: Pt[], seed: string): Lot[] {
  const roll = dice(seed);
  const across = Math.max(1, Math.round(far(shape[0], shape[1]) / 30)), down = Math.max(1, Math.round(far(shape[0], shape[3]) / 30));
  const lots: Lot[] = [];
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      const kind = roll();
      if (kind < 0.1) continue; // a car park
      const wide = kind > 0.78 && x + 1 < across ? 2 : 1;
      const pad = () => 0.08 + roll() * 0.13;
      lots.push({
        shape: box(shape, (x + pad()) / across, (y + pad()) / down, (x + wide - pad()) / across, (y + 1 - pad()) / down),
        tone: kind < 0.2 ? 3 : (Math.floor(roll() * 3) as 0 | 1 | 2),
      });
      x += wide - 1;
    }
  }
  return lots;
}

function blocksIn(quad: Pt[], courses: CourseLike[]): Block[] {
  const weight = (c: CourseLike) => Math.max(1, c.creditUnits);
  const total = courses.reduce((sum, c) => sum + weight(c), 0);
  const width = (far(quad[0], quad[1]) + far(quad[3], quad[2])) / 2, height = (far(quad[0], quad[3]) + far(quad[1], quad[2])) / 2;
  const rows = Math.max(1, Math.min(courses.length, Math.round(Math.sqrt((courses.length * height) / width))));

  // Fill the rows in order until each holds its share of the credits.
  const filled: CourseLike[][] = [[]];
  let used = 0;
  for (const c of courses) {
    if (filled.length < rows && used + weight(c) / 2 > (total / rows) * filled.length) filled.push([]);
    filled.at(-1)!.push(c);
    used += weight(c);
  }

  let top = 0;
  return filled.filter((row) => row.length).flatMap((row, i) => {
    const share = row.reduce((sum, c) => sum + weight(c), 0);
    const bottom = top + share / total;
    let left = 0;
    // Every other row runs back the other way, so classes next in line are next door.
    const blocks = row.map((c) => {
      const right = left + weight(c) / share;
      const [u0, u1] = i % 2 ? [1 - right, 1 - left] : [left, right];
      const shape = box(quad, u0 + KERB / width, top + KERB / height, u1 - KERB / width, bottom - KERB / height);
      left = right;
      const middle = place(shape, 0.5, 0.5);
      return { id: c._id, status: c.status, shape, middle, lots: lotsIn(shape, c.name), fog: c.status === "not_started" ? fogOver(shape, middle, c.name) : null };
    });
    top = bottom;
    return blocks;
  });
}

/** The block pushed out over the streets round it, further at some corners than at others. */
function fogOver(shape: Pt[], middle: Pt, seed: string): Pt[] {
  const roll = dice(`${seed} fog`);
  return shape.flatMap((corner, i) => [corner, between(corner, shape[(i + 1) % 4], 0.35 + roll() * 0.3)]).map((p) => {
    const by = 1 + (9 + roll() * 11) / far(p, middle);
    return [round(middle[0] + (p[0] - middle[0]) * by), round(middle[1] + (p[1] - middle[1]) * by)];
  });
}

export function cityOf(courses: CourseLike[]): District[] {
  return DISTRICTS.map(({ name, quad, label, edge }) => {
    const here = courses.filter((c) => districtOf(c.name) === name).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
    return { name, label, open: here.some((c) => c.status !== "not_started"), fog: edge ?? quad, blocks: here.length ? blocksIn(quad, here) : [] };
  });
}
