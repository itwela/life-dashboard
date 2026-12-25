/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import { IDLE_MS, OPEN_MS, STAY_EVERY_MS, idleWatch, pinTrouble } from "../convex/lockLogic";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const PIN = "4829";
const NEW_PIN = "7301";
const WRONG = "9182";
const MIN = 60_000;

const owner = { subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER };
/** `browser(name)` is him, signed in on one browser. Each one is a sign-in of its own. */
const setup = () => {
  const t = convexTest(schema, modules);
  return { t, browser: (name: string) => t.withIdentity({ ...owner, sid: `sess_${name}` }) };
};
type Browser = ReturnType<ReturnType<typeof setup>["browser"]>;
const read = (b: Browser) => b.query(api.dashboard.getAccounts, {});
const guess = (b: Browser, pin: string) => b.mutation(api.lock.open, { pin });
const miss = async (b: Browser, times: number) => { let last; for (let i = 0; i < times; i++) last = await guess(b, WRONG); return last; };
const LOCKED = /"locked":true/;
/** To the half second: the database's own clock moves on a little with every call. */
const about = (at: number) => expect.closeTo(at, -3);

beforeEach(() => { vi.useFakeTimers({ now: Date.parse("2030-05-20T15:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("before he has chosen a PIN", () => {
  test("nothing is locked, and the page can tell that one is still to be chosen", async () => {
    const { browser } = setup();
    expect(await browser("mac").query(api.lock.status, {})).toEqual({ chosen: false, open: true, waitUntil: null });
    expect(await read(browser("mac"))).toEqual([]);
  });

  test.each(["", "482", "48291", "482a", "١٢٣٤"])("%j is refused", async (pin) => {
    const { t, browser } = setup();
    expect(pinTrouble(pin)).toBeTruthy();
    await expect(browser("mac").mutation(api.lock.choose, { pin })).rejects.toThrow();
    expect(await t.run((ctx) => ctx.db.query("lock").collect())).toEqual([]);
  });

  test.each([PIN, "0048", "1234", "0000"])("any four numbers will do, like %s", (pin) => {
    expect(pinTrouble(pin)).toBeNull();
  });

  test("a sign-in that can't be told apart from the others can't choose one, or he would lock himself out", async () => {
    const { t } = setup();
    await expect(t.withIdentity(owner).mutation(api.lock.choose, { pin: PIN })).rejects.toThrow();
    expect(await t.run((ctx) => ctx.db.query("lock").collect())).toEqual([]);
  });
});

describe("once he has", () => {
  test("the browser he chose it on is open, and every other one gets nothing until it has the PIN", async () => {
    const { browser } = setup();
    expect(await browser("mac").mutation(api.lock.choose, { pin: PIN })).toEqual({ ok: true });
    expect(await read(browser("mac"))).toEqual([]);

    const phone = browser("phone");
    expect(await phone.query(api.lock.status, {})).toEqual({ chosen: true, open: false, waitUntil: null });
    await expect(read(phone)).rejects.toThrow(LOCKED);
    await expect(phone.mutation(api.dashboard.upsertAccount, { name: "x", type: "other", balance: 1 })).rejects.toThrow(LOCKED);
    await expect(phone.action(api.banks.checkNow, {})).rejects.toThrow(LOCKED);

    expect(await guess(phone, WRONG)).toEqual({ ok: false, left: 4, waitUntil: null });
    await expect(read(phone)).rejects.toThrow(LOCKED);
    expect(await guess(phone, PIN)).toEqual({ ok: true });
    expect(await phone.query(api.lock.status, {})).toEqual({ chosen: true, open: true, waitUntil: null });
    expect(await read(phone)).toEqual([]);
  });

  test("the PIN itself is never kept, and the same PIN looks different every time", async () => {
    const kept = [];
    for (let i = 0; i < 2; i++) {
      const { t, browser } = setup();
      await browser("mac").mutation(api.lock.choose, { pin: PIN });
      await guess(browser("phone"), PIN);
      const rows = await t.run(async (ctx) => ({ lock: await ctx.db.query("lock").collect(), signIns: await ctx.db.query("signIns").collect() }));
      expect(JSON.stringify(rows)).not.toContain(PIN);
      expect(rows.lock[0].salt).toMatch(/^[0-9a-f]{32}$/);
      expect(rows.lock[0].hash).toMatch(/^[0-9a-f]{64}$/);
      kept.push(rows.lock[0]);
    }
    expect(kept[0].salt).not.toBe(kept[1].salt);
    expect(kept[0].hash).not.toBe(kept[1].hash);
  });

  test("nobody can put a PIN of their own over it", async () => {
    const { browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    const other = browser("other");
    expect(await other.mutation(api.lock.choose, { pin: NEW_PIN })).toMatchObject({ ok: false });
    expect(await other.mutation(api.lock.choose, { pin: NEW_PIN, current: WRONG })).toMatchObject({ ok: false });
    await expect(read(other)).rejects.toThrow(LOCKED);
    expect(await guess(other, NEW_PIN)).toMatchObject({ ok: false });
    expect(await guess(other, PIN)).toEqual({ ok: true });
  });

  test("changing it takes the old one, and closes it everywhere else", async () => {
    const { browser } = setup();
    const [mac, phone] = [browser("mac"), browser("phone")];
    await mac.mutation(api.lock.choose, { pin: PIN });
    await guess(phone, PIN);
    expect(await mac.mutation(api.lock.choose, { pin: NEW_PIN, current: PIN })).toEqual({ ok: true });
    expect(await read(mac)).toEqual([]);
    await expect(read(phone)).rejects.toThrow(LOCKED);
    expect(await guess(phone, PIN)).toMatchObject({ ok: false });
    expect(await guess(phone, NEW_PIN)).toEqual({ ok: true });
  });

  test("a try at the old PIN counts, so changing it is no way to keep guessing", async () => {
    const { browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    for (let i = 0; i < 5; i++) await mac.mutation(api.lock.choose, { pin: NEW_PIN, current: WRONG });
    expect(await mac.mutation(api.lock.choose, { pin: NEW_PIN, current: PIN })).toMatchObject({ ok: false, left: 0 });
    expect(await guess(mac, PIN)).toMatchObject({ ok: false, left: 0 });
  });
});

describe("guessing", () => {
  test("five wrong tries, then a wait that doubles, up to a day. Even the right PIN has to wait", async () => {
    const { browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    const thief = browser("thief");
    expect(await miss(thief, 4)).toEqual({ ok: false, left: 1, waitUntil: null });
    for (const wait of [15, 30, 60, 120, 240, 480, 960, 1440, 1440]) {
      const over = Date.now() + wait * MIN;
      expect(await guess(thief, WRONG)).toEqual({ ok: false, left: 0, waitUntil: about(over) });
      vi.setSystemTime(over - 1000);
      expect(await guess(thief, PIN)).toEqual({ ok: false, left: 0, waitUntil: about(over) });
      expect(await thief.query(api.lock.status, {})).toEqual({ chosen: true, open: false, waitUntil: about(over) });
      vi.setSystemTime(over + 1000);
    }
    expect(await guess(thief, PIN)).toEqual({ ok: true });
    expect(await thief.query(api.lock.status, {})).toMatchObject({ open: true, waitUntil: null });
  });

  test("a try during the wait isn't checked and doesn't make the wait longer", async () => {
    const { browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    const thief = browser("thief");
    const { waitUntil } = (await miss(thief, 5)) as { waitUntil: number };
    expect(await miss(thief, 10)).toEqual({ ok: false, left: 0, waitUntil });
  });

  test("signing in again buys no more tries", async () => {
    const { browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    for (let i = 0; i < 4; i++) await guess(browser(`thief${i}`), WRONG);
    expect(await guess(browser("thief4"), WRONG)).toMatchObject({ ok: false, left: 0 });
    expect(await guess(browser("thief5"), PIN)).toMatchObject({ ok: false, left: 0 });
    expect((await browser("thief6").query(api.lock.status, {})).waitUntil).toEqual(about(Date.now() + 15 * MIN));
  });

  test("someone else's guesses can't lock him out where he already gets in, and his PIN there doesn't forgive them", async () => {
    const { browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    await miss(browser("thief"), 4);
    await mac.mutation(api.lock.shut, {});
    expect(await guess(mac, WRONG)).toEqual({ ok: false, left: 4, waitUntil: null });
    expect(await guess(mac, PIN)).toEqual({ ok: true });
    expect(await guess(browser("thief"), WRONG)).toMatchObject({ ok: false, left: 0 });
    await mac.mutation(api.lock.shut, {});
    expect(await guess(mac, PIN)).toEqual({ ok: true });
  });

  test("guesses sent all at once are still counted one by one", async () => {
    const { browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    const said = await Promise.all(Array.from({ length: 12 }, () => guess(browser("thief"), WRONG)));
    expect(said.filter((r) => !r.ok && r.left > 0)).toHaveLength(4);
    expect(await guess(browser("thief"), PIN)).toMatchObject({ ok: false, left: 0 });
  });

  test("getting it right starts the count again", async () => {
    const { browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    await miss(mac, 4);
    await guess(mac, PIN);
    expect(await guess(mac, WRONG)).toMatchObject({ left: 4 });
  });
});

describe("locking again", () => {
  test("the lock button works at once, on that browser only", async () => {
    const { browser } = setup();
    const [mac, phone] = [browser("mac"), browser("phone")];
    await mac.mutation(api.lock.choose, { pin: PIN });
    await guess(phone, PIN);
    expect(await mac.mutation(api.lock.shut, {})).toBe(true);
    await expect(read(mac)).rejects.toThrow(LOCKED);
    expect(await read(phone)).toEqual([]);
  });

  test("it locks by itself when the page stops saying he is there", async () => {
    const { t, browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    vi.advanceTimersByTime(OPEN_MS - 1);
    expect(await read(mac)).toEqual([]);
    vi.advanceTimersByTime(1);
    await expect(read(mac)).rejects.toThrow(LOCKED);
    // The row changes too, so a page left open hears about it instead of keeping what it has.
    await t.finishInProgressScheduledFunctions();
    expect((await t.run((ctx) => ctx.db.query("signIns").withIndex("by_sid", (q) => q.eq("sid", "sess_mac")).unique()))?.openUntil).toBe(0);
  });

  test("it stays open while he is using it, and still locks once he stops", async () => {
    const { t, browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(STAY_EVERY_MS);
      await t.finishInProgressScheduledFunctions();
      await mac.mutation(api.lock.stay, {});
      expect(await read(mac)).toEqual([]);
    }
    vi.advanceTimersByTime(OPEN_MS);
    await t.finishInProgressScheduledFunctions();
    await expect(read(mac)).rejects.toThrow(LOCKED);
    expect((await t.run((ctx) => ctx.db.query("signIns").withIndex("by_sid", (q) => q.eq("sid", "sess_mac")).unique()))?.openUntil).toBe(0);
  });

  test("saying he is still there doesn't open a locked one", async () => {
    const { browser } = setup();
    const [mac, phone] = [browser("mac"), browser("phone")];
    await mac.mutation(api.lock.choose, { pin: PIN });
    await mac.mutation(api.lock.shut, {});
    for (const b of [mac, phone]) {
      await b.mutation(api.lock.stay, {});
      await expect(read(b)).rejects.toThrow(LOCKED);
    }
  });

  test("a forgotten tab locks the browser, unless he is busy in another tab of it", async () => {
    const { browser } = setup();
    const mac = browser("mac");
    await mac.mutation(api.lock.choose, { pin: PIN });
    vi.advanceTimersByTime(IDLE_MS - STAY_EVERY_MS);
    await mac.mutation(api.lock.stay, {}); // the other tab
    vi.advanceTimersByTime(STAY_EVERY_MS);
    expect(await mac.mutation(api.lock.shut, { idle: true })).toBe(false);
    expect(await read(mac)).toEqual([]);
    vi.advanceTimersByTime(IDLE_MS - STAY_EVERY_MS);
    expect(await mac.mutation(api.lock.shut, { idle: true })).toBe(true);
    await expect(read(mac)).rejects.toThrow(LOCKED);
  });

  test("the page always gets to lock before the server does, however the timing falls", () => {
    expect(OPEN_MS).toBeGreaterThan(IDLE_MS + STAY_EVERY_MS);
  });
});

describe("what still works while it is locked", () => {
  const locked = async () => {
    const { t, browser } = setup();
    await browser("mac").mutation(api.lock.choose, { pin: PIN });
    return { t, browser, stranger: browser("other") };
  };

  test("the picture on the lock screen, and no other file", async () => {
    const { t, stranger } = await locked();
    const [profile, record] = await t.run(async (ctx) => {
      const [face, paper] = [await ctx.storage.store(new Blob(["face"])), await ctx.storage.store(new Blob(["paper"]))];
      return [
        await ctx.db.insert("profile", { avatarStorageId: face, scale: 1, tx: 0, ty: 0 }),
        await ctx.db.insert("documents", { title: "Passport", category: "ID", storageId: paper, addedAt: 0 } as never),
      ];
    });
    expect(await stranger.query(api.dashboard.getProfile, {})).toMatchObject({ scale: 1 });
    expect(await stranger.query(api.dashboard.getFile, { kind: "avatar", id: profile })).toMatchObject({ name: "avatar" });
    await expect(stranger.query(api.dashboard.getFile, { kind: "record", id: record })).rejects.toThrow(LOCKED);
    await expect(stranger.query(api.dashboard.getFile, { kind: "finance", id: record })).rejects.toThrow(LOCKED);
    await expect(stranger.query(api.dashboard.getPictures, { pictures: [] })).rejects.toThrow(LOCKED);
  });

  test("the terminal, which only someone logged in to the database has", async () => {
    const { t } = await locked();
    expect(await t.withIdentity({ ...owner, terminal: true }).query(api.dashboard.getAccounts, {})).toEqual([]);
    await expect(t.withIdentity(owner).query(api.dashboard.getAccounts, {})).rejects.toThrow(LOCKED);
    await expect(t.withIdentity({ ...owner, terminal: "true" }).query(api.dashboard.getAccounts, {})).rejects.toThrow(LOCKED);
  });

  test("reading the banks on a timer", async () => {
    const { t } = await locked();
    await expect(t.action(internal.banks.checkBanks, {})).resolves.not.toThrow();
  });
});

test("a forgotten PIN is cleared from the terminal, and he chooses a new one", async () => {
  const { t, browser } = setup();
  await browser("mac").mutation(api.lock.choose, { pin: PIN });
  await miss(browser("phone"), 6);
  await t.mutation(internal.lock.forget, {});
  expect(await browser("phone").query(api.lock.status, {})).toEqual({ chosen: false, open: true, waitUntil: null });
  await browser("phone").mutation(api.lock.choose, { pin: NEW_PIN });
  await expect(read(browser("mac"))).rejects.toThrow(LOCKED);
  expect(await guess(browser("mac"), PIN)).toMatchObject({ ok: false, left: 4 });
});

test("strangers can't even ask about the lock", async () => {
  const { t, browser } = setup();
  await browser("mac").mutation(api.lock.choose, { pin: PIN });
  for (const identity of [{ ...owner, subject: "user_stranger", sid: "sess_mac" }, { ...owner, issuer: "https://evil.example", sid: "sess_mac", terminal: true }]) {
    const them = t.withIdentity(identity);
    await expect(them.query(api.lock.status, {})).rejects.toThrow("Not authorized");
    await expect(them.mutation(api.lock.open, { pin: PIN })).rejects.toThrow("Not authorized");
    await expect(them.query(api.dashboard.getAccounts, {})).rejects.toThrow("Not authorized");
  }
});

describe("the page keeping time", () => {
  const page = () => {
    let now = 0;
    const did: string[] = [];
    const watch = idleWatch(() => did.push(`lock ${now / MIN}`), () => did.push(`stay ${now / MIN}`), () => now);
    return { watch, did, at: (minutes: number) => { now = minutes * MIN; return watch; } };
  };

  test("says he is there as soon as it opens, then at most every four minutes", () => {
    const { did, at } = page();
    for (const m of [0, 1, 2, 3.9, 4, 5, 7.9, 8.1, 12]) at(m).use();
    expect(did).toEqual(["stay 0", "stay 4", "stay 8.1"]);
  });

  test("locks after an hour without use, and not a moment sooner", () => {
    const { did, at } = page();
    at(0).use();
    at(3).use();
    at(62.9).look();
    expect(did).toEqual(["stay 0"]);
    at(63).look();
    expect(did).toEqual(["stay 0", "lock 63"]);
  });

  test("the touch that wakes it after a long time locks it. It doesn't count as use", () => {
    const { did, at } = page();
    at(0).use();
    at(600).use();
    expect(did).toEqual(["stay 0", "lock 600"]);
  });

  test("when another tab keeps it open, it asks again an hour later", () => {
    const { did, at } = page();
    at(0).use();
    for (const m of [60, 61, 119, 120]) at(m).look();
    expect(did).toEqual(["stay 0", "lock 60", "lock 120"]);
  });
});
