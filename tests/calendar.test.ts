/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { bareTitle, eventStatus, hoursIn, isOpen, moneyByMonth, moneyOf, timeOf, type MoneyRule } from "../convex/calendarLogic";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const setup = () => convexTest(schema, modules).withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER });
type Owner = ReturnType<typeof setup>;

const add = async (owner: Owner, title: string, date = "2026-12-20") => {
  await owner.mutation(api.dashboard.addCalendarEvent, { date, title });
  return (await owner.query(api.dashboard.getCalendarEvents, {})).find((e) => e.title === title)!;
};
const read = async (owner: Owner, id: string) => (await owner.query(api.dashboard.getCalendarEvents, {})).find((e) => e._id === id)!;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("how a calendar item ended", () => {
  test("didn't hit, skipped and cancelled are settled, like done", () => {
    for (const outcome of ["didnt_hit", "skipped", "cancelled"] as const) {
      expect(eventStatus({ status: "todo", outcome })).toBe(outcome);
      expect(isOpen({ status: "in_progress", outcome })).toBe(false);
    }
    expect(isOpen({ status: "done", done: true })).toBe(false);
    expect(isOpen({ done: true })).toBe(false);
    expect(isOpen({})).toBe(true);
    expect(isOpen({ status: "in_progress" })).toBe(true);
  });

  test.each([["didnt_hit", "in_progress"], ["skipped", "todo"], ["cancelled", "todo"]] as const)(
    "%s is saved beside a status older versions of the page can still read",
    async (outcome, status) => {
      const owner = setup();
      const { _id: id } = await add(owner, "Gym");
      await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status: outcome });
      expect(await read(owner, id)).toMatchObject({ outcome, status, done: false });
    },
  );

  test("any other status clears it", async () => {
    const owner = setup();
    const { _id: id } = await add(owner, "Gym");
    for (const status of ["todo", "in_progress", "done"] as const) {
      await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status: "skipped" });
      await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status });
      const event = await read(owner, id);
      expect(event.outcome).toBeUndefined();
      expect(eventStatus(event)).toBe(status);
    }
    await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status: "cancelled" });
    await owner.mutation(internal.dashboard.setCalendarEventDone, { id, done: true });
    expect(eventStatus(await read(owner, id))).toBe("done");
  });

  test("the briefing leaves settled items out", async () => {
    const owner = setup();
    await add(owner, "Dentist");
    const { _id: id } = await add(owner, "Concert");
    await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status: "cancelled" });
    expect((await owner.query(api.memberData.getBriefing, { today: "2026-12-20" })).events).toBe(1);
  });
});

describe("hours written in words", () => {
  test.each([
    ["Shift, 5:00–9:30 PM ET", 4.5],
    ["Shift, 5:00–11:00 PM ET", 6],
    ["Shift, 12:00–6:00 PM ET", 6],
    ["Shift, 7:00 AM–3:00 PM ET", 8],
    ["Shift (11:30am-4pm)", 4.5],
    ["Shift 5-9:30pm", 4.5],
    ["Shift 2-7pm", 5],
    ["Shift 11-5pm", 6],
    ["Shift 9:30–12:30 PM", 3],
    ["12:00 PM-6:00 PM", 6],
    ["4:00 PM–10:00 PM (6 hours)", 6],
    ["Shift 10 PM to 2 AM", 4],
    ["Shift 10–2 AM", 4],
    ["17:00–21:30", 4.5],
    ["22:00–02:00", 4],
    // The first range is the shift; a break written after it is not another one.
    ["Shift, 5:00–9:30 PM ET (break 6:45–7:00 PM)", 4.5],
  ])("%s", (text, hours) => expect(hoursIn(text)).toBe(hours));

  test.each(["Shift", "Shift at 5pm", "Read pages 5-9", "2026-12-20 to 2026-12-24", "Aug 3-5", ""])("%s has none", (text) => {
    expect(hoursIn(text)).toBeNull();
  });
});

const cafe: MoneyRule = { kind: "income", name: "Cafe", match: "cafe shift", per: "hour", amount: 10 };
const phone: MoneyRule = { kind: "charge", name: "Phone", match: "phone bill", per: "item", amount: 30 };
const music: MoneyRule = { kind: "charge", name: "Music", match: "music plan", per: "item" };
const rules = [cafe, phone, music];
const on = (title: string, more = {}) => ({ date: "2026-12-10", title, ...more });

