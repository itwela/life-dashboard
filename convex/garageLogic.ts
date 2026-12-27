import { daysBetween, fromDayKey, toDayKey } from "./memberLogic";

/**
 * What the Garage knows about a car, worked out from its records and nothing else. A number that
 * was never logged is never filled in: it says so instead. Used by the page and by convex/garage.ts.
 */

export const AREAS = [
  { id: "tires", name: "Tires" },
  { id: "oil", name: "Oil" },
  { id: "engine", name: "Engine" },
  { id: "filters", name: "Filters" },
  { id: "fluids", name: "Fluids" },
  { id: "brakes", name: "Brakes" },
  { id: "electrical", name: "Battery and power" },
  { id: "body", name: "Body and glass" },
  { id: "inside", name: "Inside" },
  { id: "checks", name: "Checks and repairs" },
] as const;
export type AreaId = (typeof AREAS)[number]["id"];

/** `covers`: doing this one does those too. */
export const PARTS = [
  { id: "tires-front", area: "tires", name: "Front tires" },
  { id: "tires-rear", area: "tires", name: "Rear tires" },
  { id: "lug-nuts", area: "tires", name: "Lug nut check" },
  { id: "alignment", area: "tires", name: "Alignment and rotation" },
  { id: "suspension", area: "tires", name: "Suspension and steering" },
  { id: "oil", area: "oil", name: "Engine oil and oil filter" },
  { id: "spark-plugs", area: "engine", name: "Spark plugs" },
  { id: "belt", area: "engine", name: "Drive belt and water pump" },
  { id: "leaks", area: "engine", name: "Leaks and axle boots" },
  { id: "cabin-filter", area: "filters", name: "Cabin air filter" },
  { id: "engine-filter", area: "filters", name: "Engine air filter" },
  { id: "fluids", area: "fluids", name: "All fluids together", covers: ["coolant", "transmission", "brake-fluid"] },
  { id: "coolant", area: "fluids", name: "Coolant" },
  { id: "transmission", area: "fluids", name: "Transmission fluid" },
  { id: "brake-fluid", area: "fluids", name: "Brake fluid" },
  { id: "brakes-front", area: "brakes", name: "Front brakes" },
  { id: "brakes-rear", area: "brakes", name: "Rear brakes" },
  { id: "battery", area: "electrical", name: "Battery" },
  { id: "alternator", area: "electrical", name: "Alternator" },
  { id: "lights", area: "electrical", name: "Lights" },
  { id: "panels", area: "body", name: "Panels and paint" },
  { id: "glass", area: "body", name: "Glass and wipers" },
  { id: "cabin", area: "inside", name: "Seats and cabin" },
  { id: "air", area: "inside", name: "Heat and air" },
  { id: "inspection", area: "checks", name: "Emissions and inspection" },
  { id: "recalls", area: "checks", name: "Recalls" },
  { id: "other", area: "checks", name: "Anything else" },
] as const satisfies readonly { id: string; area: AreaId; name: string; covers?: readonly string[] }[];
export type PartId = (typeof PARTS)[number]["id"];

const BY_ID = new Map<string, (typeof PARTS)[number]>(PARTS.map((p) => [p.id, p]));
export const isPart = (id: string): id is PartId => BY_ID.has(id);
export const partName = (id: string) => BY_ID.get(id)?.name ?? "Something else";

export interface Work { date: string; parts: string[]; miles?: number; about?: boolean; cost?: number }
/** `about`: an estimate. `upTo`: somewhere between `miles` and this. */
export interface Reading { date: string; miles: number; upTo?: number; about?: boolean }
export interface Plan { part: string; everyMiles?: number; everyMonths?: number; atMiles?: number; setOn?: string; flaggedOn?: string; costLow?: number; costHigh?: number }
export interface Records<W extends Work = Work> { work: readonly W[]; miles: readonly Reading[]; plans: readonly Plan[] }

// ── Words ────────────────────────────────────────────────────────────────────

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const isAbout = (r: Pick<Reading, "about" | "upTo">) => !!r.about || r.upTo !== undefined;
/** "124,310 mi", "about 90,000 mi" or "90,000 to 91,000 mi". */
export function sayMiles(r: Pick<Reading, "miles" | "upTo" | "about">): string {
  return r.upTo !== undefined ? `${whole(r.miles)} to ${whole(r.upTo)} mi` : `${r.about ? "about " : ""}${whole(r.miles)} mi`;
}

const many = (n: number, one: string) => `${whole(n)} ${one}${n === 1 ? "" : "s"}`;
/** A stretch of days in the largest unit that still says something. */
export function sayDays(days: number): string {
  if (days < 14) return many(days, "day");
  if (days < 60) return many(Math.floor(days / 7), "week");
  if (days < 730) return many(Math.floor(days / 30.44), "month");
  return many(Math.floor(days / 365.25), "year");
}

