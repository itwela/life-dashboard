import { v } from "convex/values";
import { ownerMutation, ownerQuery } from "./lib/owner";
import { checkDay, checkNumber, checkText } from "./lib/validate";

/**
 * Jobs and bills. A calendar item belongs to the one whose `match` is in its title, which
 * is how a shift knows what it pays and a bill what it costs. See `moneyOf` in calendarLogic.
 */
export const getRules = ownerQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("moneyRules").collect(),
});

/**
 * Add a job or a bill, or change one by passing its `id`.
 * For a raise or a new price, add another with the same `match` and the day it starts in
 * `from`, so earlier months keep the old amount.
 *
 * CLI: npm run -s dash -- money:saveRule '{"kind":"charge","name":"Music","match":"music plan","per":"item","amount":11}'
 */
export const saveRule = ownerMutation({
  args: {
    id: v.optional(v.id("moneyRules")),
    kind: v.union(v.literal("income"), v.literal("charge")),
    name: v.string(),
    match: v.string(),
    amount: v.optional(v.number()),
    per: v.union(v.literal("hour"), v.literal("item")),
    from: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...rule }) => {
    // Every field is named, so leaving the amount or the start day out clears it.
    const fields = { kind: rule.kind, name: rule.name.trim(), match: rule.match.trim(), amount: rule.amount, per: rule.per, from: rule.from || undefined };
    if (!fields.name) throw new Error("It needs a name");
    // An empty match would claim every item on the calendar.
    if (!fields.match) throw new Error("Say which words in a title belong to it");
    checkText(fields.name, "Name");
    checkText(fields.match, "Match");
    checkNumber(fields.amount, "Amount", 0);
    checkDay(fields.from, "From");
    if (!id) return await ctx.db.insert("moneyRules", { ...fields, createdAt: Date.now() });
    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("That one is gone");
    await ctx.db.patch(id, fields);
    return id;
  },
});

export const deleteRule = ownerMutation({
  args: { id: v.id("moneyRules") },
  handler: async (ctx, { id }) => {
    if (await ctx.db.get(id)) await ctx.db.delete(id);
  },
});
