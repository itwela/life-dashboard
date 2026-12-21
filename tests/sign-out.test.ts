import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({}) }));
const { signOutForReal } = await import("../app/useSignOut");

type Clerk = ReturnType<Parameters<typeof signOutForReal>[0]>;
const clerk = (sessions: number, signOut: (done: () => void) => Promise<void>) =>
  ({ client: { signedInSessions: Array(sessions).fill({}) }, signOut }) as unknown as Clerk;
const run = (c: Clerk) => {
  const go = vi.fn();
  return { go, done: signOutForReal(() => c, go) };
};

beforeEach(() => vi.stubGlobal("navigator", { onLine: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("leaves once the session is gone, with or without Clerk's callback", async () => {
  for (const signOut of [async (done: () => void) => done(), async () => {}]) {
    const { go, done } = run(clerk(0, signOut));
    await done;
    expect(go.mock.calls).toEqual([["/sign-in"]]);
  }
});

test("stays and says so when Clerk claims success but the session is still there", async () => {
  for (const signOut of [async (done: () => void) => done(), async () => {}]) {
    const { go, done } = run(clerk(1, signOut));
    await expect(done).rejects.toThrow("still signed in");
    expect(go).not.toHaveBeenCalled();
  }
});

test("pressing it twice leaves once, and it can be pressed again after a failure", async () => {
  let finish = () => {};
  const signOut = vi.fn((leave: () => void) => new Promise<void>((ok) => { finish = () => { leave(); ok(); }; }));
  const [a, b] = [run(clerk(0, signOut)), run(clerk(0, signOut))];
  finish();
  await Promise.all([a.done, b.done]);
  expect([signOut.mock.calls.length, a.go.mock.calls.length + b.go.mock.calls.length]).toEqual([1, 1]);
  await expect(run(clerk(1, async () => {})).done).rejects.toThrow();
  await run(clerk(0, async () => {})).done;
});

test("does not call it signed out when Clerk has not loaded", async () => {
  const { go, done } = run({ client: undefined, signOut: async () => {} } as unknown as Clerk);
  await expect(done).rejects.toThrow("still signed in");
  expect(go).not.toHaveBeenCalled();
});

test("never waits forever, and an answer after that moves nothing", async () => {
  vi.useFakeTimers();
  let late = () => {};
  const { go, done } = run(clerk(0, (leave) => new Promise(() => { late = leave; })));
  const result = expect(done).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(10_000);
  await result;
  late();
  vi.stubGlobal("navigator", { onLine: false });
  await expect(run(clerk(1, async () => {})).done).rejects.toThrow("offline");
  expect(go).not.toHaveBeenCalled();
});