describe("when a calendar item is, read from its title", () => {
  test.each([
    ["Coach meeting, 11:00 AM ET", 660, undefined],
    ["Call Sam at 1pm", 780, undefined],
    ["Mentor meeting (9:30am)", 570, undefined],
    ["Lunch 12:00 PM", 720, undefined],
    ["Flight 12:15 a.m.", 15, undefined],
    ["Shift, 5:00–9:30 PM ET (break 6:45–7:00 PM)", 1020, 1290],
    ["Open 7:00 AM–3:00 PM", 420, 900],
    // One "pm" for both, unless that runs backwards.
    ["Shift 5-9:30pm", 1020, 1290],
    ["Shift 11-5pm", 660, 1020],
    ["Shift 10pm-2", 1320, 1560],
    ["Show 11 PM–1 AM", 1380, 1500],
  ])("%s", (title, start, end) => {
    expect(timeOf({ title })).toEqual({ start, end });
  });

  test.each(["Read pages 5-9", "Trip Aug 3-5", "Rent $20", "Meet at 11", "Version 2.0", "Ratio 5:00-9:30", "Task"])("no time in %s", (title) => {
    expect(timeOf({ title })).toBeNull();
  });

  test("set times win, and a note counts only when it opens with the hours", () => {
    expect(timeOf({ title: "Call 1pm", startTime: "09:00", endTime: "10:30" })).toEqual({ start: 540, end: 630 });
    expect(timeOf({ title: "Shift", note: "5:00 PM-9:30 PM" })).toEqual({ start: 1020, end: 1290 });
    expect(timeOf({ title: "Pick up keys", note: "They are open 9am-5pm" })).toBeNull();
  });

  test.each([
    ["Coach meeting, 11:00 AM ET", "Coach meeting"],
    ["Shift (5:00pm-9:30pm)", "Shift"],
    ["Study: 1 hr (minimum), 3:00–4:00 PM ET", "Study: 1 hr (minimum)"],
    ["Call Sam at 1pm", "Call Sam"],
    ["Check out by 12:00 PM ET", "Check out"],
    ["Shift, 5:00–9:30 PM ET (break 6:45–7:00 PM)", "Shift, 5:00–9:30 PM ET (break 6:45–7:00 PM)"],
    ["Read chapter 12", "Read chapter 12"],
    ["9:30am", "9:30am"],
  ])("the time beside it isn't said twice: %s", (title, bare) => {
    expect(bareTitle(title)).toBe(bare);
  });
});

describe("what a calendar item is worth", () => {
  test("a shift is its hours times the hourly pay", () => {
    expect(moneyOf(on("Cafe shift, 5:00–9:30 PM"), rules)).toEqual({ kind: "income", name: "Cafe", amount: 45, hours: 4.5, rate: 10, counts: true });
    expect(moneyOf(on("Cafe Shift", { note: "4:00 PM–10:00 PM (6 hours)" }), rules)?.amount).toBe(60);
    expect(moneyOf(on("Cafe shift, 5–9 PM", { startTime: "09:00", endTime: "11:00" }), rules)?.amount).toBe(20);
  });

  test("a shift with no hours is income of an unknown amount", () => {
    expect(moneyOf(on("Cafe shift"), rules)).toMatchObject({ kind: "income", amount: null });
  });

  test("only the title says what an item is", () => {
    expect(moneyOf(on("Study", { note: "Before the cafe shift, 5–9 PM" }), rules)).toBeNull();
    expect(moneyOf(on("Dinner"), rules)).toBeNull();
  });

  test("a bill uses its amount, or the price in its title, or has none yet", () => {
    expect(moneyOf(on("Phone bill due"), rules)).toEqual({ kind: "charge", name: "Phone", amount: 30, counts: true });
    expect(moneyOf(on("Phone bill $1,045.50"), rules)?.amount).toBe(1045.5);
    expect(moneyOf(on("Music plan $12"), rules)?.amount).toBe(12);
    expect(moneyOf(on("Music plan"), rules)?.amount).toBeNull();
  });

  test("what is set on the item itself wins", () => {
    expect(moneyOf(on("Logo job", { money: { kind: "income", amount: 200 } }), rules)).toEqual({ kind: "income", name: "Logo job", amount: 200, counts: true });
    expect(moneyOf(on("Phone bill", { money: { kind: "charge", amount: 0 } }), rules)?.amount).toBe(0);
    expect(moneyOf(on("Cafe shift, 5–9 PM", { money: { kind: "none" } }), rules)).toBeNull();
  });

  test("it stops counting once it was skipped, cancelled or not finished", () => {
    for (const outcome of ["didnt_hit", "skipped", "cancelled"] as const) {
      expect(moneyOf(on("Cafe shift, 5–9 PM", { outcome }), rules)).toMatchObject({ amount: 40, counts: false });
    }
  });

  test("a raise counts from its day on", () => {
    const raise = [...rules, { ...cafe, amount: 12, from: "2026-12-15" }];
    expect(moneyOf({ date: "2026-12-14", title: "Cafe shift, 1–2 PM" }, raise)?.amount).toBe(10);
    expect(moneyOf({ date: "2026-12-15", title: "Cafe shift, 1–2 PM" }, raise)?.amount).toBe(12);
  });

  test("the longer match wins", () => {
    const both = [phone, { ...phone, name: "Work phone", match: "work phone bill", amount: 50 }];
    expect(moneyOf(on("Work phone bill"), both)).toMatchObject({ name: "Work phone", amount: 50 });
  });
});

