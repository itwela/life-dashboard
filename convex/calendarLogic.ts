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

/**
 * When an item is, in minutes since midnight. Most of the calendar was written by hand
 * with the time in the title, so that is read when no time is set. An end past midnight
 * is over 1440.
 */
export function timeOf(e: { title: string; note?: string; startTime?: string; endTime?: string }): { start: number; end?: number } | null {
  if (e.startTime) return { start: clockMinutes(e.startTime), end: e.endTime ? clockMinutes(e.endTime) : undefined };
  // A note may mention any hours at all, so it only counts when it opens with them.
  for (const text of [e.title, /^\s*\d/.test(e.note ?? "") ? e.note! : ""]) {
    const range = rangeIn(text);
    if (range?.sure) return { start: range.start, end: range.end };
    const one = ONE_TIME.exec(text);
    if (one) return { start: minutesAt(one[1], one[2], one[3]), end: undefined };
  }
  return null;
}

const CLOCK = String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\b\.?)?`;
const TIME_AT_END = new RegExp(String.raw`[\s,–—-]*\(?(?:\b(?:at|from|by)\s+)?${CLOCK}(?:\s*(?:-|–|—|to|until)\s*${CLOCK})?\s*(?:E[SD]?T)?\)?\s*$`, "i");

/** The title without a time at its end, for places that show the time beside it. */
export function bareTitle(title: string): string {
  const tail = TIME_AT_END.exec(title);
  if (!tail || tail.index === 0 || !ONE_TIME.test(tail[0])) return title;
  // "(break 6:45–7:00 PM)" ends in a time that belongs to the words before it.
  return tail[0].includes(")") && !tail[0].includes("(") ? title : title.slice(0, tail.index);
}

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

const hoursOf = (e: MoneyFields): number | null =>
  (e.startTime && e.endTime ? hoursIn(`${e.startTime}–${e.endTime}`) : null) ?? hoursIn(e.title) ?? hoursIn(e.note ?? "");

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
