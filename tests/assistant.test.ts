/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { eventStatus } from "../convex/calendarLogic";
import { KINDS } from "../convex/lib/agent/things";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
/** 11 AM on Monday, May 20, 2030, where he is. */
const NOW = Date.parse("2030-05-20T15:00:00Z");
const today = "2030-05-20";

const setup = () => {
  const t = convexTest(schema, modules);
  return { t, owner: t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER }) };
};
type Owner = ReturnType<typeof setup>["owner"];

type Call = [tool: string, input: unknown];
type Step = string | Call[] | ((shown: string) => Call[] | Promise<Call[]>);
interface Sent { model: string; messages: { role: string; content: unknown; tool_calls?: unknown; tool_call_id?: string; reasoning_details?: unknown }[]; [key: string]: unknown }

/** Everything in a request the model reads, as one text. */
const shownIn = (sent: Sent) => sent.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)?.replaceAll("\\n", "\n"))).join("\n");

/** Stands in for the model: each step is the tools it uses, or what it answers. Gives back what it was sent. */
function model(...steps: Step[]): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    const request = JSON.parse(init.body) as Sent;
    sent.push(request);
    const step = steps.shift() ?? "Done.";
    if (typeof step === "string") return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: step } }] });
    const calls = typeof step === "function" ? await step(shownIn(request)) : step;
    return Response.json({ choices: [{ finish_reason: "tool_calls", message: {
      role: "assistant", content: null, reasoning_details: [{ type: "reasoning.encrypted", data: `kept-${sent.length}` }],
      tool_calls: calls.map(([name, input], i) => ({ id: `call_${sent.length}_${i}`, type: "function", function: { name, arguments: typeof input === "string" ? input : JSON.stringify(input) } })),
    } }] });
  }));
  return sent;
}

/** The short name the model was given for the line with these words in it. */
function nameOf(shown: string, words: string): string {
  const line = shown.split("\n").reverse().find((l) => /^\s*-?\s*[a-z]\d+ \|/.test(l) && l.includes(words));
  if (!line) throw new Error(`Nothing with "${words}" was shown`);
  return /([a-z]\d+) \|/.exec(line)![1];
}

/** The number of the change with these words in it, from what was saved earlier in the chat. */
function changeOf(shown: string, words: string): number {
  const line = shown.split("\n").reverse().find((l) => / \| change \d+$/.test(l) && l.includes(words));
  if (!line) throw new Error(`No change with "${words}" was shown`);
  return Number(/(\d+)$/.exec(line)![1]);
}

