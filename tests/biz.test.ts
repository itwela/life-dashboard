/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { bestBuyer, codeOf, milesApart, payUpTo, phoneSums, sayFar, standing } from "../convex/bizLogic";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";
import { bend, besideHome, cardSpot, findTowns, fit, hold, inCountry, money, onScreen, placeOn, readLines, readPrices, SHEET, writeLines, writePrices } from "../app/dashboard/components/business/logic";

// Every name, place and price here is made up.
const PRICES = [{ item: "Robot 9", excellent: 300, good: 240, fair: 160, broken: 40 }, { item: "Robot 8", good: 100 }];
const DAYTON = { place: "Dayton, OH", lng: -84.19, lat: 39.76 };
const BOISE = { place: "Boise, ID", lng: -116.2, lat: 43.62 };

describe("prices", () => {
  test("high or low is next to the best price anybody pays", () => {
    const at = (best: number) => standing(PRICES, [[{ item: "robot 9", excellent: best }], undefined], "Robot 9")?.level;
    expect([at(200), at(333), at(334), at(400), at(401), at(461), at(462)]).toEqual(["high", "high", "medium", "medium", "low", "low", "very low"]);
  });
  test("it compares a condition they both have, and says nothing without one", () => {
    expect(standing(PRICES, [[{ item: "Robot 9", good: 480 }]], "Robot 9")).toEqual({ level: "very low", share: 0.5 });
    expect(standing(PRICES, [[{ item: "Robot 8", excellent: 500 }]], "Robot 8")).toBeNull();
    expect(standing(PRICES, [], "Robot 9")).toBeNull();
    expect(standing(PRICES, [PRICES], "Robot 1")).toBeNull();
  });
  test("the most to pay is what they give one condition lower", () => {
    expect([payUpTo(PRICES[0], "excellent"), payUpTo(PRICES[0], "good"), payUpTo(PRICES[0], "fair")]).toEqual([240, 160, 40]);
    expect(payUpTo({ item: "x", good: 90, broken: 10 }, "good")).toBe(10);
    expect([payUpTo(PRICES[0], "broken"), payUpTo(PRICES[1], "good"), payUpTo(PRICES[1], "fair"), payUpTo(undefined, "good")]).toEqual([null, null, null, null]);
  });
  test("a phone goes to whoever pays most for its condition", () => {
    const a = { name: "A", prices: PRICES }, b = { name: "B", prices: [{ item: "robot 9 ", good: 250 }] }, c = { name: "C", prices: undefined };
    expect(bestBuyer([a, b, c], { model: "Robot 9", grade: "good" })).toEqual({ buyer: b, price: 250 });
    expect(bestBuyer([a, b, c], { model: "Robot 9", grade: "fair" })?.buyer).toBe(a);
    expect(bestBuyer([a, b, c], { model: "Robot 1", grade: "good" })).toBeNull();
  });
  test("totals leave out what has no price, and say so", () => {
    expect(phoneSums([
      { model: "a", grade: "good", paid: 100 }, { model: "b", grade: "good" },
      { model: "c", grade: "good", paid: 100, soldFor: 160, soldOn: "2030-01-02" }, { model: "d", grade: "good", paid: 90, soldFor: 70, soldOn: "2030-01-02" }, { model: "e", grade: "good", soldFor: 500, soldOn: "2030-01-02" },
    ])).toEqual({ onHand: 2, sold: 3, tiedUp: 100, made: 40, unknown: 2 });
  });
  test("a list survives being typed out and read back", () => {
    expect(readPrices(writePrices(PRICES))).toEqual(PRICES);
    expect(readPrices("Robot 9\t$1,300\t-\t160\n\nRobot 8, 5")).toEqual([{ item: "Robot 9", excellent: 1300, fair: 160 }, { item: "Robot 8", excellent: 5 }]);
    for (const bad of ["Robot 9", "Robot 9, ten", "Robot 9, -", "Robot 9, 1\nrobot 9, 2", "Robot 9, 1, 2, 3, 4, 5", "Robot 9, -4"]) expect(readPrices(bad)).toBeTypeOf("string");
  });
});

