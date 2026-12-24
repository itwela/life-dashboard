/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { convexToken } from "../app/convexToken";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const setup = () => {
  const t = convexTest(schema, modules);
  return { t, owner: t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER }) };
};

const modelSays = (content: string, finish_reason = "stop") =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ finish_reason, message: { content } }] })));

beforeEach(() => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("JOB_LEADS_SYNC_KEY", "sync-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the owner", () => {
  test("can save and read back", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 500 });
    expect(await owner.query(api.dashboard.getAccounts, {})).toMatchObject([{ name: "Chase", balance: 500 }]);
  });

  test("cannot store values that break the totals", async () => {
    const { owner } = setup();
    for (const balance of [NaN, Infinity]) {
      await expect(owner.mutation(api.dashboard.upsertAccount, { name: "x", type: "other", balance })).rejects.toThrow();
    }
  });

  test("can set and clear calendar fields, and only web links are kept", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-20", title: "Call", link: "https://zoom.us/j/1" });
    const [event] = await owner.query(api.dashboard.getCalendarEvents, {});
    await owner.mutation(api.dashboard.updateCalendarEvent, { id: event._id, endDate: "2026-12-22" });
    await owner.mutation(api.dashboard.updateCalendarEvent, { id: event._id, endDate: "", link: "" });
    expect((await owner.query(api.dashboard.getCalendarEvents, {}))[0].endDate).toBeUndefined();
    for (const link of ["javascript:alert(1)", "data:text/html,x", "nonsense"]) {
      await expect(owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-12-20", title: "x", link })).rejects.toThrow();
    }
    await expect(owner.mutation(api.dashboard.updateCalendarEvent, { id: event._id, link: "javascript:alert(1)" })).rejects.toThrow();
    await expect(owner.mutation(api.dashboard.addCalendarEvent, { date: "2026-02-30", title: "x" })).rejects.toThrow();
  });

  test("can clear a record's date", async () => {
    const { t, owner } = setup();
    const id = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["x"]));
      return await ctx.db.insert("documents", { title: "Diploma", storageId, addedAt: 1, issuedDate: "2026-01-01" });
    });
    await owner.mutation(api.dashboard.updateDocument, { id, issuedDate: "" });
    expect((await owner.query(api.dashboard.getDocuments, {}))[0].issuedDate).toBe("");
  });
});

describe("files", () => {
  test("the owner can look each kind up, and nothing else", async () => {
    const { t, owner } = setup();
    const ids = await t.run(async (ctx) => {
      const put = () => ctx.storage.store(new Blob(["x"], { type: "application/pdf" }));
      return {
        record: await ctx.db.insert("documents", { title: "Diploma", storageId: await put(), addedAt: 1 }),
        finance: await ctx.db.insert("financeFiles", { name: "Credit", storageId: await put(), addedAt: 1 }),
        avatar: await ctx.db.insert("profile", { avatarStorageId: await put() }),
      };
    });
    const names = { record: "Diploma", finance: "Credit", avatar: "avatar" };
    for (const kind of ["record", "finance", "avatar"] as const) {
      expect(await owner.query(api.dashboard.getFile, { kind, id: ids[kind] })).toMatchObject({ name: names[kind], url: expect.any(String) });
    }
    expect(await owner.query(api.dashboard.getFile, { kind: "finance", id: ids.record })).toBeNull();
    expect(await owner.query(api.dashboard.getFile, { kind: "other", id: "x" })).toBeNull();
  });

  test("a photo over the limit is refused and deleted", async () => {
    const { t, owner } = setup();
    const avatarStorageId = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "image/png" })));
    expect((await owner.mutation(api.dashboard.setAvatar, { avatarStorageId, scale: 1, tx: 0, ty: 0 })).ok).toBe(false);
    expect(await t.run((ctx) => ctx.db.system.get(avatarStorageId))).toBeNull();
  });

  test("lists never contain a storage link or id", async () => {
    const { t, owner } = setup();
    await t.run(async (ctx) => {
      const a = await ctx.storage.store(new Blob(["x"]));
      const b = await ctx.storage.store(new Blob(["y"]));
      const c = await ctx.storage.store(new Blob(["z"]));
      await ctx.db.insert("documents", { title: "Diploma", storageId: a, addedAt: 1 });
      await ctx.db.insert("financeFiles", { name: "Credit", storageId: b, addedAt: 1 });
      await ctx.db.insert("profile", { avatarStorageId: c });
    });
    const docs = await owner.query(api.dashboard.getDocuments, {});
    const files = await owner.query(api.dashboard.getFinanceFiles, {});
    const profile = await owner.query(api.dashboard.getProfile, {});
    expect(docs[0].url).toBe(`/api/files/record/${docs[0]._id}`);
    expect(files[0].url).toBe(`/api/files/finance/${files[0]._id}`);
    expect(profile?.avatarUrl).toMatch(/^\/api\/files\/avatar\//);
    expect(JSON.stringify([docs, files, profile])).not.toMatch(/storageId/i);
  });

  test("a file that is already saved cannot be attached again, and survives the attempt", async () => {
    const { t, owner } = setup();
    const storageId = await t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob(["x"]));
      await ctx.db.insert("documents", { title: "Diploma", storageId: id, addedAt: 1 });
      return id;
    });
    const result = await owner.mutation(api.dashboard.setAvatar, { avatarStorageId: storageId, scale: 1, tx: 0, ty: 0 });
    expect(result.ok).toBe(false);
    expect(await t.run(async (ctx) => !!(await ctx.db.system.get(storageId)))).toBe(true);
  });

  test("an unknown type is refused and the upload is deleted", async () => {
    const { t, owner } = setup();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["<script>"], { type: "text/html" })));
    const result = await owner.mutation(api.dashboard.saveDocument, { title: "x", storageId });
    expect(result.ok).toBe(false);
    expect(await t.run(async (ctx) => await ctx.db.system.get(storageId))).toBeNull();
    expect(await owner.query(api.dashboard.getDocuments, {})).toHaveLength(0);
    const second = await t.run((ctx) => ctx.storage.store(new Blob(["<script>"], { type: "text/html" })));
    expect((await owner.mutation(api.dashboard.saveFinanceFile, { name: "x", storageId: second })).ok).toBe(false);
    expect(await owner.query(api.dashboard.getFinanceFiles, {})).toHaveLength(0);
  });
});

