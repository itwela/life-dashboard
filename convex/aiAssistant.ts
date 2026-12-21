"use node";

import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import { askModel, parseJson } from "./lib/openrouter";
import { ownerAction } from "./lib/owner";

const MAX_ACTIONS = 10;
const MAX_ACCOUNTS = 25;

/** A number the model really gave. Never a default: a made-up balance is worse than a skipped one. */
function num(value: unknown, min = -1e12, max = 1e12): number {
  // Plain decimals only: Number() also reads "0x20" and "1e3".
  const n = typeof value === "number" ? value : typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error("bad number");
  return n;
}

const SYSTEM_PROMPT = `You are an assistant for a life dashboard. The user will ask you to add or update things. Respond with ONLY a JSON object (no markdown, no extra text) with this shape:
{ "actions": [ { "action": "<name>", "payload": { ... } } ] }

Supported actions and payloads (use exact keys, numbers for numeric fields):
- add_workout: { "exerciseType": string, "duration": number, "notes": optional string, "date": optional number (ms, for specific day) }
- add_account: { "name": string, "type": optional "checking"|"savings"|"investment"|"debt"|"other", "balance": number, "investmentType": optional "brokerage"|"401k"|"ira"|"crypto"|"other" (when type is investment) }
- add_book: { "title": string, "author": string, "status": "want_to_read"|"reading"|"completed", "notes": optional string }
- add_content: { "title": string, "platform": string, "type": "beat"|"video"|"article"|"other", "status": "idea"|"in_progress"|"published" }
- add_project: { "name": string, "description": optional string, "status": "active"|"paused"|"shipped", "revenue": optional number, "notes": optional string }
- set_school_progress: { "totalCU": number, "earnedCU": number, "activeCount": number, "termsCompleted": number, "termsTotal": number }
- add_missed_day: { "date": number } — date = start of day in ms (user's timezone)
- remove_missed_day: { "date": number }
- add_accounts_bulk: { "accounts": [ { "name": string, "type": optional "checking"|"savings"|"investment"|"debt"|"other", "balance": number, "investmentType": optional "brokerage"|"401k"|"ira"|"crypto"|"other" } ] } — for multiple accounts in one message

If the user says multiple things (e.g. "add chase 500 and amex debt 1200"), use multiple actions or add_accounts_bulk.
For accounts, include "type" only when the user says or clearly implies it (a credit card or loan is "debt"). Never guess it.
If unclear or just chat, return { "actions": [] }.
Today's date for "today" or "this morning": use current day start in UTC for date fields if needed.`;

type ActionItem = { action: string; payload: Record<string, unknown> };

export const expandContentIdea = ownerAction({
  args: {
    title: v.string(),
    platform: v.string(),
    type: v.string(),
    brainstorm: v.string(),
  },
  handler: async (
    ctx,
    { title, platform, type, brainstorm },
  ): Promise<{ ok: true; betterTitle: string; plan: string } | { ok: false; error: string }> => {
    if (title.length > 500 || platform.length > 100 || type.length > 60 || brainstorm.length > 8_000) {
      return { ok: false, error: "That's too long. Trim your notes and try again." };
    }
    const prompt = `You are a content strategist helping someone plan a ${type} for ${platform}.
Current title: "${title}"
Their thoughts: "${brainstorm}"

Write:
1. A compelling, specific title that hooks people in (not generic, make it personal and real)
2. A structured content plan with these exact sections:
HOOK: (the opening line or sentence that grabs attention)
CORE MESSAGE: (the one thing you want people to take away)
KEY POINTS:
- (point 1)
- (point 2)
- (point 3)
CALL TO ACTION: (what you want the audience to feel or do after)
PERSONAL NOTES: (anything specific to remember when writing/recording this)

Respond with ONLY valid JSON, no markdown fences:
{ "betterTitle": "...", "plan": "..." }`;

    const reply = await askModel(ctx, {
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
      maxTokens: 2_000,
    });
    if (!reply.ok) return reply;
    try {
      const parsed = parseJson(reply.text) as { betterTitle?: unknown; plan?: unknown } | null;
      const plan = typeof parsed?.plan === "string" ? parsed.plan : "";
      if (!plan) throw new Error();
      const betterTitle = typeof parsed?.betterTitle === "string" && parsed.betterTitle ? parsed.betterTitle : title;
      return { ok: true, betterTitle: betterTitle.slice(0, 500), plan };
    } catch {
      return { ok: false, error: "That didn't come out right. Try again." };
    }
  },
});

