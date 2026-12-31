import type { Infer } from "convex/values";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import type { savedThing } from "../../schema";
import { startOf } from "../shape";
import type { Now } from "../when";
import { takeOut, type Kept } from "./apart";
import { KINDS, type KindName, type Patch, type Things } from "./things";

type Saved = Infer<typeof savedThing>;
/** A change as the log keeps it. What it takes to undo it is fetched only when it is needed. */
export type Logged = Omit<Saved, "was"> & { n: number; by: string };
export type Picked = { [K in KindName]: { kind: K; d: Things[K] } }[KindName];

/** Taking more than this off in one go waits until he has said yes to it. */
const WITHOUT_ASKING = 10;
/** A row in the database holds a million bytes. What it takes to undo everything one call did has to fit. */
const ROOM = 300_000;

/** Without the amounts at its end: "Updated First Bank: $5 to $7" is "Updated First Bank". */
export const withoutAmounts = (text: string) => text.replace(/(?:: |, )(?=(?:(?!, ).)*\$)(?:(?!, ).)*/g, "");

/** Eight letters and numbers that are always the same for one thing, and as good as never for two (cyrb53). */
function hashOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(8, "0").slice(-8);
}

/** Where the number of a change goes, once the log has given it one. */
const numbered = (i: number) => `change \u0000${i}\u0000`;

/**
 * One tool being used. Every change goes through here, so none goes unnoted: what was saved, and
 * how to put it back. Nothing is remembered between two calls except the log (convex/changes.ts),
 * so it doesn't matter which AI made a change or which one takes it back.
 */
export class Session {
  /** What was saved by this call, oldest first. */
  readonly did: Saved[] = [];
  private kept = 0;
  /** Something put back gets a new id. Changes from before that still have the old one. */
  private readonly newIds = new Map<string, string>();
  private readonly lists = new Map<KindName, Promise<unknown>>();
  private log?: Promise<Logged[]>;

  constructor(readonly ctx: ActionCtx, readonly now: Now) {}

  /** The latest changes, oldest first, whoever made them. */
  changes(): Promise<Logged[]> {
    return (this.log ??= this.ctx.runQuery(internal.changes.recent, {}).then((rows) => {
      rows.forEach((row) => this.follow(row));
      return rows;
    }));
  }

  private follow({ oldIds = [], ids }: Pick<Saved, "oldIds" | "ids">): void {
    // An account that is shown again keeps its id.
    oldIds.forEach((old, i) => { if (old !== ids[i]) this.newIds.set(old, ids[i]); });
  }

  /** The id it has now, however often it went off and came back. */
  private idNow(id: string): string {
    const next = this.newIds.get(id);
    return next === undefined ? id : this.idNow(next);
  }

  /** Reads this kind again the next time. */
  forget(kind: KindName): void {
    this.lists.delete(kind);
  }

  /** Everything of one kind, read once. */
  list<K extends KindName>(kind: K): Promise<Things[K][]> {
    const list = (this.lists.get(kind) ?? KINDS[kind].list(this.ctx)) as Promise<Things[K][]>;
    this.lists.set(kind, list);
    return list;
  }

  /** The short name an AI knows it by. Ids are long, and easy to get wrong. It never changes, so it is good in every chat. */
  ref(kind: KindName, id: string): string {
    return `${KINDS[kind].letter}_${hashOf(`${kind}/${id}`)}`;
  }

  /** The things with these names. */
  async pick(names: string[]): Promise<Picked[]> {
    return await Promise.all([...new Set(names)].map(async (name) => {
      const kinds = (Object.keys(KINDS) as KindName[]).filter((kind) => name.startsWith(`${KINDS[kind].letter}_`));
      const all = (await Promise.all(kinds.map(async (kind) => (await this.list(kind)).map((d) => ({ kind, d }) as Picked)))).flat();
      const found = all.filter(({ kind, d }) => this.ref(kind, d._id) === name);
      if (found.length !== 1) throw new Error(`there is nothing called ${startOf(name, 20)}, or not any more. Use look to get the right name`);
      return found[0];
    }));
  }

