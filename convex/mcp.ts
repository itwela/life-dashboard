import type { HttpRouter } from "convex/server";
import { api, internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { INSTRUCTIONS } from "./lib/agent/prompt";
import { TOOL_LIST } from "./lib/agent/tools";
import { MCP_AUDIENCE, MCP_ISSUER, OWNER_CLERK_USER_ID } from "./lib/ownerId";
import { base64url, idOf, isThisServer, readClient, SCOPE } from "./mcpLogic";

/**
 * The dashboard for AIs: one address that Claude, ChatGPT, Codex and any other that speaks MCP can
 * use, once he has let it in (convex/connections.ts). What an AI can do is in lib/agent/tools.ts.
 */

const NEWEST = "2026-07-28";
const VERSIONS = [NEWEST, "2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER = { name: "life-dashboard", title: "Life Dashboard", version: "1.0.0" };
const MAX_BODY = 1_000_000;

const here = () => process.env.CONVEX_SITE_URL!;
/** The website, where he signs in and types his PIN. */
const site = () => process.env.DASHBOARD_URL ?? "https://life-dashboard-gray-psi.vercel.app";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

// ── Getting in ───────────────────────────────────────────────────────────────

const aboutThis = () => ({
  resource: `${here()}/mcp`,
  resource_name: SERVER.title,
  authorization_servers: [here()],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ["header"],
});

const aboutSignIn = () => ({
  issuer: here(),
  authorization_endpoint: `${site()}/connect`,
  token_endpoint: `${here()}/oauth/token`,
  registration_endpoint: `${here()}/oauth/register`,
  scopes_supported: [SCOPE],
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

const register = httpAction(async (_ctx, request) => {
  const raw = await request.text();
  let said: unknown = null;
  if (raw.length <= 20_000) try { said = JSON.parse(raw); } catch { /* answered below */ }
  const client = readClient(said), clientId = client && idOf(client);
  if (!client || !clientId || clientId.length > 4_000) return json(400, { error: "invalid_redirect_uri", error_description: "redirect_uris must be https addresses, or http ones on this computer" });
  return json(201, {
    client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1_000), client_name: client.name, redirect_uris: client.redirects,
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: SCOPE,
  });
});

const token = httpAction(async (ctx, request) => {
  const form = new URLSearchParams((await request.text()).slice(0, 20_000));
  const refuse = (error: string) => json(400, { error });
  const grant = form.get("grant_type"), clientId = form.get("client_id");
  if (grant !== "authorization_code" && grant !== "refresh_token") return refuse("unsupported_grant_type");
  const kind = grant === "refresh_token" ? "refresh" : "code";
  const given = form.get(kind === "code" ? "code" : "refresh_token");
  if (!clientId || !given) return refuse("invalid_request");
  if (!isThisServer(form.get("resource"), here())) return refuse("invalid_target");
  const keys = await ctx.runMutation(internal.connections.trade, { kind, given, clientId, verifier: form.get("code_verifier") ?? undefined, redirectUri: form.get("redirect_uri") ?? undefined });
  return keys ? json(200, { access_token: keys.access, token_type: "Bearer", expires_in: keys.seconds, refresh_token: keys.refresh, scope: SCOPE }) : refuse("invalid_grant");
});

// ── Using the dashboard ──────────────────────────────────────────────────────

/**
 * Every function in here only works for him, so a tool runs as him: this signs a pass that says so.
 * It is good for a minute, goes from this server to itself, and no AI ever sees it.
 */
async function pass(): Promise<string> {
  const pem = process.env.MCP_SIGNING_KEY;
  if (!pem) throw new Error("MCP_SIGNING_KEY is not set");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1_000);
  const part = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const text = `${part({ alg: "RS256", typ: "JWT", kid: "mcp" })}.${part({ iss: MCP_ISSUER, aud: MCP_AUDIENCE, sub: OWNER_CLERK_USER_ID, iat: now, exp: now + 60 })}`;
  return `${text}.${base64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(text))))}`;
}

async function runTool(by: string, name: string, input: unknown): Promise<{ text: string; failed: boolean }> {
  const res = await fetch(`${process.env.CONVEX_CLOUD_URL}/api/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await pass()}` },
    // Sent as it was written, so that an odd number is seen for what it is (lib/shape.ts).
    body: JSON.stringify({ path: "mcpRun:run", args: { by, name, input: JSON.stringify(input ?? {}) }, format: "json" }),
  });
  const answer = (await res.json().catch(() => null)) as { status?: string; value?: { text: string; failed: boolean } } | null;
  if (answer?.status === "success" && answer.value) return answer.value;
  console.error(`A tool didn't run (${res.status})`);
  return { text: "Error: the dashboard didn't answer. Something may have been saved, so look before trying again.", failed: true };
}
// Keeps the path above honest: this stops compiling when the function moves.
void api.mcpRun.run;

