import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { isBusy, isLost, LOST } from "./assistantLogic";
import { ownerMutation, ownerQuery } from "./lib/owner";
import schema, { savedThing } from "./schema";

/**
 * Say Less: the chat itself. Asking the model is in aiAssistant.ts, and what it can do for him
 * is in lib/agent/.
 */

/** The messages in the chat he has open, oldest first. With `before`, only the ones that came before that one. */
async function openChat(ctx: QueryCtx, most: number, before?: Doc<"sayLess">): Promise<Doc<"sayLess">[]> {
  const rows = [];
  for await (const row of ctx.db.query("sayLess").withIndex("by_creation_time", (q) => (before ? q.lt("_creationTime", before._creationTime) : q)).order("desc")) {
    if (row.last || rows.length === most) break;
    rows.push(row);
  }
  return rows.reverse();
}

export const thread = ownerQuery({
  args: {},
  handler: async (ctx) =>
    (await openChat(ctx, 60)).map(({ _id, _creationTime, key, said, photos, doing, at, reply, did }) => ({
      _id, _creationTime, key, said, photos, doing, at, reply,
      did: did.map(({ app, text, undone }) => ({ app, text, undone })),
    })),
});

/**
 * A new chat. What was said before stays stored, and is no longer shown or sent along. Not while
 * something is still being answered: whatever that saves has to be there to see, and to undo.
 */
export const startOver = ownerMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const chat = await openChat(ctx, 15);
    if (chat.some((row) => isBusy(row, Date.now()))) return false;
    const latest = chat.at(-1);
    if (latest) await ctx.db.patch(latest._id, { last: true });
    return true;
  },
});

/** Keeps what he said. Nothing when it is already here: the page sends one again if it never heard that it arrived. */
export const begin = internalMutation({
  args: { said: v.string(), photos: v.number(), key: v.optional(v.string()) },
  handler: async (ctx, { said, photos, key }) => {
    if (key && (await ctx.db.query("sayLess").withIndex("by_key", (q) => q.eq("key", key)).first())) return null;
    // Two that come in at the same moment both look at the newest one, so one is kept after the other.
    await ctx.db.query("sayLess").order("desc").first();
    return await ctx.db.insert("sayLess", { said, photos, key, did: [] });
  },
});

/** The messages before this one, oldest first. Nothing while any of them still waits for its answer. After that it is this one's turn. */
export const before = internalMutation({
  args: { id: v.id("sayLess") },
  handler: async (ctx, { id }) => {
    const now = Date.now();
    const earlier = await openChat(ctx, 15, (await ctx.db.get(id))!);
    if (earlier.some((row) => isBusy(row, now))) return null;
    for (const row of earlier) {
      if (!isLost(row, now)) continue;
      row.reply = LOST;
      await ctx.db.patch(row._id, { reply: LOST, doing: undefined });
    }
    await ctx.db.patch(id, { at: now });
    return earlier;
  },
});

/** How it is going: what it is busy with, and everything saved so far. */
export const progress = internalMutation({
  args: { id: v.id("sayLess"), doing: v.optional(v.string()), did: v.optional(v.array(savedThing)), asked: v.optional(v.boolean()) },
  handler: async (ctx, { id, ...now }) => {
    await ctx.db.patch(id, { ...now, at: Date.now() });
  },
});

export const finish = internalMutation({
  args: { id: v.id("sayLess"), reply: v.string(), did: v.array(savedThing), cost: v.number() },
  handler: async (ctx, { id, ...end }) => {
    await ctx.db.patch(id, { ...end, doing: undefined });
  },
});

export const markUndone = internalMutation({
  args: { id: v.id("sayLess"), index: v.number() },
  handler: async (ctx, { id, index }) => {
    const row = await ctx.db.get(id);
    if (row) await ctx.db.patch(id, { did: row.did.map((d, i) => (i === index ? { ...d, undone: true } : d)) });
  },
});

const { calendarEvents, todos, projects, savingsGoals, moneyRules } = schema.tables;

/** Puts back something the assistant took off, exactly as it was. It only ever adds. */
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
