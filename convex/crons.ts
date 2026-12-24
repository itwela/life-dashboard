import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Banks send SimpleFIN new balances about once a day, at no set time. Times are UTC, and off
// the hour because SimpleFIN is busiest then.
crons.cron("read bank balances", "17 */6 * * *", internal.banks.checkBanks, {});

export default crons;
