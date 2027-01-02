import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { PARTS, partName, type AreaId, type PartId, type Records, type Wear } from "@/convex/garageLogic";

export type Garage = FunctionReturnType<typeof api.garage.getGarage>;
export type Car = Garage["cars"][number];
export type Job = Garage["work"][number];
export type Miles = Garage["miles"][number];
export interface CarRecords extends Records<Job> { miles: Miles[]; plans: Garage["plans"]; work: Job[] }

/** One car's own records. */
export const recordsOf = (g: Garage, car: Car | undefined): CarRecords => ({
  work: g.work.filter((r) => r.car === car?._id),
  miles: g.miles.filter((r) => r.car === car?._id),
  plans: g.plans.filter((r) => r.car === car?._id),
});

/** What a row opens: a part of the car, or one of the lists about it. */
export type Section = PartId | "due" | "log" | "miles" | "paint" | "car" | "cars";

/** The tabs along the top and what is under each. Every part is in exactly one of them. */
export const TABS: { name: string; rows: Section[] }[] = [
  { name: "Service", rows: ["due", "oil", "engine-filter", "cabin-filter", "fluids", "coolant", "transmission", "brake-fluid", "brakes-front", "brakes-rear", "battery", "alternator", "spark-plugs", "belt", "leaks", "inspection", "recalls", "other"] },
  { name: "Wheels", rows: ["tires-front", "tires-rear", "lug-nuts", "alignment", "suspension"] },
  { name: "Bodywork", rows: ["paint", "panels", "glass", "lights"] },
  { name: "Interior", rows: ["cabin", "air"] },
  { name: "History", rows: ["log", "miles"] },
  { name: "Car", rows: ["car", "cars"] },
];
const NAMES: Partial<Record<Section, string>> = { due: "Due next", log: "All work", miles: "Odometer", paint: "Paint", car: "This car", cars: "Your cars" };
export const sectionName = (s: Section) => NAMES[s] ?? partName(s);

export const partsOf = (area: AreaId) => PARTS.filter((p) => p.area === area);

/** What a row says at its right end. */
export function tag(wear: Wear<Job>, day: (d: string) => string): string {
  if (wear.state === "now") return "Due now";
  if (wear.state === "soon") return "Due soon";
  if (wear.last) return day(wear.last.date);
  return wear.state === "none" ? "Not logged" : "Planned";
}

/** A number typed by hand: "124,310" or "$40". Undefined when it can't be read, null when left blank. */
export function typed(raw: string): number | null | undefined {
  const t = raw.trim().replace(/[$,\s]|mi(les)?$/gi, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** The first sentence of a part's note when it names what the part takes, like "Oil type: 0W-20 full synthetic, about 4.4 quarts." */
export const whatItTakes = (note: string | undefined): string | undefined => note?.match(/^[^.:]{0,24}\btype: .+?\.(?=\s|$)/i)?.[0];
