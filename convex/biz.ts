import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { codeOf, GRADES, isGrade, sameItem, type Price } from "./bizLogic";
import { acceptUpload, releaseFile, type SaveResult } from "./lib/files";
import { ownerMutation, ownerQuery } from "./lib/owner";
import { checkCount, checkDay, checkLink, checkNumber, checkText, NOTES } from "./lib/validate";

/**
 * The Business app: each business with its people on a map, its papers and facts, what to do next,
 * and for one that flips phones, who buys them, for how much, and the phones themselves.
 *
 * On every save, a field left out stays as it is and null clears it. Nothing here deletes a row:
 * what he takes off is marked `removedAt`, so it can come back. All of it is private, so names,
 * places and prices live here and never in the code: the repository is public.
 */

const text = v.optional(v.union(v.string(), v.null()));
const number = v.optional(v.union(v.number(), v.null()));
const flag = v.optional(v.union(v.boolean(), v.null()));
const MAX = 1_000_000;

export const bizKind = v.union(v.literal("work"), v.literal("flip"));
export const paperState = v.union(v.literal("have"), v.literal("fix"), v.literal("need"));
export const bizPrice = v.object({ item: v.string(), excellent: v.optional(v.number()), good: v.optional(v.number()), fair: v.optional(v.number()), broken: v.optional(v.number()) });
export const bizLine = v.object({ label: v.string(), value: v.string(), tone: v.optional(v.union(v.literal("good"), v.literal("wait"))) });

const homeFields = { homePlace: text, homeLng: number, homeLat: number };
const personFields = {
  code: text, place: text, lng: number, lat: number, pays: flag, hint: text, what: text, about: text, link: text,
  lines: v.optional(v.union(v.array(bizLine), v.null())), prices: v.optional(v.union(v.array(bizPrice), v.null())), pricedOn: text, priceNote: text,
};
const paperFields = { state: v.optional(paperState), hint: text, note: text };
const phoneFields = { grade: text, storage: text, paid: number, boughtOn: text, soldFor: number, soldOn: text, soldTo: text, notes: text };

type Given<F extends Record<string, Parameters<typeof v.optional>[0]>> = { [K in keyof F]?: Infer<F[K]> };