const LATER = Date.now() + 86_400_000;
describe("making old file links stop working", () => {
  const twoFiles = (t: ReturnType<typeof setup>["t"], a = "same", b = "same") =>
    t.run(async (ctx) => {
      const from = await ctx.storage.store(new Blob([a]));
      const to = await ctx.storage.store(new Blob([b]));
      return { from, to, row: await ctx.db.insert("documents", { title: "x", storageId: from, addedAt: 1 }) };
    });
  const state = (t: ReturnType<typeof setup>["t"], f: Awaited<ReturnType<typeof twoFiles>>) =>
    t.run(async (ctx) => ({
      uses: (await ctx.db.get(f.row))?.storageId,
      from: !!(await ctx.db.system.get(f.from)),
      to: !!(await ctx.db.system.get(f.to)),
    }));

  test("repeating a step never deletes the file in use", async () => {
    const { t } = setup();
    const f = await twoFiles(t);
    for (let i = 0; i < 3; i++) expect(await t.mutation(internal.fileRotation.swap, f)).toBe(true);
    expect(await state(t, f)).toEqual({ uses: f.to, from: false, to: true });
    expect(await t.mutation(internal.fileRotation.swap, { ...f, from: f.to })).toBe(false);
    expect(await state(t, f)).toEqual({ uses: f.to, from: false, to: true });
  });

  test("keeps each file's type, and a file too big to move does not stop the rest", async () => {
    const { t } = setup();
    const big = await t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], { type: "application/pdf" }));
      await ctx.db.insert("documents", { title: "big", storageId: id, addedAt: 1 });
      await ctx.db.insert("documents", { title: "small", storageId: await ctx.storage.store(new Blob(["x"], { type: "application/pdf" })), addedAt: 1 });
      return id;
    });
    const result = await t.action(internal.fileRotation.rotate, { before: LATER, dryRun: false });
    expect(result).toMatchObject({ files: 2, rotated: 1, problems: [{ why: "too big to move here" }] });
    const [first, small] = await t.run(async (ctx) => await ctx.db.query("documents").collect());
    expect(first.storageId).toBe(big);
    expect((await t.run(async (ctx) => await ctx.db.system.get(small.storageId)))?.contentType).toBe("application/pdf");
  });

  test("compares contents, not just size", async () => {
    const { t } = setup();
    const f = await twoFiles(t, "aaaa", "bbbb");
    expect(await t.mutation(internal.fileRotation.swap, f)).toBe(false);
    expect(await state(t, f)).toEqual({ uses: f.from, from: true, to: false });
  });

  test("leaves a row alone when it changed meanwhile", async () => {
    const { t } = setup();
    const f = await twoFiles(t);
    const newer = await t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob(["newer"]));
      await ctx.db.patch(f.row, { storageId: id });
      return id;
    });
    expect(await t.mutation(internal.fileRotation.swap, f)).toBe(false);
    expect(await state(t, f)).toEqual({ uses: newer, from: true, to: false });
  });

  test("two rows sharing a file both keep it, a missing file is reported, a second run has nothing to do", async () => {
    const { t } = setup();
    const before = Date.now() + 1_000;
    await t.run(async (ctx) => {
      const shared = await ctx.storage.store(new Blob(["shared"]));
      const gone = await ctx.storage.store(new Blob(["gone"]));
      for (const title of ["a", "b"]) await ctx.db.insert("documents", { title, storageId: shared, addedAt: 1 });
      await ctx.db.insert("financeFiles", { name: "gone", storageId: gone, addedAt: 1 });
      await ctx.storage.delete(gone);
    });
    vi.useFakeTimers({ now: before + 1_000 });
    const first = await t.action(internal.fileRotation.rotate, { before, dryRun: false });
    expect(first).toMatchObject({ rotated: 2, problems: [{ why: "the stored file is missing" }], unattached: 0 });
    expect(await t.action(internal.fileRotation.rotate, { before, dryRun: false })).toMatchObject({ files: 1, rotated: 0 });
    vi.useRealTimers();
    const texts = await t.run(async (ctx) =>
      Promise.all((await ctx.db.query("documents").collect()).map(async (d) => await (await ctx.storage.get(d.storageId))!.text())),
    );
    expect(texts).toEqual(["shared", "shared"]);
  });

  test("moves every file, keeps its contents, deletes the original", async () => {
    const { t, owner } = setup();
    const old = await t.run(async (ctx) => {
      const ids = [];
      for (const body of ["diploma", "credit", "photo"]) ids.push(await ctx.storage.store(new Blob([body])));
      await ctx.db.insert("documents", { title: "Diploma", storageId: ids[0], addedAt: 1 });
      await ctx.db.insert("financeFiles", { name: "Credit", storageId: ids[1], addedAt: 1 });
      await ctx.db.insert("profile", { avatarStorageId: ids[2] });
      return ids;
    });
    expect(await t.action(internal.fileRotation.rotate, { before: LATER, dryRun: true })).toMatchObject({ files: 3, rotated: 0, problems: [] });
    expect(await t.action(internal.fileRotation.rotate, { before: LATER, dryRun: false })).toEqual({ files: 3, rotated: 3, problems: [], unattached: 0 });
    await t.run(async (ctx) => {
      for (const id of old) expect(await ctx.db.system.get(id)).toBeNull();
      const doc = await ctx.db.query("documents").first();
      expect(await (await ctx.storage.get(doc!.storageId))!.text()).toBe("diploma");
    });
    expect(await owner.query(api.dashboard.getDocuments, {})).toHaveLength(1);
  });

  test("leaves a row alone when the copy differs", async () => {
    const { t } = setup();
    const [row, from, to] = await t.run(async (ctx) => {
      const a = await ctx.storage.store(new Blob(["real"]));
      const b = await ctx.storage.store(new Blob(["different"]));
      return [await ctx.db.insert("documents", { title: "x", storageId: a, addedAt: 1 }), a, b] as const;
    });
    expect(await t.mutation(internal.fileRotation.swap, { row, from, to })).toBe(false);
    expect(await t.run(async (ctx) => [(await ctx.db.get(row))?.storageId, await ctx.db.system.get(to)])).toEqual([from, null]);
  });
});