const say = (owner: Owner, message = "x", more: { zone?: string; photos?: string[] } = {}) => owner.action(api.aiAssistant.chat, { message, ...more });
const calendar = async (owner: Owner) => (await owner.query(api.dashboard.getCalendarEvents, {})).map(({ _id, _creationTime, source, ...e }) => e);
const add = (owner: Owner, date: string, title: string, more: { note?: string; endDate?: string; link?: string; money?: { kind: "income" | "charge" | "none"; amount?: number } } = {}) => owner.mutation(api.dashboard.addCalendarEvent, { date, title, ...more });
/** What the tools answered in the last request. */
const answers = (sent: Sent[]) => sent.at(-1)!.messages.filter((m) => m.role === "tool").map((m) => m.content as string);
const lines = async (owner: Owner) => (await owner.query(api.assistant.thread, {})).at(-1)!.did.map((d) => `${d.app}: ${d.text}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("adding to the calendar", () => {
  test("something he did today is on today, and done", async () => {
    const { owner } = setup();
    model([["add_to_calendar", { items: [{ title: "🎳 Bowling with Sam", day: today, status: "done" }] }]], "It's on today, marked done.");
    expect(await say(owner, "Add today i went bowling with sam on my calendar")).toEqual({ success: true, text: "It's on today, marked done." });
    expect(await calendar(owner)).toEqual([{ date: today, title: "🎳 Bowling with Sam", status: "done", done: true }]);
    expect(await lines(owner)).toEqual(["calendar: Added 🎳 Bowling with Sam, Mon May 20, done"]);
  });

  test("a time is written the way the rest of the calendar is, with the details beside it", async () => {
    const { owner } = setup();
    model([["add_to_calendar", { items: [
      { title: "🤝 Meeting with Sam", day: "2030-05-22", start: "13:00", end: "14:30", note: "Room 4", link: "https://example.com/room", money: { kind: "income", amount: 200 } },
      { title: "👟 Pottery shift, 5 PM", day: "2030-05-23", start: "17:00", end: "23:00" },
      { title: "🏖️ Beach trip", day: "2030-06-01", last_day: "2030-06-04" },
      { title: "🌙 Night market", day: "2030-06-07", start: "22:00", end: "01:00", status: "in_progress" },
    ] }]]);
    await say(owner);
    expect(await calendar(owner)).toEqual([
      { date: "2030-05-22", title: "🤝 Meeting with Sam, 1:00–2:30 PM ET", note: "Room 4", link: "https://example.com/room", money: { kind: "income", amount: 200 } },
      { date: "2030-05-23", title: "👟 Pottery shift, 5:00–11:00 PM ET" },
      { date: "2030-06-01", endDate: "2030-06-04", title: "🏖️ Beach trip" },
      { date: "2030-06-07", title: "🌙 Night market, 10:00 PM–1:00 AM ET", status: "in_progress", done: false },
    ]);
  });

  test("something that repeats is there every time, and said once", async () => {
    const { owner } = setup();
    model([["add_to_calendar", { items: [{ title: "🎹 Piano", day: "2030-05-21", start: "17:00", repeat: { every: "week", until: "2030-06-11" } }] }]]);
    await say(owner);
    expect((await calendar(owner)).map((e) => e.date)).toEqual(["2030-05-21", "2030-05-28", "2030-06-04", "2030-06-11"]);
    expect(await lines(owner)).toEqual(["calendar: Added 🎹 Piano, 5:00 PM ET, 4 times, Tue May 21 to Tue Jun 11"]);
  });

  test("the same thing on the same day isn't added twice, unless he means it", async () => {
    const { owner } = setup();
    await add(owner, today, "🎳 Bowling with Sam, 2:00 PM ET");
    const twice = { title: "🎯 Bowling with sam", day: today };
    const sent = model([["add_to_calendar", { items: [twice, { title: "🏺 Pottery", day: today }] }]], "Done.", [["add_to_calendar", { items: [{ ...twice, again: true }] }]]);
    await say(owner);
    expect(answers(sent)[0]).toMatch(/already there[^]*c1/);
    expect((await calendar(owner)).map((e) => e.title)).toEqual(["🎳 Bowling with Sam, 2:00 PM ET", "🏺 Pottery"]);
    await say(owner, "no there were two");
    expect(await calendar(owner)).toHaveLength(3);
  });

  test("a mistake goes back to the model, which can put it right", async () => {
    const { owner } = setup();
    const sent = model(
      [["add_to_calendar", { items: [{ title: "🏺 Pottery", day: "2030-02-31" }] }]],
      [["add_to_calendar", { items: [{ title: "🏺 Pottery", day: "2030-05-31", end: "14:00" }] }], ["add_to_calendar", "{nonsense"], ["make_coffee", {}]],
      [["add_to_calendar", { items: [{ title: "🏺 Pottery", day: "2030-05-31", link: "javascript:alert(1)" }] }], ["add_to_calendar", { items: [{ title: "🏃 Run", day: today, repeat: { every: "day", until: "2031-05-20" } }] }]],
      [["add_to_calendar", { items: [{ title: "🏺 Pottery", day: "2030-05-31" }] }]],
      "Pottery is on May 31.",
    );
    expect((await say(owner)).text).toBe("Pottery is on May 31.");
    expect(sent).toHaveLength(5);
    const said = answers(sent);
    expect(said).toHaveLength(7);
    for (const [i, why] of [/day must be a real day/, /start/, /couldn't be read/, /no tool called make_coffee/, /https/, /at most/].entries()) expect(said[i]).toMatch(why);
    expect((await calendar(owner)).map((e) => [e.date, e.title])).toEqual([["2030-05-31", "🏺 Pottery"]]);
  });
});

describe("changing the calendar", () => {
  test("only what he mentions changes", async () => {
    const { owner } = setup();
    await add(owner, today, "🤝 Meeting with Sam, 1:00–2:00 PM ET", { note: "Room 4", link: "https://example.com/a" });
    await add(owner, "2030-05-24", "🏖️ Beach trip", { endDate: "2030-05-26" });
    const change = (words: string, what: object): Step => (shown) => [["change_calendar", { ids: [nameOf(shown, words)], ...what }]];
    const steps: [Step, object][] = [
      [change("Meeting", { start: "15:00" }), { title: "🤝 Meeting with Sam, 3:00–4:00 PM ET" }],
      [change("Meeting", { start: "15:00", end: "15:30" }), { title: "🤝 Meeting with Sam, 3:00–3:30 PM ET" }],
      [change("Meeting", { title: "🤝 Call with Sam" }), { title: "🤝 Call with Sam, 3:00–3:30 PM ET" }],
      [change("Call", { note: "Bring the bowl" }), { note: "Room 4\nBring the bowl" }],
      [change("Call", { status: "cancelled" }), { outcome: "cancelled", status: "todo", done: false }],
      [change("Call", { status: "done", all_day: true }), { title: "🤝 Call with Sam", outcome: undefined, status: "done", done: true }],
      [change("Call", { day: "2030-05-21", replace_note: null, link: null }), { date: "2030-05-21", note: "", link: "" }],
      [change("Call", { money: { kind: "charge", amount: 12 } }), { money: { kind: "charge", amount: 12 } }],
      [change("Call", { money: null }), { money: undefined }],
      [change("Beach", { day: "2030-05-31" }), { date: "2030-05-31", endDate: "2030-06-02" }],
      [change("Beach", { move_days: -7 }), { date: "2030-05-24", endDate: "2030-05-26" }],
      [change("Beach", { last_day: null }), { endDate: undefined }],
    ];
    for (const [step, now] of steps) {
      model(step);
      const before = await calendar(owner);
      await say(owner);
      const after = await calendar(owner);
      const i = after.findIndex((e, j) => JSON.stringify(e) !== JSON.stringify(before[j]));
      expect(after[i]).toEqual({ ...before[i], ...now });
      expect(after.filter((e, j) => JSON.stringify(e) !== JSON.stringify(before[j]))).toHaveLength(1);
    }
  });

  test("many at once, by their names or as c1-c3", async () => {
    const { owner } = setup();
    for (const day of ["2030-05-21", "2030-05-22", "2030-05-23", "2030-05-24"]) await add(owner, day, "👟 Pottery shift, 5:00–9:00 PM ET");
    model([["change_calendar", { ids: ["c1-c3"], status: "skipped" }]]);
    await say(owner);
    expect((await calendar(owner)).map((e) => e.outcome)).toEqual(["skipped", "skipped", "skipped", undefined]);
    expect(await lines(owner)).toEqual(["calendar: Changed 3 calendar items: marked skipped"]);
  });
});

describe("away from home", () => {
  const zone = "Asia/Tokyo";
  const lunch: Step = [["add_to_calendar", { items: [{ title: "🍜 Lunch", day: "2030-05-22", start: "14:00" }] }]];

  test("a new time takes the place of the old one, and the same thing isn't added twice", async () => {
    const { owner } = setup();
    model(lunch, "Added.", lunch, "It's there.", (shown) => [["change_calendar", { ids: [nameOf(shown, "Lunch")], start: "15:00" }]], "Moved.");
    for (const m of ["lunch wed at 2", "did you put lunch on?", "make it 3"]) await say(owner, m, { zone });
    expect((await calendar(owner)).map((e) => e.title)).toEqual(["🍜 Lunch, 3:00 PM GMT+9"]);
  });

  test("a new name leaves the time as it was written", async () => {
    const { owner } = setup();
    for (const title of ["🤝 Call, 1:00–2:00 PM ET", "📚 Study, 10:00–11:00 AM ET (paper due Oct 12)", "🎂 Party", "🩰 Ballet, 6:00 PM ET", "👟 Shift 5-9pm"]) await add(owner, "2030-05-22", title);
    model((shown) => [["change_calendar", { ids: [nameOf(shown, "Call")], title: "🤝 Call with Dana" }], ["change_calendar", { ids: [nameOf(shown, "Study")], title: "📚 Botany" }], ["change_calendar", { ids: [nameOf(shown, "Party")], title: "🎂 Jo's party" }], ["change_calendar", { ids: [nameOf(shown, "Ballet")], title: "🩰 Recital, 7:00 PM" }], ["change_calendar", { ids: [nameOf(shown, "Shift")], end: "22:00" }]]);
    await say(owner, "that call is with dana", { zone: "America/Los_Angeles" });
    expect((await calendar(owner)).map((e) => e.title)).toEqual(["🤝 Call with Dana, 1:00–2:00 PM ET", "📚 Botany, 10:00–11:00 AM ET", "🎂 Jo's party", "🩰 Recital, 7:00 PM", "👟 Shift, 5:00–10:00 PM"]);
  });
});

describe("something with another time in its name", () => {
  const titles = async (owner: Owner) => (await calendar(owner)).map((e) => e.title);

  test("a new name keeps when it is, and the time in the name stays too", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)");
    await add(owner, "2030-05-23", "🎭 Rehearsal, 3:00 PM ET");
    await add(owner, "2030-05-24", "🤝 Meeting with Sam, 1:00–2:00 PM ET");
    model((shown) => [
      ["change_calendar", { ids: [nameOf(shown, "Cafe shift")], title: "☕ Cafe shift with Jo (break 6:45–7:00 PM)" }],
      ["change_calendar", { ids: [nameOf(shown, "Rehearsal")], title: "🎭 Rehearsal for the 7 PM show" }],
      // The same start again isn't a new time. It still ends when it did.
      ["change_calendar", { ids: [nameOf(shown, "Sam")], title: "🤝 Meeting with Dana, 1:00 PM" }],
    ]);
    await say(owner);
    expect(await titles(owner)).toEqual(["☕ Cafe shift with Jo, 5:00–11:00 PM ET (break 6:45–7:00 PM)", "🎭 Rehearsal for the 7 PM show, 3:00 PM ET", "🤝 Meeting with Dana, 1:00–2:00 PM ET"]);
    expect(await lines(owner)).toEqual([
      "calendar: Changed ☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM): now called ☕ Cafe shift with Jo, 5:00–11:00 PM ET (break 6:45–7:00 PM)",
      "calendar: Changed 🎭 Rehearsal: now called 🎭 Rehearsal for the 7 PM show, 3:00 PM ET",
      "calendar: Changed 🤝 Meeting with Sam: now called 🤝 Meeting with Dana, 1:00–2:00 PM ET",
    ]);
  });

  test("a new one gets its hours beside the break, and isn't added again", async () => {
    const { owner } = setup();
    const shift = [["add_to_calendar", { items: [{ title: "☕ Cafe shift (break 6:45–7:00 PM)", day: "2030-05-22", start: "17:00", end: "23:00" }] }]] as Call[];
    const sent = model(shift, "Added.", shift);
    await say(owner);
    await say(owner);
    expect(await titles(owner)).toEqual(["☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)"]);
    expect(answers(sent)[0]).toMatch(/already there/);
  });

  test("one that starts later still ends its break, or lands, when it did", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "✈️ Flight to Lisbon, 7:45 AM ET, lands 8:20 PM");
    await add(owner, "2030-05-23", "☕ Cafe shift (break 6:45–7:00 PM)");
    model((shown) => [["change_calendar", { ids: [nameOf(shown, "Lisbon")], start: "09:00" }], ["change_calendar", { ids: [nameOf(shown, "Cafe")], start: "16:00" }]]);
    await say(owner);
    // How long the break is says nothing about how long the shift is.
    expect(await titles(owner)).toEqual(["✈️ Flight to Lisbon, 9:00 AM ET, lands 8:20 PM", "☕ Cafe shift, 4:00 PM ET (break 6:45–7:00 PM)"]);
  });
});

describe("putting things back", () => {
  /** Everything he would see, whichever way an empty note or a plain status is stored. */
  const seen = async (owner: Owner) => (await calendar(owner)).map((e) => [e.date, e.endDate, e.title, e.note || "", e.link || "", eventStatus(e), e.money]);
  const undo = (words: string): Step => (shown) => [["undo", { changes: [changeOf(shown, words)] }]];

  test("what was changed goes back exactly, and only that", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🤝 Meeting with Sam, 1:00–2:00 PM ET", { note: "Room 4", link: "https://example.com/a" });
    await add(owner, "2030-05-23", "👟 Pottery shift, 5:00–9:00 PM ET");
    const before = await seen(owner);
    model([["change_calendar", { ids: ["c1", "c2"], status: "skipped", move_days: 2, start: "18:00", note: "Sick" }]], "Done.", undo("Changed 2"), "Back.");
    await say(owner);
    expect(await seen(owner)).toEqual([["2030-05-24", undefined, "🤝 Meeting with Sam, 6:00–7:00 PM ET", "Room 4\nSick", "https://example.com/a", "skipped", undefined], ["2030-05-25", undefined, "👟 Pottery shift, 6:00–10:00 PM ET", "Sick", "", "skipped", undefined]]);
    // He gives one of them a link himself in between, which stays.
    const [, shift] = await owner.query(api.dashboard.getCalendarEvents, {});
    await owner.mutation(api.dashboard.updateCalendarEvent, { id: shift._id, link: "https://example.com/b" });
    await say(owner, "undo that");
    expect(await seen(owner)).toEqual([before[0], before[1].with(4, "https://example.com/b")]);
    expect(await lines(owner)).toEqual(["calendar: Put 2 calendar items back the way they were"]);
  });

  test("what was taken off comes back whole", async () => {
    const { t, owner } = setup();
    await t.run((ctx) => ctx.db.insert("calendarEvents", { date: "2030-05-22", title: "🤝 Meeting with Sam, 1:00 PM ET", note: "Room 4", link: "https://example.com/a", source: "manual", status: "in_progress", done: false, category: "Work", money: { kind: "income", amount: 50 } }));
    const before = await calendar(owner);
    const sent = model((shown) => [["remove", { ids: [nameOf(shown, "Meeting")] }]], "It's off.", undo("Took off"), "It's back.", undo("Took off"), "Already back.");
    await say(owner, "take the sam meeting off");
    expect(await calendar(owner)).toEqual([]);
    expect(await lines(owner)).toEqual(["calendar: Took off 🤝 Meeting with Sam, 1:00 PM ET, Wed May 22"]);
    await say(owner, "wait put it back");
    expect(await calendar(owner)).toEqual(before);
    expect(await lines(owner)).toEqual(["calendar: Put back 🤝 Meeting with Sam, 1:00 PM ET, Wed May 22"]);
    await say(owner, "put it back");
    expect(answers(sent).at(-1)).toMatch(/already/);
    expect(await calendar(owner)).toHaveLength(1);
    expect((await owner.query(api.assistant.thread, {}))[0].did[0].undone).toBe(true);
  });

  test("something changed and then taken off goes all the way back", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🤝 Meeting with Sam, 1:00 PM ET");
    const before = await seen(owner);
    const all: Step = (shown) => [["undo", { changes: [changeOf(shown, "Changed"), changeOf(shown, "Took off")] }]];
    model([["change_calendar", { ids: ["c1"], day: "2030-05-24" }]], "Moved.", [["remove", { ids: ["c1"] }]], "Off.", all, "Back.");
    await say(owner, "move sam to friday");
    await say(owner, "actually take it off");
    await say(owner, "undo all of that");
    expect(await seen(owner)).toEqual(before);
  });

  test("a change can still be undone after the thing went off and came back in other messages", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🤝 Meeting with Sam");
    const off: Step = (shown) => [["remove", { ids: [nameOf(shown, "Sam")] }]];
    model((shown) => [["change_calendar", { ids: [nameOf(shown, "Sam")], day: "2030-05-23" }]], "Moved.", off, "Off.", undo("Took off"), "Back.", off, "Off.", undo("Took off"), "Back.", undo("moved to"), "Where it was.");
    for (const m of ["push sam to thursday", "take sam off", "put it back", "no, off", "put it back", "and undo the move"]) await say(owner, m);
    expect((await calendar(owner)).map((e) => e.date)).toEqual(["2030-05-22"]);
  });

  test("when putting back stops halfway, the rest can still come back, and nothing comes back twice", async () => {
    const { owner } = setup();
    for (let i = 10; i < 22; i++) await add(owner, `2030-06-${i}`, "👟 Pottery shift");
    const before = await seen(owner);
    const { restore } = KINDS.event;
    let n = 0;
    const stop = vi.spyOn(KINDS.event, "restore").mockImplementation((ctx, e) => { if (++n === 6) throw new Error("The server went away"); return restore!(ctx, e); });
    const off: Step = (shown) => [["remove", { ids: [...new Set([...shown.matchAll(/^(c\d+) \| .*Pottery shift/gm)].map((m) => m[1]))] }]];
    const look: Step = [["look", { at: "calendar", words: "pottery shift" }]];
    const sent = model(look, off, "Take all 12 off?", look, off, "Off.", undo("Took off 12"), undo("Took off 12"), "Back.");
    for (const m of ["take my pottery shifts off", "yes", "undo that"]) await say(owner, m);
    stop.mockRestore();
    expect(answers(sent).slice(-2)).toEqual([expect.stringMatching(/went away[^]*nothing else:\n.*Put back 5 calendar items/), expect.stringMatching(/Put back 7 calendar items/)]);
    expect((await seen(owner)).sort()).toEqual(before.sort());
  });

  test("the day something was finished comes back too", async () => {
    const { t, owner } = setup();
    const [began, march] = [Date.parse("2030-02-01T17:00:00Z"), Date.parse("2030-03-03T17:00:00Z")];
    await owner.mutation(api.memberData.addTodoDetailed, { text: "Buy clay", category: "Today" });
    const rows = () => t.run(async (ctx) => [await ctx.db.query("books").first(), await ctx.db.query("courses").first(), await ctx.db.query("todos").first()]);
    await t.run(async (ctx) => {
      await ctx.db.insert("books", { title: "The Kiln", author: "R. Moss", status: "completed", startDate: began, completedDate: march });
      await ctx.db.insert("courses", { name: "Glazes", creditUnits: 3, status: "completed", completedDate: march });
      await ctx.db.patch((await ctx.db.query("todos").first())!._id, { done: true, completedAt: march });
    });
    const before = await rows();
    model([["look", { at: "todos" }], ["look", { at: "school" }]], (shown) => [
      ["save_books", { items: [{ title: "The Kiln", status: "reading" }] }],
      ["save_class", { id: nameOf(shown, "Glazes"), status: "in_progress" }],
      ["save_todos", { items: [{ id: nameOf(shown, "Buy clay"), done: false }] }],
    ], "Done.", (shown) => [["undo", { changes: [...shown.matchAll(/ \| change (\d+)$/gm)].map((m) => Number(m[1])) }]]);
    await say(owner, "reading the kiln again, retaking glazes, and i still need clay");
    expect((await rows()).map((r) => (r as { status?: string }).status ?? (r as { done?: boolean }).done)).toEqual(["reading", "in_progress", false]);
    await say(owner, "undo all of that");
    expect(await rows()).toEqual(before);
  });

  test("what was added goes, and what can't be taken off says so", async () => {
    const { owner } = setup();
    const sent = model(
      [["add_to_calendar", { items: [{ title: "🎹 Piano", day: "2030-05-21", repeat: { every: "week" } }] }], ["save_workouts", { items: [{ kind: "running" }] }]], "Done.",
      (shown) => [["undo", { changes: [changeOf(shown, "Piano")] }], ["undo", { changes: [changeOf(shown, "Running")] }], ["undo", { changes: [99] }]],
    );
    await say(owner);
    expect(await calendar(owner)).toHaveLength(53);
    await say(owner, "undo all that");
    expect(await calendar(owner)).toEqual([]);
    expect(answers(sent)[1]).toMatch(/can't be taken off/);
    expect(answers(sent)[2]).toMatch(/no change 99/);
  });

  test("the rest of the dashboard too", async () => {
    const { owner } = setup();
    await owner.mutation(api.memberData.addTodoDetailed, { text: "Buy clay", category: "Care", dueDate: "2030-05-25", notes: "Red" });
    await owner.mutation(api.dashboard.upsertBook, { title: "Clay Days", author: "A. Potter", status: "reading", notes: "From Sam" });
    await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", status: "active", revenue: 40, notes: "Bricks" });
    await owner.mutation(api.dashboard.upsertCourse, { name: "Glazes", creditUnits: 3, status: "in_progress" });
    await owner.mutation(api.savingsGoals.addSavingsGoal, { name: "Wheel", target: 900, current: 100 });
    await owner.mutation(api.money.saveRule, { kind: "charge", name: "Studio", match: "studio rent", per: "item", amount: 5 });
    await owner.mutation(api.dashboard.logWorkout, { exerciseType: "running", duration: 30, date: NOW });
    await owner.mutation(api.dashboard.setSchoolProgress, { totalCU: 120, earnedCU: 30, activeCount: 2, termsCompleted: 2, termsTotal: 8 });
    await owner.mutation(api.checkIns.add, { date: today, timeOfDay: "morning", emotions: ["Happy"], journal: "Slept well." });
    const all = async () => {
      const lists = await Promise.all([owner.query(api.dashboard.getTodos, {}), owner.query(api.dashboard.getBooks, {}), owner.query(api.dashboard.getProjects, {}), owner.query(api.dashboard.getCourses, {}), owner.query(api.savingsGoals.getSavingsGoals, {}), owner.query(api.money.getRules, {}), owner.query(api.dashboard.getWorkouts, {}), owner.query(api.checkIns.list, {}), owner.query(api.dashboard.getSchoolProgress, {}).then((p) => [p!])]);
      // When something was last touched may differ. What it says may not.
      return lists.flat().map(({ _id, _creationTime, updatedAt, createdAt, ...rest }: Record<string, unknown>) => rest);
    };
    const before = await all();
    const looks = ["reading", "projects", "school", "goals", "jobs_and_bills", "fitness"].map((at): Call => ["look", { at }]);
    model(looks, (shown) => [
      ["save_todos", { items: [{ id: "t1", text: "Buy glaze", list: "Work", due: null, replace_notes: null, done: true, priority: "high" }] }],
      ["save_books", { items: [{ id: nameOf(shown, "Clay Days"), title: "Bowls", status: "completed", replace_notes: null }] }],
      ["save_project", { id: nameOf(shown, "Kiln"), name: "Oven", status: "paused", revenue: 60, notes: "Sand", description: "Hot" }],
      ["save_class", { id: nameOf(shown, "Glazes"), credits: 4, status: "completed", notes: "Done" }],
      ["save_degree", { total: 122, terms_done: 3 }],
      ["save_goal", { id: nameOf(shown, "Wheel"), target: null, put_in: 50, notes: "Soon" }],
      ["save_job_or_bill", { id: nameOf(shown, "Studio"), amount: 9, words: "studio" }],
      ["save_workouts", { items: [{ id: nameOf(shown, "Running"), minutes: 45, day: "2030-05-19", notes: "Hills" }] }],
      ["check_in", { feelings: ["Sad"], journal: "Long day.", tags: ["Clay"] }],
    ], "Done.", (shown) => [["undo", { changes: [...shown.matchAll(/ \| change (\d+)$/gm)].map((m) => Number(m[1])) }]]);
    await say(owner);
    const after = await all();
    expect(after.every((row, i) => JSON.stringify(row) !== JSON.stringify(before[i]))).toBe(true);
    await say(owner, "undo all of that");
    expect(await all()).toEqual(before);
  });
});

describe("undoing one that something came after", () => {
  const undo = (words: string): Step => (shown) => [["undo", { changes: [changeOf(shown, words)] }]];
  const landlord = (owner: Owner, notes?: string) => owner.mutation(api.memberData.addTodoDetailed, { text: "Call the landlord", category: "Today", notes });
  const notes = async (owner: Owner) => (await owner.query(api.dashboard.getTodos, {}))[0].notes;
  const note = (text: string): Step => (shown) => [["save_todos", { items: [{ id: nameOf(shown, "landlord"), notes: text }] }]];
  const lunch = (what: object): Step => (shown) => [["change_calendar", { ids: [nameOf(shown, "Lunch")], ...what }]];
  const says = async (owner: Owner, ...messages: string[]) => { for (const m of messages) await say(owner, m); };

  test("an older note goes, and the one after it stays", async () => {
    const { owner } = setup();
    await landlord(owner, "Case 8841");
    model(note("He can come Friday"), "Noted.", note("The part is $80, ask Rosa"), "Noted.", (shown) => [["undo", { changes: [1] }]], "Took it off.", (shown) => [["undo", { changes: [2] }]]);
    await says(owner, "landlord can come friday", "the part is 80, ask rosa", "undo the friday one");
    expect(await notes(owner)).toBe("Case 8841\nThe part is $80, ask Rosa");
    expect(await lines(owner)).toEqual([expect.stringMatching(/Call the landlord.*kept/)]);
    await say(owner, "and the other one");
    expect(await notes(owner)).toBe("Case 8841");
  });

  test("so does what he typed on the page himself, and a line he changed there is left alone", async () => {
    const { owner } = setup();
    const id = await landlord(owner);
    const type = (notes: string) => owner.mutation(api.memberData.setTodoMeta, { id, notes });
    const sent = model(note("He can come Friday"), "Noted.", undo("note added"), "Took it off.", note("The part is $80"), "Noted.", undo("note added"), "I left it.");
    await say(owner, "landlord can come friday");
    await type("He can come Friday\nSide door, code 4417");
    await say(owner, "undo that");
    expect(await notes(owner)).toBe("Side door, code 4417");
    await say(owner, "the part is 80");
    await type("Side door, code 4417\nThe part is $80 or so");
    await say(owner, "undo that");
    expect(await notes(owner)).toBe("Side door, code 4417\nThe part is $80 or so");
    expect(answers(sent)).toEqual([expect.stringMatching(/^Error: nothing was put back.*changed again.*note/)]);
    expect((await owner.query(api.assistant.thread, {})).map((r) => r.did.map((d) => !!d.undone))).toEqual([[true], [false], [false], []]);
  });

  test("notes that were rewritten or taken off come back, with what was added since", async () => {
    const { owner } = setup();
    await landlord(owner, "Case 8841");
    const instead = (replace_notes: string | null): Step => (shown) => [["save_todos", { items: [{ id: nameOf(shown, "landlord"), replace_notes }] }]];
    model(instead("Case 9000"), "Changed.", note("Ask Rosa"), "Noted.", undo("note changed"), "Back.", instead(null), "Off.", note("Side door"), "Noted.", undo("note taken off"), "Back.");
    await says(owner, "it's case 9000", "ask rosa", "no, the old case was right");
    expect(await notes(owner)).toBe("Case 8841\nAsk Rosa");
    await says(owner, "take the notes off", "side door", "put the old notes back");
    expect(await notes(owner)).toBe("Case 8841\nAsk Rosa\nSide door");
  });

  test("a journal keeps what he wrote after it, and a check-in its later feelings", async () => {
    const { owner } = setup();
    await owner.mutation(api.checkIns.add, { date: today, timeOfDay: "morning", emotions: ["Happy"], journal: "Slept well." });
    model([["check_in", { journal: "Lunch with Sam was good.", feelings: ["Grateful"], tags: ["Sam"] }]], "Saved.", [["check_in", { journal: "Finished the mural.", feelings: ["Proud"], tags: ["Art"] }]], "Saved.", (shown) => [["undo", { changes: [1] }]], "Took it out.", (shown) => [["undo", { changes: [2] }]]);
    await says(owner, "lunch with sam was good", "finished the mural", "undo the lunch one");
    const checkIn = async () => { const [{ journal, emotions, tags, timeOfDay }] = await owner.query(api.checkIns.list, {}); return { journal, emotions, tags, timeOfDay }; };
    expect(await checkIn()).toEqual({ journal: "Slept well.\n\nFinished the mural.", emotions: ["Proud", "Happy"], tags: ["Art"], timeOfDay: "morning" });
    await say(owner, "and the mural");
    expect(await checkIn()).toMatchObject({ journal: "Slept well.", emotions: ["Happy"] });
  });

  test("undoing a new name keeps the newer time, and undoing a new time the newer name", async () => {
    const { owner } = setup();
    const title = async () => (await calendar(owner))[0].title;
    await add(owner, "2030-05-22", "🍜 Lunch, 1:00 PM ET");
    model(lunch({ title: "🍜 Lunch with Priya" }), "Renamed.", lunch({ start: "14:30" }), "Moved.", undo("now called"), "Back to just Lunch.", undo("now 2:30"), "Back to 1.");
    await says(owner, "lunch is with priya", "it's at 2:30 now", "undo the name");
    expect(await title()).toBe("🍜 Lunch, 2:30 PM ET");
    await say(owner, "undo the time");
    expect(await title()).toBe("🍜 Lunch, 1:00 PM ET");
    model(lunch({ start: "15:00" }), "Moved.", lunch({ title: "🍜 Lunch with Dana" }), "Renamed.", undo("now 3:00"), "Back to 1.");
    await says(owner, "lunch is at 3", "with dana", "undo the time");
    expect(await title()).toBe("🍜 Lunch with Dana, 1:00 PM ET");
  });

  test("what was changed again since stays, the rest goes back, and it says which", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🍜 Lunch, 1:00 PM ET");
    const [{ _id: id }] = await owner.query(api.dashboard.getCalendarEvents, {});
    const now = async () => (await calendar(owner)).map((e) => [e.date, e.endDate, eventStatus(e)]);
    const sent = model(lunch({ day: "2030-05-23", status: "in_progress" }), "Moved.", undo("moved to"), "The status is back.", lunch({ day: "2030-05-24" }), "Moved.", undo("moved to Fri"), "I left it.");
    await say(owner, "lunch is thursday, on it");
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, date: "2030-05-25" });
    await say(owner, "undo that");
    expect(await now()).toEqual([["2030-05-25", undefined, "todo"]]);
    expect(answers(sent)[0]).toMatch(/kept the later ones[^]*changed again[^]*day/);
    await say(owner, "make it friday");
    // A trip is moved and then made longer. Moving back only its first day would stretch it.
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, endDate: "2030-05-26" });
    await say(owner, "undo that");
    expect(await now()).toEqual([["2030-05-24", "2030-05-26", "todo"]]);
    expect(answers(sent)).toEqual([expect.stringMatching(/^Error: nothing was put back.*day/)]);
  });

  test("of several, each goes back unless it was changed again", async () => {
    const { owner } = setup();
    for (const d of [21, 22, 23]) await add(owner, `2030-05-${d}`, "🍜 Lunch");
    const [, { _id: id }] = await owner.query(api.dashboard.getCalendarEvents, {});
    const sent = model([["change_calendar", { ids: ["c1-c3"], move_days: 7, link: "https://example.com/a" }]], "Moved.", undo("Changed 3"), "Back, but for one.");
    await say(owner, "lunches a week later");
    await owner.mutation(api.dashboard.updateCalendarEvent, { id, date: "2030-06-01" });
    await say(owner, "undo that");
    expect((await calendar(owner)).map((e) => [e.date, e.link || undefined])).toEqual([["2030-05-21", undefined], ["2030-05-23", undefined], ["2030-06-01", undefined]]);
    expect(answers(sent)[0]).toMatch(/Undid one change to 3 calendar items.*kept[^]*day/);
  });

  test("when he put it back himself already, there is nothing left to do", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🍜 Lunch");
    const sent = model(lunch({ status: "done" }), "Done.", undo("marked done"), "It's back.");
    await say(owner, "lunch is done");
    const [{ _id: id }] = await owner.query(api.dashboard.getCalendarEvents, {});
    await owner.mutation(api.dashboard.setCalendarEventStatus, { id, status: "todo" });
    await say(owner, "undo that");
    expect(answers(sent)).toEqual([expect.stringMatching(/Lunch.*that way already/)]);
    expect((await owner.query(api.assistant.thread, {})).map((r) => r.did.map((d) => !!d.undone))).toEqual([[true], []]);
  });

  test("in any order, all of it undone is how it began, and an undo can be undone", async () => {
    const orders = [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]];
    for (const order of orders) {
      const { owner } = setup();
      await landlord(owner, "Case 8841");
      model(...["One", "Two", "Three"].flatMap((n) => [note(n), "Noted."]), ...order.flatMap((n): Step[] => [[["undo", { changes: [n] }]], "Off."]), [["undo", { changes: [6] }]], "On again.");
      await says(owner, "one", "two", "three");
      let left = ["One", "Two", "Three"];
      for (const n of order) {
        await say(owner, "undo one");
        left = left.filter((x) => x !== ["One", "Two", "Three"][n - 1]);
        expect(await notes(owner)).toBe(["Case 8841", ...left].join("\n"));
      }
      await say(owner, "undo the last undo");
      expect(await notes(owner)).toBe(`Case 8841\n${["One", "Two", "Three"][order[2] - 1]}`);
    }
  });
});

describe("taking things off", () => {
  test("more than ten waits for his yes, which has to come in another message", async () => {
    const { owner } = setup();
    for (let i = 10; i < 22; i++) await add(owner, `2030-06-${i}`, "👟 Pottery shift");
    const look: Step = [["look", { at: "calendar", words: "pottery shift" }]];
    const remove: Step = (shown) => [["remove", { ids: [...new Set([...shown.matchAll(/^(c\d+) \| .*Pottery shift/gm)].map((m) => m[1]))] }]];
    const sent = model(look, remove, remove, "Take all 12 off?", look, remove, "All 12 are off.");
    await say(owner, "take my pottery shifts off");
    expect(answers(sent.slice(0, 4)).slice(1).every((a) => /ask/i.test(a))).toBe(true);
    expect(await calendar(owner)).toHaveLength(12);
    await say(owner, "yes");
    expect(await calendar(owner)).toHaveLength(0);
  });

  test("something he had already sent when it asked isn't his yes", async () => {
    const { owner } = setup();
    for (let i = 10; i < 22; i++) await add(owner, `2030-06-${i}`, "👟 Pottery shift");
    let go = () => {};
    const held = new Promise<void>((done) => { go = done; });
    const all = (shown: string): Call[] => [["remove", { ids: [...new Set([...shown.matchAll(/^(c\d+) \| .*Pottery shift/gm)].map((m) => m[1]))] }]];
    const look: Call[] = [["look", { at: "calendar", words: "pottery shift" }]];
    model(async () => { await held; return look; }, all, "Take all 12 off?", look, all, "Take all 12 off?", look, all, "All 12 are off.");
    const one = say(owner, "take my pottery shifts off");
    await vi.waitFor(async () => expect(await owner.query(api.assistant.thread, {})).toHaveLength(1));
    const two = say(owner, "and what else is on in june");
    await vi.waitFor(async () => expect(await owner.query(api.assistant.thread, {})).toHaveLength(2));
    go();
    await Promise.all([one, two]);
    expect(await calendar(owner)).toHaveLength(12);
    await say(owner, "yes");
    expect(await calendar(owner)).toHaveLength(0);
  });

  test("ten here and ten there is still more than ten", async () => {
    const { owner } = setup();
    for (let i = 10; i < 30; i++) await add(owner, `2030-06-${i}`, "👟 Pottery shift");
    const some = (from: number): Step => (shown) => [["remove", { ids: [...shown.matchAll(/^(c\d+) \| .*Pottery shift/gm)].map((m) => m[1]).slice(from, from + 10) }]];
    model([["look", { at: "calendar", words: "shift" }]], some(0), some(10));
    await say(owner);
    expect(await calendar(owner)).toHaveLength(10);
  });

  test("a name it was never given does nothing", async () => {
    const { owner } = setup();
    await add(owner, today, "🏺 Pottery");
    const sent = model([["remove", { ids: ["c99"] }], ["change_calendar", { ids: ["t1"], status: "done" }], ["remove", { ids: ["constructor"] }]]);
    await say(owner);
    expect(answers(sent).every((a) => /look/.test(a))).toBe(true);
    expect(await calendar(owner)).toHaveLength(1);
  });

  test("to-dos, projects, goals and bills go, an account is only taken off, and the rest can't", async () => {
    const { owner } = setup();
    await owner.mutation(api.memberData.addTodoDetailed, { text: "Buy clay", category: "Today" });
    await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", status: "active" });
    await owner.mutation(api.savingsGoals.addSavingsGoal, { name: "Wheel" });
    await owner.mutation(api.money.saveRule, { kind: "charge", name: "Studio", match: "studio rent", per: "item", amount: 5 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "First Bank", type: "checking", balance: 10 });
    await owner.mutation(api.dashboard.upsertBook, { title: "Clay", author: "A. Potter", status: "reading" });
    const looks = ["projects", "goals", "jobs_and_bills", "accounts", "reading"].map((at): Call => ["look", { at }]);
    const names = (shown: string) => ["Buy clay", "Kiln", "Wheel", "Studio", "First Bank"].map((w) => nameOf(shown, w));
    const sent = model(looks, (shown) => [["remove", { ids: [nameOf(shown, "A. Potter"), nameOf(shown, "Kiln")] }], ["remove", { ids: names(shown) }]], "Done.", (shown) => [["undo", { changes: [changeOf(shown, "First Bank")] }]]);
    await say(owner);
    expect(answers(sent).at(-2)).toMatch(/can't be taken off/);
    const left = async () => [await owner.query(api.dashboard.getTodos, {}), await owner.query(api.dashboard.getProjects, {}), await owner.query(api.savingsGoals.getSavingsGoals, {}), await owner.query(api.money.getRules, {}), await owner.query(api.dashboard.getAccounts, {}), await owner.query(api.dashboard.getBooks, {})].map((l) => l.length);
    expect(await left()).toEqual([0, 0, 0, 0, 0, 1]);
    await say(owner, "put the bank back");
    expect(await left()).toEqual([0, 0, 0, 0, 1, 1]);
  });

  test("a project with its own picture comes back, without the picture", async () => {
    const { t, owner } = setup();
    const id = await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", status: "active", notes: "Bricks" });
    const put = () => t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await t.mutation(internal.dashboard.setProjectShot, { id, wide: await put(), tall: await put() });
    model([["look", { at: "projects" }]], (shown) => [["remove", { ids: [nameOf(shown, "Kiln")] }]], "Done.", (shown) => [["undo", { changes: [changeOf(shown, "Kiln")] }]]);
    await say(owner);
    expect(await owner.query(api.dashboard.getProjects, {})).toEqual([]);
    await say(owner, "put it back");
    const [back] = await owner.query(api.dashboard.getProjects, {});
    expect(back).toMatchObject({ name: "Kiln", notes: "Bricks" });
    expect(back).not.toHaveProperty("picture");
  });
});

test("a new note goes under the old one, and only takes its place when that is asked for", async () => {
  const { owner } = setup();
  await add(owner, today, "🤝 Meeting with Sam", { note: "Room 4" });
  await owner.mutation(api.memberData.addTodoDetailed, { text: "Call the landlord", category: "Today", notes: "Case 88" });
  await owner.mutation(api.dashboard.upsertBook, { title: "The Kiln", author: "R. Moss", status: "reading", notes: "Lent to Dana" });
  await owner.mutation(api.dashboard.upsertProject, { name: "Clay Shop", status: "active", notes: "Logo first" });
  await owner.mutation(api.dashboard.upsertCourse, { name: "Glazes", creditUnits: 3, status: "in_progress", notes: "Exam in June" });
  await owner.mutation(api.savingsGoals.addSavingsGoal, { name: "Wheel", notes: "Used is fine" });
  await owner.mutation(api.dashboard.logWorkout, { exerciseType: "running", duration: 30, date: NOW, notes: "Hills" });
  const noted = async () => (await Promise.all([owner.query(api.dashboard.getCalendarEvents, {}), owner.query(api.dashboard.getTodos, {}), owner.query(api.dashboard.getBooks, {}), owner.query(api.dashboard.getProjects, {}), owner.query(api.dashboard.getCourses, {}), owner.query(api.savingsGoals.getSavingsGoals, {}), owner.query(api.dashboard.getWorkouts, {})]))
    .map(([d]) => ("note" in d ? d.note : "notes" in d ? d.notes : undefined) || undefined);
  const looks = ["reading", "projects", "school", "goals", "fitness"].map((at): Call => ["look", { at }]);
  const each = (note: object, notes: object): Step => (shown) => [
    ["change_calendar", { ids: [nameOf(shown, "Sam")], ...note }],
    ["save_todos", { items: [{ id: nameOf(shown, "landlord"), ...notes }] }],
    ["save_books", { items: [{ title: "The Kiln", ...notes }] }],
    ["save_project", { id: nameOf(shown, "Clay Shop"), ...notes }],
    ["save_class", { id: nameOf(shown, "Glazes"), ...notes }],
    ["save_goal", { id: nameOf(shown, "Wheel"), ...notes }],
    ["save_workouts", { items: [{ id: nameOf(shown, "Running"), ...notes }] }],
  ];
  model(looks, each({ note: "Bring tea" }, { notes: "Bring tea" }));
  await say(owner);
  expect(await noted()).toEqual(["Room 4", "Case 88", "Lent to Dana", "Logo first", "Exam in June", "Used is fine", "Hills"].map((old) => `${old}\nBring tea`));
  expect((await lines(owner)).every((l) => /note added/.test(l))).toBe(true);
  model(looks, each({ replace_note: "Only this" }, { replace_notes: "Only this" }));
  await say(owner);
  expect(await noted()).toEqual(Array(7).fill("Only this"));
  model(looks, each({ replace_note: null }, { replace_notes: null }));
  await say(owner);
  expect(await noted()).toEqual(Array(7).fill(undefined));
});

describe("to-dos", () => {
  test("adding, changing and finishing them", async () => {
    const { owner } = setup();
    model([["save_todos", { items: [{ text: "Buy clay", due: "2030-05-25", priority: "high", notes: "The red one" }, { text: "Call the kiln shop", list: "Work" }] }]]);
    await say(owner);
    const todos = async () => (await owner.query(api.dashboard.getTodos, {})).map(({ text, category, done, dueDate, priority, notes }) => ({ text, category, done, dueDate, priority, notes }));
    expect(await todos()).toEqual([
      { text: "Buy clay", category: "Today", done: false, dueDate: "2030-05-25", priority: "high", notes: "The red one" },
      { text: "Call the kiln shop", category: "Work", done: false, dueDate: undefined, priority: "medium", notes: undefined },
    ]);
    model((shown) => [["save_todos", { items: [{ id: nameOf(shown, "Buy clay"), due: null, done: true }, { id: nameOf(shown, "kiln shop"), text: "Email the kiln shop" }] }]]);
    await say(owner);
    expect(await todos()).toEqual([
      { text: "Buy clay", category: "Today", done: true, dueDate: undefined, priority: "high", notes: "The red one" },
      { text: "Email the kiln shop", category: "Work", done: false, dueDate: undefined, priority: "medium", notes: undefined },
    ]);
  });

  test("one that is already on the list isn't added again", async () => {
    const { owner } = setup();
    await owner.mutation(api.memberData.addTodoDetailed, { text: "Buy clay", category: "Today" });
    const sent = model([["save_todos", { items: [{ text: "buy clay!" }] }]]);
    await say(owner);
    expect(answers(sent)[0]).toMatch(/already there/);
    expect(await owner.query(api.dashboard.getTodos, {})).toHaveLength(1);
  });
});

describe("fitness", () => {
  test("a workout is on the day it happened, and a length nobody said is left out", async () => {
    const { owner } = setup();
    const sent = model([["save_workouts", { items: [{ kind: "Pickleball", notes: "With Sam" }, { kind: "running", minutes: 30, day: "2030-05-18" }] }]], "Done.", (shown) => [["save_workouts", { items: [{ id: nameOf(shown, "Pickleball"), minutes: 45 }] }]]);
    await say(owner);
    const saved = async () => (await owner.query(api.dashboard.getWorkouts, {})).map((w) => [new Date(w.date).toISOString(), w.exerciseType, w.duration, w.notes]);
    expect(await saved()).toEqual([["2030-05-20T16:00:00.000Z", "Pickleball", 0, "With Sam"], ["2030-05-18T16:00:00.000Z", "running", 30, undefined]]);
    expect(await lines(owner)).toEqual(["fitness: Added Pickleball, Mon May 20", "fitness: Added Running, Sat May 18, 30 min"]);
    await say(owner, "it was 45 min");
    expect((await saved())[0]).toEqual(["2030-05-20T16:00:00.000Z", "Pickleball", 45, "With Sam"]);
    expect(shownIn(sent[2])).toMatch(/w\d+ \| Added Pickleball/);
  });

  test("workout days, and days that were missed", async () => {
    const { owner } = setup();
    model([["workout_plan", { days: ["tue", "thu", "sat"], missed: ["2030-05-18"] }]]);
    await say(owner);
    expect(await owner.query(api.dashboard.getWorkoutSchedule, {})).toEqual([2, 4, 6]);
    expect(await owner.query(api.dashboard.getWorkoutMissedDays, {})).toEqual([Date.parse("2030-05-18T00:00:00-04:00")]);
    model([["workout_plan", { not_missed: ["2030-05-18"] }]]);
    await say(owner);
    expect(await owner.query(api.dashboard.getWorkoutMissedDays, {})).toEqual([]);
  });
});

test("a workout from long ago isn't added twice, and one moved there can be moved back", async () => {
  const { t, owner } = setup();
  for (let i = 1; i <= 31; i++) await owner.mutation(api.dashboard.logWorkout, { exerciseType: "running", duration: 20, date: NOW - i * 86_400_000 });
  const ball: Step = [["save_workouts", { items: [{ kind: "basketball", day: "2030-03-03", minutes: 45 }] }]];
  const balls = async () => (await t.run((ctx) => ctx.db.query("workouts").collect())).filter((w) => w.exerciseType === "basketball").map((w) => new Date(w.date).toISOString().slice(0, 10));
  model(ball, "Added.", ball, "It's there.", [["look", { at: "fitness", words: "basketball" }]], (shown) => [["save_workouts", { items: [{ id: nameOf(shown, "Basketball"), day: "2030-03-01" }] }]], "Moved.", (shown) => [["undo", { changes: [changeOf(shown, "on Fri Mar 1")] }]], "Back.");
  await say(owner, "played ball march 3 for 45");
  await say(owner, "did i log ball on march 3?");
  expect(await balls()).toEqual(["2030-03-03"]);
  await say(owner, "that was the 1st");
  expect(await balls()).toEqual(["2030-03-01"]);
  await say(owner, "no undo that");
  expect(await balls()).toEqual(["2030-03-03"]);
});

test("a missed day counts for its day, whatever the hour it was saved at", async () => {
  const { t, owner } = setup();
  await t.run((ctx) => ctx.db.insert("workoutMissedDays", { date: Date.parse("2030-05-17T21:00:00Z") }));
  const sent = model([["workout_plan", { missed: ["2030-05-17"] }], ["workout_plan", { not_missed: ["2030-05-17"] }], ["workout_plan", { not_missed: ["2030-05-16"] }]]);
  await say(owner);
  expect(answers(sent)).toEqual([expect.stringMatching(/already/), expect.stringMatching(/Took off/), expect.stringMatching(/wasn't marked/)]);
  expect(await owner.query(api.dashboard.getWorkoutMissedDays, {})).toEqual([]);
});

describe("check-ins", () => {
  test("a second one the same day adds to the first and loses none of his words", async () => {
    const { owner } = setup();
    await owner.mutation(api.checkIns.add, { date: today, timeOfDay: "morning", emotions: ["Happy", "Proud", "Meh"], journal: "Slept well.", tags: ["Clay"] });
    model([["check_in", { feelings: ["Grateful", "Happy"], journal: "Sam came by.", time_of_day: "afternoon" }]]);
    await say(owner);
    const [entry] = await owner.query(api.checkIns.list, {});
    expect(entry).toMatchObject({ date: today, timeOfDay: "afternoon", emotions: ["Grateful", "Happy", "Proud"], journal: "Slept well.\n\nSam came by.", tags: ["Clay"] });
  });

  test("a new one goes on today, by the time it is now", async () => {
    const { owner } = setup();
    model([["check_in", { journal: "Good day." }]]);
    await say(owner);
    expect((await owner.query(api.checkIns.list, {})).map(({ date, timeOfDay, emotions, journal }) => ({ date, timeOfDay, emotions, journal }))).toEqual([{ date: today, timeOfDay: "morning", emotions: [], journal: "Good day." }]);
  });
});

describe("reading, projects and school", () => {
  test("what he doesn't mention stays as it was", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertBook, { title: "Clay Days", author: "A. Potter", status: "reading", notes: "From Sam" });
    await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", description: "A small one", status: "active", revenue: 40, notes: "Bricks" });
    await owner.mutation(api.dashboard.upsertCourse, { name: "Glazes – Z101", creditUnits: 3, status: "in_progress", notes: "Exam in June" });
    await owner.mutation(api.dashboard.setSchoolProgress, { totalCU: 120, earnedCU: 30, activeCount: 2, termsCompleted: 2, termsTotal: 8 });
    const sent = model(
      [["look", { at: "projects" }], ["look", { at: "school", words: "z101" }]],
      (shown) => [
        ["save_books", { items: [{ title: "clay days", status: "completed" }, { title: "Bowls", author: "B. Turner" }] }],
        ["save_project", { id: nameOf(shown, "Kiln"), status: "shipped" }],
        ["save_class", { id: nameOf(shown, "Glazes"), status: "completed" }],
        ["save_degree", { terms_done: 3 }],
      ],
    );
    await say(owner);
    expect(answers(sent).join()).not.toMatch(/error/i);
    expect((await owner.query(api.dashboard.getBooks, {})).map((b) => [b.title, b.author, b.status, b.notes])).toEqual([["Clay Days", "A. Potter", "completed", "From Sam"], ["Bowls", "B. Turner", "want_to_read", undefined]]);
    expect(await owner.query(api.dashboard.getProjects, {})).toMatchObject([{ name: "Kiln", description: "A small one", status: "shipped", revenue: 40, notes: "Bricks" }]);
    expect(await owner.query(api.dashboard.getCourses, {})).toMatchObject([{ name: "Glazes – Z101", creditUnits: 3, status: "completed", notes: "Exam in June" }]);
    expect(await owner.query(api.dashboard.getSchoolProgress, {})).toMatchObject({ totalCU: 120, earnedCU: 30, activeCount: 2, termsCompleted: 3, termsTotal: 8 });
  });

  test("a new one that looks like one he has isn't made without asking for it", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertCourse, { name: "Glazes – Z101", creditUnits: 3, status: "in_progress" });
    await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", status: "active" });
    const sent = model([["save_class", { name: "Z101", status: "completed" }], ["save_project", { name: "The kiln" }]], [["save_project", { name: "The kiln", again: true }]]);
    await say(owner);
    expect(answers(sent).slice(0, 2).every((a) => /already there/.test(a))).toBe(true);
    expect(await owner.query(api.dashboard.getCourses, {})).toHaveLength(1);
    expect((await owner.query(api.dashboard.getProjects, {})).map((p) => p.name)).toEqual(["Kiln", "The kiln"]);
  });
});

test("credits earned come from the classes, so they can't be set to something the page never shows", async () => {
  const { owner } = setup();
  await owner.mutation(api.dashboard.setSchoolProgress, { totalCU: 120, earnedCU: 30, activeCount: 2, termsCompleted: 2, termsTotal: 8 });
  const sent = model([["save_degree", { earned: 60 }], ["save_degree", { terms_done: 3 }]]);
  await say(owner);
  expect(answers(sent)).toEqual([expect.stringMatching(/^Error.*Nothing was saved/), expect.stringMatching(/3 terms done/)]);
  expect(await owner.query(api.dashboard.getSchoolProgress, {})).toMatchObject({ totalCU: 120, earnedCU: 30, termsCompleted: 3 });
});

describe("a book that is on the shelf already", () => {
  const books = async (owner: Owner) => (await owner.query(api.dashboard.getBooks, {})).map((b) => [b.title, b.author, b.status]);

  test("finishing it leaves the author the way he wrote it, unless there was none", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertBook, { title: "The Kiln", author: "Robin Moss (signed copy)", status: "reading" });
    await owner.mutation(api.dashboard.upsertBook, { title: "Clay Days", author: "Unknown", status: "reading" });
    const sent = model([["save_books", { items: [{ title: "The Kiln", author: "Robin Moss", status: "completed" }, { title: "Clay Days", author: "Ana Potter" }] }]], "Nice.", [["save_books", { items: [{ title: "the kiln", author: "Robin T. Moss" }] }]]);
    await say(owner, "just finished the kiln");
    expect(await books(owner)).toEqual([["The Kiln", "Robin Moss (signed copy)", "completed"], ["Clay Days", "Ana Potter", "reading"]]);
    // Only a new author: that has to be about this one for sure.
    await say(owner, "the kiln is by robin t moss");
    expect(answers(sent)[0]).toMatch(/b\d+ \| The Kiln.*Robin Moss \(signed copy\).*id/);
    expect((await books(owner))[0][1]).toBe("Robin Moss (signed copy)");
  });

  test("the same title by someone else is another book", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertBook, { title: "The Kiln", author: "Robin Moss", status: "completed" });
    const sent = model([["save_books", { items: [{ title: "The Kiln", author: "Ana Potter", status: "want_to_read" }] }]], [["save_books", { items: [{ title: "The Kiln", author: "Ana Potter", status: "want_to_read", again: true }] }]]);
    await say(owner, "add the kiln by ana potter");
    expect(answers(sent)[0]).toMatch(/Robin Moss.*again: true/);
    expect(await books(owner)).toEqual([["The Kiln", "Robin Moss", "completed"], ["The Kiln", "Ana Potter", "want_to_read"]]);
  });
});

describe("while he uses the page himself", () => {
  test("something he writes there while it is working stays", async () => {
    const { owner } = setup();
    const book = { title: "The Kiln", author: "R. Moss", status: "reading" as const };
    const id = await owner.mutation(api.dashboard.upsertBook, book);
    model([["look", { at: "reading" }]], async () => {
      await owner.mutation(api.dashboard.upsertBook, { ...book, id, notes: "Typed just now" });
      return [["save_books", { items: [{ id: "b1", status: "completed" }] }]];
    });
    await say(owner, "finished the kiln");
    expect(await owner.query(api.dashboard.getBooks, {})).toMatchObject([{ status: "completed", notes: "Typed just now" }]);
  });
});

describe("goals, jobs and bills", () => {
  test("a goal keeps what he doesn't mention, and money put in is added up", async () => {
    const { owner } = setup();
    await owner.mutation(api.savingsGoals.addSavingsGoal, { name: "Wheel", target: 900, current: 100, notes: "Used is fine" });
    model([["look", { at: "goals" }]], (shown) => [["save_goal", { id: nameOf(shown, "Wheel"), put_in: 50 }]]);
    await say(owner);
    expect(await owner.query(api.savingsGoals.getSavingsGoals, {})).toMatchObject([{ name: "Wheel", target: 900, current: 150, notes: "Used is fine" }]);
    model([["look", { at: "goals" }]], (shown) => [["save_goal", { id: nameOf(shown, "Wheel"), target: null }], ["save_goal", { name: "Kiln", target: 2000 }]]);
    await say(owner);
    expect((await owner.query(api.savingsGoals.getSavingsGoals, {})).map((g) => [g.name, g.target, g.current])).toEqual([["Wheel", undefined, 150], ["Kiln", 2000, 0]]);
  });

  test("a raise starts on its day, and earlier months keep the old pay", async () => {
    const { owner } = setup();
    await owner.mutation(api.money.saveRule, { kind: "income", name: "Pottery", match: "pottery shift", per: "hour", amount: 10 });
    const rules = async () => (await owner.query(api.money.getRules, {})).map(({ kind, name, match, per, amount, from }) => ({ kind, name, match, per, amount, from }));
    const old = { kind: "income", name: "Pottery", match: "pottery shift", per: "hour", amount: 10, from: undefined };
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "Pottery"), amount: 12, from: "2030-06-01" }]]);
    await say(owner);
    expect(await rules()).toEqual([old, { ...old, amount: 12, from: "2030-06-01" }]);
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "$10"), amount: 11 }], ["save_job_or_bill", { kind: "charge", name: "Studio", words: "studio rent", amount: 80 }]]);
    await say(owner);
    expect(await rules()).toEqual([{ ...old, amount: 11 }, { ...old, amount: 12, from: "2030-06-01" }, { kind: "charge", name: "Studio", match: "studio rent", per: "item", amount: 80, from: undefined }]);
  });

  test("a raise that is corrected counts for what was said last", async () => {
    const { owner } = setup();
    const rule = { kind: "income" as const, name: "Pottery", match: "pottery shift", per: "hour" as const };
    await owner.mutation(api.money.saveRule, { ...rule, amount: 10 });
    await owner.mutation(api.money.saveRule, { ...rule, amount: 12, from: "2030-06-01" });
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "$10"), amount: 13, from: "2030-06-01" }]]);
    await say(owner, "actually the raise is to 13");
    expect((await owner.query(api.money.getRules, {})).map((r) => [r.amount, r.from])).toEqual([[10, undefined], [13, "2030-06-01"]]);
    expect(await lines(owner)).toEqual([expect.stringMatching(/Changed Pottery: \$13 an hour from Sat Jun 1/)]);
  });

  test("a raise that starts on another day after all is moved, not given twice", async () => {
    const { owner } = setup();
    const rule = { kind: "income" as const, name: "Pottery", match: "pottery shift", per: "hour" as const };
    await owner.mutation(api.money.saveRule, { ...rule, amount: 10 });
    await owner.mutation(api.money.saveRule, { ...rule, amount: 12, from: "2030-06-01" });
    const paid = async () => (await owner.query(api.money.getRules, {})).map((r) => [r.amount, r.from]);
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "$12"), amount: 12, from: "2030-06-08" }]]);
    await say(owner, "the raise starts the 8th actually");
    expect(await paid()).toEqual([[10, undefined], [12, "2030-06-08"]]);
    // The next raise is one of its own.
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "$12"), amount: 14, from: "2030-09-01" }]]);
    await say(owner, "14 from september");
    expect(await paid()).toEqual([[10, undefined], [12, "2030-06-08"], [14, "2030-09-01"]]);
  });

  test("a show that is back has its coming days again, also when they were never filled in", async () => {
    const { t, owner } = setup();
    await t.run((ctx) => ctx.db.insert("recurringEvents", { title: "Pot Luck", recurDays: [3], startDate: "2030-01-02", active: false, createdAt: 1, breaks: [{ from: "2030-01-10" }] }));
    model([["look", { at: "repeating" }]], (shown) => [["pause_repeating", { id: nameOf(shown, "Pot Luck"), paused: false }]]);
    await say(owner, "pot luck is back on");
    expect((await calendar(owner)).slice(0, 2).map((e) => [e.date, e.title])).toEqual([["2030-05-22", "Pot Luck"], ["2030-05-29", "Pot Luck"]]);
  });

  test.each(["bring it back", "undo a break"])("%s: the other shows stay as he left them", async (how) => {
    const { t, owner } = setup();
    const back = how === "bring it back";
    await t.run(async (ctx) => {
      await ctx.db.insert("recurringEvents", { title: "📺 Glass Harbor", recurDays: [0], startDate: "2030-01-06", active: true, createdAt: 1 });
      await ctx.db.insert("recurringEvents", { title: "📺 Pot Luck", recurDays: [3], startDate: "2030-01-02", active: true, createdAt: 2 });
    });
    await owner.mutation(api.memberData.materializeRecurring, { from: today, to: "2030-08-31" });
    const on = async (show: string, before = "2030-06-15") => (await calendar(owner)).filter((e) => e.title.includes(show) && e.date < before).map((e) => e.date);
    const on1 = (shown: string, show: string, day: string) => shown.split("\n").find((l) => l.includes(show) && l.includes(day))!.split(" ")[0];
    const paused = (paused: boolean): Step => (shown) => [["pause_repeating", { id: nameOf(shown, "Pot Luck"), paused }]];
    const look: Step = [["look", { at: "repeating" }]];
    model((shown) => [
      ["remove", { ids: [on1(shown, "Glass Harbor", "2030-06-02"), on1(shown, "Pot Luck", "2030-05-29")] }],
      ["change_calendar", { ids: [on1(shown, "Glass Harbor", "2030-05-26")], day: "2030-05-27" }],
    ], "Done.", look, paused(true), "Off.", ...(back ? [look, paused(false)] : [(shown: string): Call[] => [["undo", { changes: [changeOf(shown, "on a break")] }]]]), "Back.");
    await say(owner, "no glass harbor june 2 and no pot luck next week, and this week's glass harbor is monday");
    const [glass, luck] = [await on("Glass Harbor"), await on("Pot Luck")];
    expect([glass, luck]).toEqual([["2030-05-27", "2030-06-09"], ["2030-05-22", "2030-06-05", "2030-06-12"]]);
    await say(owner, "pot luck is on a break");
    expect(await on("Pot Luck")).toEqual([]);
    await say(owner, "pot luck is back");
    // Not the one he took off either. And it goes on for a year again.
    expect([await on("Glass Harbor"), await on("Pot Luck")]).toEqual([glass, luck]);
    expect((await on("Pot Luck", "2032")).at(-1)).toBe("2031-05-14");
    expect((await on("Glass Harbor", "2032")).at(-1)).toBe("2030-08-25");
  });

  test("a price that goes back to an old amount leaves the months before as they were", async () => {
    const { owner } = setup();
    const phone = { match: "phone bill", name: "Phone", kind: "charge" as const, per: "item" as const };
    await owner.mutation(api.money.saveRule, { ...phone, amount: 40, from: "2030-01-01" });
    await owner.mutation(api.money.saveRule, { ...phone, amount: 45, from: "2030-06-01" });
    model([["look", { at: "jobs_and_bills" }]], (shown) => [["save_job_or_bill", { id: nameOf(shown, "$40"), amount: 40, from: "2030-09-01" }]], "Saved.");
    await say(owner, "phone bill goes back to 40 in september");
    expect((await owner.query(api.money.getRules, {})).map((r) => [r.amount, r.from]).sort()).toEqual([[40, "2030-01-01"], [40, "2030-09-01"], [45, "2030-06-01"]]);
  });

  test("a show on a break, and back", async () => {
    const { t, owner } = setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("recurringEvents", { title: "Pot Luck", recurDays: [0], startDate: "2030-05-05", active: true, createdAt: 1 });
      await ctx.db.insert("calendarEvents", { title: "Pot Luck", date: "2030-05-26", source: "manual" });
    });
    model([["look", { at: "repeating" }]], (shown) => [["pause_repeating", { id: nameOf(shown, "Pot Luck"), paused: true }]]);
    await say(owner);
    expect(await calendar(owner)).toEqual([]);
    model([["look", { at: "repeating" }]], (shown) => [["pause_repeating", { id: nameOf(shown, "Pot Luck"), paused: false }]]);
    await say(owner);
    expect((await calendar(owner)).map((e) => e.date)).toContain("2030-05-26");
  });
});

describe("what the model is shown", () => {
  test("what is cut short doesn't end in half an emoji", async () => {
    const { owner } = setup();
    for (let i = 0; i < 6; i++) await owner.mutation(api.dashboard.upsertBook, { title: `Glazes, part ${"abcdef"[i]}`, author: "Ana Potter", status: "reading", notes: `${"x".repeat(199)}🎉 more` });
    const sent = model([["look", { at: "reading" }], [`${"y".repeat(59)}🎉`, {}]]);
    await say(owner, "what am i reading");
    expect(answers(sent)[0]).toContain(`${"x".repeat(199)}…`);
    // Written out, half of one is a code that stands alone.
    expect(vi.mocked(fetch).mock.calls.at(-1)![1]!.body).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i);
  });

  test("the day and time where he is, the days around today and what is open, each with a short name", async () => {
    const { owner } = setup();
    for (const [date, title] of [["2030-05-01", "🕰️ Long ago"], ["2030-05-19", "🏺 Pottery"], [today, "🤝 Meeting"], ["2030-05-27", "🎂 Party"], ["2030-08-01", "🚢 Far ahead"]]) await add(owner, date, title);
    await owner.mutation(api.memberData.addTodoDetailed, { text: "Buy clay", category: "Creative", dueDate: "2030-05-21" });
    await owner.mutation(api.money.saveRule, { kind: "income", name: "Pottery", match: "pottery shift", per: "hour", amount: 1234 });
    const sent = model("Hi.");
    await say(owner, "hi", { zone: "America/Los_Angeles" });
    const shown = shownIn(sent[0]);
    expect(shown).toContain("Monday, 2030-05-20, 08:00");
    for (const line of ["c1 | 2030-05-19 | 🏺 Pottery", "c2 | 2030-05-20 | 🤝 Meeting", "c3 | 2030-05-27 | 🎂 Party", "t1 | Buy clay"]) expect(shown).toContain(line);
    expect(shown).toContain("pottery shift");
    for (const hidden of ["Long ago", "Far ahead", "1234"]) expect(shown).not.toContain(hidden);
  });

  test("balances only when it looks at accounts, and never the link to the bank", async () => {
    const { t, owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Jar", type: "other", balance: 4321 });
    await t.run((ctx) => ctx.db.insert("bankLink", { access: "https://user:secret@bridge.simplefin.org/x", connectedAt: 1, checks: [], problems: [], accounts: [{ key: "k", bank: "First Bank", name: "Checking", type: "checking", balance: 8765, at: NOW }] }));
    const sent = model([["look", { at: "accounts" }]], "You have it covered.");
    await say(owner, "how much do i have");
    expect(shownIn(sent[0])).not.toMatch(/4321|4,321|8765|8,765/);
    expect(answers(sent)[0]).toMatch(/4,321/);
    expect(answers(sent)[0]).toMatch(/8,765/);
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  test("look knows the holidays, and an ordinary search never brings them up", async () => {
    const { owner } = setup();
    await add(owner, "2029-12-25", "Dinner at the kiln");
    const ask = async (input: object) => { const sent = model([["look", input]]); await say(owner); return answers(sent)[0]; };
    const week = await ask({ at: "calendar", from: "2029-12-20", to: "2030-01-05" });
    for (const line of ["2029-12-25 | Christmas", "2030-01-01 | New Year's Day", "Dinner at the kiln"]) expect(week).toContain(line);
    expect(await ask({ at: "calendar", words: "thanksgiving", from: "2029-01-01", to: "2030-12-31" })).toMatch(/2029-11-22[^]*2030-11-28/);
    expect(await ask({ at: "calendar", words: "kiln" })).not.toContain("Holiday");
  });

  test("look finds things by words and by day, and says when there is more", async () => {
    const { owner } = setup();
    await add(owner, "2029-03-01", "🎂 Party at the kiln", { note: "Bring glaze" });
    await add(owner, "2030-09-01", "🎂 Party at home");
    const ask = async (input: object) => { const sent = model([["look", input]]); await say(owner); return answers(sent)[0]; };
    expect(await ask({ at: "calendar", words: "party kiln" })).toMatch(/2029-03-01 \| 🎂 Party at the kiln.*Bring glaze/);
    expect(await ask({ at: "calendar", words: "party kiln" })).not.toContain("home");
    expect(await ask({ at: "calendar", from: "2030-08-01", to: "2030-12-31" })).toContain("Party at home");
    expect(await ask({ at: "calendar", words: "submarine" })).toMatch(/nothing/i);
    for (let i = 0; i < 130; i++) await add(owner, "2030-05-21", `Thing ${i}`);
    expect(await ask({ at: "calendar", words: "thing" })).toMatch(/10 more/);
    expect(await ask({ at: "money_by_month" })).toMatch(/no money/i);
    await add(owner, "2030-05-04", "🎨 Mural", { money: { kind: "income", amount: 120 } });
    await add(owner, "2030-05-28", "🧱 Clay delivery", { money: { kind: "charge", amount: 30.5 } });
    expect(await ask({ at: "money_by_month", from: "2030-05-01", to: "2030-06-30" })).toMatch(/2030-05 \| in \$120\S* \| out \$0\S*, \$30\.50 still to come \| .*Mural/);
    expect(await ask({ at: "fitness" })).toMatch(/Mon|days/);
  });
});

test("the balances it saved aren't sent along with what comes after", async () => {
  const { owner } = setup();
  await owner.mutation(api.dashboard.upsertAccount, { name: "First Bank", type: "checking", balance: 512.34 });
  const sent = model([["save_accounts", { accounts: [{ name: "First Bank", balance: 700 }] }]], "Saved.", "Hi.");
  await say(owner, "update first bank");
  expect(answers(sent.slice(0, 2))).toEqual([expect.stringMatching(/\$512\.34 to \$700/)]);
  await say(owner, "hi");
  expect(shownIn(sent.at(-1)!)).toMatch(/Updated First Bank \(checking\) \| change 1/);
  expect(shownIn(sent.at(-1)!)).not.toMatch(/512|700/);
});

describe("how it asks the model", () => {
  test("which model, on what terms, and with its own words handed back untouched", async () => {
    const { owner } = setup();
    const sent = model([["look", { at: "projects" }], ["look", { at: "goals" }]], "Nothing yet.");
    await say(owner);
    expect(sent[0]).toMatchObject({ model: "anthropic/claude-sonnet-5.6", provider: { data_collection: "deny" }, max_tokens: expect.any(Number), reasoning: { effort: expect.any(String) }, tool_choice: "auto" });
    const [, , used, first, second] = sent[1].messages;
    expect(used).toMatchObject({ role: "assistant", content: null, reasoning_details: [{ data: "kept-1" }], tool_calls: [{ id: "call_1_0" }, { id: "call_1_1" }] });
    expect([first, second].map((m) => [m.role, m.tool_call_id])).toEqual([["tool", "call_1_0"], ["tool", "call_1_1"]]);
    // Nothing before the new part changes, so what was paid for once is read back cheaply.
    expect(sent[1].messages.slice(0, 2)).toEqual(sent[0].messages);
    expect(sent[1].tools).toEqual(sent[0].tools);
    for (const { function: f } of sent[0].tools as { function: { name: string; parameters: { additionalProperties: unknown } } }[]) expect([f.name, f.parameters.additionalProperties]).toEqual([f.name, false]);
  });

  test("it remembers the conversation, what it saved, and nothing from before a fresh start", async () => {
    const { owner } = setup();
    const sent = model([["add_to_calendar", { items: [{ title: "🏺 Pottery", day: "2030-08-01" }] }]], "It's on Aug 1.", (shown) => [["change_calendar", { ids: [nameOf(shown, "Pottery")], start: "14:00" }]], "Now at 2.", "Hello.");
    await say(owner, "pottery aug 1");
    await say(owner, "make it 2pm");
    const roles = sent[2].messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "user"]);
    expect(JSON.stringify(sent[2].messages[1].content)).toContain("pottery aug 1");
    expect(sent[2].messages[2].content).toBe("It's on Aug 1.");
    expect(await calendar(owner)).toMatchObject([{ title: "🏺 Pottery, 2:00 PM ET" }]);
    await owner.mutation(api.assistant.startOver, {});
    expect(await owner.query(api.assistant.thread, {})).toEqual([]);
    await say(owner, "hey");
    expect(sent.at(-1)!.messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(shownIn(sent.at(-1)!)).not.toContain("It's on Aug 1");
    expect((await owner.query(api.assistant.thread, {})).map((r) => [r.said, r.reply])).toEqual([["hey", "Hello."]]);
  });

  test("the chat so far is sent the same way each time, and marked to be read back cheaply", async () => {
    const { owner } = setup();
    const sent = model("One.", "Two.", "Three.");
    for (const text of ["first", "second", "third"]) await say(owner, text);
    type Part = { cache_control?: unknown };
    const marked = ({ messages }: Sent) => messages.flatMap((m, i) => (Array.isArray(m.content) && (m.content as Part[]).some((p) => p.cache_control) ? [i] : []));
    expect(sent.map(marked)).toEqual([[0], [0, 1], [0, 3]]);
    const words = ({ messages }: Sent, n: number) => messages.slice(0, n).map((m) => (Array.isArray(m.content) ? (m.content as { type: string; text: string }[]).map(({ type, text }) => ({ type, text })) : m.content));
    expect(words(sent[2], 2)).toEqual(words(sent[1], 2));
  });

  test("a second message waits until the first has its answer, and knows what that saved", async () => {
    const { owner } = setup();
    let go = () => {};
    const held = new Promise<void>((done) => { go = done; });
    let first = 0, second = "";
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const shown = shownIn(JSON.parse(init.body) as Sent);
      const say = (message: object, finish_reason = "stop") => Response.json({ choices: [{ finish_reason, message: { role: "assistant", ...message } }] });
      if (shown.includes("<message>\nactually make it sunday")) { second = shown; return say({ content: "Sunday it is." }); }
      if (first++) return say({ content: "The sale is on." });
      await held;
      return say({ tool_calls: [{ id: "a", type: "function", function: { name: "add_to_calendar", arguments: JSON.stringify({ items: [{ title: "🏺 Pottery sale", day: "2030-05-25" }] }) } }] }, "tool_calls");
    });
    const one = say(owner, "pottery sale saturday");
    await vi.waitFor(async () => expect(await owner.query(api.assistant.thread, {})).toHaveLength(1));
    const two = say(owner, "actually make it sunday");
    // It is kept the moment it comes in, though it isn't its turn.
    await vi.waitFor(async () => expect((await owner.query(api.assistant.thread, {})).map((r) => r.said)).toEqual(["pottery sale saturday", "actually make it sunday"]));
    go();
    await Promise.all([one, two]);
    expect(second).toContain("The sale is on.");
    expect(second).toMatch(/c\d+ \| Added 🏺 Pottery sale, Sat May 25 \| change 1/);
    expect((await owner.query(api.assistant.thread, {})).map((r) => r.reply)).toEqual(["The sale is on.", "Sunday it is."]);
  });

  /** A model that holds each answer until it is let go, and notes when two are worked on at once. */
  function slow() {
    const held = new Map<string, () => void>(), running = new Set<string>(), together: string[] = [], began: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const said = /<message>\n([^]*?)\n<\/message>/.exec(shownIn(JSON.parse(init.body) as Sent))![1];
      if (running.size) together.push(`${said} beside ${[...running]}`);
      running.add(said);
      began.push(said);
      await new Promise<void>((done) => held.set(said, done));
      running.delete(said);
      return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: `Did ${said}.` } }] });
    });
    return { together, began, go: (said: string) => vi.waitFor(() => { if (!held.has(said)) throw new Error(`${said} hasn't begun`); held.get(said)!(); }) };
  }
  /** Long enough for a message that waits to look again, twice. */
  const aMoment = () => new Promise((done) => setTimeout(done, 1_200));

  test("it doesn't wait for ever, and none after it gets ahead of the one that is still being answered", async () => {
    const { owner } = setup();
    const model = slow();
    const there = (n: number) => vi.waitFor(async () => expect(await owner.query(api.assistant.thread, {})).toHaveLength(n));
    const one = say(owner, "one");
    await vi.waitFor(() => expect(model.began).toEqual(["one"]));
    vi.setSystemTime(NOW + 1_000);
    const two = say(owner, "two");
    await there(2);
    vi.setSystemTime(NOW + 60_000);
    const three = say(owner, "three");
    await there(3);
    vi.setSystemTime(NOW + 185_000);
    expect(await two).toMatchObject({ success: false, text: expect.stringMatching(/still busy.*Send it again/) });
    await aMoment();
    expect(model.began).toEqual(["one"]);
    await model.go("one");
    await model.go("three");
    expect(await one).toMatchObject({ success: true, text: "Did one." });
    expect(await three).toMatchObject({ success: true, text: "Did three." });
    expect(model.together).toEqual([]);
  });

  test("one that stopped halfway is only waited for until it has been silent for a while", async () => {
    const { t, owner } = setup();
    // It began, saved something, and then the server went away.
    const id = await t.run((ctx) => ctx.db.insert("sayLess", { said: "a long one", photos: 0, did: [] }));
    vi.setSystemTime(NOW + 60_000);
    await t.mutation(internal.assistant.progress, { id, doing: "Adding to your calendar" });
    model("Hi.");
    vi.setSystemTime(NOW + 200_000);
    const next = say(owner, "and lunch");
    await vi.waitFor(async () => expect(await owner.query(api.assistant.thread, {})).toHaveLength(2));
    await aMoment();
    expect(fetch).not.toHaveBeenCalled();
    vi.setSystemTime(NOW + 275_000);
    expect(await next).toMatchObject({ success: true, text: "Hi." });
    expect((await owner.query(api.assistant.thread, {}))[0].reply).toMatch(/never finished/);
  });

  test("no new chat while it is still busy, so what it does can be seen and undone", async () => {
    const { owner } = setup();
    await add(owner, "2030-05-22", "🤝 Meeting with Sam");
    let started: boolean | undefined;
    model(async (shown) => { started = await owner.mutation(api.assistant.startOver, {}); return [["remove", { ids: [nameOf(shown, "Sam")] }]]; }, "Took it off.");
    await say(owner, "take sam off");
    expect(started).toBe(false);
    expect(await lines(owner)).toEqual(["calendar: Took off 🤝 Meeting with Sam, Wed May 22"]);
    expect(await owner.mutation(api.assistant.startOver, {})).toBe(true);
    expect(await owner.query(api.assistant.thread, {})).toEqual([]);
  });

  test("the page can tell its own message once it has arrived", async () => {
    const { owner } = setup();
    model("Hi.");
    await owner.action(api.aiAssistant.chat, { message: "hi", key: "from-this-page" });
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ said: "hi", key: "from-this-page", reply: "Hi." }]);
  });

  test("a photo goes along with the message, and isn't kept", async () => {
    const { t, owner } = setup();
    const photo = "data:image/jpeg;base64,/9j/4AAQ";
    const sent = model("Got it.");
    expect((await say(owner, "", { photos: [photo] })).success).toBe(true);
    expect(sent[0].messages.at(-1)!.content).toContainEqual({ type: "image_url", image_url: { url: photo } });
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("sayLess").collect()))).not.toContain("base64");
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ said: "", photos: 1 }]);
    for (const bad of ["https://example.com/a.jpg", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+", photo + '"x']) expect((await say(owner, "x", { photos: [bad] })).success).toBe(false);
    expect((await say(owner, "x", { photos: Array(5).fill(photo) })).success).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("when something goes wrong", () => {
  const down = () => vi.stubGlobal("fetch", vi.fn(async () => new Response("secret provider detail", { status: 500 })));

  test("a service that doesn't answer is asked once more, then it says so", async () => {
    const { owner } = setup();
    down();
    const { success, text } = await say(owner);
    expect(success).toBe(false);
    expect(text).toMatch(/unavailable/);
    expect(text).not.toContain("secret");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ said: "x", reply: text, did: [] }]);
  });

  test("when the credit has run out it says that, and doesn't ask twice", async () => {
    const { owner } = setup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no credit", { status: 402 })));
    expect((await say(owner)).text).toMatch(/out of credit/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("if it stops halfway, it says what was already saved", async () => {
    const { owner } = setup();
    model([["add_to_calendar", { items: [{ title: "🏺 Pottery", day: today }] }]]);
    const first = fetch;
    let n = 0;
    vi.stubGlobal("fetch", vi.fn((...a: Parameters<typeof fetch>) => (n++ === 0 ? first(...a) : Promise.resolve(new Response("", { status: 503 })))));
    const { text } = await say(owner);
    expect(text).toMatch(/stopped partway/);
    expect(text).toContain("Added 🏺 Pottery, Mon May 20");
    expect(await calendar(owner)).toHaveLength(1);
  });

  test("a message the page sends again, because it never heard back, is only acted on once", async () => {
    const { owner } = setup();
    const sent = model([["add_to_calendar", { items: [{ title: "🏺 Pottery", day: today }] }]], "It's on.");
    const send = () => owner.action(api.aiAssistant.chat, { message: "pottery today", key: "one" });
    await send();
    expect(await send()).toMatchObject({ success: true });
    expect(sent).toHaveLength(2);
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ key: "one", reply: "It's on." }]);
    // Not after he started a new chat either.
    await owner.mutation(api.assistant.startOver, {});
    await send();
    expect(sent).toHaveLength(2);
    expect(await owner.query(api.assistant.thread, {})).toEqual([]);
    // The same words in a message of its own are a new message.
    await owner.action(api.aiAssistant.chat, { message: "pottery today", key: "two" });
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ key: "two" }]);
  });

  test("if it breaks partway, it still says what was saved", async () => {
    const { owner } = setup();
    model([["add_to_calendar", { items: [{ title: "🏺 Pottery", day: today }] }]]);
    const [first, broken] = [fetch, { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", tool_calls: [{ id: "x" }] } }] }];
    let asked = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (asked++ ? Response.json(broken) : first(url, init)));
    const { success, text } = await say(owner);
    expect([success, text]).toEqual([false, expect.stringMatching(/went wrong.*Added 🏺 Pottery/)]);
    expect((await owner.query(api.assistant.thread, {}))[0]).toMatchObject({ reply: text, did: [{ text: "Added 🏺 Pottery, Mon May 20" }] });
  });

  test("no more changes in one message than can be kept for undoing them", async () => {
    const { owner } = setup();
    for (let i = 0; i < 40; i++) await add(owner, "2030-05-21", `Thing ${i}`, { note: "n".repeat(9_000) });
    const sent = model([["change_calendar", { ids: ["c1-c20"], replace_note: null }], ["change_calendar", { ids: ["c21-c40"], replace_note: null }]]);
    await say(owner);
    expect(answers(sent)).toEqual([expect.stringMatching(/^c1-c20 \| Changed 20/), expect.stringMatching(/^Error.*too much.*Nothing was saved/)]);
    expect((await calendar(owner)).filter((e) => e.note)).toHaveLength(20);
  });

  test("a change that fails partway says how many were really changed", async () => {
    const { owner } = setup();
    for (const [day, note] of [["2030-05-21", "a"], ["2030-05-22", "b".repeat(19_999)], ["2030-05-23", "c"]]) await add(owner, day, "👟 Pottery shift", { note });
    const sent = model([["change_calendar", { ids: ["c1-c3"], note: "Sick" }]]);
    await say(owner, "add sick to my three shifts");
    expect((await calendar(owner)).filter((e) => e.note?.endsWith("Sick"))).toHaveLength(1);
    expect(await lines(owner)).toEqual(["calendar: Changed 👟 Pottery shift: note added"]);
    expect(answers(sent)).toEqual([expect.stringMatching(/^Error: Note is too long.*Before that, this was saved, and nothing else:\nc1 \| Changed 👟 Pottery shift: note added \| change 1$/)]);
  });

  test("a step that is turned down is sent again without its private thinking", async () => {
    const { owner } = setup();
    const sent = model([["save_todos", { items: [{ text: "Buy clay" }] }]], "On your list.");
    const real = fetch;
    let n = 0;
    vi.stubGlobal("fetch", vi.fn((...a: Parameters<typeof fetch>) => (n++ === 1 ? Promise.resolve(new Response("", { status: 400 })) : real(...a))));
    expect((await say(owner)).text).toBe("On your list.");
    expect(JSON.stringify(sent.at(-1))).not.toContain("kept-1");
    expect(sent.at(-1)!.messages.at(-1)).toMatchObject({ role: "tool" });
  });

  test("a reply that was cut off runs none of its tools", async () => {
    const { owner } = setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ finish_reason: "length", message: { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "add_to_calendar", arguments: JSON.stringify({ items: [{ title: "Half", day: today }] }) } }] } }] })));
    expect((await say(owner)).success).toBe(false);
    expect(await calendar(owner)).toEqual([]);
  });

  test("it doesn't go round forever, and has to answer in the end", async () => {
    const { owner } = setup();
    const sent = model(...Array.from({ length: 40 }, (): Step => [["look", { at: "goals" }]]));
    const { text } = await say(owner);
    expect(sent.length).toBeLessThanOrEqual(12);
    expect(sent.at(-1)!.tool_choice).toBe("none");
    expect(text.length).toBeGreaterThan(5);
  });

  test("an answer with no words still says what was saved", async () => {
    const { owner } = setup();
    model([["save_todos", { items: [{ text: "Buy clay" }] }]], " ");
    expect((await say(owner)).text).toContain("Added Buy clay");
  });

  test("nothing at all, or far too much, never reaches the model", async () => {
    const { owner } = setup();
    model("Hi.");
    expect((await say(owner, "   ")).success).toBe(false);
    expect((await say(owner, "x".repeat(12_001))).success).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  test("a message whose answer never came is over after a few minutes", async () => {
    const { t, owner } = setup();
    await t.mutation(internal.assistant.begin, { said: "hello?", photos: 0 });
    expect(await owner.query(api.assistant.thread, {})).toMatchObject([{ said: "hello?" }]);
    expect((await owner.query(api.assistant.thread, {}))[0].reply).toBeUndefined();
    model("Hi.");
    vi.setSystemTime(NOW + 4 * 60_000);
    await say(owner, "hello again");
    const thread = await owner.query(api.assistant.thread, {});
    expect(thread[0].reply).toMatch(/never finished/);
  });
});