describe("money by month", () => {
  const events = [
    { date: "2026-11-30", title: "Cafe shift, 1–3 PM" },
    { date: "2026-12-01", title: "Phone bill" },
    { date: "2026-12-10", title: "Cafe shift, 1–5 PM" },
    { date: "2026-12-12", title: "Cafe shift, 1–5 PM", outcome: "skipped" as const },
    { date: "2026-12-20", title: "Cafe shift, 1–2 PM" },
    { date: "2026-12-26", title: "Cafe shift, 1–6 PM" },
    { date: "2026-12-28", title: "Music plan" },
  ];
  const [nov, dec] = moneyByMonth(events, rules, "2026-12-20");

  test("splits what is in from what is still to come", () => {
    expect(nov).toMatchObject({ month: "2026-11", income: { soFar: 20, ahead: 0 }, charge: { soFar: 0, ahead: 0 } });
    // Today's shift has not been worked yet.
    expect(dec).toMatchObject({ month: "2026-12", income: { soFar: 40, ahead: 60 }, charge: { soFar: 30, ahead: 0 } });
  });

  test("a shift finished today is in", () => {
    const done = moneyByMonth([{ date: "2026-12-20", title: "Cafe shift, 1–2 PM", status: "done" as const }], rules, "2026-12-20");
    expect(done[0].income).toMatchObject({ soFar: 10, ahead: 0 });
  });

  test("lists each job and bill, and says which amounts are missing", () => {
    expect(dec.lines).toEqual([
      { kind: "income", name: "Cafe", total: 100, count: 3, missing: 0, hours: 10 },
      { kind: "charge", name: "Phone", total: 30, count: 1, missing: 0 },
      { kind: "charge", name: "Music", total: 0, count: 1, missing: 1 },
    ]);
  });
});