/** "Dec 26", with the year when it isn't this one. */
export const sayDate = (day: string, today: string) =>
  fromDayKey(day).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });

/** The same day so many months on. January 31 and a month is the end of February. */
export function addMonths(day: string, months: number): string {
  const d = fromDayKey(day), date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toDayKey(d);
}

// ── Reading the records ──────────────────────────────────────────────────────

/** Newest first. What was logged later wins on the same day, since that is how the lists come. */
export const newestFirst = <T extends { date: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => b.date.localeCompare(a.date));

const does = (w: Work, part: string) => w.parts.some((p) => p === part || (BY_ID.get(p) as { covers?: readonly string[] } | undefined)?.covers?.includes(part));
/** Everything done to one part, newest first. */
export const workOn = <W extends Work>(work: readonly W[], part: string): W[] => newestFirst(work.filter((w) => does(w, part)));

/** Every mileage there is, the odometer's own and what was noted with the work, newest first. An exact one goes before an estimate from the same day. */
export function readings({ work, miles }: Pick<Records, "work" | "miles">): Reading[] {
  const noted = work.flatMap((w) => (w.miles === undefined ? [] : [{ date: w.date, miles: w.miles, ...(w.about && { about: true }) }]));
  return [...miles, ...noted].sort((a, b) => b.date.localeCompare(a.date) || Number(isAbout(a)) - Number(isAbout(b)) || b.miles - a.miles);
}

/** Further than anyone drives in a day. */
const DAY_MILES = 1_500;

/** Why a reading can't be right next to the ones already there, or null. Estimates only count when nothing in their range fits. */
export function clash(all: readonly Reading[], next: Reading, today: string): string | null {
  const loose = (r: Reading) => !!r.about && r.upTo === undefined;
  if (loose(next)) return null;
  for (const r of all) {
    if (loose(r)) continue;
    const [first, last] = r.date < next.date ? [r, next] : [next, r], over = first.miles - (last.upTo ?? last.miles);
    const sameDay = r.date === next.date && Math.max(over, last.miles - (first.upTo ?? first.miles)) > DAY_MILES;
    if (sameDay || (r.date !== next.date && over > 0)) return `The odometer was at ${sayMiles(r)} on ${sayDate(r.date, today)}. Check the number or the date.`;
  }
  return null;
}

/** What a car has cost, and how many jobs have no price, so the total is never taken for all of it. */
export function spent(work: readonly Work[]) {
  const priced = work.filter((w) => w.cost !== undefined);
  return { total: priced.reduce((sum, w) => sum + w.cost!, 0), priced: priced.length, unpriced: work.length - priced.length };
}

/** What the parts should cost to do, from and to, and how many of them have no estimate. */
export function estimate(plans: readonly Plan[], parts: readonly string[]) {
  let low = 0, high = 0, unpriced = 0;
  for (const part of parts) {
    const p = plans.find((x) => x.part === part);
    if (p?.costLow === undefined) unpriced++;
    else { low += p.costLow; high += p.costHigh ?? p.costLow; }
  }
  return { low, high, priced: parts.length - unpriced, unpriced };
}

// ── How each part is doing ───────────────────────────────────────────────────

export type State = "now" | "soon" | "fine" | "open" | "none";
export interface Wear<W extends Work = Work> {
  part: string;
  /** now: due. soon: nearly. fine: a way to go. open: done, with no limit to count toward. none: nothing to go on. */
  state: State;
  /** How much is left, 1 to 0. Null when the records can't say. */
  left: number | null;
  says: string;
  last?: W;
}

const SOON_DAYS = 30, SOON_MILES = 500;

