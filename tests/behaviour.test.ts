/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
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

  test("one saved workout can be put right, and what isn't mentioned stays", async () => {
    const { t, owner } = setup();
    await owner.mutation(api.dashboard.logWorkout, { exerciseType: "pottery", duration: 0, notes: "with a friend", date: 1_000 });
    await owner.mutation(api.dashboard.logWorkout, { exerciseType: "running", duration: 30, date: 500 });
    const saved = async () => (await owner.query(api.dashboard.getWorkouts, {})).map((w) => [w.exerciseType, w.duration, w.notes, w.date]);
    const id = (await owner.query(api.dashboard.getWorkouts, {}))[0]._id;
    await t.mutation(internal.dashboard.updateWorkout, { id, date: 2_000, exerciseType: "Pickleball" });
    expect(await saved()).toEqual([["Pickleball", 0, "with a friend", 2_000], ["running", 30, undefined, 500]]);
    await t.mutation(internal.dashboard.updateWorkout, { id, duration: 45, notes: "" });
    expect(await saved()).toEqual([["Pickleball", 45, undefined, 2_000], ["running", 30, undefined, 500]]);
    for (const bad of [{ duration: -1 }, { duration: NaN }, { date: -5 }, { exerciseType: " " }]) {
      await expect(t.mutation(internal.dashboard.updateWorkout, { id, ...bad })).rejects.toThrow();
    }
    expect(await saved()).toEqual([["Pickleball", 45, undefined, 2_000], ["running", 30, undefined, 500]]);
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

  describe("a project's own picture", () => {
    const start = async () => {
      const { t, owner } = setup();
      const id = await owner.mutation(api.dashboard.upsertProject, { name: "Kiln", status: "active" });
      const put = (body: string, type = "image/jpeg") => t.run((ctx) => ctx.storage.store(new Blob([body], { type })));
      const there = (file: Id<"_storage">) => t.run(async (ctx) => !!(await ctx.db.system.get(file)));
      const first = { wide: await put("w1"), tall: await put("t1") };
      expect(await t.mutation(internal.dashboard.setProjectShot, { id, ...first })).toEqual({ ok: true });
      return { t, owner, id, put, there, first };
    };

    test("is listed by address only, and each cut opens its own file", async () => {
      const { owner, id } = await start();
      const [p] = await owner.query(api.dashboard.getProjects, {});
      expect(p).toMatchObject({ name: "Kiln", picture: { wide: expect.stringContaining(`/api/files/shot-wide/${id}?v=`), tall: expect.stringContaining(`/api/files/shot-tall/${id}?v=`) } });
      expect(p).not.toHaveProperty("shot");
      const [wide, tall] = await Promise.all(["shot-wide", "shot-tall"].map((kind) => owner.query(api.dashboard.getFile, { kind, id })));
      expect(wide).toMatchObject({ name: "Kiln", contentType: "image/jpeg" });
      expect(wide!.url).not.toBe(tall!.url);
    });

    test("stays through an edit, and its files go when it is replaced or deleted", async () => {
      const { t, owner, id, put, there, first } = await start();
      await owner.mutation(api.dashboard.upsertProject, { id, name: "Kiln 2", status: "paused" });
      expect((await t.run((ctx) => ctx.db.get(id)))?.shot).toEqual(first);
      const next = { wide: await put("w2"), tall: await put("t2") };
      await t.mutation(internal.dashboard.setProjectShot, { id, ...next });
      expect([await there(first.wide), await there(first.tall), await there(next.wide), await there(next.tall)]).toEqual([false, false, true, true]);
      await owner.mutation(api.dashboard.deleteProject, { id });
      expect([await there(next.wide), await there(next.tall)]).toEqual([false, false]);
    });

    test("a wrong type is refused and the old picture stays", async () => {
      const { t, id, put, there, first } = await start();
      const bad = { wide: await put("w2"), tall: await put("<script>", "text/html") };
      expect((await t.mutation(internal.dashboard.setProjectShot, { id, ...bad })).ok).toBe(false);
      expect((await t.run((ctx) => ctx.db.get(id)))?.shot).toEqual(first);
      expect(await there(first.wide)).toBe(true);
    });

    test("moves with the other files when old links are cut off", async () => {
      const { t, id, there, first } = await start();
      expect(await t.action(internal.fileRotation.rotate, { before: Date.now() + 86_400_000, dryRun: false })).toMatchObject({ files: 2, rotated: 2, problems: [], unattached: 0 });
      const shot = (await t.run((ctx) => ctx.db.get(id)))!.shot!;
      expect(await t.run(async (ctx) => [await (await ctx.storage.get(shot.wide))!.text(), await (await ctx.storage.get(shot.tall))!.text()])).toEqual(["w1", "t1"]);
      expect([await there(first.wide), await there(first.tall)]).toEqual([false, false]);
    });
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

describe("tidying the journal", () => {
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

  test("asks for providers that do not keep the text", async () => {
    const { owner } = setup();
    modelSays("ok");
    await owner.action(api.aiAssistant.polishJournal, { journal: "x" });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(sent).toMatchObject({ provider: { data_collection: "deny" }, max_tokens: expect.any(Number) });
  });
});

describe("the allowance", () => {
  test("stops for the day at the daily allowance", async () => {
    const { t } = setup();
    const now = Date.now();
    await t.run((ctx) => ctx.db.insert("aiUsage", { minuteStart: 0, minuteCount: 0, dayStart: now, dayCount: 299 }));
    expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(true);
    expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(false);
  });

  test("nothing is sent once a minute's worth is used up", async () => {
    const { t, owner } = setup();
    modelSays("ok");
    for (let i = 0; i < 30; i++) expect(await t.mutation(internal.aiUsage.reserve, {})).toBe(true);
    expect((await owner.action(api.aiAssistant.polishJournal, { journal: "x" })).text).toBeNull();
    expect((await owner.action(api.aiAssistant.chat, { message: "x" })).text).toMatch(/lot of requests/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("balances said out loud", () => {
  type Said = { name: string; balance: number; type?: "checking" | "savings" | "investment" | "debt" | "other"; investmentType?: string };
  /** Starts with the accounts in `saved`, then saves what was said. */
  const say = async (saved: Said[], ...accounts: Said[]) => {
    const { t, owner } = setup();
    for (const a of saved) await owner.mutation(api.dashboard.upsertAccount, { type: "other", ...a });
    const lines = await t.mutation(internal.dashboard.upsertAccountsFromDump, { accounts });
    return { lines, now: (await owner.query(api.dashboard.getAccounts, {})).map((a) => `${a.name} ${a.investmentType ?? a.type} ${a.balance}`) };
  };

  test("the order inside one message changes nothing", async () => {
    const said: Said[] = [
      { name: "Chase", balance: 800 },
      { name: "Chase", type: "savings", balance: 500 },
      { name: "Fidelity", type: "investment", balance: 7000 },
      { name: "Fidelity", type: "investment", investmentType: "401k", balance: 51000 },
      { name: "New", type: "other", balance: 1 },
      { name: "New", type: "debt", balance: 2 },
    ];
    for (const accounts of [said, [...said].reverse()]) {
      const { lines, now } = await say([{ name: "Chase", type: "checking", balance: 3000 }, { name: "Fidelity", type: "investment", investmentType: "401k", balance: 50000 }], ...accounts);
      expect(lines).toContain("I didn't save $800 for Chase. You also gave Chase (savings). Say which account this one is.");
      expect(now.sort()).toEqual(["Chase checking 3000", "Chase savings 500", "Fidelity 401k 51000", "New debt 2"]);
    }
  });

  test("an account saved as Other is never turned into something else", async () => {
    const saved: Said[] = [{ name: "Piggy bank", type: "other", balance: 5000 }, { name: "Vanguard", type: "investment", balance: 900 }];
    const wrong = await say(saved, { name: "Piggy bank", type: "debt", balance: 800 }, { name: "Vanguard", type: "investment", investmentType: "ira", balance: 1 });
    expect(wrong.lines).toEqual([expect.stringContaining("already have Piggy bank saved as other"), expect.stringContaining("already have Vanguard saved as investment")]);
    expect(wrong.now).toEqual(["Piggy bank other 5000", "Vanguard investment 900"]);
    const right = await say(saved, { name: "Piggy bank", balance: 5100 }, { name: "Vanguard", type: "investment", balance: 950 });
    expect(right.lines).toEqual(["Updated Piggy bank (other): $5,000 to $5,100", "Updated Vanguard (investment): $900 to $950"]);
  });

  test("a kind is one kind however it was spelled, and two that could be meant are asked about", async () => {
    const old: Said = { name: "Bank", type: "investment", investmentType: "401(k)", balance: 5000 };
    expect((await say([old], { name: "Bank", type: "investment", investmentType: "401k", balance: 1200 })).lines).toEqual(["Updated Bank (401k): $5,000 to $1,200"]);
    expect((await say([old, { ...old, investmentType: "401k", balance: 3000 }], { name: "Bank", type: "investment", investmentType: "401k", balance: 7 })).lines[0]).toContain("I didn't save $7 for Bank");
    const pal: Said[] = [{ name: "Pal", type: "investment", investmentType: "Other", balance: 1 }, { name: "Pal", type: "investment", investmentType: "IRA", balance: 2 }];
    expect((await say(pal, { name: "Pal", type: "investment", balance: 8000 })).now).toEqual(["Pal Other 1", "Pal IRA 2"]);
    expect((await say(pal, { name: "Pal", type: "investment", investmentType: "other", balance: 9 }, { name: "Pal", type: "investment", investmentType: "ira", balance: 10 })).lines).toEqual(["Updated Pal (other): $1 to $9", "Updated Pal (ira): $2 to $10"]);
  });

  test("an account edit that leaves the balance out keeps the one saved now", async () => {
    const { t, owner } = setup();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Chase", type: "checking", balance: 500 });
    const [row] = await owner.query(api.dashboard.getAccounts, {});
    await t.mutation(internal.dashboard.upsertAccountsFromDump, { accounts: [{ name: "Chase", type: "checking", balance: 800 }] });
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

describe("a book's picked cover", () => {
  const COVER = "https://covers.openlibrary.org/b/id/12-L.jpg";
  const shelf = async () => {
    const s = setup();
    const id = await s.owner.mutation(api.dashboard.upsertBook, { title: "Clay Days", author: "A. Potter", status: "reading" });
    await s.t.mutation(internal.dashboard.setCovers, { covers: [{ id, cover: COVER }] });
    return { ...s, id, cover: async () => (await s.owner.query(api.dashboard.getBooks, {}))[0].cover };
  };

  test("stays when the book changes shelf, and goes when it becomes another book", async () => {
    const { owner, id, cover } = await shelf();
    await owner.mutation(api.dashboard.upsertBook, { id, title: "Clay Days", author: "A. Potter", status: "completed", notes: "Good" });
    expect(await cover()).toBe(COVER);
    await owner.mutation(api.dashboard.upsertBook, { id, title: "Kiln Nights", author: "A. Potter", status: "completed" });
    expect(await cover()).toBeUndefined();
  });

  test("our own copy is shown instead, by address only, and is deleted when the book becomes another", async () => {
    const { t, owner, id, cover } = await shelf();
    const put = (body: string) => t.run((ctx) => ctx.storage.store(new Blob([body], { type: "image/webp" })));
    const there = (file: Id<"_storage">) => t.run(async (ctx) => !!(await ctx.db.system.get(file)));
    const first = await put("a"), second = await put("b");
    expect(await t.mutation(internal.covers.put, { id, file: first })).toEqual({ ok: true });
    expect(await cover()).toMatch(new RegExp(`^/api/files/cover/${id}\\?v=`));
    expect(JSON.stringify(await owner.query(api.dashboard.getBooks, {}))).not.toContain("coverFile");
    const one = await owner.query(api.dashboard.getFile, { kind: "cover", id });
    expect(one).toMatchObject({ name: "Clay Days", contentType: "image/webp" });
    // Many at once: in the order asked, with a gap for one that isn't there.
    expect(await owner.query(api.dashboard.getPictures, { pictures: [{ kind: "shot-wide", id }, { kind: "cover", id }] })).toEqual([null, one]);
    await expect(owner.query(api.dashboard.getPictures, { pictures: [{ kind: "record" as "cover", id }] })).rejects.toThrow();
    await t.mutation(internal.covers.put, { id, file: second });
    expect([await there(first), await there(second)]).toEqual([false, true]);
    expect(await t.action(internal.fileRotation.rotate, { before: Date.now() + 86_400_000, dryRun: false })).toMatchObject({ files: 1, rotated: 1, unattached: 0 });
    await owner.mutation(api.dashboard.upsertBook, { id, title: "Kiln Nights", author: "A. Potter", status: "reading" });
    expect(await cover()).toBeUndefined();
    expect(await t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length)).toBe(0);
  });

  test("one found for a new book is kept, once, and only for that book", async () => {
    const { t, owner } = setup();
    const book = { title: "Kiln Nights", author: "A. Potter" };
    const id = await owner.mutation(api.dashboard.upsertBook, { ...book, status: "want_to_read" });
    const files = () => t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length);
    const web = vi.fn(async () => new Response("jpg", { headers: { "Content-Type": "image/jpeg" } }));
    vi.stubGlobal("fetch", web);
    expect(await owner.action(api.covers.keep, { id, ...book, number: 1.5 })).toBe(false);
    expect(web).not.toHaveBeenCalled();
    expect(await owner.action(api.covers.keep, { id, ...book, title: "Old title", number: 12 })).toBe(false);
    expect(await files()).toBe(0);
    expect(await owner.action(api.covers.keep, { id, ...book, number: 12 })).toBe(true);
    expect(web.mock.lastCall).toEqual(["https://covers.openlibrary.org/b/id/12-L.jpg?default=false"]);
    expect(await owner.action(api.covers.keep, { id, ...book, number: 13 })).toBe(false);
    expect(await files()).toBe(1);
    web.mockResolvedValueOnce(new Response("<p>no</p>", { headers: { "Content-Type": "text/html" } }));
    const other = await owner.mutation(api.dashboard.upsertBook, { ...book, title: "Glaze", status: "want_to_read" });
    expect(await owner.action(api.covers.keep, { id: other, ...book, title: "Glaze", number: 14 })).toBe(false);
    expect(await files()).toBe(1);
    vi.unstubAllGlobals();
  });

  test("only comes from where covers are kept", async () => {
    const { t, id, cover } = await shelf();
    for (const bad of ["https://evil.example/a.jpg", "http://covers.openlibrary.org/b/id/1-L.jpg", 'https://covers.openlibrary.org/a"),url(x', "https://covers.openlibrary.org.evil.example/a.jpg"])
      await expect(t.mutation(internal.dashboard.setCovers, { covers: [{ id, cover: bad }] })).rejects.toThrow(/Not a cover/);
    await t.mutation(internal.dashboard.setCovers, { covers: [{ id, cover: "" }] });
    expect(await cover()).toBe("");
  });
});
