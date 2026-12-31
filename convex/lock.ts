import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { cutAll } from "./lib/connected";
import { isOpen, lockScreenMutation, lockScreenQuery, requireOwner, signInRow } from "./lib/owner";
import { OPEN_MS, QUIET_MS, TRIES, pinTrouble, waitAfter } from "./lockLogic";

// The PIN on the whole dashboard. lib/owner.ts turns every other function down until the
// browser asking has given it, so the data never leaves the server for a locked page.

export type Tried = { ok: true } | { ok: false; left: number; waitUntil: number | null };

/** The row that counts for every sign-in that has never got in. */
const NEW_ONES = "";
/** Slow on purpose. Anyone who can read this table can read everything the PIN protects, but he may use the number elsewhere. */
const ROUNDS = 200_000;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

async function hashOf(pin: string, salt: string): Promise<string> {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", bytes(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(salt), iterations: ROUNDS }, key, 256)));
}

/** Which of his sign-ins this is. Each browser he signs in on is one, and locks on its own. */
export async function signInId(ctx: MutationCtx): Promise<string> {
  const { sid } = await requireOwner(ctx);
  if (typeof sid !== "string" || !sid) throw new ConvexError("This sign-in can't be told apart from the others.");
  return sid;
}

/**
 * One try at the PIN. A browser that has got in before is counted on its own, and all the rest
 * together. So signing in again buys no more tries, and someone guessing somewhere else can't
 * lock him out of a browser he already uses.
 *
 * A wrong PIN is an answer, never an error: an error would undo the count.
 */
export async function tryPin(ctx: MutationCtx, sid: string, pin: string): Promise<Tried> {
  const lock = await ctx.db.query("lock").first();
  if (!lock) return { ok: true };
  const row = (await signInRow(ctx.db, sid)) ?? (await signInRow(ctx.db, NEW_ONES)) ?? (await ctx.db.get(await ctx.db.insert("signIns", { sid: NEW_ONES, openUntil: 0, misses: 0, waitUntil: 0 })))!;
  const now = Date.now();
  if (row.waitUntil > now) return { ok: false, left: 0, waitUntil: row.waitUntil };
  const right = (await hashOf(pin, lock.salt)) === lock.hash;
  const misses = right ? 0 : row.misses + 1;
  const wait = waitAfter(misses);
  await ctx.db.patch(row._id, { misses, waitUntil: wait && now + wait });
  return right ? { ok: true } : { ok: false, left: Math.max(0, TRIES - misses), waitUntil: wait ? now + wait : null };
}

async function letIn(ctx: MutationCtx, sid: string): Promise<void> {
  const openUntil = Date.now() + OPEN_MS;
  const row = await signInRow(ctx.db, sid);
  if (row) await ctx.db.patch(row._id, { openUntil });
  const id = row?._id ?? (await ctx.db.insert("signIns", { sid, openUntil, misses: 0, waitUntil: 0 }));
  await ctx.scheduler.runAt(openUntil, internal.lock.expire, { id });
}

export const status = lockScreenQuery({
  args: {},
  handler: async (ctx) => {
    const who = await requireOwner(ctx);
    const row = (typeof who.sid === "string" && (await signInRow(ctx.db, who.sid))) || (await signInRow(ctx.db, NEW_ONES));
    return {
      chosen: (await ctx.db.query("lock").first()) !== null,
      open: await isOpen(ctx.db, who),
      waitUntil: row && row.waitUntil > Date.now() ? row.waitUntil : null,
    };
  },
});

export const open = lockScreenMutation({
  args: { pin: v.string() },
  handler: async (ctx, { pin }): Promise<Tried> => {
    const sid = await signInId(ctx);
    const tried = await tryPin(ctx, sid, pin);
    if (tried.ok) await letIn(ctx, sid);
    return tried;
  },
});

/** Sets the PIN. Once there is one, that takes the one it replaces. */
export const choose = lockScreenMutation({
  args: { pin: v.string(), current: v.optional(v.string()) },
  handler: async (ctx, { pin, current }): Promise<Tried> => {
    const sid = await signInId(ctx);
    const trouble = pinTrouble(pin);
    if (trouble) throw new ConvexError(trouble);
    const tried = await tryPin(ctx, sid, current ?? "");
    if (!tried.ok) return tried;
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const kept = { salt, hash: await hashOf(pin, salt) };
    const lock = await ctx.db.query("lock").first();
    if (lock) await ctx.db.patch(lock._id, kept);
    else await ctx.db.insert("lock", kept);
    // Everywhere else has to give the new one, and every AI has to be connected again.
    await cutAll(ctx);
    for (const row of await ctx.db.query("signIns").collect()) if (row.openUntil) await ctx.db.patch(row._id, { openUntil: 0 });
    await letIn(ctx, sid);
    return { ok: true };
  },
});

/**
 * Locks this browser, and says whether it did. A tab asking only because nobody has used it
 * is turned down while another tab is in use: they lock together.
 */
export const shut = lockScreenMutation({
  args: { idle: v.optional(v.boolean()) },
  handler: async (ctx, { idle }): Promise<boolean> => {
    const row = await signInRow(ctx.db, await signInId(ctx));
    if (!row) return true;
    const heardFrom = row.openUntil - OPEN_MS;
    if (idle && Date.now() - heardFrom < QUIET_MS) return false;
    await ctx.db.patch(row._id, { openUntil: 0 });
    return true;
  },
});

/** He is still there. */
export const stay = lockScreenMutation({
  args: {},
  handler: async (ctx) => {
    const row = await signInRow(ctx.db, await signInId(ctx));
    if (row && row.openUntil > Date.now()) await ctx.db.patch(row._id, { openUntil: Date.now() + OPEN_MS });
  },
});

/** For actions, which can't read the database themselves (lib/owner.ts). */
export const check = internalQuery({ args: {}, handler: async (ctx): Promise<boolean> => isOpen(ctx.db, await requireOwner(ctx)) });

/** Changes the row when its time is up, so a page left open finds out instead of keeping what it has. */
export const expire = internalMutation({
  args: { id: v.id("signIns") },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row?.openUntil) return;
    if (row.openUntil > Date.now()) await ctx.scheduler.runAt(row.openUntil, internal.lock.expire, { id });
    else await ctx.db.patch(id, { openUntil: 0 });
  },
});

/** For a forgotten PIN, and only from the terminal: `npx convex run lock:forget`. The next visit chooses a new one. */
export const forget = internalMutation({
  args: {},
  handler: async (ctx) => {
    await cutAll(ctx);
    for (const row of await ctx.db.query("lock").collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("signIns").collect()) await ctx.db.delete(row._id);
  },
});
