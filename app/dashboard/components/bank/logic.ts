import type { Doc } from "@/convex/_generated/dataModel";
import { isInHand, kindOf, liveName, standsInFor, type Kind, type LiveAccount } from "@/convex/bankLogic";

export { isInHand };

export type GoalKind = "coupe" | "car" | "home" | "bill" | "coin";

/** What a goal's character looks like, read from the goal's name. */
export function goalKind(name: string): GoalKind {
  if (/\b(camaro|mustang|corvette|challenger|coupe|(muscle|sports) car)s?\b/i.test(name)) return "coupe";
  if (/\b(cars?|truck|suv|model [3sxy]|tesla|honda|toyota|bmw|jeep|vehicle)\b/i.test(name)) return "car";
  if (/\b(home|house|place|apartment|rent|condo|live|move)\b/i.test(name)) return "home";
  if (/\b(debts?|loans?|owe|bills?|cards?)\b/i.test(name)) return "bill";
  return "coin";
}

const COMES: Partial<Record<GoalKind, number>> = { bill: 0, home: 1 };

/** What he owes comes first, then a place to live, then everything he wants, in the order he added it. */
export const goalsInOrder = <T extends { name: string }>(goals: readonly T[]): T[] =>
  [...goals].sort((a, b) => (COMES[goalKind(a.name)] ?? 2) - (COMES[goalKind(b.name)] ?? 2));

/** 0 crying, 1 worried, 2 hopeful, 3 happy, 4 made it. */
export type Mood = 0 | 1 | 2 | 3 | 4;

export function goalMood(pct: number | null): Mood {
  if (pct === null) return 2;
  return pct >= 100 ? 4 : pct >= 70 ? 3 : pct >= 35 ? 2 : pct >= 10 ? 1 : 0;
}

type Kept = { name: string; type: Kind; balance: number };

/**
 * Every account to show. A connected bank comes first and takes over from the card he typed
 * for it. What is owed counts up from zero, however the bank writes it.
 */
export function withLive<T extends Kept>(typed: readonly T[], live: readonly LiveAccount[]) {
  const shown = live.filter((a) => !a.off);
  return [
    ...shown.map((a) => {
      const type = kindOf(a);
      return { _id: a.key, name: liveName(a), type, balance: type === "debt" ? Math.abs(a.balance) : a.balance, updatedAt: a.at, live: a };
    }),
    ...typed.filter((t) => !standsInFor(t, shown)).map((t): T & { live?: undefined } => t),
  ];
}

/** An account on the page: one he typed, or a connected one with `live` on it. */
export type Shown = ReturnType<typeof withLive<Doc<"accounts">>>[number];

/** The name for its card. The line under it already says "Checking Account", so a bank's own name for it needn't. */
export function cardName({ name, type, live }: Pick<Shown, "name" | "type" | "live">): string {
  if (!live || live.label) return name;
  return name.replace(new RegExp(`\\s+${type}( account)?$`, "i"), "");
}

/** Which accounts get a card, and the empty ones, which only get a line. Cash keeps its card, so it can be filled in. */
export function splitEmpty<T extends Kept>(accounts: readonly T[]) {
  const held = accounts.filter((a): a is T & { type: Exclude<Kind, "debt"> } => a.type !== "debt");
  const cards = held.filter((a) => a.balance !== 0 || isInHand(a));
  return cards.length ? { cards, empty: held.filter((a) => !cards.includes(a)) } : { cards: held, empty: [] };
}

/** An amount for a card: whole dollars, but not "$1" for 75 cents. */
export const cardAmount = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0, ...(Math.abs(n) < 10 && n % 1 !== 0 && { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }).format(n);

type Connection = { problems: string[]; checkedAt?: number; connectedAt: number } | null | undefined;

/** What to say while he is connected and no balance has come in yet. */
export function waitingText(banks: Connection, now: number): string | null {
  if (!banks || banks.checkedAt || banks.problems.length) return null;
  return now - banks.connectedAt < 10 * 60_000
    ? "You're connected. Your balances are on their way. The first time can take a few minutes."
    : "You're connected, but SimpleFIN hasn't sent your balances yet. It keeps trying by itself.";
}

/** The one thing the Bank says about the connection: what needs him, or a long silence. */
export function bankTrouble(banks: Connection, now: number): string | null {
  if (!banks) return null;
  const last = banks.checkedAt ?? banks.connectedAt;
  return banks.problems[0] ?? (now - last > 3 * 86_400_000 ? `SimpleFIN hasn't answered since ${asOf(last, now)}.` : null);
}

/** How old a balance is, in as few words as it takes. */
export function asOf(at: number, now: number): string {
  const day = new Date(at), today = new Date(now);
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 1) return days === 1 ? "Yesterday" : "Today";
  return day.toLocaleDateString("en-US", day.getFullYear() === today.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", year: "numeric" });
}

/** What he has, by where it is, what he owes, and what that leaves. */
export function addUp(accounts: readonly Kept[]) {
  const sums = { bank: 0, inHand: 0, invested: 0, other: 0, owed: 0 };
  for (const a of accounts) {
    if (a.type === "debt") sums.owed += a.balance;
    else if (isInHand(a)) sums.inHand += a.balance;
    else if (a.type === "investment") sums.invested += a.balance;
    else if (a.type === "other") sums.other += a.balance;
    else sums.bank += a.balance;
  }
  return { ...sums, worth: sums.bank + sums.inHand + sums.invested + sums.other - sums.owed };
}

/** How full to draw a ring: 0 to 1, and empty when there is nothing to be a part of. */
export const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0);

/** Percent of target, 0 to 100. Null when the target is missing or not positive. */
export function savingsProgress(current: number, target: number | undefined): number | null {
  if (target == null || !(target > 0)) return null;
  const raw = (current / target) * 100;
  return Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : null;
}

export function formatDollars(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger" }).format(amount);
}

/** Something he wrote, with any dollar amounts in it covered. */
export const coverAmounts = (text: string) => text.replace(/\$\s?\d[\d,]*(\.\d+)?k?/gi, "••••");

/** "$1,500.25" typed by hand. Null when it was left blank. */
export function parseAmount(raw: string): number | null | "invalid" {
  const trimmed = raw.trim().replace(/[$,]/g, "");
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : "invalid";
}

/** Every month on the money chart, as "YYYY-MM": some history, and what is coming. */
export function monthsShown(found: string[], now: string): string[] {
  const at = (month: string) => { const [y, m] = month.split("-").map(Number); return y * 12 + m - 1; };
  const last = at(now) + 3;
  const first = Math.min(last - 5, Math.max(at(now) - 8, Math.min(...found.map(at), last)));
  return Array.from({ length: last - first + 1 }, (_, i) => `${Math.floor((first + i) / 12)}-${String(((first + i) % 12) + 1).padStart(2, "0")}`);
}

/** The next round number up, for the top of a scale. */
export function roundUp(n: number): number {
  if (n <= 100) return 100;
  const unit = 10 ** Math.floor(Math.log10(n));
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => step * unit >= n) ?? 10) * unit;
}