  async only<K extends KindName>(kind: K, names: string[]): Promise<Things[K][]> {
    const picked = await this.pick(names);
    const other = picked.findIndex((p) => p.kind !== kind);
    if (other >= 0) throw new Error(`${names[other] ?? "one of those"} isn't one of the ${KINDS[kind].many}. Use look to get the right name`);
    return picked.map((p) => p.d as Things[K]);
  }

  /** "Buy clay", or "3 to-dos". */
  called<K extends KindName>(kind: K, all: Things[K][]): string {
    return all.length === 1 ? KINDS[kind].short(all[0], this.now) : `${all.length} ${KINDS[kind].many}`;
  }

  private inFull<K extends KindName>(kind: K, all: Things[K][]): string {
    const { full } = KINDS[kind];
    return all.length === 1 && full ? full(all[0], this.now) : this.called(kind, all);
  }

  /** Notes something that was saved, for the chat and for putting it back. Gives the line the model gets. */
  saved(saved: Saved): string {
    this.did.push(saved);
    this.follow(saved);
    this.lists.delete(saved.kind as KindName);
    return this.line(saved, numbered(this.did.length - 1));
  }

  /** What is kept for undoing. Too much of it, and nothing is changed at all. */
  private keep(was: unknown[]): void {
    this.kept += JSON.stringify(was).length;
    if (this.kept > ROOM) throw new Error("that is too much for one call. Do the rest in the next one");
  }

  added(kind: KindName, ids: string[], text: string): string {
    return this.saved({ app: KINDS[kind].app, kind, how: "added", ids, text });
  }

  /** `textOf` says what was done to the ones that were really changed, for when it fails partway. */
  async change<K extends KindName>(kind: K, all: Things[K][], patchOf: (d: Things[K]) => Patch<Things[K]>, textOf: (changed: Things[K][]) => string): Promise<string> {
    const { app, write, dates, whole = [] } = KINDS[kind];
    if (!write) throw new Error(`the ${KINDS[kind].many} can't be changed from here`);
    const patches = all.map(patchOf);
    const was = patches.map((patch, i): Kept<Things[K]> => {
      const given = Object.keys(patch) as (keyof Things[K])[];
      const along = whole.filter((fields) => fields.some((f) => given.includes(f))).flat();
      const moving = given.flatMap((f) => dates?.[f] ?? []);
      const kept: Kept<Things[K]> = {};
      for (const f of [...given, ...along]) kept[f] = [all[i][f] ?? null, (f in patch ? patch[f] : all[i][f]) ?? null];
      for (const f of moving) kept[f] = [all[i][f] ?? null];
      return kept;
    });
    this.keep(was);
    let [done, line] = [0, ""];
    try {
      for (; done < all.length; done++) await write(this.ctx, all[done], patches[done], this.now);
    } finally {
      const changed = all.slice(0, done);
      if (done) line = this.saved({ app, kind, how: "changed", ids: changed.map((d) => d._id), was: JSON.stringify(was.slice(0, done)), text: textOf(changed) });
    }
    return line;
  }

  async takeOff<K extends KindName>(kind: K, all: Things[K][]): Promise<string> {
    const { app, many, remove, restore } = KINDS[kind];
    if (!remove || !restore) throw new Error(`${many} can't be taken off from here`);
    this.keep(all);
    let [done, text] = [0, ""];
    try {
      for (; done < all.length; done++) await remove(this.ctx, all[done]);
    } finally {
      const gone = all.slice(0, done);
      if (done) text = this.saved({ app, kind, how: "removed", ids: gone.map((d) => d._id), was: JSON.stringify(gone), text: `Took off ${this.inFull(kind, gone)}` });
    }
    return text;
  }

  /** Whether taking this many off needs his yes first. */
  checkMany(count: number, confirmed?: boolean): void {
    if (count > WITHOUT_ASKING && !confirmed) throw new Error(`that would take ${count} things off, so it needs their yes first. Ask now, saying how many and which. Once they have answered yes, use confirmed: true`);
  }