describe("saving money", () => {
  test("an item can be given an amount, and have it taken off", async () => {
    const owner = setup();
    const { _id: id } = await add(owner, "Logo job");
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, money: { kind: "income", amount: 200 } });
    expect((await read(owner, id)).money).toEqual({ kind: "income", amount: 200 });
    // Changing something else keeps it.
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, title: "Logo" });
    expect((await read(owner, id)).money).toEqual({ kind: "income", amount: 200 });
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, money: null });
    expect((await read(owner, id)).money).toBeUndefined();
  });

  test("an item can be added as income or a charge", async () => {
    const owner = setup();
    await owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-20", title: "Logo job", money: { kind: "income", amount: 200 } });
    await owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-21", title: "Parking", money: { kind: "charge" } });
    await owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-22", title: "Dinner" });
    expect((await owner.query(api.dashboard.getCalendarEvents, {})).map((e) => e.money)).toEqual([{ kind: "income", amount: 200 }, { kind: "charge" }, undefined]);
  });

  test("amounts that break the totals are refused", async () => {
    const owner = setup();
    const { _id: id } = await add(owner, "Logo job");
    for (const amount of [NaN, Infinity, -5]) {
      await expect(owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-20", title: "Job", money: { kind: "income", amount } })).rejects.toThrow();
      await expect(owner.mutation(api.dashboard.updateCalendarEvent, { id, money: { kind: "income", amount } })).rejects.toThrow();
      await expect(owner.mutation(api.money.saveRule, { ...cafe, amount })).rejects.toThrow();
    }
    await expect(owner.mutation(api.money.saveRule, { ...cafe, match: "  " })).rejects.toThrow();
    await expect(owner.mutation(api.money.saveRule, { ...cafe, from: "2026-02-30" })).rejects.toThrow();
  });

  test("a job or bill can be added, given its amount later, and removed", async () => {
    const owner = setup();
    const id = await owner.mutation(api.money.saveRule, music);
    expect(await owner.query(api.money.getRules, {})).toMatchObject([{ name: "Music", match: "music plan" }]);
    await owner.mutation(api.money.saveRule, { id, ...music, amount: 11 });
    expect(await owner.query(api.money.getRules, {})).toMatchObject([{ name: "Music", amount: 11 }]);
    await owner.mutation(api.money.deleteRule, { id });
    expect(await owner.query(api.money.getRules, {})).toEqual([]);
  });
});

describe("a weekly series that stops", () => {
  const shown = async (owner: ReturnType<typeof setup>) => (await owner.query(api.dashboard.getCalendarEvents, {})).map((e) => e.date);
  const range = { from: "2026-12-06", to: "2027-01-10" };
  async function weekly() {
    const owner = setup();
    const id = await owner.mutation(internal.memberData.addRecurringEvent, { title: "Show", recurDays: [0], startDate: "2026-12-01" });
    await owner.mutation(api.memberData.materializeRecurring, range);
    return { owner, id };
  }

  test("a break takes it off the calendar from that day on and deletes nothing", async () => {
    const { owner, id } = await weekly();
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2026-12-20" });
    expect(await shown(owner)).toEqual(["2026-12-06", "2026-12-13"]);
    expect(await owner.run((ctx) => ctx.db.query("calendarEvents").collect())).toHaveLength(6);
    expect(await owner.query(api.memberData.getRecurringEvents, {})).toEqual([]);
    expect(await owner.query(api.memberData.getPausedSeries, {})).toMatchObject([{ title: "Show" }]);
    // The six-month top-up leaves it alone.
    expect(await owner.mutation(api.memberData.materializeRecurring, { from: "2027-01-11", to: "2027-02-01" })).toMatchObject({ created: 0 });
  });

  test("one that is back gets new days after the ones it has, and what was taken off stays off, there and in the others", async () => {
    const { owner, id } = await weekly();
    await owner.mutation(internal.memberData.addRecurringEvent, { title: "Other show", recurDays: [0], startDate: "2026-12-01" });
    await owner.mutation(api.memberData.materializeRecurring, range);
    const gone = (await owner.query(api.dashboard.getCalendarEvents, {})).filter((e) => e.date === "2026-12-27");
    for (const e of gone) await owner.mutation(api.dashboard.deleteCalendarEvent, { id: e._id });
    expect(await owner.mutation(api.memberData.materializeRecurring, { from: "2026-12-12", to: "2027-01-24", id })).toEqual({ rules: 1, created: 2, skipped: 0 });
    const days = async (title: string) => (await owner.query(api.dashboard.getCalendarEvents, {})).filter((e) => e.title === title).map((e) => e.date);
    expect(await days("Show")).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24"]);
    expect(await days("Other show")).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2027-01-03", "2027-01-10"]);
  });

  test("back on, it returns from that day, and the weeks it was off stay clear", async () => {
    const { owner, id } = await weekly();
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2026-12-12" });
    await owner.mutation(api.memberData.setRecurringActive, { id, active: true, today: "2026-12-28" });
    expect(await shown(owner)).toEqual(["2026-12-06", "2027-01-03", "2027-01-10"]);
    expect(await owner.query(api.memberData.getPausedSeries, {})).toEqual([]);
    // A second break doesn't bring the first one's weeks back.
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2027-01-05" });
    expect(await shown(owner)).toEqual(["2026-12-06", "2027-01-03"]);
  });

  test("pressing it twice is one break, and other events are never hidden", async () => {
    const { owner, id } = await weekly();
    await owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-27", title: "Show and tell" });
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2026-12-20" });
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2026-12-25" });
    expect(await shown(owner)).toEqual(["2026-12-06", "2026-12-13", "2026-12-27"]);
    await owner.mutation(api.memberData.setRecurringActive, { id, active: true, today: "2026-12-20" });
    expect(await shown(owner)).toHaveLength(7);
  });

  test("the briefing leaves it out too", async () => {
    const { owner, id } = await weekly();
    await owner.mutation(api.memberData.setRecurringActive, { id, active: false, today: "2026-12-20" });
    const briefing = await owner.query(api.memberData.getBriefing, { today: "2026-12-20" });
    expect(JSON.stringify(briefing)).not.toContain("Show");
  });
});