test("lines on a client's card survive too", () => {
  const lines = [{ label: "Work", value: "Going", tone: "good" as const }, { label: "You need", value: "The logo: big", tone: "wait" as const }, { label: "Ask", value: "Dana" }];
  expect(readLines(writeLines(lines))).toEqual(lines);
  expect(readLines("no colon")).toBeTypeOf("string");
});

test("typed money", () => expect([money(""), money("$1,200.50"), money("x"), money("-3")]).toEqual([null, 1200.5, undefined, undefined]));
test("letters for a pin", () => expect(["Big Robot Co", "RobotWorld", "The Robot Shop", "Robo", "É", ""].map(codeOf)).toEqual(["BR", "RW", "RS", "RO", "É", "?"]));

describe("the map", () => {
  test("miles", () => {
    // New York to Los Angeles is 2,446 miles by air.
    expect(Math.abs(milesApart({ lng: -74.006, lat: 40.7128 }, { lng: -118.2437, lat: 34.0522 }) - 2446)).toBeLessThan(5);
    expect([sayFar(3), sayFar(1704)]).toEqual(["Near you", "1,700 mi"]);
  });
  test("places land where the drawing has them", async () => {
    // The outline of a state surrounds a town in it, and not one in another.
    const us = (await import("../app/dashboard/components/business/us.json")).default as { states: Record<string, string> };
    const box = (d: string) => {
      let [x, y, l, r, t, b] = [0, 0, Infinity, -Infinity, Infinity, -Infinity];
      for (const part of d.split("M").slice(1)) {
        const n = part.match(/-?\d+/g)!.map(Number);
        [x, y] = n;
        for (let i = 2; i <= n.length; i += 2) { [l, r, t, b] = [Math.min(l, x), Math.max(r, x), Math.min(t, y), Math.max(b, y)]; x += n[i] ?? 0; y += n[i + 1] ?? 0; }
      }
      return ([px, py]: readonly number[]) => px > l && px < r && py > t && py < b;
    };
    const ohio = box(us.states.Ohio), idaho = box(us.states.Idaho);
    expect([ohio(placeOn("us", DAYTON)), ohio(placeOn("us", BOISE)), idaho(placeOn("us", BOISE)), idaho(placeOn("us", DAYTON))]).toEqual([true, false, true, false]);
  });
  test("everything asked for is in the free part of the screen", () => {
    const free = { left: 420, top: 100, right: 1380, bottom: 800 }, points = [DAYTON, BOISE].map((p) => placeOn("us", p));
    const v = hold(fit(points, free, 1440, 900, 1), "us", 1440, 900);
    for (const p of points) { const [x, y] = onScreen(p, v, 1440, 900); expect(x > 419 && x < 1381 && y > 99 && y < 801).toBe(true); }
  });
  test("no edge of the map ever shows", () => {
    for (const sheet of ["us", "world"] as const) for (const v of [{ x: -900, y: -900, k: 0.001 }, { x: 9e4, y: 9e4, k: 1 }, { x: 0, y: 9e4, k: 99 }]) {
      const h = hold(v, sheet, 1440, 900), [l, t] = onScreen([0, 0], h, 1440, 900), [r, b] = onScreen([SHEET[sheet].width, SHEET[sheet].height], h, 1440, 900);
      expect(l <= 0.01 && t <= 0.01 && r >= 1439.99 && b >= 899.99).toBe(true);
    }
  });
  test("what is on the country's map", () => expect([DAYTON, { lng: 2.3, lat: 48.9 }, { lng: -157.9, lat: 21.3 }].map(inCountry)).toEqual([true, false, false]));
  test("the card keeps off the pins when there is room", () => {
    const pin = { box: { left: 0, top: 0, right: 500, bottom: 900 }, costs: 10 };
    expect(cardSpot({ width: 400, height: 300 }, { left: 0, top: 0, right: 1400, bottom: 900 }, [0, 0], [pin])[0]).toBeGreaterThanOrEqual(500);
  });
  test("a long line sags, whichever way it goes", () => {
    expect(bend([0, 0], [1000, 0])[1]).toBeGreaterThan(0);
    expect(bend([1000, 0], [0, 0])[1]).toBeGreaterThan(0);
  });
  test("towns are found by how they start, the big one first", () => {
    const towns = "Robotville, OH|-8419|3976\nRobotville, TX|-9680|3278\nSão Robô, Brazil|-4663|-2355";
    expect(findTowns(towns, "robotville,oh")).toEqual([{ place: "Robotville, OH", lng: -84.19, lat: 39.76 }]);
    expect(findTowns(towns, "rob").length).toBe(2);
    expect(findTowns(towns, "sao r")[0].place).toBe("São Robô, Brazil");
    expect(findTowns(towns, "r")).toEqual([]);
  });
});

