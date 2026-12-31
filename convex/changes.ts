import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import schema, { savedThing } from "./schema";

/**
 * Everything the connected AIs changed, in one numbered list. Whichever AI made a change, any of
 * them can put it back (lib/agent/session.ts).
 */

/** How far back a change can still be undone. */
const MOST = 100;
/** One read may take in 16 MB, and a change can hold a third of one. */
const BYTES = 6_000_000;

const at = (ctx: QueryCtx, n: number) => ctx.db.query("changes").withIndex("by_n", (q) => q.eq("n", n)).unique();

/** The latest ones, oldest first, without what it takes to undo them. */
export const recent = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows: Omit<Doc<"changes">, "was" | "_id" | "_creationTime">[] = [];
    let read = 0;
    for await (const { was, _id, _creationTime, ...row } of ctx.db.query("changes").withIndex("by_n").order("desc")) {
      rows.push(row);
      read += was?.length ?? 0;
      if (rows.length === MOST || read > BYTES) break;
    }
    return rows.reverse();
  },
});

/** How things were before that change. */
export const before = internalQuery({ args: { n: v.number() }, handler: async (ctx, { n }) => (await at(ctx, n))?.was });

/** Gives each its number. Two calls at the same moment both look at the newest, so one is numbered after the other. */
export const add = internalMutation({
  args: { by: v.string(), did: v.array(savedThing) },
  handler: async (ctx, { by, did }): Promise<number[]> => {
    let n = (await ctx.db.query("changes").withIndex("by_n").order("desc").first())?.n ?? 0;
    const numbers: number[] = [];
    for (const saved of did) {
      await ctx.db.insert("changes", { ...saved, n: ++n, by });
      numbers.push(n);
    }
    return numbers;
  },
});

export const markUndone = internalMutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const row = await at(ctx, n);
    if (row) await ctx.db.patch(row._id, { undone: true });
  },
});

const { calendarEvents, todos, projects, savingsGoals, moneyRules } = schema.tables;

/** Puts back something an AI took off, exactly as it was. It only ever adds. */
export const putBack = internalMutation({
  args: {
    thing: v.union(
      v.object({ table: v.literal("calendarEvents"), row: calendarEvents.validator }),
      v.object({ table: v.literal("todos"), row: todos.validator }),
      v.object({ table: v.literal("projects"), row: projects.validator }),
      v.object({ table: v.literal("savingsGoals"), row: savingsGoals.validator }),
      v.object({ table: v.literal("moneyRules"), row: moneyRules.validator }),
    ),
  },
  handler: async (ctx, { thing }): Promise<string> => {
    // The two were checked as a pair above, which the types can't follow.
    const { table, row } = thing as { table: "todos"; row: Doc<"todos"> };
    return await ctx.db.insert(table, row);
  },
});
