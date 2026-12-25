import { addDays, daysBetween, fromDayKey, toDayKey } from "../../../../convex/memberLogic";

/** What can be logged here, as saved and as shown. */
export const TYPES = [
  { value: "strength", label: "Strength" },
  { value: "cardio", label: "Cardio" },
  { value: "hiit", label: "HIIT" },
  { value: "yoga", label: "Yoga / Stretching" },
  { value: "basketball", label: "Basketball" },
  { value: "running", label: "Running" },
  { value: "swimming", label: "Swimming" },
  { value: "cycling", label: "Cycling" },
  { value: "boxing", label: "Boxing" },
  { value: "other", label: "Other" },
];

export type Kind = "strength" | "cardio" | "stretch";

const CARDIO = /\b(cardio|hiit|basketball|hoops|run|running|jog\w*|swim\w*|bik(e|ing)|cycling|\w*boxing|walk\w*|hik(e|ing)|treadmill|rowing|skat(e|ed|ing)|ski(ing)?|snowboard\w*|soccer|football|tennis|pickleball|volleyball|danc(e|ed|ing)|jump(ing)? rope|stairs|stairmaster|elliptical)\b/i;
const STRETCH = /\b(yoga|stretch\w*|mobility)\b/i;

/** FuelLog only keeps a name, so the name decides. Anything unknown is lifting, which is what he logs there. */
export const kindOf = (name: string): Kind => (CARDIO.test(name) ? "cardio" : STRETCH.test(name) ? "stretch" : "strength");

export interface Session { day: string; name: string; detail: string; kind: Kind }
export interface FuelSession { day: string; name: string; exercises: number; minutes: number | null }
export interface LocalWorkout { date: number; exerciseType: string; duration: number; notes?: string }

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(", ");

/** What was logged here and in FuelLog as one list, newest first. */
export function sessionsOf(here: LocalWorkout[], fuel: FuelSession[]): Session[] {
  return [
    ...fuel.map((s) => ({ day: s.day, name: s.name, detail: list(s.exercises > 0 && `${s.exercises} exercise${s.exercises === 1 ? "" : "s"}`, !!s.minutes && `${s.minutes} min`), kind: kindOf(s.name) })),
    // 0 minutes is how "he didn't say how long" is saved.
    ...here.map((w) => ({ day: toDayKey(new Date(w.date)), name: TYPES.find((t) => t.value === w.exerciseType)?.label ?? capital(w.exerciseType), detail: list(w.duration > 0 && `${w.duration} min`, w.notes), kind: kindOf(w.exerciseType) })),
  ].sort((a, b) => b.day.localeCompare(a.day));
}

/** For each of the last few weeks, oldest first: was there a day in it? The last one ends today. */
export function weeksWith(days: string[], today: string, weeks = 4): boolean[] {
  const ago = new Set(days.map((d) => Math.floor(daysBetween(d, today) / 7)));
  return Array.from({ length: weeks }, (_, i) => ago.has(weeks - 1 - i));
}

/** How many days since Sunday are in the list. */
export const thisWeek = (days: string[], today: string): number =>
  new Set(days.filter((d) => d <= today && d >= addDays(today, -fromDayKey(today).getDay()))).size;

const isPlanned = (plan: number[], day: string) => plan.includes(fromDayKey(day).getDay());

/** The planned days from `from` to `to`, counted in days from today. */
export function planned(plan: number[], today: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => addDays(today, from + i)).filter((day) => isPlanned(plan, day));
}

/** Planned days done without missing one. Today only counts once it is done. */
export function inARow(plan: number[], today: string, done: string[]): number {
  const past = planned(plan, today, -365, 0).reverse();
  if (past[0] === today && !done.includes(today)) past.shift();
  const missed = past.findIndex((day) => !done.includes(day));
  return missed === -1 ? past.length : missed;
}

/** The day to work out in runs from 6 am to midnight. */
const OPENS = 6 * 60, CLOSES = 24 * 60;

export interface Window { state: "open" | "done" | "missed" | "rest"; /** Share of the bar, 0 to 1. */ left: number; minutes: number; next: string | null }

export function workoutWindow({ plan, today, now, done, missed }: { plan: number[]; today: string; /** Minutes since midnight. */ now: number; done: string[]; missed: string[] }): Window {
  const next = planned(plan, today, 1, 7)[0] ?? null;
  if (done.includes(today)) return { state: "done", left: 1, minutes: 0, next };
  if (!isPlanned(plan, today)) return { state: "rest", left: 0, minutes: 0, next };
  if (missed.includes(today)) return { state: "missed", left: 0, minutes: 0, next };
  const minutes = CLOSES - now;
  return { state: "open", left: Math.min(1, minutes / (CLOSES - OPENS)), minutes, next };
}