/** Tidy a journal entry. Null means "leave the journal as it is". */
export const polishJournal = ownerAction({
  args: { journal: v.string() },
  handler: async (ctx, { journal }): Promise<{ text: string | null; error?: string }> => {
    if (!journal.trim()) return { text: null };
    if (journal.length > 12_000) return { text: null, error: "This entry is too long to polish in one go." };
    const reply = await askModel(ctx, {
      messages: [
        { role: "system", content: "Fix grammar, punctuation, and capitalization. Keep voice/tone/meaning exactly. Return only cleaned text." },
        { role: "user", content: journal },
      ],
      temperature: 0.1,
      maxTokens: 6_000,
    });
    return reply.ok ? { text: reply.text } : { text: null, error: reply.error };
  },
});

const ACCOUNT_TYPES = ["checking", "savings", "investment", "debt", "other"] as const;
const INVESTMENT_TYPES = ["brokerage", "401k", "ira", "crypto", "other"];

const ACCOUNT_FIELDS = ["name", "type", "balance", "investmentType"];

/**
 * An account as the model wrote it. Anything odd is an error, never dropped: without its
 * type, "Chase credit card 1200" would match on the name and overwrite Chase checking.
 */
function toAccount(raw: unknown) {
  if (!raw || typeof raw !== "object" || Object.keys(raw).some((k) => !ACCOUNT_FIELDS.includes(k))) throw new Error("not an account");
  const p = raw as Record<string, unknown>;
  if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 200) throw new Error("no account name");
  const word = (value: unknown) => {
    if (value == null) return "";
    if (typeof value !== "string") throw new Error("not a word");
    const w = value.trim().toLowerCase();
    return w === "401(k)" ? "401k" : w;
  };
  let [type, kind] = [word(p.type), word(p.investmentType)];
  // "other" says nothing about a checking or debt account. On its own it is too vague to use.
  if (kind === "other" && !type) throw new Error("unclear account type");
  if (kind === "other" && type !== "investment") kind = "";
  // "An IRA" already says it is an investment, in either field.
  if (!kind && type !== "other" && INVESTMENT_TYPES.includes(type)) [type, kind] = ["investment", type];
  if (kind && !type) type = "investment";
  const known = ACCOUNT_TYPES.find((t) => t === type);
  if ((type && !known) || (kind && (type !== "investment" || !INVESTMENT_TYPES.includes(kind)))) throw new Error("unknown account type");
  const balance = num(p.balance);
  // Debts are saved as what is owed. A minus here would add to net worth.
  if (known === "debt" && balance < 0) throw new Error("negative debt");
  return { name: p.name, balance, ...(known && { type: known }), ...(kind && { investmentType: kind }) };
}

