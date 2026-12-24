import { formatDollars, parseAmount } from "@/app/dashboard/components/bank/logic";
import { bareTitle, isOpen, timeOf, type Money, type MoneyFields, type MoneyKind } from "@/convex/calendarLogic";

type Item = Omit<MoneyFields, "date">;

/** By the clock, then the ones with no time by name. */
export function byClock<T extends Item>(events: T[]): T[] {
  return events
    .map((e) => ({ e, at: timeOf(e)?.start ?? Infinity }))
    .sort((a, b) => (a.at === b.at ? a.e.title.localeCompare(b.e.title) : a.at - b.at))
    .map(({ e }) => e);
}

/** The same, with what is settled last: for a day in the month, where only a few fit. */
export function openFirst<T extends Item>(events: T[]): T[] {
  return byClock(events).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
}

const clock = (min: number) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, "0")}`;
const half = (min: number) => (Math.floor(min / 60) % 24 < 12 ? "am" : "pm");

/** "5:00 – 11:00 pm", or nothing when the title shown already says it. */
export function timeBeside(e: Item): string {
  const at = timeOf(e);
  if (!at || (bareTitle(e.title) === e.title && timeOf({ title: e.title }))) return "";
  if (at.end === undefined) return `${clock(at.start)} ${half(at.start)}`;
  return `${clock(at.start)}${half(at.start) === half(at.end) ? "" : ` ${half(at.start)}`} – ${clock(at.end)} ${half(at.end)}`;
}

/** "+$84" or "−$20", or nothing while the amount is not known. */
export function signedAmount({ kind, amount }: Pick<Money, "kind" | "amount">, whole = false): string {
  if (amount === null) return "";
  return `${kind === "income" ? "+" : "−"}${formatDollars(whole ? Math.round(amount) : amount)}`;
}

/** What a day brings in and costs. Leaves out what doesn't count or has no amount. */
export function dayTotals(items: (Money | null)[]): { kind: MoneyKind; amount: number }[] {
  return (["income", "charge"] as const)
    .map((kind) => ({ kind, amount: items.reduce((sum, m) => sum + (m?.kind === kind && m.counts ? m.amount ?? 0 : 0), 0) }))
    .filter((t) => t.amount > 0);
}

/**
 * What to save when he says what an item is. `known` is what the jobs and bills call it on
 * their own; when that is right already nothing is stored, so a raise still reaches it.
 */
export function moneyToSave(kind: "event" | MoneyKind, amount: string, known: MoneyKind | null): { kind: MoneyKind | "none"; amount?: number } | null | "invalid" {
  if (kind === "event") return known ? { kind: "none" } : null;
  const dollars = parseAmount(amount);
  if (dollars === "invalid" || (dollars !== null && dollars < 0)) return "invalid";
  if (dollars !== null) return { kind, amount: dollars };
  return kind === known ? null : { kind };
}

/** Takes the price out of what was typed: "Logo job $200" is a logo job worth 200. */
export function splitPrice(text: string): { title: string; amount?: number } {
  const price = /[\s,]*\$\s?(\d+(?:,\d{3})*(?:\.\d{1,2})?)/.exec(text);
  if (!price) return { title: text.trim() };
  return { title: (text.slice(0, price.index) + text.slice(price.index + price[0].length)).trim(), amount: Number(price[1].replaceAll(",", "")) };
}

const MEETINGS: [string, string][] = [["meet.google.com", "Join Google Meet"], ["zoom.us", "Join Zoom"], ["teams.microsoft.com", "Join Teams"]];

/** What the button for a link says. null when it is not a web address. */
export function linkName(link: string | undefined): string | null {
  if (!link || !/^https?:\/\//i.test(link) || !URL.canParse(link)) return null;
  const host = new URL(link).hostname.replace(/^www\./, "");
  return MEETINGS.find(([site]) => host === site || host.endsWith(`.${site}`))?.[1] ?? `Open ${host}`;
}
