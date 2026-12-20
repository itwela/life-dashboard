import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";

const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";

type Message = { role: "system" | "user"; content: string };
type Reply = { ok: true; text: string } | { ok: false; error: string };

const UNAVAILABLE = "The assistant is unavailable right now. Try again in a minute.";

/**
 * The only place this app calls OpenRouter. The model, the output size and the
 * allowance are decided here, never by the caller. Failures are logged by status
 * only: no prompt, no journal text, no provider message.
 */
export async function askModel(
  ctx: ActionCtx,
  opts: { messages: Message[]; temperature: number; maxTokens: number },
): Promise<Reply> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("OPENROUTER_API_KEY is not set");
    return { ok: false, error: UNAVAILABLE };
  }
  if (!(await ctx.runMutation(internal.aiUsage.reserve, {}))) {
    return { ok: false, error: "That's a lot of requests. Give it a minute and try again." };
  }
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.OPENROUTER_FINANCE_MODEL ?? DEFAULT_MODEL,
        messages: opts.messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        // Journal and money text: only providers that do not keep or train on it.
        provider: { data_collection: "deny" },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error(`OpenRouter returned ${res.status}`);
      return { ok: false, error: UNAVAILABLE };
    }
    const data = (await res.json()) as {
      choices?: { finish_reason?: string; message?: { content?: string } }[];
    };
    const choice = data.choices?.[0];
    const text = choice?.message?.content?.trim();
    // A reply cut off at the limit is worse than none: it would replace his own words.
    if (!text || choice?.finish_reason === "length") {
      console.error(`OpenRouter reply unusable (${choice?.finish_reason ?? "empty"})`);
      return { ok: false, error: UNAVAILABLE };
    }
    return { ok: true, text };
  } catch (e) {
    console.error("OpenRouter request failed:", e instanceof Error ? e.name : "unknown");
    return { ok: false, error: UNAVAILABLE };
  }
}

export function parseJson(text: string): unknown {
  return JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
}
