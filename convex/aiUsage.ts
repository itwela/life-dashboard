import { internalMutation } from "./_generated/server";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PER_MINUTE = 15;
const PER_DAY = 300;

/** Take one AI call from the allowance, before any money is spent. False means it is used up. */
export const reserve = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const now = Date.now();
    const row = await ctx.db.query("aiUsage").first();
    const minute = row && now - row.minuteStart < MINUTE ? row : { minuteStart: now, minuteCount: 0 };
    const day = row && now - row.dayStart < DAY ? row : { dayStart: now, dayCount: 0 };
    if (minute.minuteCount >= PER_MINUTE || day.dayCount >= PER_DAY) return false;
    const next = {
      minuteStart: minute.minuteStart,
      minuteCount: minute.minuteCount + 1,
      dayStart: day.dayStart,
      dayCount: day.dayCount + 1,
    };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("aiUsage", next);
    return true;
  },
});
