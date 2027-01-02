import { api, internal } from "../../_generated/api";
import { formatDollars } from "../../bankLogic";
import { named, ownTime, sameThing, timeOf, timeText, titleWords, withTime, type EventStatus } from "../../calendarLogic";
import { addDays } from "../../memberLogic";
import { PARTS, partName, sayMiles } from "../../garageLogic";
import { GRADES, sameItem } from "../../bizLogic";
import { amount, clock, count, day, fields, flag, list, oneOf, orNone, readInput, startOf, text, type Shape } from "../shape";
import { SCOPE } from "../../mcpLogic";
import { checkLink, JOURNAL, MONEY, NOTES } from "../validate";
import { moveEnd, msAt, repeatDays, sayDay, WEEKDAYS } from "../when";
import { eventLine, look, LOOKS, STATE } from "./look";
import { picture, RULES } from "./prompt";
import type { Session } from "./session";
import { dayOf, daysOf, KINDS, type Event, type Patch, type Things } from "./things";

/**
 * Everything a connected AI can do. The descriptions are read by the AI, so they are part of how
 * well it works. Each tool gives back a line per thing saved, or says what was wrong so the AI can
 * put it right.
 */
interface Tool<I> {
  title: string;
  description: string;
  input: Shape<I>;
  /** reads: changes nothing. takesOff: something may be gone after it. Any other only adds and changes, and can be undone. */
  does?: "reads" | "takesOff";
  run(s: Session, input: I): Promise<string>;
}
/** Lets a tool's `run` know what its `input` gives. */
const tool = <I>(t: Tool<I>): Tool<unknown> => t;

const MANY = 200;
const STATES = Object.keys(STATE) as EventStatus[];
const id = text("Short name of the one to change. Leave it out for a new one", 20);
const names = (what: string) => list(text(undefined, 20), 1, 100, `Short names of ${what}, like ["c_4k2x9d0a"], exactly as they were shown`);
const notes = text("Goes under any notes that are there", NOTES);
const replace_notes = orNone(text("Only to rewrite the notes that are there. null takes them off", NOTES));
const again = flag("Only when there really is a second one of these");
const dollars = (what: string) => amount(`${what}, in dollars`, 0, MONEY);
const money = fields(
  { kind: oneOf(["income", "charge", "none"], "income comes in, charge goes out, none means it isn't about money") },
  { amount: dollars("How much") },
);

/** What changed about something, in a few words. Fields that weren't given say nothing. */
const said = (...parts: (string | false | 0 | null | undefined)[]) => parts.filter(Boolean).join(", ");
const field = (name: string, now: string | null | undefined, before?: string) => now === null ? `${name} taken off` : now !== undefined && `${name} ${before ? "changed" : "added"}`;
/** The notes as they will be. What was there only goes when they are being rewritten. */
const noted = (old: string | undefined, add?: string, instead?: string | null) =>
  add ? [instead === undefined ? old : instead, add].filter(Boolean).join("\n") : instead;
const saidNotes = (old: string | undefined, add?: string, instead?: string | null) =>
  add && instead === undefined ? "note added" : field("note", add ?? instead, old);
/** Only what was given. */
const given = <T extends object>(patch: T) => Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
const needSomething = (patch: object) => { if (!Object.keys(patch).length) throw new Error("that changes nothing. Say what should be different"); };

type CardLine = NonNullable<Things["person"]["lines"]>[number];
const cardLine = fields(
  { label: text("What the line is, like \"Paid so far\". The same label as a line that is there changes that one", 40), value: orNone(text("What it says, like \"$1,500\". null takes the line off", 80)) },
  { color: oneOf(["good", "wait", "none"], "good is green, wait is for something still owed or waited on. Left out, it stays as it is") },
);
/** The lines on someone's card with these put in, and what that did. The others stay as they are. */
function withLines(old: CardLine[] | undefined, card: ReturnType<typeof cardLine.read>[]) {
  const lines = [...(old ?? [])], did: string[] = [];
  for (const { label, value, color } of card) {
    // The page writes a line as "label: value", so this would come apart there.
    if (/[:\n]/.test(label) || value?.includes("\n")) throw new Error("a card line is one line, with no colon in its label");
    const at = lines.findIndex((l) => sameItem(l.label, label)), was = lines[at] as CardLine | undefined;
    if (value === null) {
      if (!was) throw new Error(`there is no line called ${label} on the card`);
      lines.splice(at, 1);
    } else {
      const tone = color === undefined ? was?.tone : color === "none" ? undefined : color;
      lines.splice(was ? at : lines.length, 1, { label: was?.label ?? label, value, ...(tone && { tone }) });
    }
    did.push(field(was?.label ?? label, value, was?.value) as string);
  }
  return { lines, did };
}

const LITTLE = /^(the|a|an|my|of|and|in|to|for)$/;
const mainWords = (s: string) => titleWords(s).split(" ").filter((w) => w && !LITTLE.test(w));
/** One of them says all the other does, like "Z101" and "Glazes – Z101". */
function alike(a: string, b: string): boolean {
  const [x, y] = [mainWords(a), mainWords(b)];
  return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)));
}

/** The one that is meant: by its short name, or because it is already called that. Undefined for a new one. */
async function meant<K extends "book" | "project" | "course" | "goal">(s: Session, kind: K, by: { id?: string; again?: boolean }, name?: string): Promise<Things[K] | undefined> {
  if (by.id) return (await s.only(kind, [by.id]))[0];
  if (!name) throw new Error("give the id of one to change, or a name for a new one");
  if (by.again) return undefined;
  const called = (d: Things[K]) => KINDS[kind].short(d, s.now);
  const all = await s.list(kind);
  const same = all.find((d) => sameThing(called(d), name));
  const near = same ? undefined : all.find((d) => alike(called(d), name));
  if (near) throw new Error(`${s.ref(kind, near._id)} | ${called(near)} is already there. Use its id to change it, or again: true when this is a different one`);
  return same;
}

/** "How much" for a title, with a word for which way it goes. */
const moneyText = (m: { kind: "income" | "charge" | "none"; amount?: number }) =>
  m.kind === "none" ? "not about money" : `${m.amount === undefined ? "money" : formatDollars(m.amount)} ${m.kind === "income" ? "coming in" : "going out"}`;
const pays = (r: { amount?: number; per: "hour" | "item"; from?: string }, today: string) =>
  `${r.amount === undefined ? "amount not known yet" : `${formatDollars(r.amount)} ${r.per === "hour" ? "an hour" : "each time"}`}${r.from ? ` from ${sayDay(r.from, today)}` : ""}`;

/** The job or bill that has these words already, with an amount from the same day. */
const ruleLike = async (s: Session, words: string, from?: string) => (await s.list("rule")).find((r) => r.match.toLowerCase() === words.toLowerCase() && r.from === from);

