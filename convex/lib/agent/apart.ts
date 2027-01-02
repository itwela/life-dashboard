import { ownTime, withTime } from "../../calendarLogic";
import type { Kind, Patch } from "./things";

/** Undoing a change that isn't the newest one: it is taken out again, and what came after it stays. */

/** A changed field: how it was, and what it was made. A day that moves by itself only has how it was. */
export type Kept<D> = { [F in keyof D]?: [was: D[F] | null, made?: D[F] | null] };

/** What a field is called, where its own name wouldn't say. */
const CALLED: Record<string, string> = {
  state: "status", date: "day", text: "name", category: "list", dueDate: "due date", exerciseType: "kind", duration: "minutes", timeOfDay: "time of day", emotions: "feelings",
  creditUnits: "credits", totalCU: "credits in all", termsCompleted: "terms done", termsTotal: "terms in all", current: "amount saved", match: "words", active: "break", miles: "mileage", doneAt: "done", costLow: "cost", atMiles: "due mileage",
};

/** The way it looks to him: nothing and empty are the same, and so are the spaces around the words. */
const plainly = (v: unknown): unknown => {
  if (typeof v === "string") return v.trim() || null;
  if (Array.isArray(v)) return v.length ? v.map(plainly) : null;
  return v && typeof v === "object" ? Object.entries(v).filter(([, x]) => x !== undefined).sort() : (v ?? null);
};
const alike = (a: unknown, b: unknown) => JSON.stringify(plainly(a)) === JSON.stringify(plainly(b));

/** What puts one change to `d` back. `later` when something newer stays in a field it is taken out of, and `left` for the fields where the two can't be told apart. */
export function takeOut<D extends { _id: string }>({ dates, whole = [], apart }: Kind<D>, d: D, kept: Kept<D>): { patch: Patch<D>; later: boolean; left: string[] } {
  const patch: Patch<D> = {};
  const left: string[] = [];
  let later = false;
  const fields = (Object.keys(kept) as (keyof D)[]).filter((f) => kept[f]!.length === 2);
  for (const group of new Set(fields.map((f) => whole.find((w) => w.includes(f)) ?? [f]))) {
    const is = (at: 0 | 1) => group.every((f) => alike(d[f], kept[f]![at]));
    if (is(0)) continue;
    if (is(1)) {
      for (const f of group.flatMap((f) => [f, ...(dates?.[f] ?? [])])) patch[f] = kept[f]![0];
      continue;
    }
    const [f] = group;
    const value = apart?.[f]?.(kept[f]![0], kept[f]![1]!, d[f] ?? null);
    if (value === undefined) left.push(CALLED[f as string] ?? String(f));
    else if (!alike(value, d[f])) {
      patch[f] = value;
      later = true;
    }
  }
  return { patch, later, left };
}

// ── Fields that can be told apart ── each is given how it was, what it was made and how it is now,
// and gives back how it is without that change. Undefined when that isn't clear.

type Text = string | null | undefined;

/** The lines without the empty ones around them. */
const bare = (lines: string[]) => {
  const full = lines.map((l) => l.trim() !== "");
  return lines.slice(full.indexOf(true) < 0 ? lines.length : full.indexOf(true), full.lastIndexOf(true) + 1);
};
/** Where `some` begins in `all`, as near to `at` as it gets. -1 when it isn't there. */
const find = (all: string[], some: string[], at: number) =>
  all.flatMap((_, i) => (some.length && some.every((line, j) => all[i + j]?.trim() === line.trim()) ? [i] : [])).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0] ?? -1;

/** Notes and the journal: the lines it put in go, and the ones it took out come back. */
export function lines(was: Text, made: Text, now: Text): Text {
  const [a, b, c] = [was, made, now].map((text) => (text ? text.split("\n") : []));
  const most = Math.min(a.length, b.length);
  let [top, end] = [0, 0];
  while (top < most && a[top] === b[top]) top++;
  while (end < most - top && a.at(-1 - end) === b.at(-1 - end)) end++;
  const gone = a.slice(top, a.length - end), added = b.slice(top, b.length - end);
  const there = find(c, bare(gone), top) >= 0;
  let out: string[];
  if (bare(added).length) {
    const some = find(c, added, top) >= 0 ? added : bare(added), at = find(c, some, top);
    if (at < 0) return there ? now : undefined;
    out = [...c.slice(0, at), ...gone, ...c.slice(at + some.length)];
  } else {
    if (there || !bare(gone).length) return now;
    out = [...c.slice(0, top), ...gone, ...c.slice(top)];
  }
  return out.join("\n").trim() || null;
}

/** Feelings, tags and days: the ones it put in go, and the ones it took out come back. */
export function items<T>(was: T[] | null | undefined, made: T[] | null | undefined, now: T[] | null | undefined): T[] {
  const [a, b, c] = [was ?? [], made ?? [], now ?? []];
  return [...c.filter((x) => a.includes(x) || !b.includes(x)), ...a.filter((x) => !b.includes(x) && !c.includes(x))];
}

/** A title: its name and its time are told apart. */
export function title(was: Text, made: Text, now: Text): Text {
  const [a, b, c] = [was, made, now].map((text) => {
    const own = ownTime(text ?? "");
    return { text: text ?? "", name: withTime(text ?? "", null, ""), time: own && { start: own.start, end: own.end, zone: own.zone } };
  });
  const other = (["name", "time"] as const).filter((part) => !alike(a[part], b[part]) && !alike(a[part], c[part]));
  const back = other.filter((part) => alike(b[part], c[part]));
  if (!back.length) return other.length ? undefined : now;
  const { time } = back.includes("time") ? a : c;
  return withTime((back.includes("name") ? a : c).text, time ?? null, time?.zone ?? "");
}