/** Null and empty text take a field off. What was left out is not in it at all. */
function tidy<T extends Record<string, unknown>>(fields: T) {
  const out: Record<string, unknown> = {};
  for (const [k, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const said = typeof value === "string" ? value.trim() : value;
    out[k] = said === null || said === "" || said === false || (Array.isArray(said) && !said.length) ? undefined : said;
  }
  return out as { [K in keyof T]?: Exclude<T[K], null> };
}

function checkName(name: string | undefined, isNew: boolean, what = "a name") {
  checkText(name, "Name", 120);
  if ((isNew || name !== undefined) && !name?.trim()) throw new Error(`Give it ${what}`);
}

/** A place is a name and a spot, or nothing. */
function checkSpot(s: { place?: string | null; lng?: number | null; lat?: number | null }) {
  checkText(s.place, "Place", 120);
  checkNumber(s.lng, "Place", -180, 180);
  checkNumber(s.lat, "Place", -90, 90);
  const given = [s.place, s.lng, s.lat].filter((x) => x !== undefined);
  const set = given.filter((x) => x !== null && x !== "");
  if (given.length && (given.length !== 3 || (set.length && set.length !== 3))) throw new Error("A place needs its name and where it is");
}

function checkPerson(p: Given<typeof personFields>) {
  checkSpot(p);
  checkText(p.code, "Letters", 3);
  for (const k of ["hint", "what", "priceNote"] as const) checkText(p[k], k, 80);
  checkText(p.about, "About", 600);
  checkLink(p.link);
  checkDay(p.pricedOn, "Checked on");
  checkCount(p.lines ?? [], "lines", 8);
  for (const l of p.lines ?? []) {
    checkText(l.label, "Line", 40);
    checkText(l.value, "Line", 80);
    if (!l.label.trim() || !l.value.trim()) throw new Error("A line needs both sides");
  }
  checkCount(p.prices ?? [], "prices", 200);
  (p.prices ?? []).forEach((row: Price, i, all) => {
    checkText(row.item, "Item", 80);
    if (!row.item.trim()) throw new Error("Say what the price is for");
    if (all.findIndex((other) => sameItem(other.item, row.item)) < i) throw new Error(`${row.item.trim()} is on the list twice`);
    for (const g of GRADES) checkNumber(row[g], "Price", 0, MAX);
    if (GRADES.every((g) => row[g] === undefined)) throw new Error(`${row.item.trim()} has no price`);
  });
}

function checkPhone(p: Given<typeof phoneFields>) {
  if (p.grade && !isGrade(p.grade)) throw new Error("Pick its condition");
  checkText(p.storage, "Storage", 40);
  checkText(p.soldTo, "Sold to", 120);
  checkText(p.notes, "Notes", NOTES);
  checkNumber(p.paid, "Paid", 0, MAX);
  checkNumber(p.soldFor, "Sold for", 0, MAX);
  checkDay(p.boughtOn, "Bought on");
  checkDay(p.soldOn, "Sold on");
}

type Table = "bizPeople" | "bizPapers" | "bizFacts" | "bizMoves" | "bizPhones";

async function bizOf(ctx: MutationCtx, id: Id<"businesses">) {
  const biz = await ctx.db.get(id);
  if (!biz) throw new Error("That business isn't here");
  return biz;
}

/** The row being changed, once it is certain that it belongs to this business. */
async function rowOf<T extends Table>(ctx: MutationCtx, biz: Id<"businesses">, id: Id<T>): Promise<Doc<T>> {
  const row = (await ctx.db.get(id)) as Doc<T> | null;
  if (row?.biz !== biz) throw new Error("That isn't part of this business");
  return row;
}

async function nextOrder(ctx: MutationCtx, table: Table, biz: Id<"businesses">) {
  const rows = await ctx.db.query(table).withIndex("by_biz", (q) => q.eq("biz", biz)).collect();
  return rows.reduce((m, r) => Math.max(m, r.order), -1) + 1;
}

const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

/** Everything the app shows. A private fact stays here: only that there is one is sent. */
export const getAll = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const [businesses, people, papers, facts, moves, phones] = await Promise.all([
      ctx.db.query("businesses").collect(), ctx.db.query("bizPeople").collect(), ctx.db.query("bizPapers").collect(),
      ctx.db.query("bizFacts").collect(), ctx.db.query("bizMoves").collect(), ctx.db.query("bizPhones").collect(),
    ]);
    const kept = businesses.filter((b) => !b.removedAt).sort(byOrder);
    const here = new Set<string>(kept.map((b) => b._id));
    const mine = <T extends { biz: string; removedAt?: number; order: number }>(list: T[]) => list.filter((r) => !r.removedAt && here.has(r.biz)).sort(byOrder);
    return {
      businesses: kept.map(({ logo, ...b }) => ({ ...b, ...(logo && { logoUrl: `/api/files/biz-logo/${b._id}?v=${logo.slice(-8)}` }) })),
      people: mine(people),
      papers: mine(papers).map(({ file, ...p }) => ({ ...p, ...(file && { url: `/api/files/biz-paper/${p._id}` }) })),
      facts: mine(facts).map(({ value, ...f }) => (f.secret ? { ...f, kept: value !== undefined } : { ...f, value })),
      moves: mine(moves),
      phones: mine(phones),
    };
  },
});

/** One private fact, asked for only when he presses Show or Copy. */
export const getFact = ownerQuery({
  args: { id: v.id("bizFacts") },
  handler: async (ctx, { id }) => (await ctx.db.get(id))?.value ?? null,
});

async function insertBiz(ctx: MutationCtx, fields: Given<typeof homeFields> & { name: string; kind: Infer<typeof bizKind> }) {
  checkName(fields.name, true);
  checkSpot({ place: fields.homePlace, lng: fields.homeLng, lat: fields.homeLat });
  const { name, kind, ...home } = fields;
  const now = Date.now();
  const order = (await ctx.db.query("businesses").collect()).reduce((m, b) => Math.max(m, b.order), -1) + 1;
  return await ctx.db.insert("businesses", { ...tidy(home), name: name.trim(), kind, order, createdAt: now, updatedAt: now });
}