const BOOK = { want_to_read: "up next", reading: "reading", completed: "finished" } as const;
const CLASS = { not_started: "not started", in_progress: "taking it now", completed: "completed" } as const;
const ACCOUNTS = ["checking", "savings", "investment", "debt", "other"] as const;

/** The one they mean: by its name or short name, or the only one there is. */
async function theOne<K extends "car" | "biz">(s: Session, kind: K, given?: string): Promise<Things[K]> {
  const all = await s.list(kind), { many } = KINDS[kind];
  const called = (d: Things[K]) => KINDS[kind].short(d, s.now);
  if (!all.length) throw new Error(`there are no ${many} on the dashboard yet. One is added on the page`);
  if (!given) {
    if (all.length > 1) throw new Error(`say which one: ${all.map(called).join(", ")}`);
    return all[0];
  }
  const found = all.filter((d) => s.ref(kind, d._id) === given || sameThing(called(d), given));
  const near = found.length ? found : all.filter((d) => alike(called(d), given));
  if (near.length !== 1) throw new Error(`which one is "${startOf(given, 40)}"? There is ${all.map(called).join(", ")}`);
  return near[0];
}

/** For the kinds whose save doesn't say which row it made. */
async function newId(s: Session, kind: "paper", before: { _id: string }[]): Promise<string[]> {
  s.forget(kind);
  return (await s.list(kind)).filter((d) => !before.some((b) => b._id === d._id)).map((d) => d._id);
}

const PART_IDS = PARTS.map((p) => p.id);
const partsAre = PARTS.map((p) => `${p.id}: ${p.name}`).join(". ");
const which = (what: string) => text(`Which ${what}, by name. Leave it out when there is only one`, 200);
const PAPER = { have: "have it", fix: "needs fixing", need: "still needed" } as const;