  private line(saved: Pick<Saved, "how" | "ids" | "kind" | "text" | "undone">, change: string, text = saved.text): string {
    const names = saved.how === "removed" ? "gone" : saved.ids.map((id) => this.ref(saved.kind as KindName, this.idNow(id)));
    const said = typeof names === "string" ? names : names.length > 12 ? `${names.slice(0, 12).join(", ")} and ${names.length - 12} more` : names.join(", ") || "-";
    return `${said} | ${text}${saved.undone ? " (undone since)" : ""} | ${change}`;
  }

  /** The latest changes, a line each. What he has and owes stays out of it. */
  async history(most: number): Promise<string[]> {
    return (await this.changes()).slice(-most).map((c) => this.line(c, `by ${c.by} | change ${c.n}`, c.app === "finances" ? withoutAmounts(c.text) : undefined));
  }

  /** What was saved by this call, a line each. */
  lines(): string[] {
    return this.did.map((saved, i) => this.line(saved, numbered(i)));
  }

  /** Puts what was saved in the log, and the numbers it gave into what the AI hears. */
  async note(by: string, text: string): Promise<string> {
    if (!this.did.length) return text;
    const numbers = await this.ctx.runMutation(internal.changes.add, { by, did: this.did });
    return text.replace(/\u0000(\d+)\u0000/g, (_, i) => String(numbers[Number(i)]));
  }

  /** Puts one change back the way it was before. Whatever was changed after it stays. */
  async undo(n: number): Promise<string> {
    const change = (await this.changes()).find((c) => c.n === n);
    if (!change) throw new Error(`there is no change ${n}, or it is too long ago. Look at changes for the latest ones`);
    if (change.undone) throw new Error(`change ${n} was already undone`);
    const line = await this.reverse(change.kind as KindName, { ...change, was: (await this.ctx.runQuery(internal.changes.before, { n })) ?? undefined }, n);
    change.undone = true;
    await this.ctx.runMutation(internal.changes.markUndone, { n });
    return line;
  }

  private async reverse<K extends KindName>(kind: K, { app, how, ids, was }: Saved, n: number): Promise<string> {
    if (how === "removed") {
      // When it stopped halfway before, some of them are back already.
      const all = (JSON.parse(was!) as Things[K][]).filter((d) => !this.newIds.has(d._id));
      const back: string[] = [];
      let line = "It is back already.";
      try {
        for (const d of all) back.push(await KINDS[kind].restore!(this.ctx, d));
      } finally {
        const here = all.slice(0, back.length);
        if (back.length) line = this.saved({ app, kind, how: "added", ids: back, oldIds: here.map((d) => d._id), text: `Put back ${this.inFull(kind, here)}` });
      }
      return line;
    }
    ids = ids.map((id) => this.idNow(id));
    const still = (await this.list(kind)).filter((d) => ids.includes(d._id));
    if (!still.length) throw new Error(ids.length ? "that isn't there any more" : "that can't be undone from here. Save it again with the old amount");
    if (how === "added") return await this.takeOff(kind, still);
    const kept = JSON.parse(was!) as Kept<Things[K]>[];
    const each = still.map((d) => ({ d, ...takeOut(KINDS[kind], d, kept[ids.indexOf(d._id)]) }));
    const left = each.filter((x) => x.left.length).map((x) => `${this.ref(kind, x.d._id)} (${x.left.join(", ")})`).join(", ");
    const back = each.filter((x) => Object.keys(x.patch).length);
    if (!back.length) {
      if (left) throw new Error(`nothing was put back for change ${n}, because this was changed again since: ${left}. If it is clear what it should be, set it to that`);
      return `${this.called(kind, still)} ${still.length === 1 ? "is" : "are"} that way already.`;
    }
    const later = left || back.some((x) => x.later);
    const line = await this.change(kind, back.map((x) => x.d), (d) => back.find((x) => x.d === d)!.patch, (done) =>
      later ? `Undid one change to ${this.called(kind, done)}, and kept the later ones` : `Put ${this.called(kind, done)} back the way ${done.length === 1 ? "it was" : "they were"}`);
    return left ? `${line}\nNot put back, because it was changed again since: ${left}` : line;
  }
}