export const saveBusiness = ownerMutation({
  args: { id: v.optional(v.id("businesses")), name: v.optional(v.string()), kind: v.optional(bizKind), ...homeFields },
  handler: async (ctx, { id, kind, ...fields }) => {
    if (!id) return await insertBiz(ctx, { ...fields, name: fields.name ?? "", kind: kind ?? "work" });
    checkName(fields.name, false);
    checkSpot({ place: fields.homePlace, lng: fields.homeLng, lat: fields.homeLat });
    await bizOf(ctx, id);
    // What kind it is decides what is kept about it, so that never changes.
    await ctx.db.patch(id, { ...tidy(fields), updatedAt: Date.now() });
    return id;
  },
});

export const setLogo = ownerMutation({
  args: { id: v.id("businesses"), file: v.id("_storage") },
  handler: async (ctx, { id, file }): Promise<SaveResult> => {
    const was = (await bizOf(ctx, id)).logo;
    const upload = await acceptUpload(ctx, file, "shot");
    if (!upload.ok) return upload;
    await ctx.db.patch(id, { logo: file, updatedAt: Date.now() });
    if (was) await releaseFile(ctx, was);
    return { ok: true };
  },
});

export const savePerson = ownerMutation({
  args: { id: v.optional(v.id("bizPeople")), biz: v.id("businesses"), name: v.optional(v.string()), ...personFields },
  handler: async (ctx, { id, biz, name, ...fields }) => {
    checkName(name, !id);
    checkPerson(fields);
    await bizOf(ctx, biz);
    const now = Date.now(), row = tidy(fields);
    if (row.code) row.code = row.code.toUpperCase();
    if (id) {
      const was = await rowOf(ctx, biz, id);
      // Empty letters go back to the ones made from the name.
      const code = "code" in row ? row.code ?? codeOf(name ?? was.name) : was.code;
      await ctx.db.patch(id, { ...row, code, ...(name !== undefined && { name: name.trim() }), updatedAt: now });
      return id;
    }
    return await ctx.db.insert("bizPeople", { ...row, biz, name: name!.trim(), code: row.code ?? codeOf(name!), order: await nextOrder(ctx, "bizPeople", biz), createdAt: now, updatedAt: now });
  },
});

export const savePaper = ownerMutation({
  args: { id: v.optional(v.id("bizPapers")), biz: v.id("businesses"), title: v.optional(v.string()), file: v.optional(v.id("_storage")), ...paperFields },
  handler: async (ctx, { id, biz, title, file, state, ...fields }): Promise<SaveResult> => {
    checkName(title, !id, "a title");
    checkText(fields.hint, "Hint", 80);
    checkText(fields.note, "Note", 2_000);
    await bizOf(ctx, biz);
    const was = id && (await rowOf(ctx, biz, id));
    let sent = {};
    if (file) {
      const upload = await acceptUpload(ctx, file, "record");
      if (!upload.ok) return upload;
      sent = { file, mimeType: upload.mimeType };
    }
    const now = Date.now(), row = { ...tidy(fields), ...sent, ...(title !== undefined && { title: title.trim() }) };
    if (was) {
      await ctx.db.patch(was._id, { ...row, ...(state && { state }), updatedAt: now });
      if (file && was.file) await releaseFile(ctx, was.file);
    } else {
      await ctx.db.insert("bizPapers", { ...row, title: title!.trim(), biz, state: state ?? (file ? "have" : "need"), order: await nextOrder(ctx, "bizPapers", biz), createdAt: now, updatedAt: now });
    }
    return { ok: true };
  },
});

export const saveFact = ownerMutation({
  args: { id: v.optional(v.id("bizFacts")), biz: v.id("businesses"), label: v.optional(v.string()), value: text, secret: flag },
  handler: async (ctx, { id, biz, label, ...fields }) => {
    checkName(label, !id, "a label");
    checkText(fields.value, "That", 400);
    await bizOf(ctx, biz);
    const now = Date.now(), row = tidy(fields);
    if (id) {
      await rowOf(ctx, biz, id);
      await ctx.db.patch(id, { ...row, ...(label !== undefined && { label: label.trim() }), updatedAt: now });
      return id;
    }
    return await ctx.db.insert("bizFacts", { ...row, biz, label: label!.trim(), order: await nextOrder(ctx, "bizFacts", biz), createdAt: now, updatedAt: now });
  },
});

