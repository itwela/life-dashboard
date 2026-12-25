import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";

/** For small jobs with one answer, like tidying a journal entry. */
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";
/** For Say Less, which has to understand anything he says and use the whole dashboard. */
const AGENT_MODEL = "anthropic/claude-sonnet-5.6";

const UNAVAILABLE = "The assistant is unavailable right now. Try again in a minute.";
const TOO_MANY = "That's a lot of requests. Give it a minute and try again.";
const NO_CREDIT = "The OpenRouter account is out of credit, so I can't answer until it's topped up.";

interface Choice { finish_reason?: string; error?: unknown; message?: { role: "assistant"; content?: string | null; tool_calls?: ToolCall[] } }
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

export interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string } }
type Part = { type: "text"; text: string; cache_control?: { type: "ephemeral" } } | { type: "image_url"; image_url: { url: string } };
export type AgentMessage =
  | { role: "system" | "user"; content: string | Part[] }
  | { role: "tool"; tool_call_id: string; content: string }
  /** Handed back just as it came. `reasoning_details` is the model's own thinking, which only it can read. */
  | { role: "assistant"; content?: string | null; tool_calls?: ToolCall[]; reasoning_details?: unknown };

type Step = { cost: number } & ({ ok: true; message: AgentMessage; text: string; calls: ToolCall[] } | { ok: false; error: string });

/** One step of Say Less: it uses tools, or it answers. Without `tools` it has to answer. */
export async function askAgent(ctx: ActionCtx, messages: AgentMessage[], tools: { list: object[]; allowed: boolean }): Promise<Step> {
  const send = (chat: AgentMessage[]) => ask(ctx, {
    model: AGENT_MODEL,
    messages: chat,
    tools: tools.list,
    tool_choice: tools.allowed ? "auto" : "none",
    max_tokens: 12_000,
    reasoning: { effort: "medium" },
    // What was sent before is read back at a twentieth of the price, from the same provider.
    cache_control: { type: "ephemeral" },
    session_id: "say-less",
  }, 90);

  let answer = await send(messages);
  if (!answer.ok && answer.status === 400 && messages.some((m) => "reasoning_details" in m)) {
    // Another provider can't read thinking it didn't write. The rest is still good.
    answer = await send(messages.map((m) => { if (m.role !== "assistant") return m; const { reasoning_details: _, ...rest } = m; return rest; }));
  } else if (!answer.ok ? answer.status === 0 || answer.status === 429 || (answer.status ?? 0) >= 500 : !!answer.choice.error || !answer.choice.message) {
    await new Promise((done) => setTimeout(done, 1_000));
    answer = await send(messages);
  }
  if (!answer.ok) return { ok: false, error: answer.error, cost: 0 };

  const { choice: { finish_reason, message }, cost } = answer;
  // Cut off, its last tool call could be half of one, so none of it is used.
  if (message && (finish_reason === "stop" || finish_reason === "tool_calls")) {
    return { ok: true, message, text: message.content?.trim() ?? "", calls: finish_reason === "tool_calls" ? message.tool_calls ?? [] : [], cost };
  }
  console.error(`OpenRouter reply unusable (${finish_reason ?? "empty"})`);
  const error = finish_reason === "length" ? "That was too much for one go. Send it in smaller parts."
    : finish_reason === "content_filter" ? "I can't help with that one. Try saying it another way." : UNAVAILABLE;
  return { ok: false, error, cost };
}

export function parseJson(text: string): unknown {
  return JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
}
