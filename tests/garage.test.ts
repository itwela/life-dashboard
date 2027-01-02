/// <reference types="vite/client" />
import { statSync } from "node:fs";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { TABS, whatItTakes } from "../app/dashboard/components/garage/logic";
import { BODIES, SPOTS } from "../app/dashboard/components/garage/bodies";
import { addMonths, bars, carTitle, clash, cleanVin, dueNext, estimate, PARTS, sayDays, sayMiles, spent, wearOf, workOn, type Records } from "../convex/garageLogic";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

// Every car, day and number here is made up.
const TODAY = "2030-05-20";
const records = (r: Partial<Records>): Records => ({ work: [], miles: [], plans: [], ...r });
const oil = (more = {}) => ({ date: "2030-02-20", parts: ["oil"], miles: 40_000, ...more });

describe("how a part is doing", () => {
  test("with no records nothing is claimed", () => {
    for (const p of PARTS) expect(wearOf(records({}), p.id, TODAY)).toEqual({ part: p.id, state: "none", left: null, says: "Not logged yet" });
    expect(dueNext(records({}), TODAY)).toEqual([]);
    expect(bars(records({}), TODAY).every((b) => b.left === null)).toBe(true);
  });

  test("done with no limit set has an age, and no made up share left", () => {
    expect(wearOf(records({ work: [oil()] }), "oil", TODAY)).toMatchObject({ state: "open", left: null, says: "Done 2 months ago, no limit set" });
    expect(wearOf(records({ work: [oil({ date: TODAY })] }), "oil", TODAY).says).toBe("Done today, no limit set");
  });

  test("miles count down from the job to the newest reading", () => {
    const at = (miles: number, more = {}) => wearOf(records({ work: [oil()], miles: [{ date: TODAY, miles, ...more }], plans: [{ part: "oil", everyMiles: 5_000 }] }), "oil", TODAY);
    expect(at(41_000)).toMatchObject({ state: "fine", left: 0.8, says: "4,000 mi left" });
    expect(at(44_600)).toMatchObject({ state: "soon", says: "400 mi left" });
    expect(at(45_300)).toMatchObject({ state: "now", left: 0, says: "Due 300 mi ago" });
    expect(at(41_000, { about: true }).says).toBe("About 4,000 mi left");
  });

  test("without a mileage it says so, and doesn't guess one", () => {
    const wear = wearOf(records({ work: [oil({ miles: undefined })], miles: [{ date: TODAY, miles: 44_000 }], plans: [{ part: "oil", everyMiles: 5_000 }] }), "oil", TODAY);
    expect(wear).toMatchObject({ state: "open", left: null, says: "Done 2 months ago, mileage not logged" });
    // Read on the day of the job, it counts for the job.
    expect(wearOf(records({ work: [oil({ miles: undefined })], miles: [{ date: TODAY, miles: 44_000 }, { date: "2030-02-20", miles: 42_000 }], plans: [{ part: "oil", everyMiles: 5_000 }] }), "oil", TODAY).says).toBe("3,000 mi left");
  });

  test("months count too, and the nearer limit wins", () => {
    const plans = [{ part: "oil", everyMiles: 5_000, everyMonths: 6 }];
    const wear = wearOf(records({ work: [oil()], miles: [{ date: TODAY, miles: 40_500 }], plans }), "oil", TODAY);
    expect(wear.says).toBe("3 months left");
    expect(wear.left).toBeCloseTo(92 / 181);
    expect(wearOf(records({ work: [oil()], plans }), "oil", "2030-08-20")).toMatchObject({ state: "now", says: "Due today" });
    expect(wearOf(records({ work: [oil()], plans }), "oil", "2030-09-01").says).toBe("Due since Aug 20, 2030");
  });

  test("a mileage it is due at", () => {
    const plans = [{ part: "fluids", atMiles: 60_000, setOn: "2030-01-05" }];
    const at = (r: Partial<Records>) => wearOf(records({ plans, ...r }), "fluids", TODAY);
    expect(at({}).says).toBe("Due at 60,000 mi. Log the odometer to count down.");
    expect(at({ miles: [{ date: TODAY, miles: 55_000 }] })).toMatchObject({ state: "fine", left: null, says: "5,000 mi to go, due at 60,000" });
    expect(at({ miles: [{ date: TODAY, miles: 55_000, upTo: 56_000 }] }).says).toBe("4,000 to 5,000 mi to go, due at 60,000");
    expect(at({ miles: [{ date: TODAY, miles: 59_700 }] }).state).toBe("soon");
    expect(at({ miles: [{ date: TODAY, miles: 60_100 }] })).toMatchObject({ state: "now", left: 0 });
    // Writing down old work doesn't tick it off. Work done since does.
    expect(at({ work: [{ date: "2029-03-01", parts: ["fluids"] }], miles: [{ date: TODAY, miles: 55_000 }] }).state).toBe("fine");
    expect(at({ work: [{ date: "2030-05-01", parts: ["fluids"] }] }).state).toBe("open");
  });

  test("a flag from a shop stands until the part is done", () => {
    const plans = [{ part: "cabin-filter", flaggedOn: "2030-04-02" }];
    expect(wearOf(records({ plans }), "cabin-filter", TODAY)).toMatchObject({ state: "now", left: 0, says: "Flagged Apr 2, 2030, not done yet" });
    expect(wearOf(records({ plans, work: [{ date: "2030-01-02", parts: ["cabin-filter"] }] }), "cabin-filter", TODAY).state).toBe("now");
    expect(wearOf(records({ plans, work: [{ date: "2030-04-20", parts: ["cabin-filter"] }] }), "cabin-filter", TODAY).state).toBe("open");
  });

  test("all fluids is every fluid, but one fluid isn't all of them", () => {
    const all = [{ date: TODAY, parts: ["fluids"] }], one = [{ date: TODAY, parts: ["coolant"] }];
    expect(workOn(all, "coolant")).toHaveLength(1);
    expect(workOn(one, "fluids")).toHaveLength(0);
  });

  test("the most pressing comes first, and the filters' bar shows the worse one", () => {
    const r = records({
      work: [oil(), { date: "2030-05-01", parts: ["engine-filter"] }],
      miles: [{ date: TODAY, miles: 44_700 }],
      plans: [{ part: "fluids", atMiles: 90_000 }, { part: "oil", everyMiles: 5_000 }, { part: "cabin-filter", flaggedOn: "2030-04-02" }],
    });
    expect(dueNext(r, TODAY).map((w) => [w.part, w.state])).toEqual([["cabin-filter", "now"], ["oil", "soon"], ["fluids", "fine"]]);
    expect(bars(r, TODAY).find((b) => b.name === "Filters")).toMatchObject({ left: 0, says: "Cabin: Flagged Apr 2, 2030, not done yet" });
  });
});

