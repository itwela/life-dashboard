"use node";

import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import { askModel, parseJson } from "./lib/openrouter";
import { ownerAction } from "./lib/owner";

const MAX_ACTIONS = 10;
const MAX_ACCOUNTS = 25;

/**
 * A number as written that a balance can hold exactly: no exponent, at most 6 decimal places
 * and 15 digits. Tinier amounts ("0.000…3" with 323 zeros) read as 0 or as each other.
 */
function plainNumber(written: string): boolean {
  if (!/^-?\d+(\.\d{1,6})?$/.test(written)) return false;
  const digits = written.replace(/[-.]/g, "").replace(/^0+/, "");
  return digits.length <= 15 && (Number(written) !== 0 || !/[1-9]/.test(written));
}

/**
 * A number anywhere in a reply that reads back as itself: no exponent, at most 15 digits,
 * and not so tiny (under 0.000001) that two amounts could read as one or as 0. A workout of
 * 1.66666667 minutes is fine. Balances sent as text are held to 6 decimal places by num().
 */
function safeNumber(written: string): boolean {
  if (!/^-?\d+(\.\d+)?$/.test(written)) return false;
  const digits = written.replace(/[-.]/g, "").replace(/^0+/, "").replace(/0+$/, "");
  const n = Math.abs(Number(written));
  return digits.length <= 15 && (n === 0 ? !/[1-9]/.test(written) : n >= 1e-6);
}

/** Every number in a JSON reply, as written, outside its strings. Text like "S1E2" is not a number. */
function numbersAsWritten(text: string): string[] {
  const found: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
    } else if (/[-\d]/.test(text[i]) && !/[\w.]/.test(text[i - 1] ?? "")) {
      const m = /^-?[\d.]+(?:[eE][+-]?\d+)?/.exec(text.slice(i));
      if (m) {
        found.push(m[0]);
        i += m[0].length - 1;
      }
    }
  }
  return found;
}

/** A number the model really gave. Never a default: a made-up balance is worse than a skipped one. */
function num(value: unknown, min = -1e12, max = 1e12): number {
  // Plain decimals only: Number() also reads "0x20" and "1e3".
  const n = typeof value === "number" ? value : typeof value === "string" && plainNumber(value.trim()) ? Number(value) : NaN;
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
- add_accounts_bulk: { "accounts": [ { "name": string, "type": optional "checking"|"savings"|"investment"|"debt"|"other", "balance": number, "investmentType": optional "brokerage"|"401k"|"ira"|"crypto"|"other" (when type is investment) } ] } — for two or more accounts in one message, up to 25

If the user says multiple things (e.g. "add chase 500 and amex debt 1200"), use one action for each. For two or more accounts, put all of them in one add_accounts_bulk. Use at most 10 actions. Write every number plainly (no exponent, no commas), as the user gave it.
"investmentType" goes only with "type": "investment".
For accounts, include "type" only when the user says or clearly implies it (a credit card or loan is "debt"). Never guess it.
For a debt, "balance" is the amount owed, as a positive number.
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
  // "type": "ira" with "investmentType": "other" names two kinds: neither can be trusted.
  if (kind && type !== "other" && INVESTMENT_TYPES.includes(type) && kind !== type) throw new Error("two account kinds");
  if (kind === "other" && type !== "investment") kind = "";
  // "An IRA" already says it is an investment, in either field.
  // (A kind in both fields is the same kind by now: two different ones were refused above.)
  if (type !== "other" && INVESTMENT_TYPES.includes(type)) [type, kind] = ["investment", type];
  if (kind && !type) type = "investment";
  const known = ACCOUNT_TYPES.find((t) => t === type);
  if ((type && !known) || (kind && (type !== "investment" || !INVESTMENT_TYPES.includes(kind)))) throw new Error("unknown account type");
  // A debt below zero is refused when it is saved, with a reason the owner can act on.
  return { name: p.name, balance: num(p.balance), ...(known && { type: known }), ...(kind && { investmentType: kind }) };
}

