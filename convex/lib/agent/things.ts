import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import type { FunctionReturnType } from "convex/server";
import { liveName, type LiveAccount } from "../../bankLogic";
import { asStatus, bareTitle, eventStatus, type EventStatus } from "../../calendarLogic";
import { partName, sayMiles } from "../../garageLogic";
import { addDays } from "../../memberLogic";
import { nowIn, sayDay, type Now } from "../when";
import * as apart from "./apart";

/** Changed fields. Null takes one off. */
export type Patch<D> = { [K in keyof D]?: D[K] | null };

/**
 * One kind of thing on the dashboard, and the functions that already read and save it. Every kind
 * can write its old fields back, which is what makes "undo that" exact.
 */
export interface Kind<D extends { _id: string }> {
  /** The app it is in, as the page names it. */
  app: "calendar" | "todos" | "fitness" | "checkin" | "reading" | "projects" | "school" | "finances" | "garage" | "business";
  /** Starts the short names an AI uses, like c_4k2x9d0a. */
  letter: string;
  many: string;
  list(ctx: ActionCtx): Promise<D[]>;
  /** What to call it, and what to call it when the day or amount matters too. */
  short(d: D, now: Now): string;
  full?(d: D, now: Now): string;
  write?(ctx: ActionCtx, d: D, patch: Patch<D>, now: Now): Promise<unknown>;
  /** Days that change by themselves when another field does, so they are kept, and put back, along with it. */
  dates?: { [F in keyof D]?: (keyof D)[] };
  /** Fields that only make sense together, like the first and the last day. They are put back as one, or not at all. */
  whole?: (keyof D)[][];
  /** Takes one change out of a field that was changed again after it (apart.ts). Without one, such a field stays as it is. */
  apart?: { [F in keyof D]?: (was: D[F] | null, made: D[F] | null, now: D[F] | null) => D[F] | null | undefined };
  remove?(ctx: ActionCtx, d: D): Promise<unknown>;
  /** Back on the dashboard as it was. Gives the id it has now. */
  restore?(ctx: ActionCtx, d: D): Promise<string>;
}

export type Event = Doc<"calendarEvents"> & { state: EventStatus };
export type Bank = LiveAccount & { _id: string };

type Garage = FunctionReturnType<typeof api.garage.getGarage>;
type Business = FunctionReturnType<typeof api.biz.getAll>;

/** Everything an AI can work with. */
export interface Things {
  event: Event;
  todo: Doc<"todos">;
  workout: Doc<"workouts">;
  missed: { _id: string; date: number };
  plan: { _id: string; days: number[] };
  checkIn: Doc<"checkIns">;
  book: Doc<"books">;
  project: Omit<Doc<"projects">, "shot"> & { picture?: { wide: string; tall: string } };
  course: Doc<"courses">;
  degree: Doc<"schoolProgress">;
  goal: Doc<"savingsGoals">;
  rule: Doc<"moneyRules">;
  account: Doc<"accounts">;
  bank: Bank;
  series: Doc<"recurringEvents">;
  car: Garage["cars"][number];
  work: Garage["work"][number];
  miles: Garage["miles"][number];
  carPlan: Garage["plans"][number];
  biz: Business["businesses"][number];
  person: Business["people"][number];
  paper: Business["papers"][number];
  move: Business["moves"][number];
  phone: Business["phones"][number];
}
export type KindName = keyof Things;

/** `d` as it will be with `patch` on top, without the fields that were taken off. */
const merged = <D extends object>(d: D, patch: Patch<D>) => Object.fromEntries(Object.entries({ ...d, ...patch }).filter(([, v]) => v !== null)) as D;
/** Everything he put in, without what the database adds. */
const row = <D extends { _id: string; _creationTime: number }>({ _id, _creationTime, ...rest }: D) => rest;
/** For the functions where an empty text clears a field. */
const orEmpty = (value: string | null | undefined) => (value === null ? "" : value);

export const capital = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
export const daysOf = (e: { date: string; endDate?: string }, today: string) =>
  e.endDate && e.endDate > e.date ? `${sayDay(e.date, today)} to ${sayDay(e.endDate, today)}` : sayDay(e.date, today);