type Id = string | number;
interface Message { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { _meta?: Record<string, unknown>; [key: string]: unknown } }

const failed = (status: number, id: Id | null, code: number, message: string, data?: unknown) =>
  json(status, { jsonrpc: "2.0", id, error: { code, message, ...(data !== undefined && { data }) } });

/** Only real sites and apps on his own computer. A key is what lets anyone in, and a page never has one by itself. */
function oddOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  } catch {
    return true;
  }
}

async function answer(ctx: ActionCtx, request: Request): Promise<Response> {
  if (oddOrigin(request.headers.get("origin"))) return failed(403, null, -32600, "This page can't use the dashboard");

  const key = /^Bearer ([\w-]{20,200})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const holder = key ? await ctx.runMutation(internal.connections.holder, { access: key }) : null;
  if (!holder) {
    const about = `resource_metadata="${here()}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;
    return json(401, { error: key ? "invalid_token" : "unauthorized" }, { "WWW-Authenticate": `Bearer ${key ? 'error="invalid_token", ' : ""}${about}` });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return failed(413, null, -32600, "Too large");
  let message: Message;
  try { message = JSON.parse(raw) as Message; } catch { return failed(400, null, -32700, "That isn't JSON"); }
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0") return failed(400, null, -32600, "Send one JSON-RPC message");
  const { method, params = {} } = message;
  // Something it wants to say, with no answer expected.
  if (message.id === undefined || method === undefined) return new Response(null, { status: 202 });
  const id = message.id;
  if ((typeof id !== "string" && typeof id !== "number") || typeof method !== "string" || !params || typeof params !== "object") return failed(400, null, -32600, "That isn't a request");

  const inHeader = request.headers.get("mcp-protocol-version");
  const inBody = params._meta?.["io.modelcontextprotocol/protocolVersion"];
  const version = typeof inBody === "string" ? inBody : inHeader;
  const mismatch = (what: string) => failed(400, id, -32020, `The ${what} header doesn't match the message`);
  if (method !== "initialize") {
    if (version && !VERSIONS.includes(version)) return failed(400, id, -32022, "Unsupported protocol version", { supported: VERSIONS, requested: version });
    if (typeof inBody === "string" && inHeader && inHeader !== inBody) return mismatch("MCP-Protocol-Version");
  }
  const newer = method === "server/discover" || version === NEWEST;
  if (newer) {
    const [saidMethod, saidName] = [request.headers.get("mcp-method"), request.headers.get("mcp-name")];
    if (saidMethod && saidMethod !== method) return mismatch("Mcp-Method");
    if (saidName && method === "tools/call" && saidName !== params.name) return mismatch("Mcp-Name");
  }
  const ok = (result: object, keep = false) => json(200, { jsonrpc: "2.0", id, result: { ...(newer && { resultType: "complete", ...(keep && { ttlMs: 3_600_000, cacheScope: "private" }) }), ...result } });

  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      // The newest one has no hello like this, so an AI that says it speaks an older one.
      const agreed = VERSIONS.slice(1).find((x) => x === asked) ?? VERSIONS[1];
      return ok({ protocolVersion: agreed, capabilities: { tools: {} }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case "server/discover":
      return ok({ supportedVersions: VERSIONS, capabilities: { tools: {} }, instructions: INSTRUCTIONS, _meta: { "io.modelcontextprotocol/serverInfo": SERVER } }, true);
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOL_LIST }, true);
    case "tools/call": {
      const { name, arguments: input } = params;
      if (typeof name !== "string" || !TOOL_LIST.some((t) => t.name === name)) return failed(newer ? 400 : 200, id, -32602, "There is no such tool");
      const { text, failed: isError } = await runTool(holder.name, name, input);
      return ok({ content: [{ type: "text", text }], ...(isError && { isError }) });
    }
    default:
      return failed(newer ? 404 : 200, id, -32601, "The dashboard can't do that");
  }
}

export function addMcp(http: HttpRouter): void {
  const get = (path: string, about: () => object) =>
    http.route({ path, method: "GET", handler: httpAction(async () => json(200, about(), { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" })) });
  get("/.well-known/oauth-protected-resource", aboutThis);
  get("/.well-known/oauth-protected-resource/mcp", aboutThis);
  get("/.well-known/oauth-authorization-server", aboutSignIn);
  http.route({ path: "/oauth/register", method: "POST", handler: register });
  http.route({ path: "/oauth/token", method: "POST", handler: token });
  http.route({ path: "/mcp", method: "POST", handler: httpAction(answer) });
  // Some look for a stream here first. There is none: every answer comes back with its question.
  for (const method of ["GET", "DELETE"] as const) http.route({ path: "/mcp", method, handler: httpAction(async () => new Response(null, { status: 405, headers: { Allow: "POST" } })) });
}