export const saveMove = ownerMutation({
  args: { id: v.optional(v.id("bizMoves")), biz: v.id("businesses"), title: v.optional(v.string()), note: text, done: v.optional(v.boolean()) },
  handler: async (ctx, { id, biz, title, done, note }) => {
    checkName(title, !id, "a title");
    checkText(note, "Note", 2_000);
    await bizOf(ctx, biz);
    const now = Date.now(), row = { ...tidy({ note }), ...(done !== undefined && { doneAt: done ? now : undefined }) };
    if (id) {
      await rowOf(ctx, biz, id);
      await ctx.db.patch(id, { ...row, ...(title !== undefined && { title: title.trim() }), updatedAt: now });
      return id;
    }
    return await ctx.db.insert("bizMoves", { ...row, biz, title: title!.trim(), order: await nextOrder(ctx, "bizMoves", biz), createdAt: now, updatedAt: now });
  },
});

export const savePhone = ownerMutation({
  args: { id: v.optional(v.id("bizPhones")), biz: v.id("businesses"), model: v.optional(v.string()), ...phoneFields },
  handler: async (ctx, { id, biz, model, ...fields }) => {
    checkName(model, !id, "a model");
    checkPhone(fields);
    if ((await bizOf(ctx, biz)).kind !== "flip") throw new Error("That business doesn't sell phones");
    const now = Date.now(), { grade, ...row } = tidy(fields);
    if (id) {
      await rowOf(ctx, biz, id);
      await ctx.db.patch(id, { ...row, ...(grade && { grade }), ...(model !== undefined && { model: model.trim() }), updatedAt: now });
      return id;
    }
    return await ctx.db.insert("bizPhones", { ...row, grade: grade ?? "good", biz, model: model!.trim(), order: await nextOrder(ctx, "bizPhones", biz), createdAt: now, updatedAt: now });
  },
});

/** Takes anything here off the page, or puts it back. The row stays, and so does a paper's file. */
export const setGone = ownerMutation({
  args: { id: v.union(v.id("businesses"), v.id("bizPeople"), v.id("bizPapers"), v.id("bizFacts"), v.id("bizMoves"), v.id("bizPhones")), gone: v.boolean() },
  handler: async (ctx, { id, gone }) => {
    if (!(await ctx.db.get(id))) throw new Error("That isn't here");
    await ctx.db.patch(id, { removedAt: gone ? Date.now() : undefined });
  },
});

/** A business with everything already known about it, in one go. A second time it is refused, so nothing doubles. */
export const addBusinessWithRecords = ownerMutation({
  args: {
    business: v.object({ name: v.string(), kind: bizKind, ...homeFields }),
    people: v.array(v.object({ name: v.string(), ...personFields })),
    papers: v.array(v.object({ title: v.string(), ...paperFields })),
    facts: v.array(v.object({ label: v.string(), value: text, secret: flag })),
    moves: v.array(v.object({ title: v.string(), note: text })),
  },
  handler: async (ctx, { business, people, papers, facts, moves }) => {
    if ((await ctx.db.query("businesses").collect()).some((b) => !b.removedAt && b.name === business.name.trim())) throw new Error("That business is here already");
    for (const list of [people, papers, facts, moves]) checkCount(list, "rows", 200);
    const biz = await insertBiz(ctx, business);
    const now = Date.now(), stamp = (order: number) => ({ biz, order, createdAt: now, updatedAt: now });
    for (const [i, { name, ...p }] of people.entries()) {
      checkName(name, true);
      checkPerson(p);
      const row = tidy(p);
      await ctx.db.insert("bizPeople", { ...row, name: name.trim(), code: row.code?.toUpperCase() ?? codeOf(name), ...stamp(i) });
    }
    for (const [i, { title, state, ...p }] of papers.entries()) {
      checkName(title, true, "a title");
      checkText(p.hint, "Hint", 80);
      checkText(p.note, "Note", 2_000);
      await ctx.db.insert("bizPapers", { ...tidy(p), title: title.trim(), state: state ?? "need", ...stamp(i) });
    }
    for (const [i, { label, ...f }] of facts.entries()) {
      checkName(label, true, "a label");
      checkText(f.value, "That", 400);
      await ctx.db.insert("bizFacts", { ...tidy(f), label: label.trim(), ...stamp(i) });
    }
    for (const [i, { title, note }] of moves.entries()) {
      checkName(title, true, "a title");
      checkText(note, "Note", 2_000);
      await ctx.db.insert("bizMoves", { ...tidy({ note }), title: title.trim(), ...stamp(i) });
    }
    return { biz, people: people.length, papers: papers.length, facts: facts.length, moves: moves.length };
  },
});
