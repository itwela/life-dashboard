import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";

/** For small jobs with one answer, like tidying a journal entry. */
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";

const UNAVAILABLE = "The assistant is unavailable right now. Try again in a minute.";
const TOO_MANY = "That's a lot of requests. Give it a minute and try again.";
const NO_CREDIT = "The OpenRouter account is out of credit, so I can't answer until it's topped up.";

interface Choice { finish_reason?: string; error?: unknown; message?: { role: "assistant"; content?: string | null } }
type Answer = { ok: true; choice: Choice; cost: number } | { ok: false; error: string; /** 0 when nothing came back at all. */ status?: number };

/**
 * The only place this app calls OpenRouter. The model, the output size and the
 * allowance are decided here, never by the caller. Failures are logged by status
 * only: no prompt, no journal text, no provider message.
 */
async function ask(ctx: ActionCtx, body: object, seconds: number): Promise<Answer> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("OPENROUTER_API_KEY is not set");
    return { ok: false, error: UNAVAILABLE };
  }
  if (!(await ctx.runMutation(internal.aiUsage.reserve, {}))) return { ok: false, error: TOO_MANY };
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      // Journal and money text: only providers that don't train on it. Some may keep it a while, only to catch abuse.
      body: JSON.stringify({ ...body, provider: { data_collection: "deny" } }),
      signal: AbortSignal.timeout(seconds * 1_000),
    });
    if (!res.ok) {
      console.error(`OpenRouter returned ${res.status}`);
      return { ok: false, error: res.status === 402 ? NO_CREDIT : UNAVAILABLE, status: res.status };
    }
    const data = (await res.json()) as { choices?: Choice[]; usage?: { cost?: number } };
    return { ok: true, choice: data.choices?.[0] ?? {}, cost: data.usage?.cost ?? 0 };
  } catch (e) {
    console.error("OpenRouter request failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, error: UNAVAILABLE, status: 0 };
  }
}

/** One question, one answer. */
export async function askModel(
  ctx: ActionCtx,
  opts: { messages: { role: "system" | "user"; content: string }[]; temperature: number; maxTokens: number },
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const answer = await ask(ctx, {
    model: process.env.OPENROUTER_FINANCE_MODEL ?? DEFAULT_MODEL,
    messages: opts.messages,
    temperature: opts.temperature,
    max_tokens: opts.maxTokens,
  }, 30);
  if (!answer.ok) return { ok: false, error: answer.error };
  const { finish_reason, message } = answer.choice;
  const text = message?.content?.trim();
  // Only a finished reply counts. Half of one would replace the owner's own words.
  if (!text || finish_reason !== "stop") {
    console.error(`OpenRouter reply unusable (${finish_reason ?? "empty"})`);
    return { ok: false, error: UNAVAILABLE };
  }
  return { ok: true, text };
}

export function parseJson(text: string): unknown {
  return JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
}
