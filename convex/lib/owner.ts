import type { Auth } from "convex/server";
import { action, mutation, query } from "../_generated/server";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "./ownerId";

/**
 * This app has one user. Every function a browser can call goes through one of
 * the wrappers below, which refuse anyone but the owner.
 *
 * "Signed in" is never enough on its own.
 *
 * Use internalQuery / internalMutation / internalAction for anything the
 * interface does not call. Never export a bare query, mutation or action:
 * tests/access.test.ts fails if one appears.
 */
export async function requireOwner(ctx: { auth: Auth }): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity?.subject !== OWNER_CLERK_USER_ID || identity.issuer !== CLERK_ISSUER) {
    throw new Error("Not authorized");
  }
}

// The casts keep Convex's own argument and return type inference.
/* eslint-disable @typescript-eslint/no-explicit-any */
function guarded(build: any) {
  return (def: any) =>
    build({
      ...def,
      handler: async (ctx: any, args: any) => {
        await requireOwner(ctx);
        return await def.handler(ctx, args);
      },
    });
}

export const ownerQuery = guarded(query) as typeof query;
export const ownerMutation = guarded(mutation) as typeof mutation;
export const ownerAction = guarded(action) as typeof action;
