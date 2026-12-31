import type { Auth, GenericDatabaseReader, UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { action, mutation, query } from "../_generated/server";
import { CLERK_ISSUER, MCP_ISSUER, OWNER_CLERK_USER_ID } from "./ownerId";

/**
 * This app has one user. Every function a browser can call goes through one of
 * the wrappers below, which refuse anyone but the owner, and the owner too until
 * the PIN has been typed in on that browser (convex/lock.ts).
 *
 * "Signed in" is never enough on its own.
 *
 * Use internalQuery / internalMutation / internalAction for anything the
 * interface does not call. Never export a bare query, mutation or action:
 * tests/access.test.ts fails if one appears.
 */
export async function requireOwner(ctx: { auth: Auth }): Promise<UserIdentity> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity?.subject !== OWNER_CLERK_USER_ID || identity.issuer !== CLERK_ISSUER) {
    throw new Error("Not authorized");
  }
  return identity;
}

type Db = GenericDatabaseReader<DataModel>;

export const signInRow = (db: Db, sid: string) => db.query("signIns").withIndex("by_sid", (q) => q.eq("sid", sid)).unique();

/** Whether this sign-in is past the lock screen. With no PIN chosen yet there is no lock. */
export async function isOpen(db: Db, who: UserIdentity): Promise<boolean> {
  // Clerk signs what a browser sends, and never says this. Only someone logged in to the
  // database itself can (scripts/dash.mjs), and they have full access anyway.
  if (who.terminal === true) return true;
  if (!(await db.query("lock").first())) return true;
  const row = typeof who.sid === "string" && (await signInRow(db, who.sid));
  return !!row && row.openUntil > Date.now();
}

// The casts keep Convex's own argument and return type inference.
/* eslint-disable @typescript-eslint/no-explicit-any */
/** A tool that a connected AI uses. He typed his PIN to connect it, and it only gets here while that lasts (convex/mcp.ts). */
const isTool = (who: UserIdentity | null) => who?.issuer === MCP_ISSUER && who.subject === OWNER_CLERK_USER_ID;
async function requireTool(ctx: { auth: Auth }): Promise<void> {
  if (!isTool(await ctx.auth.getUserIdentity())) throw new Error("Not authorized");
}

/** The owner, past the lock screen, or an AI he connected. An action has no database, so it sends a query to look. */
export async function requireOpen(ctx: any): Promise<void> {
  if (isTool(await ctx.auth.getUserIdentity())) return;
  const who = await requireOwner(ctx);
  if (!(ctx.db ? await isOpen(ctx.db, who) : await ctx.runQuery(internal.lock.check, {}))) throw new ConvexError({ locked: true });
}

function guarded(build: any, check: (ctx: any) => Promise<unknown>) {
  return (def: any) =>
    build({
      ...def,
      handler: async (ctx: any, args: any) => {
        await check(ctx);
        return await def.handler(ctx, args);
      },
    });
}

export const ownerQuery = guarded(query, requireOpen) as typeof query;
export const ownerMutation = guarded(mutation, requireOpen) as typeof mutation;
export const ownerAction = guarded(action, requireOpen) as typeof action;

/** For the lock screen itself, which has to work while everything else is locked. */
export const lockScreenQuery = guarded(query, requireOwner) as typeof query;
export const lockScreenMutation = guarded(mutation, requireOwner) as typeof mutation;
export const lockScreenAction = guarded(action, requireOwner) as typeof action;

/** Only for the server's own calls to itself, never for a browser. */
export const mcpAction = guarded(action, requireTool) as typeof action;
