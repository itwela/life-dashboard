// convex/http.ts (life-dashboard)
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { addMcp } from "./mcp";

const http = httpRouter();

const MAX_BODY = 16_000;
const SOURCE_TYPES = ["personal_outreach", "digest_listing"] as const;

const reply = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const refuse = (status: number, error: string) => reply(status, { success: false, error });

/** Compares digests, so the time taken says nothing about how much of the key was right. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const digest = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const str = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim() ? value.slice(0, max) : undefined;

http.route({
  path: "/jobLeads/sync",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const expected = process.env.JOB_LEADS_SYNC_KEY;
    const given = request.headers.get("X-Sync-Key");
    if (!expected || !given || !(await sameSecret(given, expected))) return refuse(401, "Invalid sync key");

    const raw = await request.text();
    if (raw.length > MAX_BODY) return refuse(413, "Body too large");
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      body = parsed as Record<string, unknown>;
    } catch {
      return refuse(400, "Body must be a JSON object");
    }

    // The id is a lookup key, so a long one is refused rather than shortened.
    const sourceLeadId = str(body.sourceLeadId, MAX_BODY);
    if (!sourceLeadId || sourceLeadId.length > 200) return refuse(400, "Missing or bad sourceLeadId");

    // JobKompass sends { action: "delete", sourceLeadId } when a lead is deleted there,
    // so its mirror row here doesn't linger as an orphan.
    if (body.action === "delete") {
      await ctx.runMutation(internal.jobLeads.deleteBySourceId, { sourceLeadId });
      return reply(200, { success: true });
    }

    // Company and role come out of incoming email, so their length is not ours to trust.
    const company = str(body.company, 200);
    const role = str(body.role, 200);
    const status = str(body.status, 40);
    const sourceType = SOURCE_TYPES.find((t) => t === body.sourceType);
    if (!company || !role || !status || !sourceType) return refuse(400, "Missing or bad fields");

    // Archive state is dashboard-local. This payload has no archived flag, and
    // upsertFromSync patches only the sync fields, so a refresh cannot un-archive.
    await ctx.runMutation(internal.jobLeads.upsertFromSync, {
      sourceLeadId,
      company,
      role,
      sourceType,
      status,
      isFollowUp: typeof body.isFollowUp === "boolean" ? body.isFollowUp : undefined,
      emailReceivedAt: Number.isFinite(body.emailReceivedAt) ? (body.emailReceivedAt as number) : undefined,
      accountEmail: str(body.accountEmail, 254),
    });
    return reply(200, { success: true });
  }),
});

addMcp(http);

export default http;
