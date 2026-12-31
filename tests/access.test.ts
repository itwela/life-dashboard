/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { CLERK_ISSUER, MCP_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

const modules = import.meta.glob(["../convex/**/*.ts", "!../convex/_generated/**"], { eager: true }) as Record<string, Record<string, unknown>>;

type Registered = {
  isPublic?: boolean;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  _handler: (ctx: unknown, args: unknown) => Promise<unknown>;
};

const publicFunctions = Object.entries(modules).flatMap(([file, mod]) =>
  Object.entries(mod)
    .filter(([, fn]) => {
      const f = fn as Registered | undefined;
      return typeof fn === "function" && !!f?.isPublic && !!(f.isQuery || f.isMutation || f.isAction);
    })
    .map(([name, fn]) => [`${file.split("/").pop()!.replace(".ts", "")}:${name}`, fn as unknown as Registered] as const),
);

/** Anything except the sign-in check blows up, so passing means the check came first. */
const ctxFor = (identity: unknown) =>
  new Proxy({ auth: { getUserIdentity: async () => identity } } as Record<string, unknown>, {
    get(target, key) {
      if (key === "auth") return target.auth;
      throw new Error(`touched ctx.${String(key)} before checking who is asking`);
    },
  });

const strangers = {
  "nobody signed in": null,
  "another account": { subject: "user_stranger", issuer: CLERK_ISSUER },
  "the owner's id from another sign-in service": { subject: OWNER_CLERK_USER_ID, issuer: "https://evil.example" },
};

// Written out again on purpose: changing who owns the app should have to be done twice.
test("the owner is the owner", () => {
  expect(OWNER_CLERK_USER_ID).toBe("user_3GMy9BnfSYC1M4RGNiEEzdUGYkn");
  expect(CLERK_ISSUER).toBe("https://open-weevil-11.clerk.accounts.dev");
});

describe("every function a browser can call", () => {
  test("is found by this test", () => {
    expect(publicFunctions.length).toBeGreaterThan(50);
  });
  for (const [who, identity] of Object.entries(strangers)) {
    test.each(publicFunctions)(`%s refuses ${who}`, async (_name, fn) => {
      await expect(fn._handler(ctxFor(identity), {})).rejects.toThrow("Not authorized");
    });
  }
});

// The lock screen needs these while everything else is locked. getFile still turns down every
// file but his photo (tests/lock.test.ts).
const LOCK_SCREEN = ["connections:allow", "connections:who", "dashboard:getFile", "dashboard:getProfile", "lock:choose", "lock:open", "lock:shut", "lock:status", "lock:stay"];

// The server calls this one itself, with a pass he never has. The next test is about it.
const OWN_CALLS = ["mcpRun:run"];
test("a tool only runs for a connected AI, not for him in a browser", async () => {
  const [, run] = publicFunctions.find(([name]) => name === OWN_CALLS[0])!;
  await expect(run._handler(ctxFor({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid: "sess_mac" }), {})).rejects.toThrow("Not authorized");
  await expect(run._handler(ctxFor({ subject: "user_stranger", issuer: MCP_ISSUER }), {})).rejects.toThrow("Not authorized");
});

describe("every function a browser can call, while it is locked", () => {
  const t = convexTest(schema, import.meta.glob("../convex/**/*.ts"));
  const as = (sid: string) => t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid });
  const ready = as("sess_mac").mutation(api.lock.choose, { pin: "4829" });

  test("the list of what the lock screen needs is right", () => {
    const names: string[] = publicFunctions.map(([name]) => name);
    expect(LOCK_SCREEN.filter((name) => !names.includes(name))).toEqual([]);
    expect(names.filter((name) => name.startsWith("lock:")).sort()).toEqual(LOCK_SCREEN.filter((name) => name.startsWith("lock:")));
  });

  test.each(publicFunctions.filter(([name]) => !LOCK_SCREEN.includes(name) && !OWN_CALLS.includes(name)))("%s is refused before it does anything", async (_name, fn) => {
    await ready;
    const identity = { subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER, sid: "sess_other" };
    // Reading the lock is all it may do. Anything else blows up with another message.
    const only = (allowed: Record<string, unknown>) => new Proxy(allowed, { get: (target, key) => (key in target ? target[key as string] : key === "db" ? undefined : (() => { throw new Error(`touched ctx.${String(key)} while locked`); })()) });
    const auth = { getUserIdentity: async () => identity };
    const call = fn.isAction
      ? fn._handler(only({ auth, runQuery: () => as("sess_other").query(api.lock.status, {}).then((s) => s.open) }), {})
      : t.run((ctx) => fn._handler(only({ auth, db: only({ query: (table: string) => { if (table !== "lock" && table !== "signIns") throw new Error(`read ${table} while locked`); return ctx.db.query(table); } }) }), {}));
    await expect(call).rejects.toThrow('"locked":true');
  });
});
