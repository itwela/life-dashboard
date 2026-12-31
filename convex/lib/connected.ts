import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Ends an AI's connection, and every key it was given with it. */
export async function cut(ctx: MutationCtx, id: Id<"mcpConnections">): Promise<void> {
  for (const token of await ctx.db.query("mcpTokens").withIndex("by_connection", (q) => q.eq("connection", id)).collect()) await ctx.db.delete(token._id);
  if (await ctx.db.get(id)) await ctx.db.delete(id);
}

/** For when the PIN changes: an AI that got in with the old one is out. */
export async function cutAll(ctx: MutationCtx): Promise<void> {
  for (const { _id } of await ctx.db.query("mcpConnections").collect()) await cut(ctx, _id);
}