export function wearOf<W extends Work>(records: Records<W>, part: string, today: string): Wear<W> {
  const last = workOn(records.work, part)[0] as W | undefined;
  const plan = records.plans.find((p) => p.part === part);
  const now = readings(records)[0] as Reading | undefined;
  const base = { part, ...(last && { last }) };

  if (plan?.flaggedOn && !(last && last.date >= plan.flaggedOn)) {
    return { ...base, state: "now", left: 0, says: `Flagged ${sayDate(plan.flaggedOn, today)}, not done yet` };
  }

  // Each limit on its own: how much of it is left, and how near that is. The nearest one counts.
  const limits: { left: number | null; over: boolean; near: boolean; says: string }[] = [];
  // Done with its own mileage, or on a day the odometer was read.
  const lastMiles = last && (last.miles ?? readings(records).find((r) => r.date === last.date)?.miles);

  // "At 90,000 miles" is met by work done at or past it, or by any done since it was written down.
  const met = plan?.atMiles !== undefined && last && ((lastMiles ?? 0) >= plan.atMiles || (!!plan.setOn && last.date > plan.setOn));
  if (plan?.atMiles !== undefined && !met) {
    const at = plan.atMiles;
    if (!now) limits.push({ left: null, over: false, near: false, says: `Due at ${whole(at)} mi. Log the odometer to count down.` });
    else {
      const most = at - now.miles, least = at - (now.upTo ?? now.miles);
      const left = lastMiles !== undefined && at > lastMiles ? Math.min(1, Math.max(0, least / (at - lastMiles))) : null;
      const togo = least < most ? `${whole(Math.max(0, least))} to ${whole(most)}` : `${now.about ? "about " : ""}${whole(most)}`;
      limits.push(most <= 0
        ? { left: 0, over: true, near: true, says: `Due at ${whole(at)} mi, and it is past that` }
        : { left, over: false, near: least <= SOON_MILES, says: `${togo} mi to go, due at ${whole(at)}` });
    }
  }
  if (plan?.everyMonths && last) {
    const due = addMonths(last.date, plan.everyMonths), togo = daysBetween(today, due);
    limits.push(togo <= 0
      ? { left: 0, over: true, near: true, says: togo === 0 ? "Due today" : `Due since ${sayDate(due, today)}` }
      : { left: Math.min(1, togo / daysBetween(last.date, due)), over: false, near: togo <= SOON_DAYS, says: `${sayDays(togo)} left` });
  }
  if (plan?.everyMiles && last && lastMiles !== undefined && now) {
    const togo = plan.everyMiles - Math.max(0, now.miles - lastMiles), about = isAbout(now) || last.about ? "about " : "";
    limits.push(togo <= 0
      ? { left: 0, over: true, near: true, says: togo === 0 ? "Due now" : `Due ${about}${whole(-togo)} mi ago` }
      : { left: togo / plan.everyMiles, over: false, near: togo <= SOON_MILES, says: `${about}${whole(togo)} mi left` });
  }

  if (limits.length) {
    const nearest = limits.reduce((a, b) => ((b.left ?? 2) < (a.left ?? 2) ? b : a));
    const says = nearest.says[0].toUpperCase() + nearest.says.slice(1);
    return { ...base, state: limits.some((l) => l.over) ? "now" : limits.some((l) => l.near) ? "soon" : "fine", left: nearest.left, says };
  }
  if (last) {
    const days = Math.max(0, daysBetween(last.date, today));
    const age = days === 0 ? "Done today" : `Done ${sayDays(days)} ago`;
    return { ...base, state: "open", left: null, says: plan?.everyMiles ? `${age}, mileage not logged` : `${age}, no limit set` };
  }
  return { ...base, state: "none", left: null, says: "Not logged yet" };
}

const ORDER: Record<State, number> = { now: 0, soon: 1, fine: 2, open: 3, none: 4 };
/** Everything with a limit or a flag on it, the most pressing first. */
export function dueNext<W extends Work>(records: Records<W>, today: string): Wear<W>[] {
  return PARTS.map((p) => wearOf(records, p.id, today))
    .filter((w) => w.state === "now" || w.state === "soon" || w.state === "fine")
    // A recall is about safety, so among things equally due it goes first.
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || Number(b.part === "recalls") - Number(a.part === "recalls") || (a.left ?? 1) - (b.left ?? 1));
}

/** The bars on the shop's wall. Filters share one, and so do fluids: the worst of them. */
export function bars<W extends Work>(records: Records<W>, today: string): (Wear<W> & { name: string })[] {
  const of = (part: PartId, name: string) => ({ ...wearOf(records, part, today), name });
  const worst = (name: string, parts: [PartId, string][]) => {
    const all = parts.map(([part, short]) => ({ ...of(part, name), short })).sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.left ?? 1) - (b.left ?? 1));
    const { short, ...first } = all[0], same = all.every((w) => w.state === first.state && w.says === first.says);
    return same || first.state === "none" ? first : { ...first, says: `${short}: ${first.says}` };
  };
  return [of("oil", "Oil life"), of("tires-front", "Front tires"), of("tires-rear", "Rear tires"),
    worst("Filters", [["cabin-filter", "Cabin"], ["engine-filter", "Engine"]]),
    worst("Fluids", [["fluids", "All"], ["coolant", "Coolant"], ["transmission", "Transmission"], ["brake-fluid", "Brake fluid"]])];
}

// ── The car itself ───────────────────────────────────────────────────────────

/** "2014 Make Model LE", or the name he gave it when nothing else is known. */
export const carTitle = (c: { name: string; year?: number; make?: string; model?: string; trim?: string }) =>
  c.make && c.model ? [c.year, c.make, c.model, c.trim].filter(Boolean).join(" ") : c.name;

/** Letters and numbers only. A VIN never has an I, an O or a Q. */
export function cleanVin(vin: string): string {
  const v = vin.toUpperCase().replace(/[\s-]/g, "");
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/.test(v)) throw new Error("A VIN is up to 17 letters and numbers, without I, O or Q");
  return v;
}
