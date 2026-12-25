/**
 * How a calendar item ended, and what it is worth.
 *
 * No Convex imports, so the calendar, the home screen, the briefing and the bank all
 * share these answers and can never disagree.
 */

// ── How it ended ──────────────────────────────────────────────────────────────

/**
 * Said by hand when something did not get done: started but not finished, never
 * started, or called off. It is stored beside `status`, which keeps a value that
 * older versions of the page can still read.
 */
export type Outcome = "didnt_hit" | "skipped" | "cancelled";
export type Progress = "todo" | "in_progress" | "done";
export type EventStatus = Progress | Outcome;

export interface StatusFields { status?: Progress; done?: boolean; outcome?: Outcome }

export function eventStatus(e: StatusFields): EventStatus {
  if (e.outcome) return e.outcome;
  return e.done ? "done" : (e.status ?? "todo");
}

/** The fields that say so. An outcome is kept beside a status every version of the page can read. */
export function asStatus(status: EventStatus): { status: Progress; done: boolean; outcome: Outcome | undefined } {
  if (status === "didnt_hit" || status === "skipped" || status === "cancelled") {
    return { outcome: status, status: status === "didnt_hit" ? "in_progress" : "todo", done: false };
  }
  // `done` is kept in step so older views (grid dots, strikethrough) still work.
  return { status, done: status === "done", outcome: undefined };
}

/** Still to do. Anything done, not hit, skipped or cancelled is settled. */
export function isOpen(e: StatusFields): boolean {
  const s = eventStatus(e);
  return s === "todo" || s === "in_progress";
}

// ── A weekly series on a break ────────────────────────────────────────────────

export interface Series { title: string; breaks?: { from: string; to?: string }[] }

/** An episode that falls inside a break, unless he already marked it himself. */
export function onBreak(e: StatusFields & { title: string; date: string }, series: Series[]): boolean {
  return isOpen(e) && series.some((s) => s.title === e.title && s.breaks?.some((b) => b.from <= e.date && (!b.to || e.date < b.to)));
}

// ── Times written in words ────────────────────────────────────────────────────

const RANGE = /(?<![\d:$.,/-])(\d{1,2})(?::(\d{2}))?(?:\s*([ap])\.?m\b\.?)?\s*(?:-|–|—|to|until)\s*(\d{1,2})(?::(\d{2}))?(?:\s*([ap])\.?m\b\.?)?(?![\d:/])/gi;
const HALF_DAY = 12 * 60;

const minutesAt = (h: string, m: string | undefined, half: string | undefined) =>
  (half ? Number(h) % 12 : Number(h)) * 60 + Number(m ?? 0) + (half?.toLowerCase() === "p" ? HALF_DAY : 0);

/** The first time range in the text, in minutes since midnight. `sure` once it says am or pm. */
function rangeIn(text: string): { start: number; end: number; sure: boolean } | null {
  for (const [, h1, m1, half1, h2, m2, half2] of text.matchAll(RANGE)) {
    // "Pages 5-9" and "Aug 3-5" are not times.
    if (!half1 && !half2 && !(m1 && m2)) continue;
    // "5–9:30pm" says pm once and means both.
    let start = minutesAt(h1, m1, half1 ?? half2);
    let end = minutesAt(h2, m2, half2 ?? half1);
    // When that runs backwards ("11–5pm"), the unmarked one was in the other half of the day.
    if (end <= start && !half1 && half2 && start >= HALF_DAY) start -= HALF_DAY;
    while (end <= start) end += half1 && half2 ? 2 * HALF_DAY : HALF_DAY;
    return { start, end, sure: !!(half1 || half2) };
  }
  return null;
}

/** The length of the first time range in the text: "5:00–9:30 PM" is 4.5. */
export function hoursIn(text: string): number | null {
  const range = rangeIn(text);
  return range && (range.end - range.start) / 60;
}