describe("balances he tells it", () => {
  const tell = async (owner: Owner, ...accounts: unknown[]) => {
    const sent = model([["save_accounts", { accounts }]]);
    await say(owner);
    return answers(sent)[0];
  };
  const saved = async (owner: Owner) => (await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.investmentType ?? a.type, a.balance]);

  test("one account per name and type, whichever way it is said", async () => {
    const { owner } = setup();
    expect(await tell(owner, { name: "First Bank", type: "checking", balance: 500 })).toContain("Added First Bank (checking): $500");
    expect(await tell(owner, { name: "first bank ", type: "checking", balance: 600 })).toContain("Updated First Bank (checking): $500 to $600");
    expect(await tell(owner, { name: "First Bank", balance: 700 })).toContain("Updated First Bank (checking): $600 to $700");
    expect(await tell(owner, { name: "First Bank", type: "savings", balance: 50 })).toContain("Added First Bank (savings): $50");
    expect(await tell(owner, { name: "First Bank", balance: 1 })).toContain("already have First Bank saved as checking, savings");
    expect(await saved(owner)).toEqual([["First Bank", "checking", 700], ["First Bank", "savings", 50]]);
  });

  test("anything odd about one saves none of them", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "First Bank", type: "checking", balance: 5000 });
    const good = { name: "Jar", type: "other", balance: 5 };
    for (const odd of [
      { name: "First Bank", type: "credit card", balance: 1200 }, { name: "First Bank", balance: "1200" }, { name: "First Bank", balance: null }, { name: "First Bank" },
      { name: " ", balance: 1 }, { balance: 1 }, { name: "First Bank", balance: 1, investment_type: "ira" }, { name: "First Bank", type: "checking", investmentType: "ira", balance: 1 },
      { name: "First Bank", type: "ira", balance: 1 }, { name: "First Bank", type: ["debt"], balance: 1 }, null, "First Bank $880",
    ]) {
      expect(await tell(owner, good, odd)).toMatch(/^Error/);
      expect(await saved(owner)).toEqual([["First Bank", "checking", 5000]]);
    }
  });

  test("a number is only used if it reads back as it was written", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "First Bank", type: "checking", balance: 5000 });
    for (const written of ["1e-999", "1e3", "1e999", `0.${"0".repeat(324)}1`, "1234567890123456789", "0.0000001"]) {
      const sent = model([["save_accounts", `{"accounts":[{"name":"First Bank","type":"checking","balance":${written}}]}`]]);
      await say(owner);
      expect(answers(sent)[0]).toMatch(/^Error/);
    }
    expect(await saved(owner)).toEqual([["First Bank", "checking", 5000]]);
    expect(await tell(owner, { name: "Acct 12E34", type: "savings", balance: 10.5 })).toContain("Added Acct 12E34 (savings): $10.50");
  });

  test("it asks whenever it might be the same account, and only then", async () => {
    // [saved as, said as, what happens]. Both at one bank, under one name.
    const cases: [string, string, "update" | "add" | "ask"][] = [
      ["checking", "", "update"], ["other", "", "update"], ["401k", "", "update"],
      ["checking", "checking", "update"], ["other", "other", "update"], ["401k", "401k", "update"], ["investment", "investment", "update"], ["kind other", "kind other", "update"],
      ["checking", "savings", "add"], ["checking", "401k", "add"], ["401k", "ira", "add"], ["debt", "investment", "add"],
      ["other", "debt", "ask"], ["checking", "other", "ask"], ["investment", "ira", "ask"], ["401k", "investment", "ask"], ["kind other", "ira", "ask"], ["401k", "kind other", "ask"],
    ];
    const spell = (word: string) => (!word ? {} : word === "kind other" ? { type: "investment", investmentType: "other" } : ["401k", "ira"].includes(word) ? { type: "investment", investmentType: word } : { type: word });
    for (const [was, said, outcome] of cases) {
      const { owner } = setup();
      await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", balance: 5000, ...(spell(was) as { type: "investment" }) });
      const answer = await tell(owner, { name: "Bank", balance: 70, ...spell(said) });
      expect([was, said, (await saved(owner)).map((a) => a[2])]).toEqual([was, said, outcome === "update" ? [70] : outcome === "add" ? [5000, 70] : [5000]]);
      expect(answer).toContain({ update: "Updated Bank", add: "Added Bank", ask: "I didn't save $70 for Bank" }[outcome]);
    }
  });

  test("two amounts for one account save neither, in one go or in two", async () => {
    const { owner } = setup();
    const amex = (balance: number) => ({ name: "Card", type: "debt", balance });
    expect(await tell(owner, amex(5), amex(9))).toContain("I didn't save $5 or $9 for Card. You gave both.");
    expect(await saved(owner)).toEqual([]);
    const sent = model([["save_accounts", { accounts: [amex(5)] }], ["save_accounts", { accounts: [amex(9)] }]]);
    await say(owner);
    expect(answers(sent)[1]).toMatch(/^Error.*already/);
    expect(await saved(owner)).toEqual([["Card", "debt", 5]]);
  });

  test("a debt below zero isn't saved, and one the bank sends itself is left to the bank", async () => {
    const { t, owner } = setup();
    expect(await tell(owner, { name: "Card", type: "debt", balance: -1200 })).toContain("A debt is what you owe");
    await t.run((ctx) => ctx.db.insert("bankLink", { access: "x", connectedAt: 1, checks: [], problems: [], accounts: [{ key: "k", bank: "First Bank", name: "Checking", type: "checking", balance: 8765, at: NOW }] }));
    expect(await tell(owner, { name: "First Bank", type: "checking", balance: 1 })).toContain("straight from the bank");
    expect(await saved(owner)).toEqual([]);
  });

  test("the chat shows what changed", async () => {
    const { owner } = setup();
    await tell(owner, { name: "Jar", type: "other", balance: 5 });
    expect(await lines(owner)).toEqual(["finances: Added Jar (other): $5"]);
  });
});
