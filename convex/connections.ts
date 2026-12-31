import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { withoutAmounts } from "./lib/agent/session";
import { cut } from "./lib/connected";
import { lockScreenAction, lockScreenMutation, ownerMutation, ownerQuery } from "./lib/owner";
import { signInId, tryPin, type Tried } from "./lock";
import { ACCESS_MS, backTo, CODE_MS, CONNECTED_MS, describedAt, digestOf, GRACE_MS, introducedBy, isThisServer, mayReturnTo, MOST_RENEWALS, newSecret, readClient, returnsTo, type Client } from "./mcpLogic";

/**
 * The AIs he has connected. Each one got in because he was signed in and typed his PIN for it, on
 * his own page (app/connect). The keys they were given are never kept, only what is needed to
 * recognise them.
 */

const here = () => process.env.CONVEX_SITE_URL!;

const describedRow = (ctx: QueryCtx, clientId: string) => ctx.db.query("mcpClients").withIndex("by_client", (q) => q.eq("clientId", clientId)).unique();
/** What an AI said about itself, in its id or at the address that is its id. */
const clientOf = async (ctx: QueryCtx, clientId: string): Promise<Client | null> => introducedBy(clientId) ?? (await describedRow(ctx, clientId));
const tokenRow = (ctx: QueryCtx, hash: string) => ctx.db.query("mcpTokens").withIndex("by_hash", (q) => q.eq("hash", hash)).unique();
const tokensOf = (ctx: QueryCtx, id: Id<"mcpConnections">) => ctx.db.query("mcpTokens").withIndex("by_connection", (q) => q.eq("connection", id)).collect();

/** Keeps what an AI's own site says about it, for when he types his PIN. */
export const describe = internalMutation({
  args: { clientId: v.string(), name: v.string(), redirects: v.array(v.string()) },
  handler: async (ctx, { clientId, ...said }) => {
    const row = await describedRow(ctx, clientId);
    if (row) await ctx.db.patch(row._id, said);
    else await ctx.db.insert("mcpClients", { clientId, ...said });
  },
});

export const client = internalQuery({ args: { clientId: v.string() }, handler: (ctx, { clientId }) => clientOf(ctx, clientId) });

const asking = { clientId: v.string(), redirectUri: v.string(), challenge: v.string(), state: v.optional(v.string()), resource: v.optional(v.string()) };

/** Reads what an AI says about itself from its own site. Only he can set this off, and it reads one small file. */
async function readFrom(url: URL, clientId: string): Promise<Client | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(8_000) });
    if (!res.ok || Number(res.headers.get("content-length")) > 20_000) return null;
    const text = await res.text();
    if (text.length > 20_000) return null;
    const said = JSON.parse(text) as { client_id?: unknown };
    return said.client_id === clientId ? readClient(said) : null;
  } catch {
    return null;
  }
}

const UNKNOWN = "The dashboard doesn't know this AI any more. Remove the connection in the AI and add it again.";

/** Who is asking, and where the answer goes. Nothing is given out here. */
export const who = lockScreenAction({
  args: asking,
  handler: async (ctx, { clientId, redirectUri, resource }): Promise<{ ok: true; name: string; host: string | null } | { ok: false; why: string }> => {
    if (!isThisServer(resource, here())) return { ok: false, why: "This AI asked for a different dashboard." };
    const url = describedAt(clientId);
    if (url) {
      const said = await readFrom(url, clientId);
      if (!said) return { ok: false, why: "This AI couldn't be checked. Try connecting it again in a minute." };
      await ctx.runMutation(internal.connections.describe, { clientId, ...said });
    }
    const row: Client | null = await ctx.runQuery(internal.connections.client, { clientId });
    if (!row) return { ok: false, why: UNKNOWN };
    if (!mayReturnTo(row.redirects, redirectUri)) return { ok: false, why: "This AI wants the answer sent somewhere it never named, so it can't be connected." };
    return { ok: true, name: row.name, host: returnsTo(redirectUri) };
  },
});