describe("body and food from FuelLog", () => {
  const answers: Record<string, unknown> = {
    "/agent/weight/summary": { latest: { weight: 150, unit: "lb", date: "2026-12-01" }, changeFromPrevious: -2 },
    "/agent/goals": { calories: 2500, protein: 120 },
    // FuelLog keeps the numbers for one serving.
    "/agent/meals": [{ calories: 700, protein: 40 }, { calories: 250.2, protein: 10.5, quantity: 2 }, { name: "Water" }],
  };
  const fuel = (reply: (path: string) => Response) => {
    vi.stubEnv("FUEL_API_KEY", "key");
    vi.stubEnv("FUEL_BASE_URL", "https://fuel.example");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => reply(new URL(url).pathname)));
  };

  test("adds up the day and keeps the last weigh-in", async () => {
    fuel((path) => Response.json({ data: answers[path] }));
    expect(await setup().action(api.fuel.getBody, { date: "2026-12-20" })).toEqual({
      weight: { value: 150, unit: "lb", date: "2026-12-01", change: -2 },
      goal: { calories: 2500, protein: 120 },
      eaten: { meals: 3, calories: 1200, protein: 61 },
    });
  });

  test("an evening workout counts for that evening's day, where he is", async () => {
    const startedAt = Date.parse("2030-05-21T00:30:00Z"); // half past eight on the 20th in New York
    fuel(() => Response.json({ data: [{ name: "Upper body", startedAt, completedAt: startedAt + 45 * 60_000 }] }));
    expect((await setup().action(api.fuel.getWorkoutDays, {})).days).toEqual(["2030-05-20"]);
    expect((await setup().action(api.fuel.getWorkoutDays, { zone: "America/New_York" })).sessions).toMatchObject([{ day: "2030-05-20" }]);
    expect((await setup().action(api.fuel.getWorkoutDays, { zone: "Europe/London" })).days).toEqual(["2030-05-21"]);
  });

  test("lists each finished workout once, newest first", async () => {
    const at = (iso: string) => new Date(iso).getTime();
    fuel(() => Response.json({ data: [
      { name: "✅ Upper body", startedAt: at("2026-12-01T18:00:00"), completedAt: at("2026-12-01T18:45:00"), exerciseIds: ["a", "b"] },
      { name: "Legs", startedAt: at("2026-12-03T09:00:00"), completedAt: at("2026-12-03T09:00:00"), exerciseIds: ["a"] },
      { name: "Left open", startedAt: at("2026-12-04T09:00:00") },
    ] }));
    expect(await setup().action(api.fuel.getWorkoutDays, {})).toEqual({
      days: ["2026-12-01", "2026-12-03"],
      // No time is given when FuelLog holds the same start and end.
      sessions: [
        { day: "2026-12-03", name: "Legs", exercises: 1, minutes: null },
        { day: "2026-12-01", name: "Upper body", exercises: 2, minutes: 45 },
      ],
    });
  });

  test("one part failing leaves only that part empty", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fuel((path) => (path === "/agent/goals" ? new Response("no", { status: 500 }) : Response.json({ data: answers[path] })));
    expect(await setup().action(api.fuel.getBody, { date: "2026-12-20" })).toMatchObject({ goal: null, eaten: { meals: 3 } });
  });
});
