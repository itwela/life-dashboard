// The rules for connecting an AI, with nothing of Convex in them (convex/connections.ts, convex/mcp.ts).

const MINUTE = 60_000;
/** An AI stays connected this long after the PIN was typed for it. */
export const CONNECTED_MS = 30 * 24 * 60 * MINUTE;
export const ACCESS_MS = 60 * MINUTE;
export const CODE_MS = 2 * MINUTE;
/** An AI that asks for new keys twice at once gets them twice. Later than this, someone else has a copy. */
export const GRACE_MS = MINUTE / 2;
/** It needs new keys once an hour. One that asks this often in an hour is broken or up to something. */
export const MOST_RENEWALS = 60;

export const SCOPE = "dashboard";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function urlOf(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** Where an AI may be sent back to: a site over https, or an app on the same computer. */
export function isReturnAddress(text: string): boolean {
  const url = urlOf(text);
  if (!url || text.length > 2_000 || url.hash || url.username || url.password) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname));
}

/** Exactly one it registered. An app on the computer picks its port as it goes, so that may differ. */
export function mayReturnTo(registered: readonly string[], asked: string): boolean {
  if (!isReturnAddress(asked)) return false;
  if (registered.includes(asked)) return true;
  const to = new URL(asked);
  if (to.protocol !== "http:") return false;
  return registered.some((r) => {
    const url = urlOf(r);
    return url?.protocol === "http:" && LOOPBACK.has(url.hostname) && url.hostname === to.hostname && url.pathname === to.pathname && url.search === to.search;
  });
}

/** "claude.ai", or null for an app on his own computer. */
export function returnsTo(address: string): string | null {
  const { protocol, host } = new URL(address);
  return protocol === "http:" ? null : host;
}

/** An AI's own name for itself: one short line, without marks that could make it read as something else. */
export const cleanName = (name: unknown): string =>
  (typeof name === "string" ? name.replace(/[^\p{L}\p{N} .,'&()+_-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim() : "") || "An AI";

/** An id that is a web address says where the AI describes itself. Never this network, an odd port, or a bare number. */
export function describedAt(clientId: string): URL | null {
  const url = urlOf(clientId);
  if (!url || clientId.length > 500 || url.protocol !== "https:" || url.port || url.hash || url.username || url.password || url.pathname === "/") return null;
  return /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname) && !/\.(local|localhost|internal|test|invalid)$/.test(url.hostname) ? url : null;
}

export interface Client { name: string; redirects: string[] }

/** What an AI says about itself, when it is usable. */
export function readClient(said: unknown): Client | null {
  const { client_name, redirect_uris } = (said ?? {}) as Record<string, unknown>;
  if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 10) return null;
  if (!redirect_uris.every((r): r is string => typeof r === "string" && isReturnAddress(r))) return null;
  return { name: cleanName(client_name), redirects: redirect_uris };
}

export const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const INTRODUCED = "ai.";

/**
 * The id of an AI that introduces itself: what it said, written out. So nothing is kept for one he
 * never let in, and no crowd of strangers can push out the one he is letting in. It proves nothing,
 * and doesn't have to: anyone may introduce themselves.
 */
export const idOf = ({ name, redirects }: Client) => INTRODUCED + base64url(new TextEncoder().encode(JSON.stringify({ client_name: name, redirect_uris: redirects })));

export function introducedBy(clientId: string): Client | null {
  if (!clientId.startsWith(INTRODUCED) || clientId.length > 4_000) return null;
  try {
    const text = atob(clientId.slice(INTRODUCED.length).replace(/-/g, "+").replace(/_/g, "/"));
    return readClient(JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0)))));
  } catch {
    return null;
  }
}

/** What an AI sends him to the connect page with. */
export interface Asked { clientId: string; redirectUri: string; challenge: string; state?: string; resource?: string }

/** Reads the connect page's address. Says what is wrong when it isn't one an AI made. */
export function readAsked(get: (name: string) => string | null): { ok: true; asked: Asked } | { ok: false; why: string } {
  const clientId = get("client_id"), redirectUri = get("redirect_uri"), challenge = get("code_challenge");
  if (!clientId || !redirectUri) return { ok: false, why: "This page is opened by an AI when you connect it. Start from the AI." };
  if (get("response_type") !== "code" || get("code_challenge_method") !== "S256" || !challenge || !/^[\w-]{43}$/.test(challenge)) return { ok: false, why: "This AI asked in a way that isn't safe, so it can't be connected." };
  return { ok: true, asked: { clientId, redirectUri, challenge, state: get("state") ?? undefined, resource: get("resource") ?? undefined } };
}

/** The address he goes back to, with what the AI needs on it. */
export function backTo(redirectUri: string, more: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [k, value] of Object.entries(more)) if (value !== undefined) url.searchParams.set(k, value);
  return url.href;
}

/** Keys are only good for this one address. AIs differ in how they write its end. */
export const isThisServer = (resource: string | null | undefined, server: string) =>
  !resource || [`${server}/mcp`, `${server}/mcp/`, server, `${server}/`].includes(resource);

export const newSecret = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
/** Only this is ever kept of a key. It is also what the AI's proof has to come out as. */
export const digestOf = async (text: string) => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
