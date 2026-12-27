import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { clash, cleanVin, isPart, readings } from "./garageLogic";
import { ownerMutation, ownerQuery } from "./lib/owner";
import { checkCount, checkDay, checkNumber, checkText, NOTES } from "./lib/validate";

/**
 * The Garage: his cars, everything done to them, the odometer, and what is due when.
 *
 * On every save, a field left out stays as it is and null clears it. Nothing here deletes a row:
 * what he takes off is marked `removedAt`, so it can come back.
 */

const MILES = 2_000_000;
const text = v.optional(v.union(v.string(), v.null()));
const number = v.optional(v.union(v.number(), v.null()));
const flag = v.optional(v.union(v.boolean(), v.null()));

const carFields = { year: number, make: text, model: text, trim: text, paint: text, paintName: text, tireSize: text, body: text, vin: text, notes: text };
const workFields = { title: v.string(), date: v.string(), parts: v.array(v.string()), miles: number, about: flag, cost: number, shop: text, notes: text };
const mileFields = { date: v.string(), miles: v.number(), upTo: number, about: flag };
const planFields = { part: v.string(), everyMiles: number, everyMonths: number, atMiles: number, flaggedOn: text, setOn: text, costLow: number, costHigh: number, note: text };

type Given<F extends Record<string, Parameters<typeof v.optional>[0]>> = { [K in keyof F]?: Infer<F[K]> };

/** Null and empty text take a field off. What was left out is not in it at all. */
function tidy<T extends Record<string, unknown>>(fields: T) {
  const out: Record<string, unknown> = {};
  for (const [k, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const said = typeof value === "string" ? value.trim() : value;
    out[k] = said === null || said === "" || said === false ? undefined : said;
  }
  return out as { [K in keyof T]?: Exclude<T[K], null> };
}

function checkCar(c: Given<typeof carFields> & { name?: string }) {
  checkText(c.name, "Name");
  for (const k of ["make", "model", "trim", "paintName", "tireSize", "body"] as const) checkText(c[k], k, 80);
  checkText(c.notes, "Notes", NOTES);
  checkNumber(c.year, "Year", 1885, 2200);
  if (c.paint && !/^#[0-9a-f]{6}$/i.test(c.paint)) throw new Error("Paint must be a colour like #aab0b6");
}

function checkDate(day: string, name: string) {
  if (!day) throw new Error(`${name} is missing`);
  checkDay(day, name);
}

function checkWork(w: Given<typeof workFields>) {
  checkText(w.title, "Title");
  if (w.title !== undefined && !w.title.trim()) throw new Error("Say what was done");
  if (w.date !== undefined) checkDate(w.date, "Date");
  if (w.parts) {
    checkCount(w.parts, "parts", 20);
    if (!w.parts.length || !w.parts.every(isPart)) throw new Error("Pick the part it was for");
  }
  checkNumber(w.miles, "Mileage", 0, MILES);
  checkNumber(w.cost, "Cost", 0, 1_000_000);
  checkText(w.shop, "Shop");
  checkText(w.notes, "Notes", NOTES);
}

function checkMiles(m: { date: string; miles: number; upTo?: number | null }) {
  checkDate(m.date, "Date");
  checkNumber(m.miles, "Mileage", 0, MILES);
  checkNumber(m.upTo, "The higher number", 0, MILES);
  if (m.upTo != null && m.upTo <= m.miles) throw new Error("The second number has to be higher than the first");
}

function checkPlan(p: Given<typeof planFields>) {
  if (!p.part || !isPart(p.part)) throw new Error("Pick the part it is for");
  checkNumber(p.everyMiles, "Miles", 1, MILES);
  checkNumber(p.everyMonths, "Months", 1, 600);
  if (p.everyMonths && !Number.isInteger(p.everyMonths)) throw new Error("Months must be a whole number");
  checkNumber(p.atMiles, "Mileage", 1, MILES);
  checkDay(p.flaggedOn, "Flagged on");
  checkDay(p.setOn, "Set on");
  checkNumber(p.costLow, "Cost", 0, 1_000_000);
  checkNumber(p.costHigh, "The higher cost", 0, 1_000_000);
  if (p.costHigh != null && (p.costLow == null || p.costHigh < p.costLow)) throw new Error("The second cost can't be lower than the first");
  checkText(p.note, "Note", 2_000);
}

type Tables = "carWork" | "carMiles";
const rows = async <T extends Tables>(ctx: { db: MutationCtx["db"] }, table: T, car: Id<"cars">) =>
  (await ctx.db.query(table).withIndex("by_car", (q) => q.eq("car", car as never)).collect()).filter((r) => !r.removedAt) as Doc<T>[];

async function carOf(ctx: { db: MutationCtx["db"] }, id: Id<"cars">) {
  const car = await ctx.db.get(id);
  if (!car) throw new Error("That car isn't in the garage");
  return car;
}

/** An odometer only goes up, so a number that can't be right next to the others is refused. */
async function checkOdometer(ctx: MutationCtx, car: Id<"cars">, next: { date: string; miles: number; upTo?: number; about?: boolean }, except?: string) {
  const [work, miles] = await Promise.all([rows(ctx, "carWork", car), rows(ctx, "carMiles", car)]);
  const others = { work: work.filter((w) => w._id !== except), miles: miles.filter((m) => m._id !== except) };
  const why = clash(readings(others), next, next.date);
  if (why) throw new Error(why);
}

/** Everything the Garage shows. A VIN stays here: only its last six are sent. */
export const getGarage = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const [cars, work, miles, plans] = await Promise.all([
      ctx.db.query("cars").collect(), ctx.db.query("carWork").collect(), ctx.db.query("carMiles").collect(), ctx.db.query("carPlans").collect(),
    ]);
    const kept = cars.filter((c) => !c.removedAt).sort((a, b) => a.order - b.order);
    const here = new Set<string>(kept.map((c) => c._id));
    const mine = <T extends { car: string; removedAt?: number }>(list: T[]) => list.filter((r) => !r.removedAt && here.has(r.car));
    return {
      cars: kept.map(({ vin, ...c }) => ({ ...c, ...(vin && { vinEnd: vin.slice(-6) }) })),
      // Newest first, and the later of two on one day first.
      work: mine(work).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
      miles: mine(miles).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
      plans: mine(plans),
    };
  },
});

