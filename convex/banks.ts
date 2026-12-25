import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, type ActionCtx } from "./_generated/server";
import { accessParts, atSimplefin, claimAddress, keepChoices, readReply, type BankReply } from "./bankLogic";
import { ownerAction, ownerMutation, ownerQuery } from "./lib/owner";
import { checkText } from "./lib/validate";
import { accountKind, liveAccount } from "./schema";

/**
 * His real balances, read through SimpleFIN (simplefin.org/protocol.html). It can only read.
 *
 * `access` on the `bankLink` row is what reads them. It is used here and nowhere else: never
 * return it, never log it, and leave it out of anything saved outside this database.
 */

/** SimpleFIN allows 24 checks a day and turns the link off well past that. The timer needs a few. */
const A_DAY = 24;
const BY_HAND = 20;
const DAY = 86_400_000;

type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });

export const getBanks = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const link = await ctx.db.query("bankLink").first();
    if (!link) return null;
    const { connectedAt, checkedAt, problems, lost, accounts, skipped } = link;
    return { connectedAt, checkedAt, problems, lost, accounts, skipped };
  },
});

/** Trades the code he pasted for the link, then reads the balances. A code works once. */
export const connect = ownerAction({
  args: { code: v.string() },
  handler: async (ctx, { code }): Promise<Result> => {
    const address = claimAddress(code);
    if (!address) return no("That isn't a SimpleFIN setup token. Copy all of it and paste it here again.");
    let access = "";
    try {
      const res = await fetch(address, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(60_000) });
      // SimpleFIN asks for this warning: a used code can mean someone else has the link.
      if (res.status === 403) return no("SimpleFIN says that token was already used. If that wasn't you, turn it off there. Then make a new one and paste it here.");
      if (res.ok) access = (await res.text()).trim();
      else console.error(`SimpleFIN answered a code with ${res.status}`);
    } catch (e) {
      console.error("SimpleFIN could not be reached:", e instanceof Error ? e.name : "unknown");
    }
    if (!accessParts(access)) return no("SimpleFIN didn't answer the way it should. Make a new setup token there and try again.");
    await ctx.runMutation(internal.banks.keepLink, { access });
    await readBalances(ctx, A_DAY);
    return { ok: true };
  },
});

/** Reads the balances now, instead of waiting for the timer (convex/crons.ts). */
export const checkNow = ownerAction({
  args: {},
  handler: async (ctx): Promise<Result> => await readBalances(ctx, BY_HAND),
});

export const checkBanks = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => void (await readBalances(ctx, A_DAY)),
});

async function readBalances(ctx: ActionCtx, limit: number): Promise<Result> {
  const link: { access: string; from: number } | null = await ctx.runMutation(internal.banks.takeTurn, { limit });
  if (!link) return no("That's as often as SimpleFIN allows for now. It checks again by itself a few times a day.");
  const found = await ask(link.access);
  if (!found) return no("SimpleFIN didn't answer. Try again in a minute.");
  await ctx.runMutation(internal.banks.keepReply, { from: link.from, ...found });
  return { ok: true };
}

/**
 * One check: the balances, or something only he can fix. Null when SimpleFIN just didn't
 * answer, which passes by itself. Never an error, because one could hold the link.
 */
async function ask(access: string): Promise<(Partial<BankReply> & { problems: string[]; lost?: boolean }) | null> {
  const parts = accessParts(access);
  if (!parts) return null;
  let url = `${parts.address}/accounts?version=2&balances-only=1`;
  try {
    // A slow bank makes SimpleFIN send the question round again. The sign-in only follows it to SimpleFIN.
    for (let hop = 0; hop < 10; hop++) {
      const res = await fetch(url, { headers: { Authorization: parts.auth }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
      const next = res.status >= 300 && res.status < 400 && atSimplefin(res.headers.get("location") ?? "", url);
      if (next) {
        url = next.href;
        continue;
      }
      if (res.status === 403) return { problems: ["SimpleFIN turned this connection off. Make a new setup token there and paste it here."], lost: true };
      if (res.status === 402) return { problems: ["SimpleFIN needs its subscription paid before it sends balances again."] };
      const reply = res.ok ? readReply(await res.json(), Date.now()) : null;
      if (!reply) {
        console.error(`SimpleFIN answered a check with ${res.status}`);
        return null;
      }
      if (!reply.accounts.length && !reply.problems.length && !reply.skipped.length) reply.problems.push("SimpleFIN has no accounts to show yet. Add your banks there, then check again.");
      return reply;
    }
    console.error("SimpleFIN kept sending the question round");
  } catch (e) {
    console.error("SimpleFIN could not be read:", e instanceof Error ? e.name : "unknown");
  }
  return null;
}

export const keepLink = internalMutation({
  args: { access: v.string() },
  handler: async (ctx, { access }) => {
    const link = await ctx.db.query("bankLink").first();
    const fresh = { access, connectedAt: Date.now(), checks: [], problems: [], lost: undefined };
    // A new code for a link he already has: his names and choices stay.
    if (link) await ctx.db.patch(link._id, fresh);
    else await ctx.db.insert("bankLink", { ...fresh, accounts: [] });
  },
});

/** Counts this check against the day's allowance and hands over the link, or nothing. */
export const takeTurn = internalMutation({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const link = await ctx.db.query("bankLink").first();
    if (!link) return null;
    const now = Date.now();
    const checks = link.checks.filter((at) => at > now - DAY);
    if (checks.length >= limit) return null;
    await ctx.db.patch(link._id, { checks: [...checks, now] });
    return { access: link.access, from: link.connectedAt };
  },
});

export const keepReply = internalMutation({
  args: { from: v.number(), accounts: v.optional(v.array(liveAccount)), problems: v.array(v.string()), skipped: v.optional(v.array(v.string())), lost: v.optional(v.boolean()) },
  handler: async (ctx, { from, accounts, problems, skipped, lost }) => {
    const link = await ctx.db.query("bankLink").first();
    // He disconnected, or connected again, while this was on its way.
    if (!link || link.connectedAt !== from) return;
    const read = accounts && { checkedAt: Date.now(), accounts: keepChoices(link.accounts, { accounts, problems }), skipped };
    await ctx.db.patch(link._id, { problems, lost, ...read });
  },
});

/** His own name for a connected account, what kind it is, whether it shows, and its balance when the bank is behind. What is left out stays as it was. */
export const changeAccount = ownerMutation({
  args: { key: v.string(), label: v.optional(v.string()), as: v.optional(accountKind), off: v.optional(v.boolean()), balance: v.optional(v.number()) },
  handler: async (ctx, { key, label, as, off, balance }) => {
    checkText(label, "Name");
    if (balance !== undefined && !(Math.abs(balance) <= 1e12)) throw new Error("That balance isn't an amount");
    const link = await ctx.db.query("bankLink").first();
    if (!link?.accounts.some((a) => a.key === key)) throw new Error("That account isn't connected any more");
    await ctx.db.patch(link._id, {
      accounts: link.accounts.map((a) => a.key !== key ? a : {
        ...a,
        ...(label !== undefined && { label: label.trim() || undefined }),
        ...(as && { as }),
        ...(off !== undefined && { off: off || undefined }),
        ...(balance !== undefined && { balance: Math.round(balance * 100) / 100, at: Date.now(), byHand: true }),
      }),
    });
  },
});

/** Forgets the link and the balances it brought. The accounts he typed are untouched. */
export const disconnect = ownerMutation({
  args: {},
  handler: async (ctx) => {
    for (const link of await ctx.db.query("bankLink").collect()) await ctx.db.delete(link._id);
  },
});
