"use node";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { v } from "convex/values";
import { earlierTurns, picture, RULES } from "./lib/agent/prompt";
import { Session } from "./lib/agent/session";
import { doingWith, TOOL_LIST, useTool } from "./lib/agent/tools";
import { askAgent, askModel, parseJson, type AgentMessage } from "./lib/openrouter";
import { ownerAction } from "./lib/owner";
import { nowIn } from "./lib/when";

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

/** How many times it may look something up or save something before it has to answer, and for how long. */
const STEPS = 12;
const LONGEST = 4 * 60_000;
/** How long a message waits for the ones before it. Together with the answer it has to fit in the ten minutes the server gives. */
const LONGEST_WAIT = 3 * 60_000;
const PHOTO = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** The page shows plain text, so the marks for bold and lists would only be in the way. */
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^(#+|[-*•])\s+/gm, "").replace(/\s*—\s*/g, ", ").trim();

const savedIn = (s: Session) => s.did.map((d) => d.text).join(". ");

/** The messages before this one. It waits until they all have their answer, because this one may well be about what they saved. */
async function earlierThan(ctx: ActionCtx, id: Id<"sayLess">, came: number) {
  for (let waited = false; Date.now() - came < LONGEST_WAIT; waited = true) {
    const earlier = await ctx.runMutation(internal.assistant.before, { id });
    if (earlier) return { earlier, waited };
    await new Promise((done) => setTimeout(done, 500));
  }
  return null;
}

/** Works through one message: the model looks things up and saves them, step by step, until it answers. */
async function answer(ctx: ActionCtx, s: Session, messages: AgentMessage[], came: number, note: (now: { doing?: string; saved?: boolean }) => Promise<unknown>) {
  let cost = 0;
  for (let step = 1; ; step++) {
    const last = step === STEPS || Date.now() - came > LONGEST;
    const reply = await askAgent(ctx, messages, { list: TOOL_LIST, allowed: !last });
    cost += reply.cost;
    if (!reply.ok) return { success: false, cost, text: s.did.length ? `I stopped partway and couldn't finish. This was saved: ${savedIn(s)}.` : reply.error };
    if (last || !reply.calls.length) return { success: true, cost, text: plain(reply.text) || (s.did.length ? `${savedIn(s)}.` : "I couldn't work that one out. Try saying it another way.") };
    messages.push(reply.message);
    await note({ doing: doingWith(reply.calls[0].function.name, reply.calls[0].function.arguments) });
    for (const { id, function: { name, arguments: input } } of reply.calls) {
      const before = s.did.length;
      messages.push({ role: "tool", tool_call_id: id, content: await useTool(s, name, input) });
      if (s.did.length > before || s.asked) await note({ saved: true });
    }
  }
}

/** Say Less. The page follows along through assistant.thread, so this answer may get lost on the way. */
export const chat = ownerAction({
  args: {
    message: v.string(),
    zone: v.optional(v.string()), // his time zone, like "America/New_York"
    photos: v.optional(v.array(v.string())), // as data: addresses. They are sent along once and never stored
    key: v.optional(v.string()),
  },
  handler: async (ctx, { message, zone, photos = [], key }): Promise<{ success: boolean; text: string }> => {
    const said = message.trim();
    if (!said && !photos.length) return { success: false, text: "Say something first." };
    if (said.length > 12_000) return { success: false, text: "That's too long for one message. Split it up." };
    if (photos.length > 4 || !photos.every((p) => PHOTO.test(p))) return { success: false, text: "I can take up to four photos at a time." };

    const came = Date.now();
    const id = await ctx.runMutation(internal.assistant.begin, { said, photos: photos.length, key });
    if (!id) return { success: true, text: "" }; // Its answer is in the chat, or on its way there.

    let result: Awaited<ReturnType<typeof answer>> = { success: false, cost: 0, text: "I was still busy with what you sent before this, so I haven't started on it. Send it again." };
    let s: Session | undefined;
    try {
      const turn = await earlierThan(ctx, id, came);
      if (turn) {
        const session = (s = new Session(ctx, nowIn(zone, Date.now()), turn.earlier, !turn.waited));
        const text = `<dashboard>\n${await picture(session)}\n</dashboard>\n\n<message>\n${said || "(only a photo)"}\n</message>`;
        result = await answer(ctx, session, [
          { role: "system", content: [{ type: "text", text: RULES, cache_control: { type: "ephemeral" } }] },
          ...earlierTurns(turn.earlier, session.now),
          { role: "user", content: photos.length ? [{ type: "text", text }, ...photos.map((url) => ({ type: "image_url" as const, image_url: { url } }))] : text },
        ], came, ({ doing, saved }) => ctx.runMutation(internal.assistant.progress, { id, ...(doing && { doing }), ...(saved && { did: session.did, ...(session.asked && { asked: true }) }) }));
      }
    } catch (e) {
      console.error("Say Less stopped:", e instanceof Error ? e.name : "unknown");
      result = { success: false, cost: 0, text: s?.did.length ? `Something went wrong partway. This was saved: ${savedIn(s)}.` : "Something went wrong on my side, and nothing was saved. Try that again." };
    }
    await ctx.runMutation(internal.assistant.finish, { id, reply: result.text, did: s?.did ?? [], cost: result.cost });
    return { success: result.success, text: result.text };
  },
});
