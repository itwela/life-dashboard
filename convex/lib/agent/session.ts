import type { Infer } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import type { savedThing } from "../../schema";
import { startOf } from "../shape";
import type { Now } from "../when";
import { takeOut, type Kept } from "./apart";
import { KINDS, type KindName, type Patch, type Things } from "./things";

type Saved = Infer<typeof savedThing>;
type Change = { saved: Saved; index: number; /** The message it was made for, unless it is this one. */ row?: Id<"sayLess"> };
export type Picked = { [K in KindName]: { kind: K; d: Things[K] } }[KindName];

/** Taking more than this off for one message waits until he has said yes to it. */
const WITHOUT_ASKING = 10;
/** A row in the database holds a million bytes. What it takes to undo everything one message did has to fit. */
const ROOM = 300_000;

/** "c5-c7" for c5, c6 and c7. */
const inShort = (names: string[]) => {
  const at = names.map((n) => Number(n.slice(1)));
  return names.length > 2 && at.every((n, i) => n === at[0] + i) ? `${names[0]}-${names.at(-1)}` : names.join(", ") || "-";
};

/** Without the amounts at its end: "Updated First Bank: $5 to $7" is "Updated First Bank". */
const withoutAmounts = (text: string) => text.replace(/(?:: |, )(?=(?:(?!, ).)*\$)(?:(?!, ).)*/g, "");

/**
 * One message being answered: the short names the model knows things by, what has been saved for
 * it so far, and how to put any of it back. Every change goes through here, so none goes unnoted.
 */
export class Session {
  /** What was saved for this message, oldest first. */
  readonly did: Saved[] = [];
  /** It had to ask him before taking a lot off. */
  asked = false;
  /** Accounts he has given a balance for in this message. */
  readonly balances: { name: string; type?: string; investmentType?: string }[] = [];
  private taken = 0;
  private kept = 0;
  /** Something put back gets a new id. Changes from before that still have the old one. */
  private readonly newIds = new Map<string, string>();
  private readonly known = new Map<string, { kind: KindName; id: string }>();
  private readonly names = new Map<string, string>();
  private readonly lists = new Map<KindName, Promise<unknown>>();

  /** `heard` is false when this was sent before the answer to the message before it was there to read. */
  constructor(readonly ctx: ActionCtx, readonly now: Now, private readonly earlier: Doc<"sayLess">[], private readonly heard = true) {
    for (const { did } of earlier) did.forEach((saved) => this.follow(saved));
  }

  private follow({ oldIds = [], ids }: Saved): void {
    // An account that is shown again keeps its id.
    oldIds.forEach((old, i) => { if (old !== ids[i]) this.newIds.set(old, ids[i]); });
  }

  /** The id it has now, however often it went off and came back. */
  private idNow(id: string): string {
    const next = this.newIds.get(id);
    return next === undefined ? id : this.idNow(next);
  }

  /** Everything is read again after this. He may be changing things on the page meanwhile, and that has to stay. */
  forget(): void {
    this.lists.clear();
  }

  /** Everything of one kind, read once for each tool that is used. */
  list<K extends KindName>(kind: K): Promise<Things[K][]> {
    const list = (this.lists.get(kind) ?? KINDS[kind].list(this.ctx)) as Promise<Things[K][]>;
    this.lists.set(kind, list);
    return list;
  }

  /** The short name the model knows it by. Ids are long, and easy to get wrong. */
  ref(kind: KindName, id: string): string {
    const key = `${kind}/${id}`;
    const { letter } = KINDS[kind];
    const name = this.names.get(key) ?? letter + ([...this.known.keys()].filter((n) => n[0] === letter).length + 1);
    this.names.set(key, name);
    this.known.set(name, { kind, id });
    return name;
  }

  /** The things with these names. "c4-c9" is all of c4 to c9. */
  async pick(names: string[]): Promise<Picked[]> {
    const each = names.flatMap((name) => {
      const range = /^([a-z])(\d{1,4})-\1?(\d{1,4})$/.exec(name);
      return range ? Array.from({ length: Math.max(0, Number(range[3]) - Number(range[2]) + 1) }, (_, i) => range[1] + (Number(range[2]) + i)) : [name];
    });
    return await Promise.all([...new Set(each)].map(async (name) => {
      const thing = this.known.get(name);
      if (!thing) throw new Error(`there is nothing called ${startOf(name, 20)}. Use look to get the right name`);
      const d = (await this.list(thing.kind)).find((x) => x._id === thing.id);
      if (!d) throw new Error(`${name} isn't there any more. Use look to see what is`);
      return { kind: thing.kind, d } as Picked;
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
    const changes = this.changes();
    return this.line(changes[changes.length - 1], changes.length);
  }

  /** What is kept for undoing. Too much of it, and nothing is changed at all. */
  private keep(was: unknown[]): void {
    this.kept += JSON.stringify(was).length;
    if (this.kept > ROOM) throw new Error("that is too much for one message. Do the rest in the next one");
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

  /** Whether he has been asked about taking this many off, and has answered since. */
  checkMany(more: number): void {
    if (this.taken + more > WITHOUT_ASKING && !(this.heard && this.earlier.at(-1)?.asked)) {
      this.asked = true;
      throw new Error(`that would take ${this.taken + more} things off, so it needs a yes first. Ask now, saying how many and which, and do it after the answer comes in the next message`);
    }
    this.taken += more;
  }

  /** Every change made in this chat, oldest first. The model knows each by its place, from 1. */
  private changes(): Change[] {
    return [
      ...this.earlier.flatMap((turn) => turn.did.map((saved, index) => ({ saved, index, row: turn._id }))),
      ...this.did.map((saved, index) => ({ saved, index })),
    ];
  }

  private line({ saved }: Change, n: number, text = saved.text): string {
    const names = saved.how === "removed" ? "gone" : inShort(saved.ids.map((id) => this.ref(saved.kind as KindName, this.idNow(id))));
    return `${names} | ${text}${saved.undone ? " (undone since)" : ""} | change ${n}`;
  }

  /** What was saved earlier in this chat, a line each. It comes with every message, so what he has and owes stays out of it. */
  history(): string[] {
    return this.changes().map((change, i) => this.line(change, i + 1, change.saved.app === "finances" ? withoutAmounts(change.saved.text) : undefined));
  }

  /** What was saved for this message after its first `n`, a line each. */
  since(n: number): string[] {
    const all = this.changes();
    const from = all.length - this.did.length + n;
    return all.slice(from).map((change, i) => this.line(change, from + i + 1));
  }

  /** Puts one change back the way it was before. Whatever was changed after it stays. */
  async undo(n: number): Promise<string> {
    const change = this.changes()[n - 1];
    if (!change) throw new Error(`there is no change ${n} in this chat`);
    if (change.saved.undone) throw new Error(`change ${n} was already undone`);
    const line = await this.reverse(change.saved.kind as KindName, change.saved, n);
    change.saved.undone = true;
    if (change.row) await this.ctx.runMutation(internal.assistant.markUndone, { id: change.row, index: change.index });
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