/** Lets an AI in. It always takes the PIN, also in a browser that is past the lock screen. */
export const allow = lockScreenMutation({
  args: { ...asking, pin: v.string() },
  handler: async (ctx, { clientId, redirectUri, challenge, state, resource, pin }): Promise<Exclude<Tried, { ok: true }> | { ok: true; to: string } | { ok: false; why: string }> => {
    const sid = await signInId(ctx);
    if (!(await ctx.db.query("lock").first())) return { ok: false, why: "Choose a PIN on the dashboard first. Then connect this again." };
    const row = await clientOf(ctx, clientId);
    if (!row || !mayReturnTo(row.redirects, redirectUri) || !isThisServer(resource, here()) || !/^[\w-]{43}$/.test(challenge)) return { ok: false, why: UNKNOWN };
    const tried = await tryPin(ctx, sid, pin);
    if (!tried.ok) return tried;

    const now = Date.now();
    // The ones that ran out, or never came back for their keys.
    for (const old of await ctx.db.query("mcpConnections").collect()) if (old.until <= now || (!old.usedAt && old._creationTime < now - CODE_MS)) await cut(ctx, old._id);
    const connection = await ctx.db.insert("mcpConnections", { clientId, name: row.name, host: returnsTo(redirectUri) ?? undefined, until: now + CONNECTED_MS });
    const code = newSecret();
    await ctx.db.insert("mcpTokens", { connection, kind: "code", hash: await digestOf(code), until: now + CODE_MS, challenge, redirectUri });
    return { ok: true, to: backTo(redirectUri, { code, state, iss: here() }) };
  },
});

export interface Keys { access: string; refresh: string; seconds: number }

/** Two new keys: one to work with for an hour, and one to get the next two with. */
async function keysFor(ctx: MutationCtx, { _id: connection, until }: Doc<"mcpConnections">): Promise<Keys | null> {
  const now = Date.now(), access = newSecret(), refresh = newSecret();
  const all = await tokensOf(ctx, connection);
  if (all.filter((t) => t.kind === "refresh" && t._creationTime > now - 60 * 60_000).length >= MOST_RENEWALS) {
    await cut(ctx, connection);
    return null;
  }
  // A used one is remembered for a day, to notice when it turns up again.
  for (const old of all) if (old.until <= now || (old.usedAt ?? now) < now - 24 * 60 * 60_000) await ctx.db.delete(old._id);
  const accessUntil = Math.min(until, now + ACCESS_MS);
  await ctx.db.insert("mcpTokens", { connection, kind: "access", hash: await digestOf(access), until: accessUntil });
  await ctx.db.insert("mcpTokens", { connection, kind: "refresh", hash: await digestOf(refresh), until });
  await ctx.db.patch(connection, { usedAt: now });
  return { access, refresh, seconds: Math.floor((accessUntil - now) / 1_000) };
}

/** Trades the code he sent the AI back with, or the key for the next two, for two new keys. Null when it is no good. */
export const trade = internalMutation({
  args: { kind: v.union(v.literal("code"), v.literal("refresh")), given: v.string(), clientId: v.string(), verifier: v.optional(v.string()), redirectUri: v.optional(v.string()) },
  handler: async (ctx, { kind, given, clientId, verifier, redirectUri }): Promise<Keys | null> => {
    const now = Date.now();
    const row = await tokenRow(ctx, await digestOf(given));
    const connection = row && (await ctx.db.get(row.connection));
    if (row?.kind !== kind || !connection || connection.clientId !== clientId || connection.until <= now) return null;
    // Used before, so there are two that have it, and no telling which one is the AI.
    if (row.usedAt !== undefined && (kind === "code" || now - row.usedAt > GRACE_MS)) {
      await cut(ctx, connection._id);
      return null;
    }
    if (row.until <= now) return null;
    if (kind === "code" && (row.redirectUri !== redirectUri || !verifier || (await digestOf(verifier)) !== row.challenge)) return null;
    if (row.usedAt === undefined) await ctx.db.patch(row._id, { usedAt: now });
    return await keysFor(ctx, connection);
  },
});

/** Which connected AI has this key. Null when none does. */
export const holder = internalMutation({
  args: { access: v.string() },
  handler: async (ctx, { access }): Promise<{ name: string } | null> => {
    const now = Date.now();
    const row = await tokenRow(ctx, await digestOf(access));
    const connection = row && (await ctx.db.get(row.connection));
    if (row?.kind !== "access" || row.until <= now || !connection || connection.until <= now) return null;
    if (now - (connection.usedAt ?? 0) > 60_000) await ctx.db.patch(connection._id, { usedAt: now });
    return { name: connection.name };
  },
});

/** For Settings. */
export const list = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("mcpConnections").collect();
    const changes = await ctx.db.query("changes").withIndex("by_n").order("desc").take(8);
    return {
      address: `${here()}/mcp`,
      connections: all.flatMap(({ _id, name, host, until, usedAt }) => (usedAt ? [{ _id, name, host, until, usedAt }] : [])).sort((a, b) => b.usedAt - a.usedAt),
      changes: changes.map((c) => ({ n: c.n, by: c.by, at: c._creationTime, undone: !!c.undone, text: withoutAmounts(c.text) })),
    };
  },
});

export const disconnect = ownerMutation({ args: { id: v.id("mcpConnections") }, handler: (ctx, { id }) => cut(ctx, id) });