// Each action and the fields its details may have, exactly as the prompt describes them.
const ACCOUNT_KEYS = ["name", "type", "balance", "investmentType"];
const PAYLOAD_KEYS: Record<string, string[]> = {
  add_workout: ["exerciseType", "duration", "notes", "date"],
  add_account: ACCOUNT_KEYS,
  add_book: ["title", "author", "status", "notes"],
  add_content: ["title", "platform", "type", "status"],
  add_project: ["name", "description", "status", "revenue", "notes"],
  set_school_progress: ["totalCU", "earnedCU", "activeCount", "termsCompleted", "termsTotal"],
  add_missed_day: ["date"],
  remove_missed_day: ["date"],
  add_accounts_bulk: ["accounts"],
};
// Plain values only: an object or a list inside a field could be an account in disguise.
const plain = (value: unknown, keys: string[]) =>
  only(value, keys) && Object.values(value as object).every((x) => x === null || ["string", "number", "boolean"].includes(typeof x));
const payloadFits = (a: ActionItem) => {
  const name = actionName(a);
  if (!Object.hasOwn(PAYLOAD_KEYS, name)) return false;
  if (name !== "add_accounts_bulk") return plain(a.payload, PAYLOAD_KEYS[name]);
  const list = only(a.payload, ["accounts"]) ? (a.payload as { accounts?: unknown }).accounts : null;
  return Array.isArray(list) && list.every((r) => r === null || plain(r, ACCOUNT_KEYS));
};
const actionName = (a: unknown) => {
  const name = a && typeof a === "object" ? (a as { action?: unknown }).action : undefined;
  return typeof name === "string" ? name : "";
};
const isAccountAction = (a: unknown) => actionName(a) === "add_account" || actionName(a) === "add_accounts_bulk";
const only = (value: unknown, keys: string[]) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((k) => keys.includes(k));

/**
 * Every account in the whole reply, read before any is saved: accounts are only safe to
 * match with all of them in view. A reply shaped in any way the prompt did not ask for saves
 * no accounts, because what was dropped could be about one of them. Anything odd about one
 * account keeps every entry with its name.
 */