/** The day a workout was, where he is. */
export const dayOf = (at: number, now: Now) => nowIn(now.zone, at).day;

/** Anything in Business goes off the page, and comes back, the same way. */
const offAndOn = <D extends { _id: Id<"bizPeople" | "bizPapers" | "bizMoves" | "bizPhones"> }>() => ({
  remove: (ctx: ActionCtx, { _id: id }: D) => ctx.runMutation(api.biz.setGone, { id, gone: true }),
  restore: async (ctx: ActionCtx, { _id: id }: D): Promise<string> => { await ctx.runMutation(api.biz.setGone, { id, gone: false }); return id; },
});

export const KINDS: { [K in KindName]: Kind<Things[K]> } = {
  event: {
    app: "calendar", letter: "c", many: "calendar items",
    list: async (ctx) => (await ctx.runQuery(api.dashboard.getCalendarEvents, {})).map((e) => ({ ...e, state: eventStatus(e) })),
    short: (e) => bareTitle(e.title),
    full: (e, now) => `${e.title}, ${daysOf(e, now.day)}`,
    whole: [["date", "endDate"]],
    apart: { title: apart.title as (...titles: (string | null)[]) => string, note: apart.lines },
    async write(ctx, { _id: id }, { state, date, endDate, title, note, link, money }) {
      const fields = { date: date ?? undefined, title: title ?? undefined, endDate: orEmpty(endDate), note: orEmpty(note), link: orEmpty(link), money };
      if (Object.values(fields).some((f) => f !== undefined)) await ctx.runMutation(api.dashboard.updateCalendarEvent, { id, ...fields });
      if (state) await ctx.runMutation(api.dashboard.setCalendarEventStatus, { id, status: state });
    },
    remove: (ctx, { _id: id }) => ctx.runMutation(api.dashboard.deleteCalendarEvent, { id }),
    restore: (ctx, { state, ...e }) => ctx.runMutation(internal.changes.putBack, { thing: { table: "calendarEvents", row: { ...row(e), ...asStatus(state) } } }),
  },
  todo: {
    app: "todos", letter: "t", many: "to-dos",
    list: (ctx) => ctx.runQuery(api.dashboard.getTodos, {}),
    short: (t) => t.text,
    dates: { done: ["completedAt"] },
    // One that is put back to no priority shows as medium.
    apart: { notes: apart.lines, priority: (was, made, now) => (made === null && now === "medium" ? was : undefined) },
    async write(ctx, { _id: id }, { text, category, done, completedAt, dueDate, priority, notes }) {
      if (text || category || done != null) await ctx.runMutation(api.dashboard.updateTodo, { id, text: text ?? undefined, category: category ?? undefined, done: done ?? undefined, completedAt });
      // One with no priority shows as medium, and there is no taking it off again.
      if (dueDate !== undefined || priority !== undefined || notes !== undefined) await ctx.runMutation(api.memberData.setTodoMeta, { id, dueDate, notes, priority: priority === null ? "medium" : priority });
    },
    remove: (ctx, { _id: id }) => ctx.runMutation(api.dashboard.deleteTodo, { id }),
    restore: (ctx, t) => ctx.runMutation(internal.changes.putBack, { thing: { table: "todos", row: row(t) } }),
  },
  workout: {
    app: "fitness", letter: "w", many: "workouts",
    list: (ctx) => ctx.runQuery(internal.dashboard.getAllWorkouts, {}),
    short: (w) => capital(w.exerciseType),
    full: (w, now) => `${capital(w.exerciseType)}, ${sayDay(dayOf(w.date, now), now.day)}${w.duration ? `, ${w.duration} min` : ""}`,
    apart: { notes: apart.lines },
    write: (ctx, { _id: id }, { exerciseType, duration, date, notes }) =>
      ctx.runMutation(internal.dashboard.updateWorkout, { id, exerciseType: exerciseType ?? undefined, duration: duration ?? undefined, date: date ?? undefined, notes: orEmpty(notes) }),
  },
  missed: {
    app: "fitness", letter: "m", many: "missed days",
    list: async (ctx) => (await ctx.runQuery(api.dashboard.getWorkoutMissedDays, {})).map((date) => ({ _id: String(date), date })),
    short: (m, now) => `the missed workout on ${sayDay(dayOf(m.date, now), now.day)}`,
    remove: (ctx, { date }) => ctx.runMutation(api.dashboard.removeMissedDay, { date }),
    restore: async (ctx, { _id, date }) => { await ctx.runMutation(api.dashboard.addMissedDay, { date }); return _id; },
  },
  plan: {
    app: "fitness", letter: "n", many: "workout days",
    list: async (ctx) => [{ _id: "plan", days: await ctx.runQuery(api.dashboard.getWorkoutSchedule, {}) }],
    short: () => "your workout days",
    apart: { days: (...all) => apart.items(...all).sort((a, b) => a - b) },
    write: (ctx, d, patch) => ctx.runMutation(internal.dashboard.setWorkoutSchedule, { scheduleDays: merged(d, patch).days }),
  },
  checkIn: {
    app: "checkin", letter: "d", many: "check-ins",
    list: (ctx) => ctx.runQuery(api.checkIns.list, {}),
    short: (c, now) => `your check-in for ${sayDay(c.date, now.day)}`,
    apart: { journal: apart.lines, emotions: (...all) => apart.items(...all).slice(0, 3), tags: apart.items },
    write(ctx, d, patch) {
      const { date, timeOfDay, emotions, journal, tags } = merged(d, patch);
      return ctx.runMutation(api.checkIns.add, { date, timeOfDay, emotions, journal, tags });
    },
  },
  book: {
    app: "reading", letter: "b", many: "books",
    list: (ctx) => ctx.runQuery(api.dashboard.getBooks, {}),
    short: (b) => b.title,
    dates: { status: ["startDate", "completedDate"] },
    apart: { notes: apart.lines },
    write(ctx, d, patch) {
      const { _id: id, title, author, status, notes } = merged(d, patch);
      return ctx.runMutation(api.dashboard.upsertBook, { id, title, author, status, notes, startDate: patch.startDate, completedDate: patch.completedDate });
    },
  },
  project: {
    app: "projects", letter: "p", many: "projects",
    list: (ctx) => ctx.runQuery(api.dashboard.getProjects, {}),
    short: (p) => p.name,
    apart: { notes: apart.lines },
    write(ctx, d, patch) {
      const { _id: id, name, description, status, revenue, notes } = merged(d, patch);
      return ctx.runMutation(api.dashboard.upsertProject, { id, name, description, status, revenue, notes });
    },
    remove: (ctx, { _id: id }) => ctx.runMutation(api.dashboard.deleteProject, { id }),
    // Its own picture was deleted with it, so it comes back with a stock one.
    restore: (ctx, { picture: _gone, ...p }) => ctx.runMutation(internal.changes.putBack, { thing: { table: "projects", row: row(p) } }),
  },
  course: {
    app: "school", letter: "k", many: "classes",
    list: (ctx) => ctx.runQuery(api.dashboard.getCourses, {}),
    short: (c) => c.name,
    dates: { status: ["startDate", "completedDate"] },
    apart: { notes: apart.lines },
    write(ctx, d, patch) {
      const { _id: id, name, creditUnits, status, notes } = merged(d, patch);
      return ctx.runMutation(api.dashboard.upsertCourse, { id, name, creditUnits, status, notes, startDate: patch.startDate, completedDate: patch.completedDate });
    },
  },
  degree: {
    app: "school", letter: "n", many: "degrees",
    list: async (ctx) => [(await ctx.runQuery(api.dashboard.getSchoolProgress, {})) ?? []].flat(),
    short: () => "your degree",
    write(ctx, d, patch) {
      const { totalCU, earnedCU, activeCount, termsCompleted, termsTotal } = merged(d, patch);
      return ctx.runMutation(api.dashboard.setSchoolProgress, { totalCU, earnedCU, activeCount, termsCompleted, termsTotal });
    },
  },
  goal: {
    app: "finances", letter: "g", many: "goals",
    list: (ctx) => ctx.runQuery(api.savingsGoals.getSavingsGoals, {}),
    short: (g) => g.name,
    apart: { notes: apart.lines },
    write: (ctx, { _id: id }, { name, target, current, notes }) => ctx.runMutation(api.savingsGoals.updateSavingsGoal, { id, name: name ?? undefined, target, current: current ?? undefined, notes }),
    remove: (ctx, { _id: id }) => ctx.runMutation(api.savingsGoals.deleteSavingsGoal, { id }),
    restore: (ctx, g) => ctx.runMutation(internal.changes.putBack, { thing: { table: "savingsGoals", row: row(g) } }),
  },
  rule: {
    app: "finances", letter: "j", many: "jobs and bills",
    list: (ctx) => ctx.runQuery(api.money.getRules, {}),
    short: (r) => r.name,
    whole: [["amount", "per", "from"]],
    write(ctx, d, patch) {
      const { _id: id, kind, name, match, amount, per, from } = merged(d, patch);
      return ctx.runMutation(api.money.saveRule, { id, kind, name, match, amount, per, from });
    },
    remove: (ctx, { _id: id }) => ctx.runMutation(api.money.deleteRule, { id }),
    restore: (ctx, r) => ctx.runMutation(internal.changes.putBack, { thing: { table: "moneyRules", row: row(r) } }),
  },
  // Accounts are never deleted. Both kinds are only taken off the dashboard, or shown again.
  account: {
    app: "finances", letter: "a", many: "accounts",
    list: (ctx) => ctx.runQuery(api.dashboard.getAccounts, {}),
    short: (a) => a.name,
    remove: (ctx, { _id: id }) => ctx.runMutation(api.dashboard.setAccountRemoved, { id, removed: true }),
    restore: async (ctx, { _id: id }) => { await ctx.runMutation(api.dashboard.setAccountRemoved, { id, removed: false }); return id; },
  },
  bank: {
    app: "finances", letter: "a", many: "accounts",
    list: async (ctx) => ((await ctx.runQuery(api.banks.getBanks, {}))?.accounts ?? []).filter((a) => !a.off).map((a) => ({ ...a, _id: a.key })),
    short: liveName,
    remove: (ctx, { key }) => ctx.runMutation(api.banks.changeAccount, { key, off: true }),
    restore: async (ctx, { key }) => { await ctx.runMutation(api.banks.changeAccount, { key, off: false }); return key; },
  },
  series: {
    app: "calendar", letter: "r", many: "repeating things",
    list: async (ctx) => (await Promise.all([ctx.runQuery(api.memberData.getRecurringEvents, {}), ctx.runQuery(api.memberData.getPausedSeries, {})])).flat(),
    short: (r) => r.title,
    async write(ctx, { _id: id }, { active }, { day: today }) {
      await ctx.runMutation(api.memberData.setRecurringActive, { id, active: !!active, today });
      // Its days are only filled in while it is on. The button on the page does the same.
      if (active) await ctx.runMutation(api.memberData.materializeRecurring, { from: today, to: addDays(today, 364), id });
    },
  },

  // The Garage and Business never delete a row. What goes off is marked, and comes back as it was.
  car: { app: "garage", letter: "v", many: "cars", list: async (ctx) => (await ctx.runQuery(api.garage.getGarage, {})).cars, short: (c) => c.name },
  work: {
    app: "garage", letter: "q", many: "car jobs",
    list: async (ctx) => (await ctx.runQuery(api.garage.getGarage, {})).work,
    short: (w) => w.title,
    full: (w, now) => `${w.title}, ${sayDay(w.date, now.day)}`,
    whole: [["miles", "about"]],
    apart: { notes: apart.lines },
    write: (ctx, { _id: id, car, ...d }, { title, date, parts, miles, about, cost, shop, notes }) =>
      ctx.runMutation(api.garage.saveWork, { id, car, title: title ?? d.title, date: date ?? d.date, parts: parts ?? d.parts, miles, about, cost, shop, notes }),
    remove: (ctx, { _id: id }) => ctx.runMutation(api.garage.setGone, { id, gone: true }),
    restore: async (ctx, { _id: id }) => { await ctx.runMutation(api.garage.setGone, { id, gone: false }); return id; },
  },
  miles: {
    app: "garage", letter: "o", many: "mileage readings",
    list: async (ctx) => (await ctx.runQuery(api.garage.getGarage, {})).miles,
    short: (m) => sayMiles(m),
    full: (m, now) => `${sayMiles(m)}, ${sayDay(m.date, now.day)}`,
    whole: [["miles", "upTo", "about"]],
    write(ctx, d, patch) {
      const { _id: id, car, date, miles, upTo, about } = merged(d, patch);
      return ctx.runMutation(api.garage.saveMiles, { id, car, date, miles, upTo, about });
    },
    remove: (ctx, { _id: id }) => ctx.runMutation(api.garage.setGone, { id, gone: true }),
    restore: async (ctx, { _id: id }) => { await ctx.runMutation(api.garage.setGone, { id, gone: false }); return id; },
  },
  carPlan: {
    app: "garage", letter: "u", many: "car plans",
    list: async (ctx) => (await ctx.runQuery(api.garage.getGarage, {})).plans,
    short: (p) => `when ${partName(p.part).toLowerCase()} is due`,
    whole: [["atMiles", "setOn"], ["costLow", "costHigh"]],
    write: (ctx, { car, part }, { everyMiles, everyMonths, atMiles, setOn, flaggedOn, costLow, costHigh, note }) =>
      ctx.runMutation(api.garage.savePlan, { car, part, everyMiles, everyMonths, atMiles, setOn, flaggedOn, costLow, costHigh, note }),
  },
  biz: { app: "business", letter: "z", many: "businesses", list: async (ctx) => (await ctx.runQuery(api.biz.getAll, {})).businesses, short: (b) => b.name },
  person: {
    app: "business", letter: "h", many: "people",
    list: async (ctx) => (await ctx.runQuery(api.biz.getAll, {})).people,
    short: (p) => p.name,
    write: (ctx, { _id: id, biz }, { name, hint, what, about, link, pays, lines }) => ctx.runMutation(api.biz.savePerson, { id, biz, name: name ?? undefined, hint, what, about, link, pays, lines }),
    ...offAndOn<Things["person"]>(),
  },
  paper: {
    app: "business", letter: "f", many: "papers",
    list: async (ctx) => (await ctx.runQuery(api.biz.getAll, {})).papers,
    short: (p) => p.title,
    write: (ctx, { _id: id, biz }, { title, state, hint, note }) => ctx.runMutation(api.biz.savePaper, { id, biz, title: title ?? undefined, state: state ?? undefined, hint, note }),
    ...offAndOn<Things["paper"]>(),
  },
  move: {
    app: "business", letter: "s", many: "next steps",
    list: async (ctx) => (await ctx.runQuery(api.biz.getAll, {})).moves,
    short: (m) => m.title,
    // When it was done is a moment. All that is kept of it here is whether it was.
    write: (ctx, { _id: id, biz }, { title, note, doneAt }) => ctx.runMutation(api.biz.saveMove, { id, biz, title: title ?? undefined, note, done: doneAt === undefined ? undefined : doneAt !== null }),
    apart: { doneAt: (was, made, now) => (!made === !now ? was : undefined) },
    ...offAndOn<Things["move"]>(),
  },
  phone: {
    app: "business", letter: "i", many: "phones",
    list: async (ctx) => (await ctx.runQuery(api.biz.getAll, {})).phones,
    short: (p) => p.model,
    apart: { notes: apart.lines },
    write: (ctx, { _id: id, biz }, { model, grade, storage, paid, boughtOn, soldFor, soldOn, soldTo, notes }) =>
      ctx.runMutation(api.biz.savePhone, { id, biz, model: model ?? undefined, grade, storage, paid, boughtOn, soldFor, soldOn, soldTo, notes }),
    ...offAndOn<Things["phone"]>(),
  },
};
