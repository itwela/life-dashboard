// @vitest-environment node
import { readdirSync } from "node:fs";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch as runsOn } from "next/experimental/testing/server";
import { expect, test, vi } from "vitest";
import { OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";

// Only the sign-in itself is faked. The route matching is Clerk's own.
vi.mock("@clerk/nextjs/server", async () => ({
  clerkMiddleware: (handler: unknown) => handler,
  createRouteMatcher: (await vi.importActual<typeof import("@clerk/nextjs/server")>("@clerk/nextjs/server")).createRouteMatcher,
}));
const proxy = await import("../proxy");
const gate = proxy.default as unknown as (auth: unknown, req: unknown) => Promise<Response | undefined>;

const visit = (path: string, userId: string | null) => {
  const protect = vi.fn(async () => {
    if (!userId) throw new Error("sent to sign-in");
    return { userId };
  });
  return gate({ protect }, new NextRequest(`https://site.example${path}`));
};

test("only the owner gets past the gate", async () => {
  for (const path of ["/", "/dashboard", "/api/files/record/1", "/not-you/x"]) {
    await expect(visit(path, null)).rejects.toThrow("sent to sign-in");
    expect((await visit(path, "user_stranger"))?.headers.get("location")).toBe("https://site.example/not-you");
    expect(await visit(path, OWNER_CLERK_USER_ID)).toBeUndefined();
  }
});

test("the sign-in and refusal pages stay reachable", async () => {
  for (const path of ["/sign-in", "/sign-in/factor-one", "/not-you"]) expect(await visit(path, null)).toBeUndefined();
});

const on = (url: string) => runsOn({ config: proxy.config, nextConfig: {}, url });

test("the gate runs on every page and file address", () => {
  for (const url of ["/", "/dashboard", "/not-you", "/api/files/record/1", "/api/files/avatar/1.png", "/api/files/avatar/1.avif", "/dashboard?x=a.css"]) expect([url, on(url)]).toEqual([url, true]);
  expect(on("/_next/static/app.js")).toBe(false);
});

// A sign-in goes stale after a minute until the page renews it, and the wallpaper must not vanish with it.
test("the site's own pictures never wait on a sign-in", () => {
  const files = readdirSync("public", { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.slice("public".length));
  expect(files).toContain("/os/wall-night.avif");
  expect(files.filter(on)).toEqual([]);
});