describe("keeping the sign-in through a bad connection", () => {
  test("retries a failed request, gives up only on a real no", async () => {
    vi.useFakeTimers();
    const flaky = vi.fn().mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce({ status: 503 }).mockResolvedValue("token");
    const pending = convexToken(flaky, true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBe("token");
    expect(await convexToken(vi.fn().mockRejectedValue({ status: 401 }), true)).toBeNull();
    expect(await convexToken(vi.fn().mockResolvedValue(null), true)).toBeNull();
    const busy = convexToken(vi.fn().mockRejectedValueOnce({ status: 429 }).mockResolvedValue("token"), true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await busy).toBe("token");
    // Offline, "no token" is not an answer.
    vi.stubGlobal("navigator", { onLine: false });
    const offline = convexToken(vi.fn().mockResolvedValueOnce(null).mockResolvedValue("token"), true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await offline).toBe("token");
    vi.useRealTimers();
  });
});

describe("the assistant", () => {
  test("saves what the model asks for, as the owner", async () => {
    const { owner } = setup();
    modelSays('```json\n{"actions":[{"action":"add_account","payload":{"name":"Chase","type":"checking","balance":500}}]}\n```');
    expect((await owner.action(api.aiAssistant.chat, { message: "chase 500" })).text).toContain("Chase");
    expect(await owner.query(api.dashboard.getAccounts, {})).toHaveLength(1);
  });

  test("skips broken numbers and junk entries, and shows overwritten balances", async () => {
    const { owner } = setup();
    modelSays('{"actions":[null,{"action":"add_account","payload":{"name":"Bad","type":"other","balance":1e999}}]}');
    await owner.action(api.aiAssistant.chat, { message: "x" });
    expect(await owner.query(api.dashboard.getAccounts, {})).toHaveLength(0);
    for (const balance of [100, 250]) {
      modelSays(JSON.stringify({ actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Amex", type: "debt", balance }] } }] }));
      const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
      expect(text).toBe(balance === 100 ? "Added Amex (debt): $100" : "Updated Amex (debt): $100 to $250");
    }
  });

  test("says so when it stops early", async () => {
    const { owner } = setup();
    modelSays(JSON.stringify({ actions: Array.from({ length: 12 }, (_, i) => ({ action: "add_book", payload: { title: `B${i}`, author: "A", status: "reading" } })) }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Send the last 2 again");
    expect(await owner.query(api.dashboard.getBooks, {})).toHaveLength(10);
  });

  test("polish leaves the journal alone when the reply is cut off or fails", async () => {
    const { owner } = setup();
    modelSays("Fixed.");
    expect(await owner.action(api.aiAssistant.polishJournal, { journal: "fixd" })).toEqual({ text: "Fixed." });
    for (const reason of ["length", "error", "content_filter"]) {
      modelSays("Half a sen", reason);
      expect((await owner.action(api.aiAssistant.polishJournal, { journal: "x" })).text).toBeNull();
    }
    vi.stubGlobal("fetch", vi.fn(async () => new Response("secret provider detail", { status: 500 })));
    expect(JSON.stringify(await owner.action(api.aiAssistant.polishJournal, { journal: "x" }))).not.toContain("secret");
  });

  test("one account per name and type, whichever way it is said", async () => {
    const { owner } = setup();
    const say = async (action: string, payload: unknown) => {
      modelSays(JSON.stringify({ actions: [{ action, payload }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say("add_account", { name: "Chase", type: "checking", balance: 500 })).toBe("Added Chase (checking): $500");
    expect(await say("add_account", { name: "chase ", type: "checking", balance: 600 })).toBe("Updated Chase (checking): $500 to $600");
    expect(await say("add_accounts_bulk", { accounts: [{ name: "Chase", balance: 700 }] })).toBe("Updated Chase (checking): $600 to $700");
    expect(await say("add_account", { name: "Chase", type: "savings", balance: 50 })).toBe("Added Chase (savings): $50");
    expect(await say("add_account", { name: "Chase", balance: 1 })).toContain("already have Chase saved as checking, savings");
    expect(await say("add_account", { type: "debt", balance: 1 })).toContain("had no name I could read");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.type, a.balance]).sort()).toEqual([
      ["Chase", "checking", 700],
      ["Chase", "savings", 50],
    ]);
  });

  test("an account type we do not have never overwrites another account", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 5000 });
    const say = async (...accounts: unknown[]) => {
      modelSays(JSON.stringify({ actions: [{ action: "add_accounts_bulk", payload: { accounts } }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say({ name: "Chase", type: "credit card", balance: 1200 })).toContain("couldn't read the details for Chase");
    expect(await say({ name: "Chase", type: "Savings", balance: 70 })).toBe("Added Chase (savings): $70");
    expect(await say({ name: "x".repeat(600), balance: 1 }, { name: "Amex", type: "debt", balance: 5 }, { name: "Amex", type: "debt", balance: 9 })).toContain("I didn't save $5 or $9 for Amex. You gave both. Say which is right.");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.type, a.balance])).toEqual([
      ["Chase", "checking", 5000], ["Chase", "savings", 70],
    ]);
  });

  test("a 401k and an IRA at one bank stay apart, even when the type is left out", async () => {
    const { owner } = setup();
    const say = async (payload: unknown, action = "add_account") => {
      modelSays(JSON.stringify({ actions: [{ action, payload }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say({ name: "Fidelity", type: "investment", investmentType: "401k", balance: 50000 })).toBe("Added Fidelity (401k): $50000");
    expect(await say({ name: "Fidelity", investmentType: "IRA", balance: 7000 })).toBe("Added Fidelity (ira): $7000");
    expect(await say({ name: "Fidelity", investmentType: "ira", balance: 7100 })).toBe("Updated Fidelity (ira): $7000 to $7100");
    expect(await say({ name: "Fidelity", balance: 1 })).toContain("already have Fidelity saved as 401k, ira");
    await say({ name: "Checking", type: "checking", balance: 5000 });
    for (const odd of [{ investmentType: "Roth IRA" }, { type: "checking", investmentType: "ira" }, { type: "investment", investmentType: "Roth IRA" }, { investment_type: "ira" }, { investmentType: [] }, { type: {} }, { investmentType: "other" }, { balance: "0x20" }]) {
      expect(await say({ name: "Checking", balance: 710, ...odd })).toMatch(/couldn't read the details for Checking|wasn't in a shape I know/);
    }
    expect(await say({ name: "Checking", type: "debt", balance: -250 })).toContain("A debt is what you owe");
    expect(await say([{ name: "Amex", balance: 5 }], "add_accounts_bulk")).toContain("so I saved none of the accounts");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.type, a.investmentType, a.balance])).toEqual([
      ["Fidelity", "investment", "401k", 50000], ["Fidelity", "investment", "ira", 7100], ["Checking", "checking", undefined, 5000],
    ]);
  });

  test("never turns an account saved as Other into something else", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Mom", type: "other", balance: 5000 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Vanguard", type: "investment", balance: 900 });
    const say = async (...accounts: unknown[]) => {
      modelSays(JSON.stringify({ actions: [{ action: "add_accounts_bulk", payload: { accounts } }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say({ name: "Mom", type: "debt", balance: 800 })).toContain("already have Mom saved as other");
    expect(await say({ name: "Vanguard", investmentType: "ira", balance: 1 })).toContain("already have Vanguard saved as investment");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.type, a.balance])).toEqual([["Mom", "other", 5000], ["Vanguard", "investment", 900]]);
    expect(await say({ name: "Mom", balance: 5100 }, { name: "Vanguard", type: "investment", balance: 950 })).toBe(
      "Updated Mom (other): $5000 to $5100\nUpdated Vanguard (investment): $900 to $950",
    );
  });

  test("asks whenever it might be the same account, and only then", async () => {
    // [saved as, said as, what happens]. Both at one bank, under one name.
    const cases: [string, string, "update" | "add" | "ask"][] = [
      ["checking", "", "update"], ["other", "", "update"], ["401k", "", "update"],
      ["checking", "checking", "update"], ["other", "other", "update"], ["401k", "401(k)", "update"], ["investment", "investment", "update"], ["kind other", "kind other", "update"],
      ["checking", "savings", "add"], ["checking", "401k", "add"], ["401k", "ira", "add"], ["debt", "investment", "add"],
      ["other", "debt", "ask"], ["checking", "other", "ask"], ["investment", "ira", "ask"], ["401k", "investment", "ask"], ["kind other", "ira", "ask"], ["401k", "kind other", "ask"],
    ];
    const spell = (word: string) =>
      !word ? {} : word === "kind other" ? { type: "investment", investmentType: "other" } : ["401k", "401(k)", "ira"].includes(word) ? { type: "investment", investmentType: word } : { type: word };
    for (const [saved, said, outcome] of cases) {
      const { owner } = setup();
      await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", balance: 5000, ...(spell(saved) as { type: "investment" }) });
      modelSays(JSON.stringify({ actions: [{ action: "add_account", payload: { name: "Bank", balance: 70, ...spell(said) } }] }));
      const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
      const balances = (await owner.query(api.dashboard.getAccounts, {})).map((a) => a.balance);
      expect([saved, said, balances]).toEqual([saved, said, outcome === "update" ? [70] : outcome === "add" ? [5000, 70] : [5000]]);
      expect(text).toContain({ update: "Updated Bank", add: "Added Bank", ask: "I didn't save $70 for Bank" }[outcome]);
    }
  });

  test("the order inside one message changes nothing", async () => {
    const said = [
      { name: "Chase", balance: 800 },
      { name: "Chase", type: "savings", balance: 500 },
      { name: "Fidelity", type: "investment", balance: 7000 },
      { name: "Fidelity", type: "investment", investmentType: "401k", balance: 51000 },
      { name: "New", type: "other", balance: 1 },
      { name: "New", type: "debt", balance: 2 },
    ];
    for (const accounts of [said, [...said].reverse()]) {
      const { owner } = setup();
      await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 3000 });
      await owner.mutation(api.dashboard.upsertAccount, { name: "Fidelity", type: "investment", investmentType: "401k", balance: 50000 });
      modelSays(JSON.stringify({ actions: [{ action: "add_accounts_bulk", payload: { accounts } }] }));
      const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
      expect(text).toContain("I didn't save $800 for Chase. You also gave Chase (savings).");
      expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => `${a.name} ${a.type} ${a.balance}`).sort()).toEqual([
        "Chase checking 3000", "Chase savings 500", "Fidelity investment 51000", "New debt 2",
      ]);
    }
  });

  test("a type in the wrong place is understood, and a repeat of a question is not called saved", async () => {
    const { owner } = setup();
    const say = async (...accounts: unknown[]) => {
      modelSays(JSON.stringify({ actions: [{ action: "add_accounts_bulk", payload: { accounts } }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say({ name: "Coinbase", type: "crypto", balance: 800 })).toBe("Added Coinbase (crypto): $800");
    expect(await say({ name: "Chase", type: "checking", investmentType: "other", balance: 5 }, { name: "Chase", type: "savings", investmentType: null, balance: 6 })).toBe(
      "Added Chase (checking): $5\nAdded Chase (savings): $6",
    );
    expect(await say({ name: "Chase", balance: 1 }, { name: "Chase", balance: 2 })).toBe("I didn't save $1 or $2 for Chase. You gave both. Say which is right.");
    expect(await say({ name: "Chase", type: "checking", balance: 7 }, { name: "Chase", type: "checking", balance: 7 })).toBe("Updated Chase (checking): $5 to $7");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => a.balance)).toEqual([800, 7, 6]);
  });

  test("a reply that is odd anywhere in its accounts saves none for that name", async () => {
    const replies: unknown[] = [
      { actions: [{ action: "add_account", type: "debt", payload: { name: "Bank", balance: 1200 } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { type: "debt", accounts: [{ name: "Bank", balance: 1200 }] } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", balance: 1200 }, { name: "Bank", type: "debt", balance: "$1200" }] } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", balance: 1200 }, { name: "Bank", type: "credit card", balance: 1200 }] } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", type: "checking", balance: 100 }, { name: { toString: null }, balance: 1 }, { name: "Bank", type: "checking", balance: 200 }] } }] },
      { type: "debt", actions: [{ action: "add_account", payload: { name: "Bank", balance: 1200 } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", type: "checking", balance: 350 } }], accounts: [{ name: "Bank", type: "checking", balance: 880 }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", type: "checking", balance: 350 } }, "Bank checking $880"] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", type: "checking", balance: 350 }, "Bank checking $880"] } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", balance: 1200 } }, { action: "add_accounts", payload: { accounts: [{ name: "Bank", type: "debt", balance: 1200 }] } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", balance: 1200 } }, { action: "add_project", payload: { name: "Bank", type: "debt", balance: 1200 } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", type: "checking", balance: 350 } }, { action: "add_book", payload: { title: "B", author: "A", status: "reading", balance: 880 } }] },
      { actions: [{ action: ["add_account"], payload: { accounts: [{ name: "Bank", type: "checking", balance: 350 }] } }] },
      { actions: [{ action: { toString: null }, payload: {} }, { action: "add_account", payload: { name: "Bank", balance: 1 } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", type: "checking", balance: 350 }, { name: "Other", balance: 1, accounts: [{ name: "Bank", balance: 2 }] }] } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", type: "checking", balance: 350 }, { name: " ", type: "checking", balance: 880 }] } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", balance: 1200 } }, { action: "add_book", payload: { title: "B", author: "A", status: "reading", notes: { name: "Bank", type: "debt", balance: 1200 } } }] },
      { actions: [{ action: "add_accounts_bulk", payload: { accounts: [{ name: "Bank", balance: 1200, type: ["debt"] }] } }] },
      { actions: [{ action: "toString", payload: {} }, { action: "add_account", payload: { name: "Bank", balance: 1200 } }] },
      { actions: [{ action: "constructor", payload: { x: 1 } }, { action: "add_account", payload: { name: "Bank", balance: 1200 } }] },
      { actions: [{ action: "add_account", payload: { name: "Bank", type: "checking", balance: 100 } }, ...Array(10).fill({ action: "add_book", payload: { title: "B", author: "A", status: "reading" } })] },
    ];
    for (const reply of replies) {
      const { owner } = setup();
      await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", type: "checking", balance: 5000 });
      await owner.mutation(api.dashboard.upsertAccount, { name: "Loan", type: "debt", balance: 900 });
      modelSays(JSON.stringify(reply));
      const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
      expect([JSON.stringify(reply).slice(0, 120), (await owner.query(api.dashboard.getAccounts, {})).map((a) => a.balance)]).toEqual([JSON.stringify(reply).slice(0, 120), [5000, 900]]);
      expect(text).not.toMatch(/Updated|Added (Bank|Loan)/);
    }
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Loan", type: "debt", balance: 900 });
    modelSays(JSON.stringify({ actions: [{ action: "add_account", payload: { name: "Loan", balance: -250 } }] }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("I didn't save $-250 for Loan. A debt is what you owe");
    modelSays(JSON.stringify({ actions: [{ action: "add_account", payload: { name: "Amex", type: "debt", balance: -1200 } }] }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toBe("I didn't save $-1200 for Amex. A debt is what you owe, so it can't be below zero.");
  });

  test("accounts outside the list of actions are not dropped without a word", async () => {
    const { owner } = setup();
    modelSays(JSON.stringify({ actions: [{ action: "add_book", payload: { title: "B", author: "A", status: "reading" } }], accounts: [{ name: "Bank", type: "debt", balance: 1200 }] }));
    const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
    expect(text).toContain("Added book: B");
    expect(text).toContain("so I saved none of the accounts");
    // Every action the prompt describes, with optional fields left out or empty, is accepted.
    modelSays(JSON.stringify({ actions: [
      { action: "add_workout", payload: { exerciseType: "Run", duration: 30, notes: null } },
      { action: "add_book", payload: { title: "C", author: "D", status: "completed" } },
      { action: "add_project", payload: { name: "F", status: "active", revenue: 120, description: null } },
      { action: "set_school_progress", payload: { totalCU: 120, earnedCU: 30, activeCount: 2, termsCompleted: 2, termsTotal: 8 } },
      { action: "add_missed_day", payload: { date: 1_800_000_000_000 } },
      { action: "remove_missed_day", payload: { date: 1_800_000_000_000 } },
      { action: "add_account", payload: { name: "Ally", type: "savings", balance: 10, investmentType: null } },
      { action: "add_accounts_bulk", payload: { accounts: [{ name: "Fidelity", type: "investment", investmentType: "ira", balance: 5 }] } },
    ] }));
    const all = (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    expect(all).not.toMatch(/couldn't|didn't/);
    expect(all).toContain("Added Ally (savings): $10");
    expect(all).toContain("Added Fidelity (ira): $5");
  });

  test("content posts are gone from what it can add", async () => {
    const { owner } = setup();
    modelSays(JSON.stringify({ actions: [{ action: "add_content", payload: { title: "E", platform: "YouTube", type: "video", status: "idea" } }] }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).not.toContain("Added content");
    expect(await owner.query(api.dashboard.getContentPosts, {})).toEqual([]);
  });

  test("an investment with no kind asks when another investment could be it", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Fidelity", type: "investment", balance: 4500 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Fidelity", type: "investment", investmentType: "ira", balance: 7500 });
    for (const reply of [
      '{"actions":[{"action":"add_account","payload":{"name":"Fidelity","type":"investment","balance":8000}}]}',
      '{"actions":[{"action":"add_account","payload":{"name":"Fidelity","type":"investment","investmentType":"ira","balance":1e-999}}]}',
      '{"actions":[{"action":"add_book","payload":{"title":"B","author":"A","status":"reading"}}],"balances":{"Fidelity":500}}',
    ]) {
      modelSays(reply);
      const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
      expect(text).not.toMatch(/Updated|Added Fidelity/);
    }
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => a.balance)).toEqual([4500, 7500]);
    modelSays(JSON.stringify({ actions: [{ action: "add_book", payload: { title: "B", author: "A", status: "reading" } }], balances: { Chase: 500 } }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("so I saved none of the accounts");
  });

  test("two kinds at once, money in words, long workout decimals, actions as one object", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Fidelity", type: "investment", investmentType: "IRA", balance: 50000 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Fidelity", type: "investment", investmentType: "Other", balance: 900 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 5000 });
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Fidelity","type":"ira","investmentType":"other","balance":950}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toMatch(/couldn't read the details for Fidelity/);
    modelSays('{"actions":[{"action":"add_book","payload":{"title":"Dune","author":"Herbert","status":"reading"}}],"reply":"Set Chase checking to eight hundred dollars"}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("saved none of the accounts");
    modelSays('{"actions":[{"action":"add_book","payload":{"title":"Dune","author":"Herbert","status":"reading"}}],"reply":"Set Chase to eight hundred USD"}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("saved none of the accounts");
    modelSays('{"actions":{"action":"add_account","payload":{"name":"Chase","balance":880}}}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("saved none of the accounts");
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => a.balance)).toEqual([50000, 900, 5000]);
    modelSays('{"actions":[{"action":"add_workout","payload":{"exerciseType":"Run","duration":1.66666667}},{"action":"add_account","payload":{"name":"Chase","type":"checking","balance":500}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Updated Chase (checking): $5000 to $500");
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Fidelity","type":"ira","balance":51000}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Updated Fidelity (ira): $50000 to $51000");
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Fidelity","type":"IRA","investmentType":"ira","balance":52000}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Updated Fidelity (ira): $51000 to $52000");
    for (const small of ['{"actions":null}', '{"actions":{}}']) {
      modelSays(small);
      expect((await owner.action(api.aiAssistant.chat, { message: "hi" })).text).not.toContain("accounts");
    }
  });

  test("tiny twins, loose text and a stated other kind beside an IRA", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", type: "checking", balance: 5000 });
    const z = "0." + "0".repeat(323);
    modelSays(`{"actions":[{"action":"add_accounts_bulk","payload":{"accounts":[{"name":"Bank","type":"checking","balance":${z}3},{"name":"Bank","type":"checking","balance":${z}6}]}}]}`);
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).not.toContain("Updated");
    modelSays('{"actions":[{"action":"add_book","payload":{"title":"Dune","author":"Herbert","status":"reading"}},"Bank checking $880"]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("saved none of the accounts");
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "investment", investmentType: "Other", balance: 1 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "investment", investmentType: "IRA", balance: 2 });
    modelSays('{"actions":[{"action":"add_accounts_bulk","payload":{"accounts":[{"name":"Chase","type":"investment","investmentType":"other","balance":9},{"name":"Chase","type":"investment","investmentType":"ira","balance":10}]}}]}');
    const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
    expect(text).toContain("Updated Chase (other): $1 to $9");
    expect(text).toContain("Updated Chase (ira): $2 to $10");
    expect((await owner.query(api.dashboard.getAccounts, {})).find((a) => a.name === "Bank")?.balance).toBe(5000);
  });

  test("small talk gets no accounts note, and an investment of kind other is found", async () => {
    const { owner } = setup();
    modelSays('{"actions":[],"reply":"Hi there!"}');
    expect((await owner.action(api.aiAssistant.chat, { message: "hello" })).text).not.toContain("accounts");
    modelSays('"Hello!"');
    expect((await owner.action(api.aiAssistant.chat, { message: "hello" })).text).not.toContain("accounts");
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "investment", investmentType: "Other", balance: 1 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "investment", investmentType: "IRA", balance: 2 });
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Chase","type":"investment","investmentType":"other","balance":9}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Updated Chase (other): $1 to $9");
  });

  test("numbers are read as written: tiny ones refused, text with E in it is fine", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", type: "checking", balance: 5000 });
    const tiny = "0." + "0".repeat(324) + "1";
    for (const reply of [
      `{"actions":[{"action":"add_account","payload":{"name":"Bank","type":"checking","balance":${tiny}}}]}`,
      `{"actions":[{"action":"add_account","payload":{"name":"Bank","type":"checking","balance":"${tiny}"}}]}`,
      `{"actions":[{"action":"add_account","payload":{"name":"Bank","type":"checking","balance":1234567890123456789}}]}`,
    ]) {
      modelSays(reply);
      expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).not.toContain("Updated");
    }
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Bank","type":"checking","balance":200}},{"action":"add_project","payload":{"name":"S1E2","status":"active"}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("Updated Bank (checking): $5000 to $200");
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Acct 12E34","type":"savings","balance":10.5}}]}');
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toBe("Added Acct 12E34 (savings): $10.5");
  });

  test("an account edit that leaves the balance out keeps the one saved now", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 500 });
    const [row] = await owner.query(api.dashboard.getAccounts, {});
    modelSays('{"actions":[{"action":"add_account","payload":{"name":"Chase","type":"checking","balance":800}}]}');
    await owner.action(api.aiAssistant.chat, { message: "x" });
    await owner.mutation(api.dashboard.upsertAccount, { id: row._id, name: "Chase Main", type: "checking" });
    expect((await owner.query(api.dashboard.getAccounts, {})).map((a) => [a.name, a.balance])).toEqual([["Chase Main", 800]]);
    await expect(owner.mutation(api.dashboard.upsertAccount, { name: "New", type: "savings" })).rejects.toThrow(/needs a balance/);
    // A typed balance that started from an older one is refused with the new one, then saved on purpose.
    const [main] = await owner.query(api.dashboard.getAccounts, {});
    await expect(owner.mutation(api.dashboard.upsertAccount, { id: main._id, name: "Chase Main", type: "checking", balance: 600, expectedBalance: 500 })).rejects.toThrow();
    expect((await owner.query(api.dashboard.getAccounts, {}))[0].balance).toBe(800);
    await owner.mutation(api.dashboard.upsertAccount, { id: main._id, name: "Chase Main", type: "checking", balance: 600, expectedBalance: 800 });
    expect((await owner.query(api.dashboard.getAccounts, {}))[0].balance).toBe(600);
    await owner.mutation(api.dashboard.upsertAccount, { id: main._id, name: "Chase Main", type: "investment", investmentType: "401k" });
    await owner.mutation(api.dashboard.upsertAccount, { id: main._id, name: "Chase Main", type: "checking" });
    // An old page that sends a balance without saying what it replaces is refused.
    await expect(owner.mutation(api.dashboard.upsertAccount, { id: main._id, name: "Chase Main", type: "checking", balance: 1 })).rejects.toThrow(/which balance/);
    const [after] = await owner.query(api.dashboard.getAccounts, {});
    expect([after.type, after.balance, "investmentType" in after]).toEqual(["checking", 600, false]);
  });

  test("401(k) however it was saved is one kind", async () => {
    const { owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", type: "investment", investmentType: "401(k)", balance: 5000 });
    await owner.mutation(api.dashboard.upsertAccount, { name: "Pal", type: "investment", investmentType: "Other", balance: 10 });
    const say = async (payload: unknown) => {
      modelSays(JSON.stringify({ actions: [{ action: "add_account", payload }] }));
      return (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    };
    expect(await say({ name: "Bank", investmentType: "401k", balance: 1200 })).toBe("Updated Bank (401k): $5000 to $1200");
    expect(await say({ name: "Pal", investmentType: "ira", balance: 20 })).toContain("I didn't save $20 for Pal");
    await owner.mutation(api.dashboard.upsertAccount, { name: "Bank", type: "investment", investmentType: "401k", balance: 3000 });
    expect(await say({ name: "Bank", investmentType: "401(k)", balance: 7 })).toContain("I didn't save $7 for Bank");
  });

  test("one reply is one save: repeats and the limit count across its actions", async () => {
    const { owner } = setup();
    const one = (name: string, balance: number) => ({ action: "add_account", payload: { name, type: "debt", balance } });
    const many = (from: number) => ({ action: "add_accounts_bulk", payload: { accounts: Array.from({ length: 20 }, (_, i) => ({ name: `A${from + i}`, balance: 1 })) } });
    modelSays(JSON.stringify({ actions: [one("Amex", 5), { action: "add_workout", payload: { exerciseType: "Run", duration: 30 } }, one("Amex", 9)] }));
    const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
    expect(text).toContain("I didn't save $5 or $9 for Amex.");
    expect(text).toContain("Logged workout: Run 30 min");
    expect(await owner.query(api.dashboard.getAccounts, {})).toEqual([]);
    modelSays(JSON.stringify({ actions: [many(0), many(20)] }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("That's more than 25 accounts at once, so I saved none of the accounts.");
    expect(await owner.query(api.dashboard.getAccounts, {})).toEqual([]);
    // Ten actions, then an account: the accounts that were read are not saved without it either.
    const book = { action: "add_book", payload: { title: "B", author: "A", status: "reading" } };
    modelSays(JSON.stringify({ actions: [one("Visa", 1), ...Array(9).fill(book), one("Visa", 2)] }));
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toContain("so I saved none of the accounts");
    expect(await owner.query(api.dashboard.getAccounts, {})).toEqual([]);
  });

  test("says what it could not do, and saves the rest", async () => {
    const { owner } = setup();
    modelSays(JSON.stringify({ actions: [
      { action: "add_book", payload: { title: "B", author: "A", status: "reading" } },
      { action: "delete_everything", payload: {} },
      { action: "add_workout" },
      { action: "add_missed_day", payload: { date: "soon" } },
      { action: "add_accounts_bulk", payload: { accounts: [{ name: "Good", type: "debt", balance: 5 }, { name: "Odd", balance: "lots" }, null] } },
    ] }));
    const { text } = await owner.action(api.aiAssistant.chat, { message: "x" });
    for (const line of ["Added book: B", '"delete everything"', '"add workout"', '"add missed day"', "wasn't in a shape I know, so I saved none of the accounts"]) {
      expect(text).toContain(line);
    }
    expect(await owner.query(api.dashboard.getAccounts, {})).toEqual([]);
    // Without the unknown action, the accounts that can be read are saved.
    modelSays(JSON.stringify({ actions: [
      { action: "add_accounts_bulk", payload: { accounts: [{ name: "Good", type: "debt", balance: 5 }, { name: "Odd", balance: "lots" }, null] } },
    ] }));
    const second = (await owner.action(api.aiAssistant.chat, { message: "x" })).text;
    for (const line of ["details for Odd", "one empty entry", "Added Good (debt): $5"]) expect(second).toContain(line);
  });

  test("asks for providers that do not keep the text, and refuses a huge message", async () => {
    const { owner } = setup();
    modelSays("ok");
    await owner.action(api.aiAssistant.polishJournal, { journal: "x" });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(sent).toMatchObject({ provider: { data_collection: "deny" }, max_tokens: expect.any(Number) });
    expect((await owner.action(api.aiAssistant.chat, { message: "x".repeat(4_001) })).success).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("stops for the day at the daily allowance", async () => {
    const { t } = setup();
    const now = Date.now();
    await t.run((ctx) => ctx.db.insert("aiUsage", { minuteStart: 0, minuteCount: 0, dayStart: now, dayCount: 299 }));
    expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(true);
    expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(false);
  });

  test("stops when the allowance is used up", async () => {
    const { t, owner } = setup();
    modelSays("ok");
    for (let i = 0; i < 15; i++) expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(true);
    expect((await owner.action(api.aiAssistant.polishJournal, { journal: "x" })).text).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("job lead sync", () => {
  const post = (t: ReturnType<typeof setup>["t"], body: string, key?: string) =>
    t.fetch("/jobLeads/sync", { method: "POST", body, headers: key ? { "X-Sync-Key": key } : {} });
  const lead = { sourceLeadId: "a1", company: "Acme", role: "Dev", sourceType: "personal_outreach", status: "new" };

  test("needs the right key, even when none is configured", async () => {
    const { t } = setup();
    expect((await post(t, "{}")).status).toBe(401);
    expect((await post(t, "{}", "wrong")).status).toBe(401);
    vi.stubEnv("JOB_LEADS_SYNC_KEY", "");
    expect((await post(t, "{}", "x")).status).toBe(401);
  });

  test("turns away bad bodies with a clear status", async () => {
    const { t } = setup();
    for (const body of ["{", "[]", "{}", JSON.stringify({ ...lead, sourceType: "x" }), JSON.stringify({ ...lead, sourceLeadId: 5 })]) {
      expect((await post(t, body, "sync-key")).status).toBe(400);
    }
    expect((await post(t, "x".repeat(20_000), "sync-key")).status).toBe(413);
  });

  test("adds, updates without un-archiving, and deletes", async () => {
    const { t, owner } = setup();
    expect((await post(t, JSON.stringify({ ...lead, isFollowUp: null, company: "A".repeat(900) }), "sync-key")).status).toBe(200);
    const [row] = await owner.query(api.jobLeads.list, {});
    expect(row.company).toHaveLength(200);
    await owner.mutation(api.jobLeads.setArchived, { id: row._id, archived: true });
    await post(t, JSON.stringify(lead), "sync-key");
    expect((await owner.query(api.jobLeads.list, {}))[0]).toMatchObject({ company: "Acme", archived: true });
    await post(t, JSON.stringify({ action: "delete", sourceLeadId: "a1" }), "sync-key");
    expect(await owner.query(api.jobLeads.list, {})).toHaveLength(0);
  });
});