const ONE_TIME = /(?<![\d:$.,/-])(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i;
const clockMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
type Time = { start: number; end?: number };

/** The first range in the text that says am or pm, or else the first single time. */
function timeIn(text: string): Time | null {
  const range = rangeIn(text);
  if (range?.sure) return { start: range.start, end: range.end };
  const one = ONE_TIME.exec(text);
  return one && { start: minutesAt(one[1], one[2], one[3]), end: undefined };
}

/**
 * When an item is, in minutes since midnight. Most of the calendar was written by hand
 * with the time in the title, so that is read when no time is set. An end past midnight
 * is over 1440.
 */
export function timeOf(e: { title: string; note?: string; startTime?: string; endTime?: string }): Time | null {
  if (e.startTime) return { start: clockMinutes(e.startTime), end: e.endTime ? clockMinutes(e.endTime) : undefined };
  const own = ownTime(e.title);
  if (own) return { start: own.start, end: own.end };
  // A note may mention any hours at all, so it only counts when it opens with them.
  return timeIn(e.title) ?? (/^\s*\d/.test(e.note ?? "") ? timeIn(e.note!) : null);
}

/** The words in capitals or not. The names of places go by theirs, because "5 PM Mt. Zion" isn't Mountain Time. */
const either = (words: string) => words.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`);
const CLOCK = String.raw`\d{1,2}(?::\d{2})?(?:\s*[AaPp]\.?[Mm]\b\.?)?`;
/** Whose clock it is: every name lib/when.ts gives a place, and his own however he types it. */
const ZONE = String.raw`(?:[Ee][SsDd]?[Tt]|[CMP][SD]?T|(?:AK?|HA?)[SD]T|UTC|GMT(?:[+-]\d{1,2}(?::\d{2})?)?)\b`;
/** A time with the words and marks around it: ", 5:00–9:30 PM ET", " (at 5pm)". Never the end of a longer number. */
const TIME_IN_WORDS = new RegExp(String.raw`([\s,–—-]*\(?)(?:\b(?:${either("at|from|by")})\s+)?(?<![\d:$.,/-])${CLOCK}(?:\s*(?:-|–|—|${either("to|until")})\s*${CLOCK})?(?:\s*(${ZONE}))?\)?`, "g");

/** Where a part of a title begins, like " (break" or ", lands". */
const PART = /\s*[,(]|\s+[–—-](?=\s)/g;

interface OwnTime extends Time {
  /** Whose clock it is on, like "ET". Empty when it doesn't say. */
  zone: string;
  /** It has a place of its own in the title. The one in "the 7 PM show" is part of the words. */
  apart: boolean;
  /** The title before it, and after it. */
  before: string;
  after: string;
}

const timesIn = (title: string): OwnTime[] => [...title.matchAll(TIME_IN_WORDS)].flatMap((m) => {
  const time = timeIn(m[0]);
  const [before, after] = [title.slice(0, m.index), title.slice(m.index + m[0].length)];
  const apart = !before || /\S/.test(m[1]) || (!after.trim() && !before.match(PART));
  return time ? [{ ...time, zone: m[2] ?? "", apart, before, after }] : [];
});

/**
 * When the item itself is, out of all the times in its title: the first that stands apart, or else
 * the first there is. The one in "(break 6:45–7:00 PM)" belongs to the words it shares the brackets with.
 */
export function ownTime(title: string): OwnTime | undefined {
  const times = timesIn(title).filter(({ before }) => !/\([^)]*$/.test(before));
  return times.find((t) => t.apart) ?? times[0];
}

/** The title without its time when that is at the end, for places that show the time beside it. */
export function bareTitle(title: string): string {
  const own = ownTime(title);
  return own?.before && !own.after.trim() ? own.before : title;
}

/** "5:00–11:00 PM", from minutes since midnight. An end past midnight is over 1440. */
export function timeText(start: number, end?: number): string {
  const half = (n: number) => (n % (2 * HALF_DAY) < HALF_DAY ? "AM" : "PM");
  const at = (n: number) => `${((Math.floor(n / 60) + 11) % 12) + 1}:${String(n % 60).padStart(2, "0")}`;
  if (end === undefined) return `${at(start)} ${half(start)}`;
  const oneHalf = half(start) === half(end) && end - start < HALF_DAY;
  return `${at(start)}${oneHalf ? "" : ` ${half(start)}`}–${at(end)} ${half(end)}`;
}

const written = (time: Time | null, label: string) => (time ? `, ${timeText(time.start, time.end)}${label && ` ${label}`}` : "");

/** With a time put at the end, or before the part that has another one in it. */
function beside(title: string, text: string): string {
  const [other] = timesIn(title);
  const at = [...(other?.before.matchAll(PART) ?? [])].at(-1)?.index || title.trimEnd().length;
  return title.slice(0, at) + text + title.slice(at).trimEnd();
}

/** The title with its time set, changed, or taken off with null, the way the rest of the calendar is written. */
export function withTime(title: string, time: Time | null, label: string): string {
  const own = ownTime(title), text = written(time, label);
  if (!own) return beside(title, text);
  // One that opens the title moves to the end, where the rest of them are.
  return own.before ? own.before + text + own.after.replace(/^(?=\()/, " ") : own.after.replace(/^[\s,–—-]+/, "") + text;
}

/** A new name for something, with when it is. A time that is part of the name, like "the 7 PM show", stays in it. */
export function named(name: string, time: Time | null, label: string): string {
  const own = ownTime(name);
  return own && !own.apart && own.start !== time?.start ? beside(name, written(time, label)) : withTime(name, time, label);
}

/** What a title says, without its time, emoji, capitals or marks. */
export const titleWords = (title: string) => {
  const own = ownTime(title);
  return (own?.before && own.apart ? withTime(title, null, "") : bareTitle(title)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
};

export const sameThing = (a: string, b: string) => titleWords(a) !== "" && titleWords(a) === titleWords(b);

// ── Money ─────────────────────────────────────────────────────────────────────

export type MoneyKind = "income" | "charge";

/** A job or a bill. Every calendar item with `match` in its title belongs to it. */
export interface MoneyRule {
  kind: MoneyKind;
  name: string;
  match: string;
  /** Dollars, per hour or each time. Missing until it is known. */
  amount?: number;
  per: "hour" | "item";
  /** First day this amount counts, for a raise or a price change. */
  from?: string;
}

export interface MoneyFields extends StatusFields {
  date: string;
  title: string;
  note?: string;
  startTime?: string;
  endTime?: string;
  /** Set on the item itself; "none" means a rule matched it by mistake. */
  money?: { kind: MoneyKind | "none"; amount?: number };
}

export interface Money {
  kind: MoneyKind;
  name: string;
  /** null while the amount is not known. */
  amount: number | null;
  hours?: number;
  rate?: number;
  /** False once it was skipped, cancelled or not finished: shown, never added up. */
  counts: boolean;
}

const cents = (n: number) => Math.round(n * 100) / 100;

const priceIn = (text: string): number | null => {
  const m = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)/.exec(text);
  return m ? Number(m[1].replaceAll(",", "")) : null;
};

function hoursOf(e: MoneyFields): number | null {
  const own = ownTime(e.title);
  // A shift that doesn't say when it ends isn't as long as its break.
  const inTitle = own ? (own.end === undefined ? null : (own.end - own.start) / 60) : hoursIn(e.title);
  return (e.startTime && e.endTime ? hoursIn(`${e.startTime}–${e.endTime}`) : null) ?? inTitle ?? hoursIn(e.note ?? "");
}

function ruleFor(e: MoneyFields, rules: MoneyRule[]): MoneyRule | undefined {
  const title = e.title.toLowerCase();
  return rules
    .filter((r) => (!r.from || r.from <= e.date) && title.includes(r.match.toLowerCase()))
    .sort((a, b) => b.match.length - a.match.length || (b.from ?? "").localeCompare(a.from ?? ""))[0];
}

/** What an item brings in or costs, or null when it is not about money. */
export function moneyOf(e: MoneyFields, rules: MoneyRule[]): Money | null {
  if (e.money?.kind === "none") return null;
  const rule = ruleFor(e, rules);
  const kind = e.money?.kind ?? rule?.kind;
  if (!kind) return null;
  const base = { kind, name: rule?.name ?? e.title, counts: !e.outcome };
  if (e.money?.amount !== undefined) return { ...base, amount: e.money.amount };
  if (rule?.per === "hour") {
    const hours = hoursOf(e);
    if (hours === null || rule.amount === undefined) return { ...base, amount: null };
    return { ...base, amount: cents(hours * rule.amount), hours, rate: rule.amount };
  }
  return { ...base, amount: priceIn(e.title) ?? rule?.amount ?? null };
}

export interface MoneySplit { soFar: number; ahead: number }
export interface MoneyLine { kind: MoneyKind; name: string; total: number; count: number; /** How many have no amount yet. */ missing: number; /** Worked, for jobs paid by the hour. */ hours?: number }
export interface MoneyMonth { /** "YYYY-MM" */ month: string; income: MoneySplit; charge: MoneySplit; lines: MoneyLine[] }

/** Every month with money in it, oldest first. */
export function moneyByMonth(events: MoneyFields[], rules: MoneyRule[], today: string): MoneyMonth[] {
  const months = new Map<string, MoneyMonth>();
  for (const e of events) {
    const money = moneyOf(e, rules);
    if (!money?.counts) continue;
    const key = e.date.slice(0, 7);
    const month = months.get(key) ?? { month: key, income: { soFar: 0, ahead: 0 }, charge: { soFar: 0, ahead: 0 }, lines: [] };
    months.set(key, month);
    // A bill lands on its day. A shift counts once it is behind him, or marked done.
    const landed = e.date < today || (e.date === today && (money.kind === "charge" || eventStatus(e) === "done"));
    const split = month[money.kind];
    const side = landed ? "soFar" : "ahead";
    split[side] = cents(split[side] + (money.amount ?? 0));
    let line = month.lines.find((l) => l.kind === money.kind && l.name === money.name);
    if (!line) month.lines.push((line = { kind: money.kind, name: money.name, total: 0, count: 0, missing: 0 }));
    line.total = cents(line.total + (money.amount ?? 0));
    line.count++;
    if (money.amount === null) line.missing++;
    if (money.hours !== undefined) line.hours = cents((line.hours ?? 0) + money.hours);
  }
  const order = (l: MoneyLine) => (l.kind === "income" ? 0 : 1);
  for (const m of months.values()) m.lines.sort((a, b) => order(a) - order(b) || b.total - a.total || a.name.localeCompare(b.name));
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}