describe("numbers and days in words", () => {
  test("an estimate always says it is one", () => {
    expect([sayMiles({ miles: 1234 }), sayMiles({ miles: 90_000, about: true }), sayMiles({ miles: 90_000, upTo: 91_000 })]).toEqual(["1,234 mi", "about 90,000 mi", "90,000 to 91,000 mi"]);
  });
  test("days, and months that end early", () => {
    expect([1, 13, 14, 59, 61, 729, 731].map(sayDays)).toEqual(["1 day", "13 days", "2 weeks", "8 weeks", "2 months", "23 months", "2 years"]);
    expect([addMonths("2030-01-31", 1), addMonths("2030-11-30", 3), addMonths("2030-05-20", 12)]).toEqual(["2030-02-28", "2031-02-28", "2031-05-20"]);
  });
  test("a total says how many jobs it leaves out", () => {
    expect(spent([{ date: TODAY, parts: ["oil"], cost: 40.5 }, { date: TODAY, parts: ["oil"], cost: 0 }, { date: TODAY, parts: ["oil"] }])).toEqual({ total: 40.5, priced: 2, unpriced: 1 });
  });
  test("a car's title and its VIN", () => {
    expect(carTitle({ name: "Bluebell", year: 1999, make: "Acme", model: "Comet", trim: "GL" })).toBe("1999 Acme Comet GL");
    expect(carTitle({ name: "Bluebell" })).toBe("Bluebell");
    expect(cleanVin(" 1abcd23e4fg-567890 ")).toBe("1ABCD23E4FG567890");
    for (const bad of ["1ABCD23E4FO567890", "SHORT", "1ABCD23E4FG5678901"]) expect(() => cleanVin(bad)).toThrow(/VIN/);
  });
});

