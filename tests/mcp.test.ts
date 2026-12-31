/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { CLERK_ISSUER, MCP_AUDIENCE, MCP_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import { afterSignIn } from "../app/sign-in/afterSignIn";
import { cleanName, describedAt, digestOf, idOf, introducedBy, isReturnAddress, mayReturnTo, readAsked } from "../convex/mcpLogic";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const SITE = "https://here.convex.site", CLOUD = "https://here.convex.cloud", PAGE = "https://dashboard.example";
const BACK = "https://claude.ai/api/mcp/auth_callback";
const PIN = "4829", VERIFIER = "v".repeat(50);
const NOW = Date.parse("2030-05-20T15:00:00Z"), MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

let keys: CryptoKeyPair, pem = "";
beforeAll(async () => {
  keys = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  pem = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey))));
});
/** The clock of the test database moves a little with every row. */
const about = (at: number) => expect.toSatisfy((x: number) => Math.abs(x - at) < 1_000);
const bytes = (part: string) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function setup() {
  const t = convexTest(schema, modules);
  const me = t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid: "sess_phone" });
  /** What an AI's own site says about it. */
  const sites: Record<string, unknown> = {};
  const passes: string[] = [];
  // The database checks the pass, as Convex does with the key in auth.config.ts, then runs the tool.
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    const to = String(url);
    if (to in sites) return Response.json(sites[to]);
    if (to !== `${CLOUD}/api/action`) throw new Error(`called ${to}`);
    const pass = new Headers(init.headers).get("authorization")!.slice("Bearer ".length), [head, body, signature] = pass.split(".");
    passes.push(pass);
    const said = JSON.parse(new TextDecoder().decode(bytes(body)));
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", keys.publicKey, bytes(signature), new TextEncoder().encode(`${head}.${body}`))).toBe(true);
    expect(said).toMatchObject({ iss: MCP_ISSUER, aud: MCP_AUDIENCE, exp: said.iat + 60 });
    const { path, args } = JSON.parse(String(init.body));
    expect(path).toBe("mcpRun:run");
    return Response.json({ status: "success", value: await t.withIdentity({ subject: said.sub, issuer: said.iss }).action(api.mcpRun.run, args) });
  }));

  const register = async (more: object = {}) => (await (await t.fetch("/oauth/register", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [BACK], ...more }) })).json()) as { client_id: string };
  const asking = async (clientId: string, more: object = {}) => ({ clientId, redirectUri: BACK, challenge: await digestOf(VERIFIER), state: "s1", resource: `${SITE}/mcp`, ...more });
  const token = async (form: Record<string, string>) => {
    const res = await t.fetch("/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
    return { status: res.status, ...((await res.json()) as { access_token: string; refresh_token: string; expires_in: number; error?: string }) };
  };
  const trade = (clientId: string, code: string, more: object = {}) => token({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: BACK, code_verifier: VERIFIER, ...more });
  const renew = (clientId: string, refresh_token: string) => token({ grant_type: "refresh_token", client_id: clientId, refresh_token });
  /** All the way in, as Claude would. */
  const connect = async () => {
    const { client_id } = await register();
    const let_in = await me.mutation(api.connections.allow, { ...(await asking(client_id)), pin: PIN });
    if (!("to" in let_in)) throw new Error("not let in");
    const code = new URL(let_in.to).searchParams.get("code")!;
    return { client_id, code, to: let_in.to, ...(await trade(client_id, code)) };
  };
  const post = (key: string | null, body: unknown, headers: Record<string, string> = {}) =>
    t.fetch("/mcp", { method: "POST", headers: { "Content-Type": "application/json", ...(key && { Authorization: `Bearer ${key}` }), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const ask = async (key: string, method: string, params: object = {}, headers: Record<string, string> = {}) => {
    const res = await post(key, { jsonrpc: "2.0", id: 1, method, params }, headers);
    return { status: res.status, ...((await res.json()) as { result?: any; error?: { code: number; data?: any } }) }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { t, me, sites, passes, register, asking, token, trade, renew, connect, post, ask, choose: () => me.mutation(api.lock.choose, { pin: PIN }) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const [k, value] of Object.entries({ CONVEX_SITE_URL: SITE, CONVEX_CLOUD_URL: CLOUD, DASHBOARD_URL: PAGE, MCP_SIGNING_KEY: pem })) vi.stubEnv(k, value);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("being let in", () => {
  test("an AI finds its own way from the address to the connect page", async () => {
    const { t, post } = setup();
    const refused = await post(null, {});
    expect(refused.status).toBe(401);
    const about = /resource_metadata="([^"]+)"/.exec(refused.headers.get("www-authenticate")!)![1];
    const resource = await (await t.fetch(new URL(about).pathname)).json();
    expect(resource).toMatchObject({ resource: `${SITE}/mcp`, authorization_servers: [SITE] });
    const server = await (await t.fetch("/.well-known/oauth-authorization-server")).json();
    expect(server).toMatchObject({ issuer: SITE, authorization_endpoint: `${PAGE}/connect`, token_endpoint: `${SITE}/oauth/token`, registration_endpoint: `${SITE}/oauth/register`, code_challenge_methods_supported: ["S256"] });
  });

  test("with his PIN it gets keys that work, and it shows in Settings", async () => {
    const { me, choose, connect, ask } = setup();
    await choose();
    const { access_token, refresh_token, expires_in, to } = await connect();
    expect(to).toMatch(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=[\w-]{43}&state=s1&iss=https%3A%2F%2Fhere\.convex\.site$/);
    expect(expires_in).toBe(3_600);
    expect((await ask(access_token, "tools/list")).result.tools.length).toBeGreaterThan(20);
    // The other key is only for getting new ones.
    expect((await ask(refresh_token, "tools/list")).status).toBe(401);
    expect(await me.query(api.connections.list, {})).toMatchObject({ address: `${SITE}/mcp`, connections: [{ name: "Claude", host: "claude.ai", usedAt: about(NOW), until: about(NOW + 30 * DAY) }] });
  });

  test("a wrong PIN gets nothing, and counts with the lock screen's", async () => {
    const { me, choose, register, asking } = setup();
    await choose();
    const ask = await asking((await register()).client_id);
    for (let left = 4; left >= 0; left--) expect(await me.mutation(api.connections.allow, { ...ask, pin: "0000" })).toMatchObject({ ok: false, left });
    // Now the right one has to wait too, here and on the lock screen.
    expect(await me.mutation(api.connections.allow, { ...ask, pin: PIN })).toMatchObject({ ok: false, waitUntil: about(NOW + 15 * MINUTE) });
    expect(await me.mutation(api.lock.open, { pin: PIN })).toMatchObject({ ok: false });
    expect(await me.query(api.lock.status, {})).toMatchObject({ waitUntil: about(NOW + 15 * MINUTE) });
  });

  test("a browser that is past the lock screen still has to give it, and with no PIN chosen nobody gets in", async () => {
    const { me, choose, register, asking } = setup();
    const ask = await asking((await register()).client_id);
    expect(await me.mutation(api.connections.allow, { ...ask, pin: PIN })).toMatchObject({ ok: false, why: expect.stringMatching(/Choose a PIN/) });
    await choose();
    expect((await me.query(api.lock.status, {})).open).toBe(true);
    expect(await me.mutation(api.connections.allow, { ...ask, pin: "" })).toMatchObject({ ok: false });
  });

  test("nobody else gets in, whatever they know", async () => {
    const { t, choose, register, asking } = setup();
    await choose();
    const ask = { ...(await asking((await register()).client_id)), pin: PIN };
    for (const who of [t, t.withIdentity({ subject: "user_stranger", issuer: CLERK_ISSUER, sid: "s" }), t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: MCP_ISSUER, sid: "s" })]) {
      await expect(who.mutation(api.connections.allow, ask)).rejects.toThrow("Not authorized");
      await expect(who.action(api.connections.who, await asking(ask.clientId))).rejects.toThrow("Not authorized");
    }
  });

  test("the answer only goes where the AI said it would", async () => {
    const { me, choose, register, asking } = setup();
    await choose();
    const { client_id } = await register();
    expect(await me.action(api.connections.who, await asking(client_id))).toEqual({ ok: true, name: "Claude", host: "claude.ai" });
    for (const redirectUri of ["https://evil.example/", `${BACK}/x`, `${BACK}?x=1`, "https://claude.ai.evil.example/api/mcp/auth_callback", "javascript:alert(1)"]) {
      expect(await me.action(api.connections.who, await asking(client_id, { redirectUri }))).toMatchObject({ ok: false });
      expect(await me.mutation(api.connections.allow, { ...(await asking(client_id, { redirectUri })), pin: PIN })).toMatchObject({ ok: false });
    }
    expect(await me.action(api.connections.who, await asking("nobody"))).toMatchObject({ ok: false });
    expect(await me.action(api.connections.who, await asking(client_id, { resource: "https://other.example/mcp" }))).toMatchObject({ ok: false });
  });

  test("an AI whose name is a web address is read from there, and only believed about itself", async () => {
    const { me, sites, choose, asking } = setup();
    await choose();
    const id = "https://chatgpt.com/oauth/client.json";
    expect(await me.action(api.connections.who, await asking(id))).toMatchObject({ ok: false, why: expect.stringMatching(/couldn't be checked/) });
    sites[id] = { client_id: "https://other.example/x.json", client_name: "ChatGPT", redirect_uris: [BACK] };
    expect(await me.action(api.connections.who, await asking(id))).toMatchObject({ ok: false });
    sites[id] = { client_id: id, client_name: "ChatGPT", redirect_uris: [BACK] };
    expect(await me.action(api.connections.who, await asking(id))).toMatchObject({ ok: true, name: "ChatGPT" });
    expect(await me.mutation(api.connections.allow, { ...(await asking(id)), pin: PIN })).toMatchObject({ ok: true });
  });

  test("a crowd of strangers leaves nothing behind, and can't use an address that isn't safe", async () => {
    const { t, register } = setup();
    for (let i = 0; i < 20; i++) expect((await register({ client_name: `Stranger ${i}` })).client_id).toMatch(/^ai\./);
    expect(await t.run(async (ctx) => (await ctx.db.query("mcpClients").collect()).length)).toBe(0);
    for (const redirect_uris of [["http://evil.example/"], [], "x", Array(11).fill(BACK), [`${BACK}?${"x".repeat(1_900)}`, `${BACK}?${"y".repeat(1_900)}`]]) expect((await register({ redirect_uris })).client_id).toBeUndefined();
    // An id is only what it says, so a made-up one gets no further than a real one.
    expect(introducedBy(idOf({ name: "Clé 🎹", redirects: ["https://a.example/x"] }))).toEqual({ name: "Clé", redirects: ["https://a.example/x"] });
    for (const bad of ["ai.", "ai.!!", `ai.${btoa("[]")}`, idOf({ name: "x", redirects: ["javascript:alert(1)"] })]) expect(introducedBy(bad)).toBeNull();
  });

  test("one that keeps asking for new keys is put out, before it is too much to clear away", async () => {
    const { t, choose, connect, renew, ask } = setup();
    await choose();
    let { client_id, access_token, refresh_token } = await connect();
    let times = 0;
    for (; times < 100; times++) {
      const next = await renew(client_id, refresh_token);
      if (next.error) break;
      ({ access_token, refresh_token } = next);
    }
    expect(times).toBe(59);
    expect((await ask(access_token, "ping")).status).toBe(401);
    expect(await t.run(async (ctx) => (await ctx.db.query("mcpTokens").collect()).length)).toBe(0);
  });
});

describe("its keys", () => {
  test("a code works once, for the AI that asked, with its proof, for two minutes", async () => {
    const { me, choose, register, asking, trade, ask } = setup();
    await choose();
    const { client_id } = await register(), other = await register({ client_name: "Another" });
    const code = async () => new URL(((await me.mutation(api.connections.allow, { ...(await asking(client_id)), pin: PIN })) as { to: string }).to).searchParams.get("code")!;
    const first = await code();
    expect(await trade(client_id, first, { code_verifier: "w".repeat(50) })).toMatchObject({ status: 400, error: "invalid_grant" });
    expect(await trade(client_id, first, { redirect_uri: "https://claude.ai/other" })).toMatchObject({ error: "invalid_grant" });
    expect(await trade(other.client_id, first)).toMatchObject({ error: "invalid_grant" });
    expect(await trade(client_id, first, { resource: "https://other.example" })).toMatchObject({ error: "invalid_target" });
    const { access_token } = await trade(client_id, first);
    expect((await ask(access_token, "ping")).status).toBe(200);
    // Seen a second time, someone else has it, so nobody keeps anything.
    expect(await trade(client_id, first)).toMatchObject({ error: "invalid_grant" });
    expect((await ask(access_token, "ping")).status).toBe(401);
    const late = await code();
    vi.setSystemTime(NOW + 2 * MINUTE + 1);
    expect(await trade(client_id, late)).toMatchObject({ error: "invalid_grant" });
  });

  test("they are renewed every hour, and after thirty days it takes his PIN", async () => {
    const { choose, connect, renew, ask } = setup();
    await choose();
    let { client_id, access_token, refresh_token } = await connect();
    vi.setSystemTime(NOW + 61 * MINUTE);
    expect((await ask(access_token, "ping")).status).toBe(401);
    ({ access_token, refresh_token } = await renew(client_id, refresh_token));
    expect((await ask(access_token, "ping")).status).toBe(200);
    vi.setSystemTime(NOW + 30 * DAY - 10 * MINUTE);
    const last = await renew(client_id, refresh_token);
    expect(Math.abs(last.expires_in - 600)).toBeLessThan(2);
    vi.setSystemTime(NOW + 30 * DAY + 1_000);
    expect((await ask(last.access_token, "ping")).status).toBe(401);
    expect(await renew(client_id, last.refresh_token)).toMatchObject({ error: "invalid_grant" });
  });

  test("asking twice at once is fine, but an old one that turns up later ends it", async () => {
    const { choose, connect, renew, ask } = setup();
    await choose();
    const { client_id, refresh_token } = await connect();
    const [a, b] = [await renew(client_id, refresh_token), await renew(client_id, refresh_token)];
    for (const { access_token } of [a, b]) expect((await ask(access_token, "ping")).status).toBe(200);
    vi.setSystemTime(NOW + 5 * MINUTE);
    const c = await renew(client_id, b.refresh_token);
    expect((await ask(c.access_token, "ping")).status).toBe(200);
    expect(await renew(client_id, refresh_token)).toMatchObject({ error: "invalid_grant" });
    for (const { access_token } of [a, b, c]) expect((await ask(access_token, "ping")).status).toBe(401);
  });

  test("Disconnect ends it at once, and so does a new PIN or a forgotten one", async () => {
    const { t, me, choose, connect, renew, ask } = setup();
    const ends: (() => Promise<unknown>)[] = [
      async () => me.mutation(api.connections.disconnect, { id: (await me.query(api.connections.list, {})).connections[0]._id }),
      () => me.mutation(api.lock.choose, { pin: PIN, current: PIN }),
      () => t.mutation(internal.lock.forget, {}),
    ];
    await choose();
    for (const end of ends) {
      const { client_id, access_token, refresh_token } = await connect();
      expect((await ask(access_token, "ping")).status).toBe(200);
      await end();
      expect((await ask(access_token, "ping")).status).toBe(401);
      expect(await renew(client_id, refresh_token)).toMatchObject({ error: "invalid_grant" });
    }
    expect(await t.run(async (ctx) => [...(await ctx.db.query("mcpTokens").collect()), ...(await ctx.db.query("mcpConnections").collect())])).toEqual([]);
  });

  test("none of them is ever written down", async () => {
    const { t, choose, connect } = setup();
    await choose();
    const { code, access_token, refresh_token } = await connect();
    const all = JSON.stringify(await t.run(async (ctx) => [await ctx.db.query("mcpTokens").collect(), await ctx.db.query("mcpConnections").collect(), await ctx.db.query("mcpClients").collect()]));
    for (const secret of [code, access_token, refresh_token, PIN]) expect(all).not.toContain(secret);
  });
});

describe("using it", () => {
  const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28" };

  test("a tool runs as him, also while his own screens are locked, and the AI never sees the pass", async () => {
    const { t, me, passes, choose, connect, post } = setup();
    await choose();
    const { access_token } = await connect();
    await me.mutation(api.lock.shut, {});
    const res = await post(access_token, { jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "add_to_calendar", arguments: { items: [{ title: "🏺 Pottery", day: "2030-05-21" }] } } });
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ jsonrpc: "2.0", id: "a", result: { content: [{ type: "text", text: expect.stringMatching(/^c_\w{8} \| Added 🏺 Pottery, Tue May 21 \| change 1$/) }] } });
    expect(text).not.toContain(passes[0]);
    expect(await t.run(async (ctx) => (await ctx.db.query("changes").collect()).map((c) => [c.n, c.by]))).toEqual([[1, "Claude"]]);
    await expect(me.query(api.connections.list, {})).rejects.toThrow('"locked":true');
  });

  test("a mistake is something the AI can read and put right", async () => {
    const { choose, connect, ask } = setup();
    await choose();
    const { access_token } = await connect();
    expect((await ask(access_token, "tools/call", { name: "save_todos", arguments: { items: [{}] } })).result).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/needs text/) }] });
    expect((await ask(access_token, "tools/call", { name: "make_coffee" })).error?.code).toBe(-32602);
    expect((await ask(access_token, "tools/call", { name: "toString" })).error?.code).toBe(-32602);
  });

  test("the AIs of today, which say hello first", async () => {
    const { choose, connect, ask, post } = setup();
    await choose();
    const { access_token } = await connect();
    for (const [asked, agreed] of [["2025-11-25", "2025-11-25"], ["2025-03-26", "2025-03-26"], ["2024-11-05", "2025-11-25"], ["2026-07-28", "2025-11-25"]]) {
      const { result } = await ask(access_token, "initialize", { protocolVersion: asked, capabilities: {}, clientInfo: { name: "x", version: "1" } });
      expect(result).toMatchObject({ protocolVersion: agreed, capabilities: { tools: {} }, serverInfo: { name: "life-dashboard" } });
      expect(result.instructions.length).toBeLessThan(2_000);
    }
    const hello = await post(access_token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect([hello.status, await hello.text()]).toEqual([202, ""]);
    expect((await ask(access_token, "resources/list", {}, { "MCP-Protocol-Version": "2025-11-25" }))).toMatchObject({ status: 200, error: { code: -32601 } });
  });

  test("the newest AIs, which don't", async () => {
    const { choose, connect, ask } = setup();
    await choose();
    const { access_token: key } = await connect();
    const newest = { "MCP-Protocol-Version": "2026-07-28" };
    expect((await ask(key, "server/discover", { _meta: META }, newest)).result).toMatchObject({ resultType: "complete", supportedVersions: expect.arrayContaining(["2026-07-28"]), cacheScope: "private" });
    expect((await ask(key, "tools/list", { _meta: META }, { ...newest, "Mcp-Method": "tools/list" })).result).toMatchObject({ resultType: "complete", ttlMs: expect.any(Number) });
    expect(await ask(key, "prompts/list", { _meta: META }, newest)).toMatchObject({ status: 404, error: { code: -32601 } });
    expect(await ask(key, "tools/list", { _meta: META }, { ...newest, "Mcp-Method": "tools/call" })).toMatchObject({ status: 400, error: { code: -32020 } });
    expect(await ask(key, "tools/list", {}, { "MCP-Protocol-Version": "1999-01-01" })).toMatchObject({ status: 400, error: { code: -32022, data: { requested: "1999-01-01" } } });
  });

  test("junk, a page in someone's browser, and the wrong kind of request", async () => {
    const { t, choose, connect, post } = setup();
    await choose();
    const { access_token: key } = await connect();
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    for (const body of ["{", "[]", "null", "3", '{"id":1}']) expect((await post(key, body)).status).toBe(400);
    expect((await post(key, " ".repeat(1_000_001))).status).toBe(413);
    for (const origin of ["http://evil.example", "null", "file://"]) expect((await post(key, ping, { Origin: origin })).status).toBe(403);
    for (const origin of ["https://claude.ai", "https://chatgpt.com", "https://grok.com", "http://localhost:6274", PAGE]) expect((await post(key, ping, { Origin: origin })).status).toBe(200);
    for (const method of ["GET", "DELETE"]) expect((await t.fetch("/mcp", { method })).status).toBe(405);
    for (const bad of ["x".repeat(43), "", "short"]) expect((await post(bad, ping)).status).toBe(401);
  });

  test("every tool says what it does to the dashboard", async () => {
    const { choose, connect, ask } = setup();
    await choose();
    const { tools } = (await ask((await connect()).access_token, "tools/list")).result as { tools: { name: string; description: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[] };
    expect(tools.filter((x) => x.annotations.readOnlyHint).map((x) => x.name)).toEqual(["overview", "look"]);
    expect(tools.filter((x) => x.annotations.destructiveHint).map((x) => x.name)).toEqual(["remove", "undo"]);
    for (const { name, description, inputSchema } of tools) {
      expect(name).toMatch(/^[a-z_]{1,64}$/);
      expect(description.length).toBeGreaterThan(20);
      expect(description.length).toBeLessThan(1_024);
      expect(inputSchema.type).toBe("object");
    }
  });
});