export const TOOLS: Record<string, Tool<unknown>> = {
  overview: tool({
    title: "See the dashboard",
    does: "reads",
    description: "Start here, once, before anything else in a chat about their life dashboard. Gives the date and time where they are, the calendar around today, open to-dos with their lists, what counts as a job or a bill, the latest changes, and how things are done here.",
    input: fields({}, {}),
    run: async (s) => `${RULES}\n\n${await picture(s)}`,
  }),

  look: tool({
    title: "Look something up",
    does: "reads",
    description: "Look something up. You get a line for each thing, starting with the short name other tools take. Use this for searches, other days, details, balances and totals. What overview just showed doesn't need looking up.",
    input: fields(
      { at: oneOf(Object.keys(LOOKS), Object.entries(LOOKS).map(([name, l]) => `${name}: ${l.what}`).join(". ")) },
      { words: text("Only the ones with all of these words in them", 100), from: day("First day"), to: day("Last day") },
    ),
    run: (s, { at, ...query }) => look(s, at, query),
  }),

  add_to_calendar: tool({
    title: "Add to the calendar",
    description: "Put things on the calendar, all in one go. Something that is already there on that day isn't added twice.",
    input: fields({
      items: list(fields({
        title: text("One fitting emoji, then a few words, like \"🤝 Meeting with Sam\". No time or date in it"),
        day: day("The day it is on, or the first of several"),
      }, {
        last_day: day("Only when it lasts more than one day"),
        start: clock(), end: clock(),
        status: oneOf(STATES, "done if it already happened, in_progress if it is happening now. Leave it out for something ahead"),
        note: text("Details worth keeping: who, where, a confirmation number", NOTES),
        link: text("A web address", 2_000),
        money,
        repeat: fields({ every: oneOf(["day", "week", "month", "year"]) }, {
          step: count("2 for every other one", 1, 52),
          on: list(oneOf(WEEKDAYS), 1, 7, "With week: which days"),
          until: day("The last day it can be on. Without it, it goes on for a year"),
        }),
        again,
      }), 1, 40),
    }, {}),
    async run(s, { items }) {
      const there = await s.list("event");
      const already: string[] = [];
      const sets = items.flatMap(({ title, day: first, last_day, start, end, status, note, link, money, repeat, again }, i) => {
        const at = `items[${i}]`;
        if (end !== undefined && start === undefined) throw new Error(`${at} has an end, so it needs a start`);
        if (last_day && last_day < first) throw new Error(`${at}.last_day is before its day`);
        if (repeat?.on && repeat.every !== "week") throw new Error(`${at}.repeat.on only goes with every week`);
        checkLink(link);
        const days = repeat ? repeatDays(first, repeat) : [first];
        if (!days.length) throw new Error(`${at}.repeat.until is before its first day`);
        const same = (d: string) => there.find((e) => e.date <= d && (e.endDate ?? e.date) >= d && sameThing(e.title, title));
        const open = again ? days : days.filter((d) => !same(d));
        if (open.length < days.length) already.push(`Not added, because it is already there: ${eventLine(s, same(days.find(same)!)!)}${days.length > 1 ? ` and ${days.length - open.length - 1} more days` : ""}. Change that one, or use again: true for a second one.`);
        if (!open.length) return [];
        const timed = start === undefined ? title : named(title, { start, end: end === undefined || end === start ? undefined : end < start ? end + 1440 : end }, s.now.label);
        return [{ timed, status, rows: open.map((date) => ({ date, title: timed, note, link, money, ...(last_day && { endDate: moveEnd(first, date, last_day) }), ...(status && status !== "todo" && { status }) })) }];
      });
      const rows = sets.flatMap((set) => set.rows);
      if (rows.length > MANY) throw new Error(`that makes more than ${MANY} calendar items, and ${MANY} at most can go in at once. Use a nearer until`);
      if (!rows.length) return already.join("\n");
      const { ids } = await s.ctx.runMutation(internal.dashboard.addCalendarEventsBulk, { events: rows });
      const lines = sets.map(({ timed, status, rows }) => {
        const days = rows.length === 1 ? daysOf(rows[0], s.now.day) : `${rows.length} times, ${sayDay(rows[0].date, s.now.day)} to ${sayDay(rows.at(-1)!.date, s.now.day)}`;
        return s.added("event", ids.splice(0, rows.length), `Added ${said(timed, days, status && status !== "todo" && STATE[status])}`);
      });
      return [...lines, ...already].join("\n");
    },
  }),

  change_calendar: tool({
    title: "Change the calendar",
    description: "Change things on the calendar: move them, rename them, set the time, mark how they went. Whatever you leave out stays as it is. A new start keeps the length unless you give an end.",
    input: fields({ ids: names("the calendar items") }, {
      status: oneOf(STATES, "didnt_hit: started and didn't finish. skipped: never did it. cancelled: it was called off"),
      day: day("Move them to this day"),
      move_days: count("Move each by this many days. Negative is earlier", -3_660, 3_660),
      last_day: orNone(day("null makes it one day")),
      start: clock(), end: clock(),
      all_day: flag("true takes the time off"),
      title: text("The new name. No time in it"),
      note: text("Goes under the note that is there, if there is one", NOTES),
      replace_note: orNone(text("Only to rewrite the note that is there. null takes it off", NOTES)),
      link: orNone(text("null takes it off", 2_000)),
      money: orNone(money),
    }),
    async run(s, { ids, status, day: to, move_days, last_day, start, end, all_day, title, note, replace_note, link, money }) {
      const events = await s.only("event", ids);
      if (to && move_days) throw new Error("give day or move_days, not both");
      if (link) checkLink(link);
      const today = s.now.day;
      const dayFor = (e: Event) => to ?? addDays(e.date, move_days ?? 0);
      const timeFor = (e: Event) => {
        const old = ownTime(e.title) ?? timeOf({ ...e, title: "" });
        if (all_day) return null;
        if (start === undefined && end === undefined) return old;
        const from = start ?? old?.start;
        if (from === undefined) throw new Error(`${s.ref("event", e._id)} has no start time yet, so give one`);
        const until = end ?? (old?.end === undefined ? undefined : from + old.end - old.start);
        return { start: from, end: until === undefined || until === from ? undefined : until < from ? until + 1440 : until };
      };
      const titleFor = (e: Event) => {
        const time = timeFor(e), own = ownTime(e.title);
        const put = (label: string) => (title ? named(title, time, label) : withTime(e.title, time, label));
        if (all_day || start !== undefined) return put(s.now.label);
        if (end !== undefined) return put(own?.zone ?? s.now.label);
        // Only a new name: when it is stays the way it was written, unless the name comes with another time.
        const its = title ? ownTime(title) : undefined;
        const other = its?.apart && (its.start !== own?.start || (its.end !== undefined && its.end !== own.end));
        return title && own && !other ? put(own.zone) : title;
      };
      const patchOf = (e: Event): Patch<Event> => {
        const date = dayFor(e);
        if (last_day && last_day < date) throw new Error("last_day is before its day");
        return given({
          state: status,
          date: date === e.date ? undefined : date,
          endDate: last_day !== undefined ? last_day : e.endDate && date !== e.date ? moveEnd(e.date, date, e.endDate) : undefined,
          title: titleFor(e),
          note: noted(e.note, note, replace_note),
          link,
          money,
        });
      };
      needSomething(patchOf(events[0]));
      const [first] = events;
      const time = timeFor(first);
      const moved = events.length > 1 && move_days ? `moved ${Math.abs(move_days)} day${Math.abs(move_days) === 1 ? "" : "s"} ${move_days > 0 ? "later" : "earlier"}` : `moved to ${sayDay(dayFor(first), today)}`;
      const what = said(
        title && `now called ${timeOf({ title }) ? titleFor(first) : title}`,
        (to || move_days) && moved,
        last_day === null ? "one day only" : last_day && `through ${sayDay(last_day, today)}`,
        all_day ? "no set time" : (start !== undefined || end !== undefined) && time && `now ${events.length > 1 && end === undefined ? `from ${timeText(time.start)}` : timeText(time.start, time.end)}`,
        status && `marked ${STATE[status]}`,
        saidNotes(first.note, note, replace_note),
        field("link", link, first.link),
        money === null ? "money taken off" : money && moneyText(money),
      );
      return await s.change("event", events, patchOf, (changed) => `Changed ${s.called("event", changed)}: ${what}`);
    },
  }),

  save_todos: tool({
    title: "Save to-dos",
    description: "Add to-dos, or change, check off or reopen ones that are there (with id). Leaving a field out keeps it.",
    input: fields({
      items: list(fields({}, {
        id, text: text("What to get done, short", NOTES),
        list: text("One of the lists there are, whichever fits best. A new name makes a new list, so only when asked", 60),
        due: orNone(day("null for no date")),
        priority: oneOf(["low", "medium", "high"], "Only when it was said"),
        notes, replace_notes, done: flag("true checks it off, false opens it again"), again,
      }), 1, 40),
    }, {}),
    async run(s, { items }) {
      const lines: string[] = [];
      for (const { id, text, list, due, priority, notes, replace_notes, done, again } of items) {
        const dueText = due === null ? "no due date" : due && `due ${sayDay(due, s.now.day)}`;
        if (id) {
          const [todo] = await s.only("todo", [id]);
          const patch = given({ text, category: list, dueDate: due, priority, notes: noted(todo.notes, notes, replace_notes), done });
          needSomething(patch);
          const only = Object.keys(patch).length === 1 && done !== undefined;
          const what = said(text && `now ${text}`, list && `moved to ${list}`, dueText, priority && `${priority} priority`, saidNotes(todo.notes, notes, replace_notes), done !== undefined && (done ? "done" : "not done"));
          lines.push(await s.change("todo", [todo], () => patch, () => (only ? `${done ? "Checked off" : "Opened again:"} ${todo.text}` : `Changed ${todo.text}: ${what}`)));
          continue;
        }
        if (!text) throw new Error("a new to-do needs text");
        const same = again ? undefined : (await s.list("todo")).find((t) => !t.done && sameThing(t.text, text));
        if (same) {
          lines.push(`Not added, because it is already there: ${s.ref("todo", same._id)} | ${same.text}. Change that one, or use again: true for a second one.`);
          continue;
        }
        const made = await s.ctx.runMutation(api.memberData.addTodoDetailed, { text, category: list ?? "Today", dueDate: due ?? undefined, priority, notes: noted(undefined, notes, replace_notes) ?? undefined });
        if (done) await s.ctx.runMutation(api.dashboard.updateTodo, { id: made, done });
        lines.push(s.added("todo", [made], `Added ${said(text, due && dueText, done && "done")}`));
      }
      return lines.join("\n");
    },
  }),

  save_workouts: tool({
    title: "Log workouts",
    description: "Log exercise they did in Fitness, or fix one that is logged (with id). For things already done, never plans.",
    input: fields({
      items: list(fields({}, {
        id, kind: text("What it was, like running, basketball or ice skating", 100),
        day: day("The day they did it. Today when left out"),
        minutes: amount("How long. Leave it out when they didn't say", 0, 10_000),
        notes, replace_notes, again,
      }), 1, 20),
    }, {}),
    async run(s, { items }) {
      const { day: today, zone } = s.now;
      const lines: string[] = [];
      for (const { id, kind, day, minutes, notes, replace_notes, again } of items) {
        if (day && day > today) throw new Error(`${day} hasn't come yet. A plan goes on the calendar`);
        const date = id && !day ? undefined : msAt(day ?? today, 720, zone);
        if (id) {
          const [workout] = await s.only("workout", [id]);
          const patch = given({ exerciseType: kind, duration: minutes, date, notes: noted(workout.notes, notes, replace_notes) });
          needSomething(patch);
          const what = said(kind && `now ${kind}`, day && `on ${sayDay(day, today)}`, minutes !== undefined && `${minutes} min`, saidNotes(workout.notes, notes, replace_notes));
          lines.push(await s.change("workout", [workout], () => patch, () => `Changed ${s.called("workout", [workout])}: ${what}`));
          continue;
        }
        if (!kind) throw new Error("a new workout needs a kind");
        const row = { exerciseType: kind, duration: minutes ?? 0, date: date!, notes: noted(undefined, notes, replace_notes) ?? undefined };
        const same = again ? undefined : (await s.list("workout")).find((w) => sameThing(w.exerciseType, kind) && dayOf(w.date, s.now) === (day ?? today));
        if (same) {
          lines.push(`Not added, because it is already there: ${s.ref("workout", same._id)} | ${KINDS.workout.full!(same, s.now)}. Change that one, or use again: true for a second one.`);
          continue;
        }
        const made = await s.ctx.runMutation(api.dashboard.logWorkout, row);
        lines.push(s.added("workout", [made], `Added ${KINDS.workout.full!({ ...row, _id: made, _creationTime: 0 }, s.now)}`));
      }
      return lines.join("\n");
    },
  }),

  workout_plan: tool({
    title: "Set workout days",
    description: "Set which days of the week are workout days, or mark planned days as missed.",
    input: fields({}, {
      days: list(oneOf(WEEKDAYS), 0, 7, "All the workout days there are from now on"),
      missed: list(day(), 1, 31, "Days they missed"),
      not_missed: list(day(), 1, 31, "Days that are marked missed and weren't"),
    }),
    async run(s, { days, missed = [], not_missed = [] }) {
      const lines: string[] = [];
      if (days) {
        const wanted = WEEKDAYS.flatMap((name, i) => (days.includes(name) ? [i] : []));
        const said = wanted.map((i) => WEEKDAYS[i][0].toUpperCase() + WEEKDAYS[i].slice(1)).join(", ") || "none";
        lines.push(await s.change("plan", await s.list("plan"), () => ({ days: wanted }), () => `Changed your workout days: now ${said}`));
      }
      const markedOn = async (d: string) => (await s.list("missed")).filter((m) => dayOf(m.date, s.now) === d);
      for (const d of missed) {
        if ((await markedOn(d)).length) { lines.push(`${d} is already marked missed.`); continue; }
        const date = msAt(d, 0, s.now.zone);
        await s.ctx.runMutation(api.dashboard.addMissedDay, { date });
        lines.push(s.added("missed", [String(date)], `Marked ${sayDay(d, s.now.day)} as missed`));
      }
      for (const d of not_missed) {
        const marked = await markedOn(d);
        lines.push(marked.length ? await s.takeOff("missed", marked) : `${d} wasn't marked missed.`);
      }
      if (!lines.length) throw new Error("say what to change");
      return lines.join("\n");
    },
  }),

  check_in: tool({
    title: "Save a check-in",
    description: "Save how they feel, or something for their journal. There is one check-in a day, and this adds to the one that is there.",
    input: fields({}, {
      day: day("Today when left out"),
      time_of_day: oneOf(["morning", "afternoon", "night"]),
      feelings: list(oneOf(["Frustrated", "Happy", "Motivated", "Proud", "Grateful", "Anxious", "Meh", "Heavy", "Numb", "Sad", "Angry", "Lost"]), 1, 3, "The strongest first"),
      journal: text("In their own words, as they said it", JOURNAL),
      tags: list(text(undefined, 100), 1, 10, "Only when they give tags"),
    }),
    async run(s, { day, time_of_day, feelings, journal, tags }) {
      const date = day ?? s.now.day;
      if (date > s.now.day) throw new Error(`${date} hasn't come yet`);
      if (!feelings && !journal && !tags && !time_of_day) throw new Error("say what to save");
      const old = (await s.list("checkIn")).find((c) => c.date === date);
      const hour = Number(s.now.time.slice(0, 2));
      const entry = {
        timeOfDay: time_of_day ?? old?.timeOfDay ?? (date < s.now.day || hour >= 17 ? "night" as const : hour >= 12 ? "afternoon" as const : "morning" as const),
        emotions: [...new Set([...(feelings ?? []), ...(old?.emotions ?? [])])].slice(0, 3),
        // His words are only ever added to.
        journal: [old?.journal, journal].filter(Boolean).join("\n\n") || undefined,
        tags: tags || old?.tags ? [...new Set([...(old?.tags ?? []), ...(tags ?? [])])] : undefined,
      };
      if (old) return await s.change("checkIn", [old], () => given(entry), () => `Added to ${s.called("checkIn", [old])}`);
      const made = await s.ctx.runMutation(api.checkIns.add, { date, ...entry });
      return s.added("checkIn", [made], `Added your check-in for ${sayDay(date, s.now.day)}`);
    },
  }),

  save_books: tool({
    title: "Save books",
    description: "Add books to Reading, or change ones that are there: by id, or by a title that is already on the shelf.",
    input: fields({
      items: list(fields({}, {
        id, title: text(), author: text("Fill it in yourself when you know the book"),
        status: oneOf(["want_to_read", "reading", "completed"], "want_to_read when nothing was said"), notes, replace_notes, again,
      }), 1, 30),
    }, {}),
    async run(s, { items }) {
      const lines: string[] = [];
      for (const { id, title, author, status, notes, replace_notes, again } of items) {
        const book = await meant(s, "book", { id, again }, title);
        if (book) {
          // Found by its title, its author stays the way it is written there.
          const written = !id && author && book.author !== "Unknown";
          const there = `${s.ref("book", book._id)} | ${book.title} by ${book.author} is already there. Use its id to change it`;
          if (written && !mainWords(author).some((w) => mainWords(book.author).includes(w))) throw new Error(`${there}, or again: true when this is a different one`);
          const patch = given({ title: id ? title : undefined, author: written ? undefined : author, status, notes: noted(book.notes, notes, replace_notes) });
          if (written && !Object.keys(patch).length) throw new Error(there);
          needSomething(patch);
          lines.push(await s.change("book", [book], () => patch, () => `Changed ${book.title}: ${said(patch.title && `now called ${title}`, patch.author && `by ${author}`, status && BOOK[status], saidNotes(book.notes, notes, replace_notes))}`));
        } else {
          const row = { title: title!, author: author ?? "Unknown", status: status ?? "want_to_read" as const, notes: noted(undefined, notes, replace_notes) ?? undefined };
          lines.push(s.added("book", [await s.ctx.runMutation(api.dashboard.upsertBook, row)], `Added ${row.title} by ${row.author}, ${BOOK[row.status]}`));
        }
      }
      return lines.join("\n");
    },
  }),

  save_project: tool({
    title: "Save a project",
    description: "Add a project, or change one (with id).",
    input: fields({}, {
      id, name: text(), description: orNone(text("What it is. null takes it off", NOTES)),
      status: oneOf(["active", "paused", "shipped"]), revenue: dollars("All it has made so far"), notes, replace_notes, again,
    }),
    async run(s, { id, again, name, description, status, revenue, notes, replace_notes }) {
      const project = await meant(s, "project", { id, again }, name);
      if (!project) {
        const row = { name: name!, description: description ?? undefined, status: status ?? "active" as const, revenue, notes: noted(undefined, notes, replace_notes) ?? undefined };
        return s.added("project", [await s.ctx.runMutation(api.dashboard.upsertProject, row)], `Added ${row.name}, ${row.status}`);
      }
      const patch = given({ name: id ? name : undefined, description, status, revenue, notes: noted(project.notes, notes, replace_notes) });
      needSomething(patch);
      return await s.change("project", [project], () => patch, () => `Changed ${project.name}: ${said(patch.name && `now called ${name}`, status, revenue !== undefined && `${formatDollars(revenue)} made`, field("description", description, project.description), saidNotes(project.notes, notes, replace_notes))}`);
    },
  }),

  save_class: tool({
    title: "Save a class",
    description: "Add a class, or change one (with id), like when it is started or passed. Credits earned are added up from the completed classes.",
    input: fields({}, {
      id, name: text("The class, with its code if it has one"), credits: amount("Credit units", 0, 1_000),
      status: oneOf(["not_started", "in_progress", "completed"]), notes, replace_notes, again,
    }),
    async run(s, { id, again, name, credits, status, notes, replace_notes }) {
      const course = await meant(s, "course", { id, again }, name);
      if (!course) {
        if (credits === undefined) throw new Error("a new class needs its credits. Ask if they weren't given");
        const row = { name: name!, creditUnits: credits, status: status ?? "not_started" as const, notes: noted(undefined, notes, replace_notes) ?? undefined };
        return s.added("course", [await s.ctx.runMutation(api.dashboard.upsertCourse, row)], `Added ${row.name}, ${credits} credits, ${CLASS[row.status]}`);
      }
      const patch = given({ name: id ? name : undefined, creditUnits: credits, status, notes: noted(course.notes, notes, replace_notes) });
      needSomething(patch);
      return await s.change("course", [course], () => patch, () => `Changed ${course.name}: ${said(patch.name && `now called ${name}`, credits !== undefined && `${credits} credits`, status && CLASS[status], saidNotes(course.notes, notes, replace_notes))}`);
    },
  }),

  save_degree: tool({
    title: "Change the degree",
    description: "Change the numbers for the whole degree. Leaving one out keeps it. Credits earned are added up from the completed classes, so a class is what to change for those.",
    input: fields({}, {
      total: amount("Credits the degree takes", 0, 10_000),
      terms_done: count("Terms finished", 0, 1_000), terms_total: count("Terms in all", 0, 1_000),
    }),
    async run(s, { total, terms_done, terms_total }) {
      const patch = given({ totalCU: total, termsCompleted: terms_done, termsTotal: terms_total });
      needSomething(patch);
      const what = said(total !== undefined && `${total} credits in all`, terms_done !== undefined && `${terms_done} terms done`, terms_total !== undefined && `${terms_total} terms in all`);
      const [old] = await s.list("degree");
      if (old) return await s.change("degree", [old], () => patch, () => `Changed your degree: ${what}`);
      await s.ctx.runMutation(api.dashboard.setSchoolProgress, { totalCU: 0, earnedCU: 0, activeCount: 0, termsCompleted: 0, termsTotal: 0, ...patch });
      return s.added("degree", [], `Added your degree: ${what}`);
    },
  }),

  save_goal: tool({
    title: "Save a savings goal",
    description: "Add a savings goal, or change one (with id), like when money goes into it.",
    input: fields({}, {
      id, name: text(), target: orNone(dollars("What it takes to reach it. null when that isn't known")),
      saved: dollars("All that is saved for it now"), put_in: amount("Dollars just added to what is saved. Negative takes some out", -MONEY, MONEY), notes, replace_notes, again,
    }),
    async run(s, { id, again, name, target, saved, put_in, notes, replace_notes }) {
      if (saved !== undefined && put_in !== undefined) throw new Error("give saved or put_in, not both");
      const goal = await meant(s, "goal", { id, again }, name);
      const current = put_in === undefined ? saved : Math.round(((goal?.current ?? 0) + put_in) * 100) / 100;
      const amounts = said(target === null ? "no set amount" : target !== undefined && `${formatDollars(target)} to reach`, current !== undefined && `${formatDollars(current)} saved`);
      if (!goal) {
        const made = await s.ctx.runMutation(api.savingsGoals.addSavingsGoal, { name: name!, target: target ?? undefined, current, notes: noted(undefined, notes, replace_notes) ?? undefined });
        return s.added("goal", [made], `Added ${said(name, target !== null && amounts)}`);
      }
      const patch = given({ name: id ? name : undefined, target, current, notes: noted(goal.notes, notes, replace_notes) });
      needSomething(patch);
      return await s.change("goal", [goal], () => patch, () => `Changed ${goal.name}: ${said(patch.name && `now called ${name}`, amounts, saidNotes(goal.notes, notes, replace_notes))}`);
    },
  }),

  save_accounts: tool({
    title: "Save balances",
    description: "Save balances they tell you, or a new account. All of them go in one call. It updates an account with the same name, and asks when it could be more than one: pass that question on. A debt's balance is what they owe, above zero. Never guess the type.",
    input: fields({
      accounts: list(fields({ name: text(undefined, 200), balance: amount("In dollars, exactly as they said it", -MONEY, MONEY) }, {
        type: oneOf(ACCOUNTS, "Only when they said it or it is plain from the words: a credit card or a loan is debt"),
        investmentType: oneOf(["brokerage", "401k", "ira", "crypto", "other"], "Only with the type investment"),
      }), 1, 25),
    }, {}),
    async run(s, { accounts }) {
      for (const a of accounts) {
        if (a.investmentType && a.type !== "investment") throw new Error("investmentType only goes with the type investment");
      }
      const lines = await s.ctx.runMutation(internal.dashboard.upsertAccountsFromDump, { accounts });
      return lines.map((line) => {
        const how = line.startsWith("Added ") ? "added" : line.startsWith("Updated ") && "changed";
        return how ? s.saved({ app: "finances", kind: "account", how, ids: [], text: line }) : line;
      }).join("\n");
    },
  }),

  save_job_or_bill: tool({
    title: "Save a job or bill",
    description: "Add a job or a bill, or change one (with id). Every calendar item with its words in the title counts for it. For a raise or a new price give the new amount and from, the day it starts: earlier days keep the old amount.",
    input: fields({}, {
      id, kind: oneOf(["income", "charge"], "income for a job, charge for a bill"), name: text("What to call it", 200),
      words: text("The words a calendar title has when it is this one, like \"pottery shift\"", 200),
      amount: dollars("What it pays or costs. Leave it out when it isn't known"), per: oneOf(["hour", "item"], "Paid by the hour, or the same each time"),
      from: day("The day this amount starts"),
    }),
    async run(s, { id, kind, name, words, amount, per, from }) {
      const today = s.now.day;
      if (id) {
        let [rule] = await s.only("rule", [id]);
        // The same amount from another day only puts the day right, unless there was another amount in between.
        const between = (day?: string) => !!day && (day > rule.from!) !== (day > from!);
        const moves = rule.from && from && amount === rule.amount && !(await s.list("rule")).some((r) => r._id !== rule._id && r.match.toLowerCase() === rule.match.toLowerCase() && between(r.from));
        if (from && amount !== undefined && from !== rule.from && !moves) {
          const next = { kind: kind ?? rule.kind, name: name ?? rule.name, match: words ?? rule.match, per: per ?? rule.per, amount, from };
          const set = await ruleLike(s, next.match, from);
          if (!set) return s.added("rule", [await s.ctx.runMutation(api.money.saveRule, next)], `Added ${next.name}: ${pays(next, today)}`);
          // There is a new amount from that day already. Of two, only one would count.
          rule = set;
        }
        const patch = given({ kind, name, match: words, amount, per, from });
        needSomething(patch);
        const amounts = (amount !== undefined || per || from) && pays({ ...rule, ...patch }, today);
        return await s.change("rule", [rule], () => patch, () => `Changed ${rule.name}: ${said(name && `now called ${name}`, amounts, words && `for titles with "${words}"`, kind && (kind === "income" ? "a job" : "a bill"))}`);
      }
      if (!kind || !name || !words) throw new Error("a new one needs its kind, name and words");
      if (kind === "income" && !per) throw new Error("say per: hour or item");
      const same = await ruleLike(s, words, from);
      if (same) throw new Error(`${s.ref("rule", same._id)} | ${same.name} already has those words. Change that one by its id`);
      const rule = { kind, name, match: words, per: per ?? "item" as const, amount, from };
      return s.added("rule", [await s.ctx.runMutation(api.money.saveRule, rule)], `Added ${name}: ${pays(rule, today)}`);
    },
  }),

  pause_repeating: tool({
    title: "Pause something that repeats",
    description: "Give a weekly show or series a break, which takes its coming days off the calendar until it is back, or bring it back. Look at repeating for its id.",
    input: fields({ id: text("Its short name", 20), paused: flag("true for a break, false when it is back") }, {}),
    async run(s, { id, paused }) {
      const [series] = await s.only("series", [id]);
      if (series.active === !paused) return `${series.title} is already ${paused ? "on a break" : "on"}.`;
      return await s.change("series", [series], () => ({ active: !paused }), () => `Changed ${series.title}: ${paused ? "on a break" : "back on"}`);
    },
  }),

  save_car_work: tool({
    title: "Save work on a car",
    description: "Log something done to a car in the Garage, like an oil change or new tires, or fix one that is logged (with id). For work already done, never plans.",
    input: fields({}, {
      id, car: which("car"), title: text("What was done, short"), day: day("The day it was done"),
      parts: list(oneOf(PART_IDS), 1, 20, `Every part it was for. ${partsAre}`),
      miles: orNone(amount("What the odometer said. Leave it out when it wasn't said", 0, 2_000_000)), about: flag("true when that mileage is an estimate"),
      cost: orNone(amount("What it cost in all, in dollars", 0, 1_000_000)), shop: orNone(text("Where it was done")),
      charge_on_calendar: flag("true also puts the cost on the calendar that day, as money going out. For something they just paid, not for old records"),
      notes, replace_notes, again,
    }),
    async run(s, { id, car, title, day, parts, miles, about, cost, shop, charge_on_calendar, notes, replace_notes, again }) {
      const today = s.now.day;
      if (day && day > today) throw new Error(`${day} hasn't come yet. A plan goes on the calendar`);
      const what = (old?: Things["work"]) => said(
        old && title && `now called ${title}`, old && day && `on ${sayDay(day, today)}`, old && parts && parts.map(partName).join(" and "),
        miles === null ? "mileage taken off" : miles !== undefined && `at ${sayMiles({ miles, about: about ?? old?.about })}`,
        cost === null ? "cost taken off" : cost !== undefined && formatDollars(cost), shop === null ? "shop taken off" : shop, old && saidNotes(old.notes, notes, replace_notes));
      const lines: string[] = [];
      let done: { title: string; date: string };
      if (id) {
        const [work] = await s.only("work", [id]);
        const patch = given({ title, date: day, parts, miles, about: miles === undefined ? about : !!about || null, cost, shop, notes: noted(work.notes, notes, replace_notes) });
        if (Object.keys(patch).length || !charge_on_calendar) {
          needSomething(patch);
          lines.push(await s.change("work", [work], () => patch, () => `Changed ${work.title}: ${what(work) || "mileage marked"}`));
        }
        done = { title: title ?? work.title, date: day ?? work.date };
        if (cost === undefined) cost = work.cost;
      } else {
        const its = await theOne(s, "car", car);
        if (!title || !day || !parts) throw new Error("a new one needs its title, day and parts");
        const same = again ? undefined : (await s.list("work")).find((w) => w.car === its._id && w.date === day && (sameThing(w.title, title) || alike(w.title, title)));
        if (same) throw new Error(`${s.ref("work", same._id)} | ${same.title} is already there on that day. Change that one, or use again: true for a second one`);
        const made = await s.ctx.runMutation(api.garage.saveWork, { car: its._id, title, date: day, parts, miles, about, cost, shop, notes: noted(undefined, notes, replace_notes) });
        lines.push(s.added("work", [made], `Added ${said(title, sayDay(day, today), `on ${its.name}`, what())}`));
        done = { title, date: day };
      }
      if (charge_on_calendar) {
        if (!cost) throw new Error("the calendar needs a cost to show");
        const there = (await s.list("event")).find((e) => e.date === done.date && e.money?.kind === "charge" && (e.money.amount === cost || alike(e.title, done.title)));
        if (there) lines.push(`Not added to the calendar, because it is already there: ${eventLine(s, there)}`);
        else {
          const row = { date: done.date, title: `🚗 ${done.title}`, status: "done" as const, money: { kind: "charge" as const, amount: cost } };
          const { ids } = await s.ctx.runMutation(internal.dashboard.addCalendarEventsBulk, { events: [row] });
          lines.push(s.added("event", ids, `Added ${said(row.title, sayDay(done.date, today), moneyText(row.money))}`));
        }
      }
      return lines.join("\n");
    },
  }),

  log_miles: tool({
    title: "Log the odometer",
    description: "Log what a car's odometer says. A reading that was wrong is taken off with remove, then logged again.",
    input: fields({ miles: amount("What it says", 0, 2_000_000) }, {
      car: which("car"), day: day("Today when left out"), up_to: amount("Only when it is somewhere between miles and this", 0, 2_000_000), about: flag("true for an estimate, not read off the dash"),
    }),
    async run(s, { miles, car, day, up_to, about }) {
      const date = day ?? s.now.day;
      if (date > s.now.day) throw new Error(`${date} hasn't come yet`);
      const its = await theOne(s, "car", car);
      if ((await s.list("miles")).some((m) => m.car === its._id && m.date === date && m.miles === miles && m.upTo === up_to)) return "That is already logged.";
      const made = await s.ctx.runMutation(api.garage.saveMiles, { car: its._id, date, miles, upTo: up_to, about });
      return s.added("miles", [made], `Added ${sayMiles({ miles, upTo: up_to, about })} on ${its.name}, ${sayDay(date, s.now.day)}`);
    },
  }),

  save_car_plan: tool({
    title: "Set when a car part is due",
    description: "Set when one part of a car is due next, flag it as needing work, or save what it should cost. Whatever is left out stays. null takes it off. Never make up an interval: use what they or a mechanic said.",
    input: fields({ part: oneOf(PART_IDS, partsAre) }, {
      car: which("car"), every_miles: orNone(amount("Due again this many miles after it was last done", 1, 2_000_000)), every_months: orNone(count("Due again this many months after", 1, 600)),
      at_miles: orNone(amount("Due when the odometer gets here", 1, 2_000_000)), flagged_on: orNone(day("The day someone said it needs doing")),
      cost_low: orNone(amount("What it should cost, in dollars", 0, 1_000_000)), cost_high: orNone(amount("The most it should cost", 0, 1_000_000)), note: orNone(text(undefined, 2_000)),
    }),
    async run(s, { part, car, every_miles, every_months, at_miles, flagged_on, cost_low, cost_high, note }) {
      const its = await theOne(s, "car", car);
      const patch = given({ everyMiles: every_miles, everyMonths: every_months, atMiles: at_miles, setOn: at_miles === undefined ? undefined : at_miles === null ? null : s.now.day, flaggedOn: flagged_on, costLow: cost_low, costHigh: cost_high, note });
      needSomething(patch);
      const miles = (n: number) => sayMiles({ miles: n });
      const what = said(
        every_miles === null ? "no set miles" : every_miles && `every ${miles(every_miles)}`, every_months === null ? "no set months" : every_months && `every ${every_months} months`,
        at_miles === null ? "no due mileage" : at_miles && `due at ${miles(at_miles)}`, flagged_on === null ? "flag taken off" : flagged_on && `flagged ${sayDay(flagged_on, s.now.day)}`,
        (cost_low !== undefined || cost_high !== undefined) && "cost changed", field("note", note));
      const old = (await s.list("carPlan")).find((p) => p.car === its._id && p.part === part);
      const name = `when ${partName(part).toLowerCase()} is due`;
      if (old) return await s.change("carPlan", [old], () => patch, () => `Changed ${name}: ${what}`);
      return s.added("carPlan", [await s.ctx.runMutation(api.garage.savePlan, { car: its._id, part, ...patch })], `Set ${name}: ${what}`);
    },
  }),

  save_next_step: tool({
    title: "Save a next step for a business",
    description: "Add what to do next for one of their businesses, or change it or check it off (with id). A thing to get done that isn't about a business is a to-do.",
    input: fields({}, { id, business: which("business"), title: text("What to do, short", 120), done: flag("true checks it off, false opens it again"), notes: text("Goes under any note that is there", 2_000), replace_notes: orNone(text("Only to rewrite the note. null takes it off", 2_000)), again }),
    async run(s, { id, business, title, done, notes, replace_notes, again }) {
      if (id) {
        const [move] = await s.only("move", [id]);
        const patch = given({ title, note: noted(move.note, notes, replace_notes), doneAt: done === undefined ? undefined : done ? Date.now() : null });
        needSomething(patch);
        return await s.change("move", [move], () => patch, () => `Changed ${move.title}: ${said(title && `now ${title}`, done !== undefined && (done ? "done" : "not done"), saidNotes(move.note, notes, replace_notes))}`);
      }
      if (!title) throw new Error("a new one needs a title");
      const biz = await theOne(s, "biz", business);
      const same = again ? undefined : (await s.list("move")).find((m) => m.biz === biz._id && !m.doneAt && sameThing(m.title, title));
      if (same) return `Not added, because it is already there: ${s.ref("move", same._id)} | ${same.title}.`;
      const made = await s.ctx.runMutation(api.biz.saveMove, { biz: biz._id, title, note: noted(undefined, notes, replace_notes), done });
      return s.added("move", [made], `Added ${said(title, `for ${biz.name}`, done && "done")}`);
    },
  }),

  save_person: tool({
    title: "Save a person or company in Business",
    description: "Add someone one of their businesses deals with, like a client, supplier or buyer, or change one (with id). Whatever is left out stays. null takes it off. When a client pays, change the lines on their card that say what is paid and what is left.",
    input: fields({}, {
      id, business: which("business"), name: text(undefined, 120), what: orNone(text("What they are to the business, in a few words", 80)), hint: orNone(text("One short line to remember them by", 80)),
      about: orNone(text("More about them", 600)), link: orNone(text("Their web address", 2_000)), pays: orNone(flag("true when money comes from them")),
      card: list(cardLine, 1, 16, "Lines on their card to add, change or take off, like what they have paid and what is left. Only the ones that change: the others stay"), again,
    }),
    async run(s, { id, business, again, card, ...rest }) {
      const { name } = rest;
      if (id) {
        const [person] = await s.only("person", [id]);
        const { lines, did } = withLines(person.lines, card ?? []);
        const patch = given({ ...rest, lines: card && lines });
        needSomething(patch);
        return await s.change("person", [person], () => patch, () => `Changed ${person.name}: ${said(name && `now called ${name}`, field("what they are", rest.what, person.what), field("hint", rest.hint, person.hint), field("about", rest.about, person.about), field("link", rest.link, person.link), rest.pays !== undefined && (rest.pays ? "pays" : "doesn't pay"), ...did)}`);
      }
      if (!name) throw new Error("a new one needs a name");
      const biz = await theOne(s, "biz", business);
      const same = again ? undefined : (await s.list("person")).find((p) => p.biz === biz._id && alike(p.name, name));
      if (same) throw new Error(`${s.ref("person", same._id)} | ${same.name} is already there. Use its id to change it, or again: true when this is a different one`);
      return s.added("person", [await s.ctx.runMutation(api.biz.savePerson, { biz: biz._id, ...given(rest), ...(card && { lines: withLines(undefined, card).lines }) })], `Added ${name} to ${biz.name}`);
    },
  }),

  save_paper: tool({
    title: "Save a business paper",
    description: "Keep track of a license, permit, contract or other paper one of their businesses has or needs, or change one (with id). The file itself is added on the page.",
    input: fields({}, {
      id, business: which("business"), title: text("What it is", 120), state: oneOf(["have", "fix", "need"], "have: they have it. fix: something about it has to be put right. need: they don't have it yet"),
      hint: orNone(text("A few words under its name", 80)), notes: text("Goes under any note that is there", 2_000), replace_notes: orNone(text("Only to rewrite the note. null takes it off", 2_000)),
    }),
    async run(s, { id, business, title, state, hint, notes, replace_notes }) {
      if (id) {
        const [paper] = await s.only("paper", [id]);
        const patch = given({ title, state, hint, note: noted(paper.note, notes, replace_notes) });
        needSomething(patch);
        return await s.change("paper", [paper], () => patch, () => `Changed ${paper.title}: ${said(title && `now called ${title}`, state && PAPER[state], field("hint", hint, paper.hint), saidNotes(paper.note, notes, replace_notes))}`);
      }
      if (!title) throw new Error("a new one needs a title");
      const biz = await theOne(s, "biz", business), before = await s.list("paper");
      const same = before.find((p) => p.biz === biz._id && sameThing(p.title, title));
      if (same) throw new Error(`${s.ref("paper", same._id)} | ${same.title} is already there. Use its id to change it`);
      const saved = await s.ctx.runMutation(api.biz.savePaper, { biz: biz._id, title, state, hint, note: noted(undefined, notes, replace_notes) });
      if (!saved.ok) throw new Error("it couldn't be saved");
      return s.added("paper", await newId(s, "paper", before), `Added ${said(title, `for ${biz.name}`, PAPER[state ?? "need"])}`);
    },
  }),

  save_phone: tool({
    title: "Save a phone being flipped",
    description: "Add a phone they bought to sell on, or change one (with id), like when it is sold. null takes a field off.",
    input: fields({}, {
      id, business: which("business"), model: text("As the buyers' price lists write it, like \"iPhone 14 Pro\". Look at business to see how", 120), grade: oneOf(GRADES, "Its condition"),
      storage: orNone(text("Like 256 GB", 40)), paid: orNone(dollars("What they paid for it")), bought_on: orNone(day()), sold_for: orNone(dollars("What it sold for")), sold_on: orNone(day("Leave it out while they still have it")),
      sold_to: orNone(text(undefined, 120)), notes, replace_notes,
    }),
    async run(s, { id, business, model, grade, storage, paid, bought_on, sold_for, sold_on, sold_to, notes, replace_notes }) {
      const today = s.now.day;
      if ((bought_on && bought_on > today) || (sold_on && sold_on > today)) throw new Error("that day hasn't come yet");
      const more = { model, grade, storage, paid, boughtOn: bought_on, soldFor: sold_for, soldOn: sold_on, soldTo: sold_to };
      const what = said(grade, storage, paid != null && `${formatDollars(paid)} paid`, sold_on === null ? "not sold" : sold_on && `sold ${sayDay(sold_on, today)}`, sold_for != null && `for ${formatDollars(sold_for)}`, sold_to && `to ${sold_to}`);
      if (id) {
        const [phone] = await s.only("phone", [id]);
        const patch = given({ ...more, notes: noted(phone.notes, notes, replace_notes) });
        needSomething(patch);
        return await s.change("phone", [phone], () => patch, () => `Changed ${phone.model}: ${said(model && `now ${model}`, what, saidNotes(phone.notes, notes, replace_notes)) || "details taken off"}`);
      }
      if (!model) throw new Error("a new one needs its model");
      const flips = (await s.list("biz")).filter((b) => b.kind === "flip");
      const biz = business || flips.length !== 1 ? await theOne(s, "biz", business) : flips[0];
      return s.added("phone", [await s.ctx.runMutation(api.biz.savePhone, { biz: biz._id, ...given(more), notes: noted(undefined, notes, replace_notes) })], `Added ${said(model, what)}`);
    },
  }),

  remove: tool({
    title: "Take things off",
    does: "takesOff",
    description: "Take things off the dashboard: calendar items, to-dos, projects, goals, jobs and bills, accounts, car jobs, mileage readings, and people, papers, next steps and phones in Business. Only when they clearly ask for it. Everything that goes, goes in one call.",
    input: fields({ ids: names("what goes") }, { confirmed: flag("Only for more than 10 things, and only after they answered yes to exactly these") }),
    async run(s, { ids, confirmed }) {
      const picked = await s.pick(ids);
      const fixed = picked.find((p) => !KINDS[p.kind].remove);
      if (fixed) throw new Error(`${KINDS[fixed.kind].many} can't be taken off from here`);
      s.checkMany(picked.length, confirmed);
      // A few are listed one by one, so that any of them can come back alone.
      if (picked.length <= 10) {
        const lines: string[] = [];
        for (const { kind, d } of picked) lines.push(await s.takeOff(kind, [d]));
        return lines.join("\n");
      }
      const kinds = [...new Set(picked.map((p) => p.kind))];
      const lines: string[] = [];
      for (const kind of kinds) lines.push(await s.takeOff(kind, picked.flatMap((p) => (p.kind === kind ? [p.d] : [])) as Things[typeof kind][]));
      return lines.join("\n");
    },
  }),

  undo: tool({
    title: "Undo changes",
    does: "takesOff",
    description: "Put changes back the way they were: what was changed goes back, what was taken off returns, what was added goes away. What was changed after it stays. It works for changes any connected AI made, in any chat. Each has a number, which look at changes lists too.",
    input: fields({ changes: list(count("The number after \"change\"", 1, 10_000_000), 1, 100) }, {}),
    async run(s, { changes }) {
      const lines: string[] = [];
      // Newest first, so changes on top of each other come off in order.
      for (const n of [...new Set(changes)].sort((a, b) => b - a)) lines.push(await s.undo(n));
      return lines.join("\n");
    },
  }),
};