test("an odometer only goes up", () => {
  const all = [{ date: "2030-03-01", miles: 41_000 }, { date: "2030-05-01", miles: 43_000, upTo: 44_000 }, { date: "2030-04-01", miles: 90_000, about: true }];
  expect(clash(all, { date: "2030-04-10", miles: 42_000 })).toBeNull();
  expect(clash(all, { date: "2030-04-10", miles: 40_000 })).toMatch(/41,000 mi on Mar 1, 2030/);
  expect(clash(all, { date: "2030-04-10", miles: 44_500 })).toMatch(/43,000 to 44,000 mi on May 1, 2030/);
  expect(clash(all, { date: "2030-06-01", miles: 43_500 })).toBeNull();
  expect(clash(all, { date: "2030-06-01", miles: 10, about: true })).toBeNull();
  // The same day: a long drive is fine, a slip of the finger isn't.
  expect(clash(all, { date: "2030-03-01", miles: 41_600 })).toBeNull();
  expect(clash(all, { date: "2030-03-01", miles: 4_100 })).toMatch(/41,000 mi on Mar 1, 2030/);
  expect(clash(all, { date: "2030-05-01", miles: 440_000 })).toMatch(/43,000 to 44,000 mi on May 1, 2030/);
});

describe("saving", () => {
  const setup = () => {
    const t = convexTest(schema, import.meta.glob("../convex/**/*.ts"));
    return { t, me: t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER }) };
  };
  const VIN = "1ABCD23E4FG567890";

  test("several cars, each with its own records", async () => {
    const { me } = setup();
    const a = await me.mutation(api.garage.saveCar, { name: "Bluebell", year: 1999, make: "Acme", model: "Comet", paint: "#223344" });
    const b = await me.mutation(api.garage.saveCar, { name: "Van" });
    await me.mutation(api.garage.saveWork, { car: a, title: "Two tires", date: "2030-05-01", parts: ["tires-front"], cost: 90, shop: "Corner Shop", miles: null });
    await me.mutation(api.garage.saveMiles, { car: b, date: "2030-05-02", miles: 12_000 });
    const g = await me.query(api.garage.getGarage, {});
    expect(g.cars.map((c) => c.name)).toEqual(["Bluebell", "Van"]);
    expect(g.work).toMatchObject([{ car: a, title: "Two tires", cost: 90 }]);
    expect(g.work[0]).not.toHaveProperty("miles");
    expect(g.miles).toMatchObject([{ car: b, miles: 12_000 }]);
  });

  test("a VIN is kept back until it is asked for", async () => {
    const { t, me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell", vin: VIN.toLowerCase() });
    const g = await me.query(api.garage.getGarage, {});
    expect(JSON.stringify(g)).not.toContain(VIN);
    expect(g.cars[0]).toMatchObject({ vinEnd: "567890" });
    expect(await me.query(api.garage.getVin, { car })).toBe(VIN);
    await expect(t.query(api.garage.getVin, { car })).rejects.toThrow("Not authorized");
    // Locked, it is refused as well.
    await me.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid: "one" }).mutation(api.lock.choose, { pin: "4829" });
    await expect(me.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid: "two" }).query(api.garage.getVin, { car })).rejects.toThrow('"locked":true');
  });

  test("what is left out stays, and null clears it", async () => {
    const { me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell", make: "Acme", notes: "Blue" });
    await me.mutation(api.garage.saveCar, { id: car, notes: null });
    expect((await me.query(api.garage.getGarage, {})).cars[0]).toMatchObject({ name: "Bluebell", make: "Acme" });
    expect((await me.query(api.garage.getGarage, {})).cars[0]).not.toHaveProperty("notes");
    const job = { car, title: "Oil", date: "2030-05-01", parts: ["oil", "oil"] };
    const id = await me.mutation(api.garage.saveWork, { ...job, miles: 40_000, about: true, cost: 30 });
    await me.mutation(api.garage.saveWork, { ...job, id, cost: null, title: "Oil change" });
    const [w] = (await me.query(api.garage.getGarage, {})).work;
    expect(w).toMatchObject({ title: "Oil change", miles: 40_000, about: true, parts: ["oil"] });
    expect(w).not.toHaveProperty("cost");
  });

  test("a reading that can't be right is refused, and a range is always an estimate", async () => {
    const { me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell" });
    const id = await me.mutation(api.garage.saveMiles, { car, date: "2030-05-01", miles: 40_000, upTo: 41_000 });
    expect((await me.query(api.garage.getGarage, {})).miles[0]).toMatchObject({ about: true, upTo: 41_000 });
    await expect(me.mutation(api.garage.saveMiles, { car, date: "2030-05-09", miles: 39_000 })).rejects.toThrow(/40,000 to 41,000/);
    await expect(me.mutation(api.garage.saveWork, { car, title: "Oil", date: "2030-04-01", parts: ["oil"], miles: 50_000 })).rejects.toThrow(/odometer/);
    // The exact number, once he has it, takes the estimate's place.
    await me.mutation(api.garage.saveMiles, { id, car, date: "2030-05-01", miles: 40_321 });
    const [r] = (await me.query(api.garage.getGarage, {})).miles;
    expect(r).toMatchObject({ miles: 40_321 });
    expect(r).not.toHaveProperty("about");
    expect(r).not.toHaveProperty("upTo");
  });

  test("one plan for each part of a car", async () => {
    const { me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell" });
    await me.mutation(api.garage.savePlan, { car, part: "oil", everyMiles: 5_000 });
    await me.mutation(api.garage.savePlan, { car, part: "oil", everyMonths: 6, everyMiles: null });
    const { plans } = await me.query(api.garage.getGarage, {});
    expect(plans).toMatchObject([{ part: "oil", everyMonths: 6 }]);
    expect(plans[0]).not.toHaveProperty("everyMiles");
  });

  test("taken off is not deleted", async () => {
    const { t, me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell" });
    const id = await me.mutation(api.garage.saveWork, { car, title: "Oil", date: "2030-05-01", parts: ["oil"] });
    await me.mutation(api.garage.setGone, { id, gone: true });
    expect((await me.query(api.garage.getGarage, {})).work).toEqual([]);
    await me.mutation(api.garage.setGone, { id, gone: false });
    expect((await me.query(api.garage.getGarage, {})).work).toHaveLength(1);
    await me.mutation(api.garage.setGone, { id: car, gone: true });
    expect(await me.query(api.garage.getGarage, {})).toEqual({ cars: [], work: [], miles: [], plans: [] });
    expect(await t.run((ctx) => ctx.db.query("carWork").collect())).toHaveLength(1);
  });

  test("broken values are refused", async () => {
    const { me } = setup();
    const car = await me.mutation(api.garage.saveCar, { name: "Bluebell" });
    const other = await me.mutation(api.garage.saveCar, { name: "Van" });
    const job = { car, title: "Oil", date: "2030-05-01", parts: ["oil"] };
    const id = await me.mutation(api.garage.saveWork, job);
    for (const bad of [{ title: " " }, { date: "" }, { date: "2030-02-30" }, { parts: [] }, { parts: ["wings"] }, { miles: -1 }, { miles: NaN }, { cost: Infinity }, { cost: -5 }, { id, car: other }]) {
      await expect(me.mutation(api.garage.saveWork, { ...job, ...bad })).rejects.toThrow();
    }
    for (const bad of [{ name: " " }, { name: "x", paint: "red" }, { name: "x", year: 12 }, { name: "x", vin: "nope" }]) await expect(me.mutation(api.garage.saveCar, bad)).rejects.toThrow();
    for (const bad of [{ part: "wings" }, { part: "oil", everyMiles: 0 }, { part: "oil", everyMonths: 1.5 }, { part: "oil", flaggedOn: "soon" }, { part: "oil", costLow: -1 }, { part: "oil", costHigh: 5 }, { part: "oil", costLow: 9, costHigh: 5 }]) await expect(me.mutation(api.garage.savePlan, { car, ...bad })).rejects.toThrow();
    await expect(me.mutation(api.garage.saveMiles, { car, date: "2030-05-01", miles: 5, upTo: 5 })).rejects.toThrow();
  });

  test("a car and its records go in together, once", async () => {
    const { me } = setup();
    const all = {
      car: { name: "Bluebell", vin: null, year: 1999 },
      work: [{ title: "Tires", date: "2030-05-01", parts: ["tires-front"], miles: 40_000, about: true, cost: null, shop: null, notes: null }],
      miles: [{ date: "2030-05-01", miles: 40_000, upTo: 41_000, about: true }],
      plans: [{ part: "fluids", atMiles: 60_000, setOn: "2030-01-01" }],
    };
    expect(await me.mutation(api.garage.addCarWithRecords, all)).toMatchObject({ work: 1, miles: 1, plans: 1 });
    await expect(me.mutation(api.garage.addCarWithRecords, all)).rejects.toThrow(/already/);
    const g = await me.query(api.garage.getGarage, {});
    expect([g.cars.length, g.work.length, g.miles.length, g.plans.length]).toEqual([1, 1, 1, 1]);
  });
});

describe("every part has a place", () => {
  test("is under exactly one tab, and the camera knows where to look", () => {
    const rows = TABS.flatMap((t) => t.rows);
    for (const p of PARTS) {
      expect(rows.filter((r) => r === p.id)).toHaveLength(1);
      expect(SPOTS[p.id]).toBeDefined();
    }
  });
});

test("a recall goes above everything else that is due", () => {
  const plans = [{ part: "oil", flaggedOn: "2030-01-02" }, { part: "cabin-filter", flaggedOn: "2030-04-02" }, { part: "recalls", flaggedOn: "2030-04-03" }];
  expect(dueNext(records({ plans }), TODAY)[0].part).toBe("recalls");
});

test("an estimate adds up what has one, and says how many don't", () => {
  const plans = [{ part: "oil", costLow: 10, costHigh: 20 }, { part: "recalls", costLow: 0 }, { part: "lights" }];
  expect(estimate(plans, ["oil", "recalls", "lights", "belt"])).toEqual({ low: 10, high: 20, priced: 2, unpriced: 2 });
});

test("the fluids bar shows the worst of them, by name", () => {
  const plans = [{ part: "coolant", flaggedOn: "2030-01-02" }, { part: "transmission", atMiles: 900_000 }];
  expect(bars(records({ plans }), TODAY).find((b) => b.name === "Fluids")).toMatchObject({ part: "coolant", state: "now", says: expect.stringMatching(/^Coolant: /) });
});

describe("what a part takes, shown on its own screen", () => {
  test("is the first sentence of the note when that names a type", () => {
    expect(whatItTakes("Oil type: 0W-20 full synthetic, about 4.4 quarts with a new oil filter. Say no to flushes.")).toBe("Oil type: 0W-20 full synthetic, about 4.4 quarts with a new oil filter.");
    expect(whatItTakes("Oil type: 0W-20.")).toBe("Oil type: 0W-20.");
  });
  test("is nothing for any other note", () => {
    for (const note of [undefined, "", "Do it yourself, don't pay a shop.", "Do this first. Oil type: 5W-30."]) expect(whatItTakes(note)).toBeUndefined();
  });
});

describe("the phone's copy of a car", () => {
  test("is there, and is lighter than the full one", () => {
    const size = (file: string) => statSync(new URL(`../public${file}`, import.meta.url)).size;
    for (const { file, small } of BODIES) if (small) expect(size(small)).toBeLessThan(size(file));
  });
});