/** The whole VIN of one car, asked for only when he taps it. */
export const getVin = ownerQuery({
  args: { car: v.id("cars") },
  handler: async (ctx, { car }) => (await ctx.db.get(car))?.vin ?? null,
});

type NewCar = Given<typeof carFields> & { name: string };
async function insertCar(ctx: MutationCtx, fields: NewCar) {
  checkCar(fields);
  const { name, vin, ...rest } = tidy(fields);
  if (!name) throw new Error("Give the car a name");
  const now = Date.now();
  const order = (await ctx.db.query("cars").collect()).reduce((m, c) => Math.max(m, c.order), -1) + 1;
  return await ctx.db.insert("cars", { ...rest, name, ...(vin && { vin: cleanVin(vin) }), order, createdAt: now, updatedAt: now });
}

export const saveCar = ownerMutation({
  args: { id: v.optional(v.id("cars")), name: v.optional(v.string()), ...carFields },
  handler: async (ctx, { id, ...fields }) => {
    if (!id) return await insertCar(ctx, { ...fields, name: fields.name ?? "" });
    checkCar(fields);
    if (fields.name !== undefined && !fields.name.trim()) throw new Error("Give the car a name");
    await carOf(ctx, id);
    const patch = tidy(fields);
    if (patch.vin) patch.vin = cleanVin(patch.vin);
    await ctx.db.patch(id, { ...patch, updatedAt: Date.now() });
    return id;
  },
});

export const saveWork = ownerMutation({
  args: { id: v.optional(v.id("carWork")), car: v.id("cars"), ...workFields },
  handler: async (ctx, { id, car, ...fields }) => {
    checkWork(fields);
    await carOf(ctx, car);
    const was = id && (await ctx.db.get(id));
    if (id && was?.car !== car) throw new Error("That job isn't on this car");
    const kept = tidy(fields);
    const miles = "miles" in kept ? kept.miles : was?.miles;
    const about = "about" in kept ? kept.about : was?.about;
    if (miles !== undefined) await checkOdometer(ctx, car, { date: fields.date, miles, ...(about && { about }) }, id);
    const now = Date.now();
    const row = { ...kept, title: fields.title.trim(), date: fields.date, parts: [...new Set(fields.parts)] };
    if (id) {
      await ctx.db.patch(id, { ...row, updatedAt: now });
      return id;
    }
    return await ctx.db.insert("carWork", { ...row, car, createdAt: now, updatedAt: now });
  },
});

