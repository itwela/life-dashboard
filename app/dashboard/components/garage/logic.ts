import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { AREAS, PARTS, wearOf, type AreaId, type PartId, type Records, type State, type Wear } from "@/convex/garageLogic";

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

/** Where he is in the menu. "part" also holds the area it was opened from. */
export type Level = { at: "root" } | { at: "due" } | { at: "area"; area: AreaId } | { at: "part"; part: PartId } | { at: "log" } | { at: "miles" } | { at: "paint" } | { at: "car" } | { at: "cars" };

export const partsOf = (area: AreaId) => PARTS.filter((p) => p.area === area);
export const areaName = (area: AreaId) => AREAS.find((a) => a.id === area)!.name;
/** An area with one part in it opens that part. */
export const openArea = (area: AreaId): Level => {
  const parts = partsOf(area);
  return parts.length === 1 ? { at: "part", part: parts[0].id } : { at: "area", area };
};

const PRESS: Record<State, number> = { now: 0, soon: 1, fine: 2, open: 3, none: 4 };
/** The one in an area that speaks for it: the most pressing, then the most lately done. */
export function headOf(records: Records<Job>, area: AreaId, today: string): Wear<Job> {
  return partsOf(area).map((p) => wearOf(records, p.id, today))
    .sort((a, b) => PRESS[a.state] - PRESS[b.state] || (b.last?.date ?? "").localeCompare(a.last?.date ?? ""))[0];
}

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
