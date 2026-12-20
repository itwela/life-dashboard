import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { ownerMutation, ownerQuery } from "./lib/owner";
import { checkCount, checkDay, checkText, JOURNAL } from "./lib/validate";

export const add = ownerMutation({
  args: {
    date: v.string(),
    timeOfDay: v.union(v.literal("morning"), v.literal("afternoon"), v.literal("night")),
    emotions: v.array(v.string()),
    journal: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    if (!args.date) throw new Error("A check-in needs a date");
    checkDay(args.date, "Date");
    checkCount(args.emotions, "feelings", 10);
    args.emotions.forEach((e) => checkText(e, "Feeling", 60));
    checkCount(args.tags ?? [], "tags", 50);
    args.tags?.forEach((t) => checkText(t, "Tag", 100));
    checkText(args.journal, "Journal", JOURNAL);
    // Replace existing check-in for the same date if one exists
    const existing = await ctx.db
      .query("checkIns")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        timeOfDay: args.timeOfDay,
        emotions: args.emotions,
        journal: args.journal,
        tags: args.tags,
        createdAt: Date.now(),
      });
      return existing._id;
    }
    return await ctx.db.insert("checkIns", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const list = ownerQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("checkIns").collect();
  },
});

export const getByDate = internalQuery({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("checkIns")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .first();
  },
});