export const chat = ownerAction({
  args: { message: v.string() },
  handler: async (ctx, { message }): Promise<{ success: boolean; text: string }> => {
    if (message.length > 4_000) return { success: false, text: "That's too long for one message. Split it up." };
    const reply = await askModel(ctx, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: message },
      ],
      temperature: 0.2,
      maxTokens: 2_000,
    });
    if (!reply.ok) return { success: false, text: reply.error };
    let actions: ActionItem[];
    let skipped = 0;
    let droppedAccounts = false;
    try {
      const parsed = parseJson(reply.text) as { actions?: unknown } | null;
      const asked = (Array.isArray(parsed?.actions) ? parsed.actions : [])
        .filter((a): a is ActionItem => !!a && typeof a === "object");
      actions = asked.slice(0, MAX_ACTIONS);
      skipped = asked.length - actions.length;
      droppedAccounts = asked.slice(MAX_ACTIONS).some((a) => String(a.action).startsWith("add_account"));
    } catch {
      return { success: false, text: "I couldn't work that one out. Try: 'Log a 30 min run', 'Add Chase checking $500', 'I finished reading Clean Code'." };
    }
    const results: string[] = [];
    // Every account in the reply is saved together at the end, so a repeat is always noticed.
    const accounts: ReturnType<typeof toAccount>[] = [];
    let accountsAsked = 0;
    const addAccount = (raw: unknown) => {
      if (++accountsAsked > MAX_ACCOUNTS) return;
      // One account the model got wrong does not stop the others.
      try {
        accounts.push(toAccount(raw));
      } catch {
        results.push(`I couldn't read the details for ${String((raw as { name?: unknown } | null)?.name ?? "one account").slice(0, 80)}. Try it like "Chase savings $500".`);
      }
    };
    for (const { action: act, payload } of actions) {
      try {
        if (!payload || typeof payload !== "object") throw new Error("no details");
        switch (act) {
          case "add_workout": {
            const p = payload as { exerciseType?: string; duration?: number; notes?: string; date?: number };
            await ctx.runMutation(api.dashboard.logWorkout, {
              exerciseType: String(p.exerciseType ?? "Workout"),
              duration: num(p.duration, 0, 10_000),
              notes: p.notes != null ? String(p.notes) : undefined,
              date: typeof p.date === "number" ? p.date : undefined,
            });
            results.push(`Logged workout: ${p.exerciseType ?? "Workout"} ${p.duration ?? 0} min`);
            break;
          }
          case "add_account":
            addAccount(payload);
            break;
          case "add_book": {
            const p = payload as { title?: string; author?: string; status?: string; notes?: string };
            const status = ["want_to_read", "reading", "completed"].includes(String(p.status)) ? p.status : "want_to_read";
            await ctx.runMutation(api.dashboard.upsertBook, {
              title: String(p.title ?? "Untitled"),
              author: String(p.author ?? "Unknown"),
              status: status as "want_to_read" | "reading" | "completed",
              notes: p.notes != null ? String(p.notes) : undefined,
            });
            results.push(`Added book: ${p.title ?? "Untitled"} (${status})`);
            break;
          }
          case "add_content": {
            const p = payload as { title?: string; platform?: string; type?: string; status?: string };
            const type = ["beat", "video", "article", "other"].includes(String(p.type)) ? p.type : "other";
            const status = ["idea", "in_progress", "published"].includes(String(p.status)) ? p.status : "idea";
            await ctx.runMutation(api.dashboard.addContentPost, {
              title: String(p.title ?? ""),
              platform: String(p.platform ?? "Other"),
              type: type as "beat" | "video" | "article" | "other",
              status: status as "idea" | "in_progress" | "published",
            });
            results.push(`Added content: ${p.title ?? ""} (${status})`);
            break;
          }
          case "add_project": {
            const p = payload as { name?: string; description?: string; status?: string; revenue?: number; notes?: string };
            const status = ["active", "paused", "shipped"].includes(String(p.status)) ? p.status : "active";
            await ctx.runMutation(api.dashboard.upsertProject, {
              name: String(p.name ?? "Project"),
              description: p.description != null ? String(p.description) : undefined,
              status: status as "active" | "paused" | "shipped",
              revenue: p.revenue == null ? undefined : num(p.revenue),
              notes: p.notes != null ? String(p.notes) : undefined,
            });
            results.push(`Added project: ${p.name ?? "Project"} (${status})`);
            break;
          }
          case "set_school_progress": {
            const p = payload as { totalCU?: number; earnedCU?: number; activeCount?: number; termsCompleted?: number; termsTotal?: number };
            await ctx.runMutation(api.dashboard.setSchoolProgress, {
              totalCU: num(p.totalCU, 0, 10_000),
              earnedCU: num(p.earnedCU, 0, 10_000),
              activeCount: num(p.activeCount, 0, 1_000),
              termsCompleted: num(p.termsCompleted, 0, 1_000),
              termsTotal: num(p.termsTotal, 0, 1_000),
            });
            results.push("Updated school progress.");
            break;
          }
          case "add_missed_day": {
            const p = payload as { date?: number };
            await ctx.runMutation(api.dashboard.addMissedDay, { date: num(p.date, 0, 1e14) });
            results.push("Marked day as missed.");
            break;
          }
          case "remove_missed_day": {
            const p = payload as { date?: number };
            await ctx.runMutation(api.dashboard.removeMissedDay, { date: num(p.date, 0, 1e14) });
            results.push("Unmarked missed day.");
            break;
          }
          case "add_accounts_bulk": {
            const p = payload as { accounts?: unknown };
            if (!Array.isArray(p.accounts) || !p.accounts.length) throw new Error("no accounts");
            p.accounts.forEach(addAccount);
            break;
          }
          default:
            throw new Error("not something the assistant can do");
        }
      } catch {
        results.push(`I couldn't save "${String(act ?? "that").slice(0, 40).replaceAll("_", " ")}". Check the details and try again.`);
      }
    }
    // Accounts are only safe to match with all of them in view. Part of a list could be the
    // wrong part, so a list that was cut short saves no accounts at all.
    if (accountsAsked > MAX_ACCOUNTS) {
      results.push(`That's more than ${MAX_ACCOUNTS} accounts at once, so I saved none of them. Send them in smaller groups.`);
    } else if (droppedAccounts && accounts.length > 0) {
      results.push(`That was more than ${MAX_ACTIONS} things at once, so I saved none of the accounts. Send them on their own.`);
    } else if (accounts.length > 0) {
      try {
        results.push(...(await ctx.runMutation(internal.dashboard.upsertAccountsFromDump, { accounts })));
      } catch {
        results.push("I couldn't save your accounts. Try again.");
      }
    }
    if (skipped > 0) results.push(`I stopped after ${MAX_ACTIONS}. Send the last ${skipped} again.`);
    if (results.length === 0 && actions.length === 0) {
      return { success: true, text: "I didn't catch that. Try: 'Log a 30 min run', 'Add Chase checking $500', 'Add book Clean Code by Robert Martin', 'I finished reading X'." };
    }
    if (results.length === 0) {
      return { success: true, text: "No actions taken. Try being specific: 'Log 30 min run', 'Add savings account $2000'." };
    }
    return { success: true, text: results.join("\n") };
  },
});
