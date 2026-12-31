"use node";

import { v } from "convex/values";
import { askModel, parseJson } from "./lib/openrouter";
import { ownerAction } from "./lib/owner";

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
