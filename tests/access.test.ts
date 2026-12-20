/// <reference types="vite/client" />
import { describe, expect, test } from "vitest";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";

const modules = import.meta.glob("../convex/*.ts", { eager: true }) as Record<string, Record<string, unknown>>;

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