/** The tools as an AI is told about them. */
export const TOOL_LIST = Object.entries(TOOLS).map(([name, { title, description, input, does }]) => {
  const securitySchemes = [{ type: "oauth2", scopes: [SCOPE] }];
  return {
    name, title, description, inputSchema: input.json,
    annotations: { title, readOnlyHint: does === "reads", destructiveHint: does === "takesOff", idempotentHint: does === "reads", openWorldHint: false },
    securitySchemes, _meta: { securitySchemes },
  };
});

/** Uses a tool and gives what the AI hears back. A mistake is told to it, so it can put it right. */
export async function useTool(s: Session, by: string, name: string, written: string): Promise<{ text: string; failed: boolean }> {
  let text: string, failed = false;
  try {
    if (!Object.hasOwn(TOOLS, name)) throw new Error(`there is no tool called ${startOf(name, 60)}`);
    text = await TOOLS[name].run(s, readInput(TOOLS[name].input, written));
  } catch (e) {
    const why = startOf((e instanceof Error ? e.message : "it didn't work").split("\n")[0].replace(/^(Uncaught )?(Error: )+/, ""), 600);
    const saved = s.lines();
    text = `Error: ${why}. ${saved.length ? `Before that, this was saved, and nothing else:\n${saved.join("\n")}` : "Nothing was saved by this call."}`;
    failed = true;
  }
  try {
    return { text: await s.note(by, text), failed };
  } catch {
    // It is on the dashboard all the same, so the AI has to hear that and not try it again.
    return { text: `${text.replace(/ \| change \u0000\d+\u0000/g, "")}\nThis was saved, but it couldn't be put in the list of changes, so undo can't take it back.`, failed };
  }
}