function readAccounts(parsed: unknown, oddNumbers = false): { accounts: ReturnType<typeof toAccount>[]; notes: string[] } {
  const list: unknown[] = parsed && typeof parsed === "object" && Array.isArray((parsed as { actions?: unknown }).actions) ? (parsed as { actions: unknown[] }).actions : [];
  const wanted = list.filter(isAccountAction) as ActionItem[];
  const none = (why: string) => ({ accounts: [], notes: [`${why} so I saved none of the accounts. Send them again on their own.`] });
  const actionsGiven = (parsed as { actions?: unknown } | null)?.actions;
  const tidy = only(parsed, ["actions"]) && (actionsGiven === undefined || Array.isArray(actionsGiven)) && list.every((a) => a === null || (only(a, ["action", "payload"]) && payloadFits(a as ActionItem)));
  // Whatever could not be read could have been an account, so a reply that is not tidy saves none.
  // Only a reply that could hold an account gets the note: small talk with an extra field gets none.
  if ((!tidy || oddNumbers) && parsed != null) {
    // Everything in the reply except a well-formed list of actions: any digit, $ or account word
    // there could be an account written loosely ("Bank checking $880"), so it gets the note.
    const isObject = typeof parsed === "object" && !Array.isArray(parsed);
    const { actions, ...others } = isObject ? (parsed as { actions?: unknown }) : { actions: undefined, whole: parsed };
    // Actions that aren't a list are read like any other extra text: {"actions":null} is small talk.
    const rest = Array.isArray(actions) || actions === undefined ? others : { ...others, actions };
    const listOk = !Array.isArray(actions) || list.every((a) => a === null || (only(a, ["action", "payload"]) && payloadFits(a as ActionItem)));
    const moneyWords = [...ACCOUNT_TYPES, ...INVESTMENT_TYPES].filter((w) => w !== "other").concat(["name", "balance", "account", "dollar", "usd", "bank", "owe", "loan", "card", "saving", "invest", "\\$", "\\d"]);
    // Actions taken beside text that was left out: that text could have been an account in any words.
    const actedBeside = list.some((a) => a !== null) && Object.keys(rest).length > 0;
    const couldHoldOne = wanted.length > 0 || oddNumbers || !listOk || actedBeside || new RegExp(moneyWords.join("|"), "i").test(JSON.stringify(rest));
    return couldHoldOne ? none("Part of that reply wasn't in a shape I know,") : { accounts: [], notes: [] };
  }
  if (!wanted.length) return { accounts: [], notes: [] };
  if (list.filter((a) => a !== null).length > MAX_ACTIONS) return none(`That was more than ${MAX_ACTIONS} things at once,`);
  const raw: unknown[] = [];
  for (const a of wanted) {
    if (a.action === "add_account") raw.push(a.payload);
    else if (only(a.payload, ["accounts"]) && Array.isArray((a.payload as { accounts?: unknown }).accounts)) raw.push(...(a.payload as { accounts: unknown[] }).accounts);
    else return none("I couldn't read that list of accounts,");
  }
  if (raw.length > MAX_ACCOUNTS) return none(`That's more than ${MAX_ACCOUNTS} accounts at once,`);
  // Only a real empty entry is about no account. Text or a number in a list could be about any.
  const nameOf = (r: unknown) => {
    const name = r && typeof r === "object" ? (r as { name?: unknown }).name : undefined;
    return typeof name === "string" && name.trim() ? name.trim() : null;
  };
  const read = raw.map((r) => {
    try {
      return toAccount(r);
    } catch {
      return null;
    }
  });
  const empty = raw.filter((r) => r === null).length;
  if (read.some((a, i) => !a && raw[i] !== null && nameOf(raw[i]) == null)) return none("One of those accounts had no name I could read,");
  const spoiled = new Set(raw.filter((r, i) => !read[i] && nameOf(r) != null).map((r) => nameOf(r)!.toLowerCase()));
  const notes = [
    ...(empty ? [`I skipped ${empty === 1 ? "one empty entry" : `${empty} empty entries`}.`] : []),
    ...[...spoiled].map((n) => `I couldn't read the details for ${raw.map(nameOf).find((x) => x?.toLowerCase() === n)!.slice(0, 80)}, so I saved nothing for it. Try it like "Chase savings $500".`),
  ];
  return { accounts: read.filter((a): a is ReturnType<typeof toAccount> => !!a && !spoiled.has(a.name.trim().toLowerCase())), notes };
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
    let asked: ActionItem[];
    let parsed: { actions?: unknown } | null;
    try {
      parsed = parseJson(reply.text) as { actions?: unknown } | null;
      asked = (Array.isArray(parsed?.actions) ? parsed.actions : [])
        .filter((a): a is ActionItem => !!a && typeof a === "object");
      actions = asked.slice(0, MAX_ACTIONS);
      skipped = asked.length - actions.length;
    } catch {
      return { success: false, text: "I couldn't work that one out. Try: 'Log a 30 min run', 'Add Chase checking $500', 'I finished reading Clean Code'." };
    }
    const results: string[] = [];
    // Money is never written as 1e-999 or with 324 zeros: such numbers read as 0 and would wipe a balance.
    const { accounts, notes } = readAccounts(parsed, !numbersAsWritten(reply.text).every(safeNumber));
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
          case "add_accounts_bulk":
            // Read for the whole reply before anything else, below.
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
          default:
            throw new Error("not something the assistant can do");
        }
      } catch {
        results.push(`I couldn't save "${(typeof act === "string" ? act : "that").slice(0, 40).replaceAll("_", " ")}". Check the details and try again.`);
      }
    }
    results.push(...notes);
    if (accounts.length > 0) {
      try {
        results.push(...(await ctx.runMutation(internal.dashboard.upsertAccountsFromDump, { accounts })));
      } catch {
        results.push("I couldn't save your accounts. Try again.");
      }
    }
    const anyAccounts = asked.some(isAccountAction);
    if (skipped > 0) results.push(anyAccounts ? `I stopped after ${MAX_ACTIONS}. Send the last ${skipped} again, and all the accounts again on their own.` : `I stopped after ${MAX_ACTIONS}. Send the last ${skipped} again.`);
    if (results.length === 0 && actions.length === 0) {
      return { success: true, text: "I didn't catch that. Try: 'Log a 30 min run', 'Add Chase checking $500', 'Add book Clean Code by Robert Martin', 'I finished reading X'." };
    }
    if (results.length === 0) {
      return { success: true, text: "No actions taken. Try being specific: 'Log 30 min run', 'Add savings account $2000'." };
    }
    return { success: true, text: results.join("\n") };
  },
});