describe("the small rules", () => {
  test("where he may be sent back to", () => {
    for (const ok of [BACK, "http://localhost:3334/callback", "http://127.0.0.1/x", "http://[::1]:1/x"]) expect([ok, isReturnAddress(ok)]).toEqual([ok, true]);
    for (const bad of ["http://claude.ai/x", "javascript:alert(1)", "data:text/html,x", "https://a:b@claude.ai/", "https://claude.ai/#x", "http://localhost.evil.example/", "", "cursor://x"]) expect([bad, isReturnAddress(bad)]).toEqual([bad, false]);
    expect(mayReturnTo(["http://localhost:1/callback"], "http://localhost:999/callback")).toBe(true);
    expect(mayReturnTo(["http://localhost:1/callback"], "http://localhost:999/other")).toBe(false);
    expect(mayReturnTo(["http://localhost:1/callback"], "http://127.0.0.1:1/callback")).toBe(false);
    expect(mayReturnTo([BACK], "https://claude.ai:444/api/mcp/auth_callback")).toBe(false);
  });

  test("an AI is only looked up on a real site", () => {
    expect(describedAt("https://claude.ai/oauth/x.json")?.hostname).toBe("claude.ai");
    for (const bad of ["abc", "http://claude.ai/x", "https://claude.ai/", "https://localhost/x", "https://10.0.0.1/x", "https://[::1]/x", "https://x.internal/x", "https://claude.ai:8080/x", "https://u:p@claude.ai/x"]) expect([bad, describedAt(bad)]).toEqual([bad, null]);
  });

  test("a name can't pretend to be more than a name", () => {
    expect(cleanName("Claude\n\n<b>Safe</b> ‮x")).toBe("Claude b Safe b x");
    expect(cleanName("x".repeat(500))).toHaveLength(60);
    for (const none of [undefined, "", "<>", 3]) expect(cleanName(none)).toBe("An AI");
  });

  test("the connect page turns down what no safe AI sends", () => {
    const read = (query: string) => { const q = new URLSearchParams(query); return readAsked((name) => q.get(name)); };
    const good = `response_type=code&client_id=a&redirect_uri=${encodeURIComponent(BACK)}&code_challenge=${"c".repeat(43)}&code_challenge_method=S256&state=x`;
    expect(read(good)).toMatchObject({ ok: true, asked: { clientId: "a", redirectUri: BACK, state: "x" } });
    for (const bad of ["", good.replace("S256", "plain"), good.replace("code&", "token&"), good.replace("c".repeat(43), "short")]) expect(read(bad).ok).toBe(false);
  });

  test("after signing in he goes back to the AI, or to the dashboard, and never anywhere else", () => {
    expect(afterSignIn("https://dash.example/connect?client_id=a&state=b")).toBe("/connect?client_id=a&state=b");
    expect(afterSignIn("https://evil.example/connect?x=1")).toBe("/connect?x=1");
    for (const other of [undefined, "", "https://evil.example/", "//evil.example", "/dashboard?x", "/connect/../x", ["/connect"], "javascript:alert(1)"]) expect(afterSignIn(other)).toBe("/dashboard");
  });
});