describe("what is saved", () => {
  const start = () => convexTest(schema, import.meta.glob("../convex/**/*.ts")).withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER });
  const seed = {
    business: { name: "Robot Repair", kind: "work" as const, homePlace: DAYTON.place, homeLng: DAYTON.lng, homeLat: DAYTON.lat },
    people: [{ name: "Dana Works", pays: true, ...BOISE }], papers: [{ title: "Licence" }],
    facts: [{ label: "Number", value: "12-3456789", secret: true }, { label: "Name", value: "Robot Repair LLC" }], moves: [{ title: "Call Dana" }],
  };

  test("a business comes in once, with everything on it", async () => {
    const t = start();
    await t.mutation(api.biz.addBusinessWithRecords, seed);
    await expect(t.mutation(api.biz.addBusinessWithRecords, seed)).rejects.toThrow("here already");
    const all = await t.query(api.biz.getAll, {});
    expect([all.businesses, all.people, all.papers, all.facts, all.moves].map((l) => l.length)).toEqual([1, 1, 1, 2, 1]);
    expect(all.people[0]).toMatchObject({ code: "DW", place: "Boise, ID" });
    expect(all.papers[0].state).toBe("need");
  });

  test("a private fact is never sent until it is asked for", async () => {
    const t = start();
    await t.mutation(api.biz.addBusinessWithRecords, seed);
    const all = await t.query(api.biz.getAll, {});
    expect(JSON.stringify(all)).not.toContain("3456789");
    const [secret] = all.facts;
    expect(secret).toMatchObject({ label: "Number", secret: true, kept: true });
    expect(await t.query(api.biz.getFact, { id: secret._id })).toBe("12-3456789");
    // Renaming it leaves what it says alone.
    await t.mutation(api.biz.saveFact, { id: secret._id, biz: secret.biz, label: "Tax number", secret: true });
    expect(await t.query(api.biz.getFact, { id: secret._id })).toBe("12-3456789");
  });

  test("left out stays, null clears, and off can come back", async () => {
    const t = start();
    const { biz } = await t.mutation(api.biz.addBusinessWithRecords, seed);
    const [dana] = (await t.query(api.biz.getAll, {})).people;
    await t.mutation(api.biz.savePerson, { id: dana._id, biz, about: "Likes robots" });
    expect((await t.query(api.biz.getAll, {})).people[0]).toMatchObject({ name: "Dana Works", place: "Boise, ID", pays: true, about: "Likes robots" });
    await t.mutation(api.biz.savePerson, { id: dana._id, biz, place: null, lng: null, lat: null, pays: false });
    const after = (await t.query(api.biz.getAll, {})).people[0];
    expect([after.place, after.lng, after.pays]).toEqual([undefined, undefined, undefined]);
    await t.mutation(api.biz.setGone, { id: dana._id, gone: true });
    expect((await t.query(api.biz.getAll, {})).people).toEqual([]);
    await t.mutation(api.biz.setGone, { id: dana._id, gone: false });
    expect((await t.query(api.biz.getAll, {})).people.length).toBe(1);
    await t.mutation(api.biz.setGone, { id: biz, gone: true });
    expect(await t.query(api.biz.getAll, {})).toMatchObject({ businesses: [], people: [], facts: [] });
  });

  test("what can't be right is refused", async () => {
    const t = start();
    const { biz } = await t.mutation(api.biz.addBusinessWithRecords, seed);
    const other = await t.mutation(api.biz.saveBusiness, { name: "Robots", kind: "flip" });
    const [dana] = (await t.query(api.biz.getAll, {})).people;
    const person = (more: object) => t.mutation(api.biz.savePerson, { biz: other, name: "Shop", ...more });
    await expect(person({ name: " " })).rejects.toThrow("Give it a name");
    await expect(person({ place: "Boise, ID" })).rejects.toThrow("where it is");
    await expect(person({ place: "Boise, ID", lng: 400, lat: 2 })).rejects.toThrow("out of range");
    await expect(person({ link: "javascript:alert(1)" })).rejects.toThrow("https://");
    await expect(person({ prices: [{ item: "A", good: 1 }, { item: "a ", good: 2 }] })).rejects.toThrow("twice");
    await expect(person({ prices: [{ item: "A" }] })).rejects.toThrow("no price");
    await expect(person({ prices: [{ item: "A", good: NaN }] })).rejects.toThrow("out of range");
    await expect(t.mutation(api.biz.savePerson, { id: dana._id, biz: other, name: "Mine now" })).rejects.toThrow("isn't part of this business");
    await expect(t.mutation(api.biz.savePhone, { biz, model: "Robot 9" })).rejects.toThrow("doesn't sell phones");
    await expect(t.mutation(api.biz.savePhone, { biz: other, model: "Robot 9", grade: "shiny" })).rejects.toThrow("condition");
  });

  test("a phone is bought, sold, and back again", async () => {
    const t = start();
    const biz = await t.mutation(api.biz.saveBusiness, { name: "Robots", kind: "flip" });
    const id = await t.mutation(api.biz.savePhone, { biz, model: " Robot 9 ", grade: "fair", paid: 100, boughtOn: "2030-01-01" });
    await t.mutation(api.biz.savePhone, { id, biz, soldFor: 150, soldOn: "2030-01-05" });
    expect((await t.query(api.biz.getAll, {})).phones[0]).toMatchObject({ model: "Robot 9", grade: "fair", paid: 100, soldFor: 150 });
    await t.mutation(api.biz.savePhone, { id, biz, soldFor: null, soldOn: null });
    expect(phoneSums((await t.query(api.biz.getAll, {})).phones)).toMatchObject({ onHand: 1, sold: 0, tiedUp: 100 });
  });

  test("a paper's file is kept private, swapped cleanly, and turned down if it is the wrong kind", async () => {
    const t = start();
    const biz = await t.mutation(api.biz.saveBusiness, { name: "Robots" });
    const put = (type: string) => t.run((ctx) => ctx.storage.store(new Blob(["x".repeat(9)], { type })));
    const first = await put("application/pdf");
    expect(await t.mutation(api.biz.savePaper, { biz, title: "Licence", file: first })).toEqual({ ok: true });
    const [paper] = (await t.query(api.biz.getAll, {})).papers;
    expect(paper).toMatchObject({ state: "have", mimeType: "application/pdf", url: `/api/files/biz-paper/${paper._id}` });
    expect(paper).not.toHaveProperty("file");
    expect((await t.query(api.dashboard.getFile, { kind: "biz-paper", id: paper._id }))?.name).toBe("Licence");
    const second = await put("application/pdf");
    await t.mutation(api.biz.savePaper, { id: paper._id, biz, file: second });
    expect(await t.run((ctx) => Promise.all([first, second].map(async (f) => !!(await ctx.db.system.get(f)))))).toEqual([false, true]);
    expect(await t.mutation(api.biz.savePaper, { biz, title: "Page", file: await put("text/html") })).toMatchObject({ ok: false });
    // A file that a paper uses can't be taken for something else.
    expect(await t.mutation(api.dashboard.saveDocument, { title: "Same", storageId: second })).toMatchObject({ ok: false });
    expect((await t.query(api.biz.getAll, {})).papers.length).toBe(1);
  });
});

test("somebody in the same town as home stands beside its arrow, clear of the others", () => {
  const all = [...Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, at: DAYTON })), { id: "far", at: { lng: -74, lat: 40.7 } }];
  const moved = besideHome(all, DAYTON), at = [...moved.values()];
  expect(moved.has("far")).toBe(false);
  expect(at).toHaveLength(7);
  for (const [i, a] of at.entries()) { expect(Math.hypot(...a)).toBeGreaterThan(1.2); for (const b of at.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(1); }
  expect(besideHome(all, null).size).toBe(0);
});
