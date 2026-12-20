import { expect, test, vi } from "vitest";
import { OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (handler: unknown) => handler,
  createRouteMatcher: (paths: string[]) => (req: { url: string }) =>
    paths.some((p) => new RegExp(`^${p}$`).test(new URL(req.url).pathname)),
}));
const gate = (await import("../proxy")).default as unknown as (auth: unknown, req: { url: string }) => Promise<Response | undefined>;

const visit = (path: string, userId: string | null) => {
  const protect = vi.fn(async () => {
    if (!userId) throw new Error("sent to sign-in");
    return { userId };
  });
  return gate({ protect }, { url: `https://site.example${path}` });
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
