import type { PartId } from "@/convex/garageLogic";

/** What the garage is called. It is also painted on the floor and the walls: after a change, make those again (scripts/garage/signs.mjs, then room.py). */
export const SHOP_NAME = "Itwela’s Garage";

/**
 * The cars the shop can show. To swap a model, put the new file in public/garage and change `file`
 * here: scripts/garage says how one is made. Give a changed file a new name, since browsers keep the
 * old one for a month.
 *
 * A model is in metres with its nose toward +x, its left side toward -z and its wheels on y = 0.
 * The material called "paint" takes the car's own colour. Nodes called "wheel-…" share one wheel.
 */
export interface Body {
  id: string;
  name: string;
  file: string;
  /** The same car with fewer triangles, for a phone (scripts/garage/lighter.mjs). Made again whenever `file` is. */
  small?: string;
  /** Shown when 3D can't run: one by day and one by night. */
  still: { day: string; night: string };
  /** Not the real shape of any car, and the page says so. */
  standIn?: boolean;
  credit?: { title: string; by: string; link: string; licence: string; licenceLink: string; changes: string };
  /** Where this one's parts sit, when they are not where most cars have them. */
  spots?: Partial<Record<Place, Partial<Spot>>>;
}

/** What the camera turns to: a point on the car, the way to look at it, and how much of it to fit in. */
export interface Spot {
  /** Forward, up and to the right of the middle of the car, in metres. */
  at: [number, number, number];
  /** Degrees round the car: 0 is from the front, -90 from its left side, 180 from behind. */
  yaw: number;
  /** Degrees above level. */
  pitch: number;
  /** For a look from inside the car: no further off than this, even if `fit` then doesn't. */
  far?: number;
  /** Metres that have to fit across and up. */
  fit: [number, number];
}

export type Place = PartId | "home" | "paint" | "odometer" | "all";

const WHEEL_FRONT: Spot = { at: [1.34, 0.36, -0.82], yaw: -58, pitch: 9, fit: [2.5, 1.25] };
const WHEEL_REAR: Spot = { at: [-1.36, 0.36, -0.82], yaw: -122, pitch: 9, fit: [2.5, 1.25] };
const BONNET: Spot = { at: [1.45, 0.82, 0], yaw: -26, pitch: 27, fit: [2.5, 1.3] };

export const SPOTS: Record<Place, Spot> = {
  home: { at: [0, 0.62, 0], yaw: -47, pitch: 12, fit: [6.1, 2.4] },
  all: { at: [0, 0.66, 0], yaw: -143, pitch: 9, fit: [4.7, 1.9] },
  paint: { at: [0, 0.66, 0], yaw: -52, pitch: 13, fit: [4.8, 1.9] },
  odometer: { at: [0.45, 1.02, -0.38], yaw: -68, pitch: 15, fit: [1.7, 0.9] },
  "tires-front": WHEEL_FRONT,
  "tires-rear": WHEEL_REAR,
  "lug-nuts": { ...WHEEL_FRONT, yaw: -76, pitch: 5, fit: [1.0, 0.72] },
  alignment: { at: [1.2, 0.45, 0], yaw: -8, pitch: 5, fit: [2.6, 1.3] },
  suspension: { ...WHEEL_FRONT, yaw: -38, pitch: 4, fit: [1.7, 0.95] },
  oil: BONNET,
  "spark-plugs": { ...BONNET, yaw: 0, pitch: 44 },
  belt: { at: [1.6, 0.78, 0.3], yaw: 44, pitch: 34, fit: [2.0, 1.0] },
  leaks: { at: [1.4, 0.3, 0], yaw: -30, pitch: 3, fit: [2.6, 1.2] },
  "engine-filter": { ...BONNET, yaw: -48, pitch: 31 },
  "cabin-filter": { at: [0.75, 1.08, 0.25], yaw: 24, pitch: 22, fit: [1.9, 1.0] },
  fluids: { ...BONNET, yaw: 32 },
  coolant: { at: [1.95, 0.68, 0], yaw: 8, pitch: 12, fit: [2.1, 1.0] },
  transmission: { at: [1.35, 0.7, 0.35], yaw: 46, pitch: 24, fit: [2.4, 1.2] },
  "brake-fluid": { at: [1.15, 0.95, -0.42], yaw: -40, pitch: 34, fit: [1.7, 1.0] },
  "brakes-front": { ...WHEEL_FRONT, yaw: -80, fit: [1.05, 0.72] },
  "brakes-rear": { ...WHEEL_REAR, yaw: -99, fit: [1.05, 0.72] },
  battery: { ...BONNET, yaw: -12, pitch: 38 },
  alternator: { at: [1.6, 0.78, 0.3], yaw: 28, pitch: 30, fit: [1.9, 1.0] },
  lights: { at: [1.95, 0.74, -0.58], yaw: -30, pitch: 8, fit: [1.5, 0.8] },
  panels: { at: [0, 0.66, 0], yaw: -90, pitch: 5, fit: [4.8, 1.8] },
  glass: { at: [0.75, 1.12, 0], yaw: -18, pitch: 17, fit: [2.1, 1.0] },
  cabin: { at: [0.62, 0.93, -0.12], yaw: 172, pitch: 13, fit: [1.4, 0.8], far: 1.0 },
  air: { at: [0.7, 0.9, 0.05], yaw: 186, pitch: 12, fit: [1.4, 0.8], far: 0.85 },
  inspection: { at: [-1.9, 0.6, -0.2], yaw: -156, pitch: 9, fit: [2.4, 1.2] },
  recalls: { at: [0.2, 0.9, 0], yaw: -70, pitch: 14, fit: [3.2, 1.4] },
  other: { at: [0, 0.66, 0], yaw: -118, pitch: 12, fit: [4.7, 1.9] },
};