export const saveMiles = ownerMutation({
  args: { id: v.optional(v.id("carMiles")), car: v.id("cars"), ...mileFields },
  handler: async (ctx, { id, car, ...fields }) => {
    checkMiles(fields);
    await carOf(ctx, car);
    if (id && (await ctx.db.get(id))?.car !== car) throw new Error("That reading isn't on this car");
    // A reading is one thing: what isn't said about it is not kept from before.
    const row = { date: fields.date, miles: fields.miles, upTo: fields.upTo ?? undefined, about: fields.about || fields.upTo != null || undefined };
    await checkOdometer(ctx, car, row, id);
    const now = Date.now();
    if (id) {
      await ctx.db.patch(id, { ...row, updatedAt: now });
      return id;
    }
    return await ctx.db.insert("carMiles", { ...row, car, createdAt: now, updatedAt: now });
  },
});

/** When a part is due. One row for each part of a car. */
export const savePlan = ownerMutation({
  args: { car: v.id("cars"), ...planFields },
  handler: async (ctx, { car, ...fields }) => {
    checkPlan(fields);
    await carOf(ctx, car);
    const was = await ctx.db.query("carPlans").withIndex("by_car", (q) => q.eq("car", car).eq("part", fields.part)).unique();
    const now = Date.now(), row = { ...tidy(fields), part: fields.part };
    if (was) {
      await ctx.db.patch(was._id, { ...row, updatedAt: now });
      return was._id;
    }
    return await ctx.db.insert("carPlans", { ...row, car, createdAt: now, updatedAt: now });
  },
});

/** Takes a car, a job or a reading off the page, or puts it back. The row stays. */
export const setGone = ownerMutation({
  args: { id: v.union(v.id("cars"), v.id("carWork"), v.id("carMiles")), gone: v.boolean() },
  handler: async (ctx, { id, gone }) => {
    if (!(await ctx.db.get(id))) throw new Error("That isn't in the garage");
    await ctx.db.patch(id, { removedAt: gone ? Date.now() : undefined });
  },
});

/** A car with the records there already are, in one go. A second time it is refused, so nothing doubles. */
export const addCarWithRecords = ownerMutation({
  args: {
    car: v.object({ name: v.string(), ...carFields }),
    work: v.array(v.object(workFields)),
    miles: v.array(v.object(mileFields)),
    plans: v.array(v.object(planFields)),
  },
  handler: async (ctx, { car, work, miles, plans }) => {
    checkCount(work, "jobs", 500);
    checkCount(miles, "readings", 500);
    checkCount(plans, "plans", 50);
    work.forEach(checkWork);
    miles.forEach(checkMiles);
    plans.forEach(checkPlan);
    if (new Set(plans.map((p) => p.part)).size < plans.length) throw new Error("Two plans for one part");
    if ((await ctx.db.query("cars").collect()).some((c) => !c.removedAt && c.name === car.name.trim())) throw new Error("That car is in the garage already");
    const id = await insertCar(ctx, car);
    const now = Date.now(), stamp = { car: id, createdAt: now, updatedAt: now };
    for (const m of miles) {
      const row = { date: m.date, miles: m.miles, upTo: m.upTo ?? undefined, about: m.about || m.upTo != null || undefined };
      await checkOdometer(ctx, id, row);
      await ctx.db.insert("carMiles", { ...row, ...stamp });
    }
    for (const w of work) {
      const row = { ...tidy(w), title: w.title.trim(), date: w.date, parts: [...new Set(w.parts)] };
      if (row.miles !== undefined) await checkOdometer(ctx, id, { date: row.date, miles: row.miles, about: row.about });
      await ctx.db.insert("carWork", { ...row, ...stamp });
    }
    for (const p of plans) await ctx.db.insert("carPlans", { ...tidy(p), part: p.part, ...stamp });
    return { car: id, work: work.length, miles: miles.length, plans: plans.length };
  },
});