export const BODIES: Body[] = [
  {
    id: "corolla-le-2014",
    name: "2014 Toyota Corolla L",
    file: "/garage/corolla-2014-his.glb",
    small: "/garage/corolla-2014-his-small.glb",
    still: { day: "/garage/corolla-his-day.webp", night: "/garage/corolla-his-night.webp" },
    credit: {
      title: "2014 Toyota Corolla E180 EU (with interior)",
      by: "armoredwave",
      link: "https://sketchfab.com/3d-models/2014-toyota-corolla-e180-eu-with-interior-36f95efb0585464cae43a25a3b3392e8",
      licence: "CC BY 4.0",
      licenceLink: "https://creativecommons.org/licenses/by/4.0/",
      changes: "changed here to the US car's front, lamps, wheels, plates and inside, with his own car's wear, and made lighter",
    },
    spots: {
      odometer: { at: [0.86, 0.945, -0.375], yaw: 180, pitch: 11, fit: [0.38, 0.24], far: 0.62 },
      cabin: { at: [0.5, 0.84, 0], yaw: 180, pitch: 15, fit: [1.5, 0.95], far: 1.4 },
      air: { at: [0.72, 0.75, 0.05], yaw: 180, pitch: 20, fit: [0.6, 0.42], far: 0.7 },
      // It sits behind the glove box.
      "cabin-filter": { at: [0.75, 0.76, 0.38], yaw: 192, pitch: 16, fit: [0.8, 0.5], far: 0.8 },
      panels: { at: [-2.0, 0.76, -0.05], yaw: -160, pitch: 17, fit: [2.3, 1.05] },
    },
  },
  {
    id: "stand-in",
    name: "Stand-in sedan",
    file: "/garage/stand-in.glb",
    still: { day: "/garage/stand-in-day.webp", night: "/garage/stand-in-night.webp" },
    standIn: true,
    // Nothing is modelled inside it, so the cabin is seen through the glass.
    spots: {
      cabin: { at: [0, 1.0, -0.4], yaw: -84, pitch: 14, fit: [3, 1.2], far: undefined },
      air: { at: [0.7, 1.05, 0], yaw: -30, pitch: 18, fit: [2.6, 1.2], far: undefined },
    },
  },
];

/** A car with no model of its own is shown as the stand-in. */
export const bodyOf = (id: string | undefined): Body => BODIES.find((b) => b.id === id) ?? BODIES.find((b) => b.standIn)!;
export const spotOf = (body: Body, place: Place): Spot => ({ ...SPOTS[place], ...body.spots?.[place] });

/** Until he picks one. Neutral on purpose, and the page says it isn't set. */
export const NO_PAINT = "#7d8288";
export const PAINTS = [
  { name: "Silver", hex: "#a9adb1" },
  { name: "White", hex: "#e4e6e7" },
  { name: "Black", hex: "#0c0d0f" },
  { name: "Grey", hex: "#4a4f55" },
  { name: "Blue", hex: "#1d3f73" },
  { name: "Red", hex: "#8c1420" },
  { name: "Green", hex: "#1f4a38" },
  { name: "Sand", hex: "#a08f72" },
];
