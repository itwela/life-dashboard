/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { accessParts, claimAddress, guessKind, keepChoices, kindOf, lastDigits, liveName, readReply, standsInFor, type LiveAccount } from "../convex/bankLogic";
import { CLERK_ISSUER, OWNER_CLERK_USER_ID } from "../convex/lib/ownerId";
import schema from "../convex/schema";

const HOST = "https://beta-bridge.simplefin.org/simplefin";
const code = (address: string) => btoa(address);
const CODE = code(`${HOST}/claim/ONE-USE`);
const ACCESS = "https://reader:s3cret%2Fpass@beta-bridge.simplefin.org/simplefin";
const NOW = Date.UTC(2026, 11, 23, 18);
const DAY = 86_400_000;

const live = (over: Partial<LiveAccount> = {}): LiveAccount => ({ key: "c1/1", bank: "First Bank", name: "Everyday Checking", balance: 100, at: NOW, type: "checking", ...over });

/** A reply in the shape SimpleFIN's own demo account sends (version 2). */
const reply = (accounts: object[], errlist: object[] = []) => ({
  errlist,
  connections: [
    { conn_id: "c1", name: "First Bank - Me", org_id: "o1", org_name: "First Bank", org_url: "https://first.example", sfin_url: HOST },
    { conn_id: "c2", name: "Second Bank", org_id: "o2", sfin_url: HOST },
  ],
  accounts,
});
const account = (over: object = {}) => ({ id: "1", conn_id: "c1", name: "Everyday Checking", currency: "USD", balance: "100.23", "available-balance": "75.23", "balance-date": NOW / 1000 - 3600, transactions: [], ...over });

describe("the code SimpleFIN gives him", () => {
  test("holds the address that hands over the link", () => {
    expect(claimAddress(CODE)).toBe(`${HOST}/claim/ONE-USE`);
    expect(claimAddress(`  ${CODE.slice(0, 20)}\n${CODE.slice(20)} `)).toBe(`${HOST}/claim/ONE-USE`);
  });

  test.each([
    ["nothing", ""],
    ["any old words", "hello there"],
    ["a plain address", `${HOST}/claim/ONE-USE`],
    ["somewhere else", code("https://evil.example/simplefin/claim/x")],
    ["a lookalike", code("https://simplefin.org.evil.example/claim/x")],
    ["another lookalike", code("https://notsimplefin.org/claim/x")],
    ["an open connection", code("http://beta-bridge.simplefin.org/simplefin/claim/x")],
    ["a page that isn't a code", code("https://beta-bridge.simplefin.org/account")],
    ["an address with a sign-in in it", code("https://a:b@beta-bridge.simplefin.org/simplefin/claim/x")],
  ])("%s is not one", (_what, pasted) => {
    expect(claimAddress(pasted)).toBeNull();
  });
});

describe("the link it hands over", () => {
  test("is split into where to ask and how to sign in", () => {
    expect(accessParts(ACCESS)).toEqual({ address: HOST, auth: `Basic ${btoa("reader:s3cret/pass")}` });
    expect(accessParts(`${ACCESS}/`)?.address).toBe(HOST);
  });

  test.each(["", "Forbidden", HOST, "http://a:b@beta-bridge.simplefin.org/simplefin", "https://a:b@evil.example/simplefin"])("%j is not one", (access) => {
    expect(accessParts(access)).toBeNull();
  });
});

describe("what kind of account it is", () => {
  test.each([
    ["Everyday Checking", 10, "checking"],
    ["High Yield Savings", 10, "savings"],
    ["Vaults", 10, "savings"],
    ["Rewards Credit Card", 0, "debt"],
    ["Quicksilver", 12, "debt"],
    ["Student Loan 01", 900, "debt"],
    ["Roth IRA", 10, "investment"],
    ["Automated Investing", 10, "investment"],
    ["Something New", 10, "checking"],
    // With nothing in the name to go by, owing money is what a debt is.
    ["Something New", -10, "debt"],
    ["Everyday Checking", -10, "checking"],
    // Whole words only.
    ["Cardinal Checking", 10, "checking"],
    ["Miranda", 10, "checking"],
  ])("%s at %s is %s", (name, balance, kind) => {
    expect(guessKind(name, balance)).toBe(kind);
  });
});

describe("what the banks said", () => {
  test("is read into accounts", () => {
    expect(readReply(reply([account(), account({ id: "2", conn_id: "c2", name: "  Travel\u0000 Card ", balance: "-512.337" })]), NOW)).toEqual({
      problems: [],
      skipped: [],
      accounts: [
        { key: "c1/1", bank: "First Bank", name: "Everyday Checking", balance: 100.23, at: NOW - 3_600_000, type: "checking" },
        { key: "c2/2", bank: "Second Bank", name: "Travel Card", balance: -512.34, at: NOW - 3_600_000, type: "debt" },
      ],
    });
  });

  test("the older shape works too", () => {
    const old = { errors: ["First Bank is slow today"], accounts: [{ id: "9", name: "Savings", currency: "USD", balance: "5.00", "balance-date": NOW / 1000, org: { domain: "first.example", name: "First Bank", id: "o1", "sfin-url": HOST } }] };
    expect(readReply(old, NOW)).toEqual({ problems: ["First Bank is slow today"], skipped: [], accounts: [{ key: "o1/9", bank: "First Bank", name: "Savings", balance: 5, at: NOW, type: "savings" }] });
  });

  test("anything that would break the totals is left out", () => {
    const odd = [account({ balance: "lots" }), account({ balance: "" }), account({ balance: "1e999" }), account({ id: undefined }), account({ currency: "https://air.example/miles", balance: "90000" }), null, "x"];
    expect(readReply(reply([...odd, account({ id: "ok" })] as object[]), NOW)?.accounts.map((a) => a.key)).toEqual(["c1/ok"]);
  });

  test("a date that makes no sense becomes now", () => {
    for (const bad of [0, -5, "soon", undefined, NOW]) expect(readReply(reply([account({ "balance-date": bad })]), NOW)?.accounts[0].at).toBe(NOW);
  });

  test("a bank that wants him back says so in plain words", () => {
    const said = readReply(reply([], [
      { code: "con.auth", msg: "Authentication required", conn_id: "c1" },
      { code: "con.auth", msg: "Authentication required", conn_id: "c1" },
      { code: "act.failed", msg: "Try <b>again</b>\u0007 later.", account_id: "1" },
      { code: "gen.api", msg: "Developer: slow down" },
    ]), NOW);
    expect(said?.problems).toEqual(["First Bank needs you to sign in again.", "Try <b>again</b> later."]);
  });

  test.each([[null], ["Forbidden"], [[]], [{}], [{ accounts: "none" }]])("%j is no answer", (body) => {
    expect(readReply(body, NOW)).toBeNull();
  });
});

describe("what has no dollar balance", () => {
  const sent = (over: object) => ({ id: "9", name: "Crypto", balance: "0.5", "balance-date": 1, conn_id: "c1", ...over });
  const reply = (...accounts: object[]) => readReply({ accounts, connections: [{ conn_id: "c1", org_name: "First Bank" }], errlist: [] }, 5000);

  test("is left out of the balances, and said", () => {
    expect(reply(sent({ currency: "BTC" }))).toEqual({ accounts: [], problems: [], skipped: ["First Bank Crypto (BTC)"] });
    expect(reply(sent({ currency: "https://example.com/currency/miles", name: "Miles (1234)" }))?.skipped).toEqual(["First Bank Miles"]);
    expect(reply(sent({ balance: "" }), sent({ balance: undefined }), sent({ name: "Coins", balance: "n/a" }))?.skipped).toEqual(["First Bank Crypto", "First Bank Coins"]);
  });

  test("dollars are not", () => {
    expect(reply(sent({ currency: "USD" }))).toMatchObject({ accounts: [{ name: "Crypto", balance: 0.5 }], skipped: [] });
  });

  test("what isn't an account at all is not worth a word", () => {
    expect(reply(sent({ id: undefined }), sent({ id: undefined, currency: "BTC" }))?.skipped).toEqual([]);
  });

  test("he is told, and a clean answer clears it", async () => {
    const t = setup();
    let currency = "BTC";
    simplefin({ read: () => Response.json({ accounts: [sent({ currency }), sent({ id: "8", name: "Checking", currency: "USD" })], connections: [{ conn_id: "c1", org_name: "First Bank" }], errlist: [] }) });
    await t.owner.action(api.banks.connect, { code: CODE });
    expect(await t.owner.query(api.banks.getBanks, {})).toMatchObject({ skipped: ["First Bank Crypto (BTC)"], accounts: [{ name: "Checking" }] });
    currency = "USD";
    await t.owner.action(api.banks.checkNow, {});
    expect(await t.owner.query(api.banks.getBanks, {})).toMatchObject({ skipped: [], accounts: [{ name: "Checking" }, { name: "Crypto" }] });
  });
});

describe("his choices", () => {
  const before = [live({ key: "a", label: "Rent money" }), live({ key: "b", as: "savings", off: true }), live({ key: "c" })];

  test("outlast every check, and the order stays put", () => {
    const next = keepChoices(before, { problems: [], accounts: [live({ key: "new" }), live({ key: "c", balance: 3 }), live({ key: "b", balance: 2 }), live({ key: "a", balance: 1 })] });
    expect(next.map((a) => [a.key, a.balance])).toEqual([["a", 1], ["b", 2], ["c", 3], ["new", 100]]);
    expect(next[0].label).toBe("Rent money");
    expect(next[1]).toMatchObject({ as: "savings", off: true });
  });

  test("an account the bank closed goes, unless something went wrong", () => {
    const left = [live({ key: "a", balance: 1 })];
    expect(keepChoices(before, { problems: [], accounts: left }).map((a) => a.key)).toEqual(["a"]);
    expect(keepChoices(before, { problems: ["First Bank needs you to sign in again."], accounts: left }).map((a) => a.key)).toEqual(["a", "b", "c"]);
  });

  test("one empty answer never clears the lot", () => {
    expect(keepChoices(before, { problems: [], accounts: [] })).toEqual(before);
  });

  test("the kind he picked beats the guess", () => {
    expect(kindOf(live({ type: "checking" }))).toBe("checking");
    expect(kindOf(live({ type: "checking", as: "debt" }))).toBe("debt");
  });

  test("the bank is named once", () => {
    expect(liveName(live())).toBe("First Bank Everyday Checking");
    expect(liveName(live({ name: "FIRST BANK Savings" }))).toBe("FIRST BANK Savings");
    expect(liveName(live({ name: "First Savings" }))).toBe("First Savings");
    expect(liveName(live({ name: "My First Bank Savings" }))).toBe("My First Bank Savings");
    expect(liveName(live({ name: "Firstly Savings" }))).toBe("First Bank Firstly Savings");
  });

  test.each([
    ["360 Checking (1234)", "First Bank 360 Checking", "1234"],
    ["Checking - 0567 (0567)", "First Bank Checking", "0567"],
    ["Savings ...8901", "First Bank Savings", "8901"],
    ["Card x1234", "First Bank Card", "1234"],
    ["Card xxxx 1234", "First Bank Card", "1234"],
    ["Visa *1234", "First Bank Visa", "1234"],
    ["Savings (...1234)", "First Bank Savings", "1234"],
    ["Fund 2030", "First Bank Fund 2030", undefined],
    ["Max 360", "First Bank Max 360", undefined],
    ["Max1234", "First Bank Max1234", undefined],
    ["Plan X 2030", "First Bank Plan X 2030", undefined],
    ["Checking", "First Bank Checking", undefined],
    ["(4321)", "First Bank (4321)", undefined],
  ])("account numbers stay out of the name: %s", (name, says, digits) => {
    expect(liveName(live({ name }))).toBe(says);
    expect(lastDigits(live({ name }))).toBe(digits);
    expect(liveName(live({ label: "Rent money" }))).toBe("Rent money");
  });
});

describe("a card he typed for a bank that is now connected", () => {
  const banks = [live(), live({ key: "d", name: "Travel Card", balance: -50, type: "debt" }), live({ key: "e", bank: "Cash App", name: "Balance" })];

  test.each([
    ["First Bank", "checking", "c1/1"],
    ["first bank ", "savings", "c1/1"],
    ["First", "checking", "c1/1"],
    ["First Bank", "debt", "d"],
    ["Everyday Checking", "checking", "c1/1"],
    ["Travel Card", "debt", "d"],
    // Another bank, more than the bank's name, and the notes in his pocket all stay.
    ["Third Bank", "checking", undefined],
    ["First Bank Brokerage", "investment", undefined],
    ["Firstly", "checking", undefined],
    ["Cash", "other", undefined],
    ["", "checking", undefined],
  ] as const)("%s (%s)", (name, type, key) => {
    expect(standsInFor({ name, type }, banks)?.key).toBe(key);
  });

  test("a hidden account stands in for nothing", () => {
    expect(standsInFor({ name: "First Bank", type: "checking" }, [live({ off: true })])).toBeUndefined();
  });
});

// ── The backend ──

const modules = import.meta.glob("../convex/**/*.ts");
const setup = () => {
  const t = convexTest(schema, modules);
  return { t, owner: t.withIdentity({ subject: OWNER_CLERK_USER_ID, issuer: CLERK_ISSUER }) };
};
type Answer = Response | Error;
/** Stands in for SimpleFIN: `claim` answers a code, `read` answers a check. */
function simplefin({ claim = () => new Response(ACCESS), read = () => Response.json(reply([account()])) }: { claim?: () => Answer; read?: (n: number, url: string) => Answer } = {}) {
  const calls: { url: string; method: string; auth: string | null }[] = [];
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization") });
    const answer = init.method === "POST" ? claim() : read(reads++, url);
    if (answer instanceof Error) throw answer;
    return answer;
  }));
  return calls;
}
const link = (t: ReturnType<typeof setup>["t"]) => t.run(async (ctx) => await ctx.db.query("bankLink").collect());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("connecting", () => {
  test("trades the code for the link, once, and reads the balances", async () => {
    const { owner } = setup();
    const calls = simplefin();
    expect(await owner.query(api.banks.getBanks, {})).toBeNull();
    expect(await owner.action(api.banks.connect, { code: CODE })).toEqual({ ok: true });
    expect(calls).toEqual([
      { url: `${HOST}/claim/ONE-USE`, method: "POST", auth: null },
      { url: `${HOST}/accounts?version=2&balances-only=1`, method: "GET", auth: `Basic ${btoa("reader:s3cret/pass")}` },
    ]);
    expect(await owner.query(api.banks.getBanks, {})).toEqual({ connectedAt: expect.any(Number), checkedAt: expect.any(Number), problems: [], skipped: [], accounts: [expect.objectContaining({ key: "c1/1", balance: 100.23 })] });
  });

  test("the link never leaves the server", async () => {
    const { owner } = setup();
    simplefin();
    const said = [await owner.action(api.banks.connect, { code: CODE }), await owner.action(api.banks.checkNow, {}), await owner.query(api.banks.getBanks, {})];
    expect(JSON.stringify(said)).not.toMatch(/s3cret|reader|access/);
  });

  test("a code that isn't one goes nowhere", async () => {
    const { t, owner } = setup();
    const calls = simplefin();
    expect(await owner.action(api.banks.connect, { code: "hello" })).toMatchObject({ ok: false, error: expect.stringMatching(/isn't a SimpleFIN setup token/) });
    expect(calls).toEqual([]);
    expect(await link(t)).toEqual([]);
  });

  test("a used code warns him, because it may have been someone else", async () => {
    const { t, owner } = setup();
    simplefin({ claim: () => new Response("Forbidden", { status: 403 }) });
    expect(await owner.action(api.banks.connect, { code: CODE })).toMatchObject({ ok: false, error: expect.stringMatching(/already used.*wasn't you.*turn it off/) });
    expect(await link(t)).toEqual([]);
  });

  test.each([
    ["no answer", () => new Error("ONE-USE timed out")],
    ["trouble at their end", () => new Response("down", { status: 502 })],
    ["something else entirely", () => new Response("<html>hi</html>")],
    ["a link to somewhere else", () => new Response("https://a:b@evil.example/simplefin")],
  ])("%s is said plainly, with nothing kept", async (_what, claim) => {
    const { t, owner } = setup();
    simplefin({ claim });
    const said = await owner.action(api.banks.connect, { code: CODE });
    expect(said).toMatchObject({ ok: false, error: expect.stringMatching(/try again/) });
    expect(JSON.stringify(said)).not.toMatch(/ONE-USE|evil/);
    expect(await link(t)).toEqual([]);
  });

  test("a new code later keeps his names and choices", async () => {
    const { t, owner } = setup();
    simplefin();
    await owner.action(api.banks.connect, { code: CODE });
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", label: "Rent money", as: "savings" });
    simplefin({ claim: () => new Response(ACCESS.replace("reader", "again")) });
    await owner.action(api.banks.connect, { code: CODE });
    const rows = await link(t);
    expect(rows).toHaveLength(1);
    expect(rows[0].access).toContain("again");
    expect(rows[0].accounts[0]).toMatchObject({ label: "Rent money", as: "savings", balance: 100.23 });
  });
});

describe("checking the balances", () => {
  const connected = async (read?: (n: number, url: string) => Answer) => {
    const s = setup();
    simplefin();
    await s.owner.action(api.banks.connect, { code: CODE });
    const calls = simplefin(read ? { read } : {});
    return { ...s, calls, banks: () => s.owner.query(api.banks.getBanks, {}) };
  };

  test("follows SimpleFIN when it sends the question round again", async () => {
    const { owner, calls, banks } = await connected((n) => n < 2
      ? new Response(null, { status: 307, headers: { location: "/simplefin/accounts?version=2&balances-only=1" } })
      : Response.json(reply([account({ balance: "7" })])));
    expect(await owner.action(api.banks.checkNow, {})).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.auth?.startsWith("Basic "))).toBe(true);
    expect((await banks())?.accounts[0].balance).toBe(7);
  });

  test.each(["https://evil.example/accounts", "http://beta-bridge.simplefin.org/simplefin/accounts"])("never carries the sign-in to %s", async (location) => {
    const { owner, calls, banks } = await connected(() => new Response(null, { status: 302, headers: { location } }));
    await owner.action(api.banks.checkNow, {});
    expect(calls).toHaveLength(1);
    expect(await banks()).toMatchObject({ accounts: [{ balance: 100.23 }] });
  });

  test("gives up on going round and round", async () => {
    const { owner, calls } = await connected((_n, url) => new Response(null, { status: 307, headers: { location: url } }));
    await owner.action(api.banks.checkNow, {});
    expect(calls.length).toBeLessThan(15);
  });

  test.each([
    [() => new Response("{}", { status: 403 }), /turned this connection off/],
    [() => new Response("", { status: 402 }), /subscription/],
  ])("trouble that needs him is kept, with the last balances (%#)", async (read, says) => {
    const { owner, banks } = await connected(read);
    vi.setSystemTime(NOW + DAY);
    expect(await owner.action(api.banks.checkNow, {})).toEqual({ ok: true });
    const now = await banks();
    expect(now).toMatchObject({ problems: [expect.stringMatching(says)], accounts: [{ balance: 100.23 }] });
    expect(now!.checkedAt).toBeLessThan(NOW + 1000);
  });

  test.each([
    [() => new Response("", { status: 500 })],
    [() => new Error("https://reader:s3cret@x timed out")],
    [() => new Response("<html>")],
    [() => Response.json({ hello: 1 })],
  ])("a hiccup is said when he asked, and leaves everything as it was (%#)", async (read) => {
    const { t, owner, banks } = await connected(read);
    const before = await banks();
    vi.setSystemTime(NOW + DAY);
    await t.action(internal.banks.checkBanks, {});
    const said = await owner.action(api.banks.checkNow, {});
    expect(said).toMatchObject({ ok: false, error: expect.stringMatching(/didn't answer/) });
    expect(JSON.stringify(said)).not.toContain("s3cret");
    expect(await banks()).toEqual(before);
  });

  test("a hiccup on the very first check still leaves him connected", async () => {
    const { owner } = setup();
    simplefin({ read: () => new Response("", { status: 504 }) });
    expect(await owner.action(api.banks.connect, { code: CODE })).toEqual({ ok: true });
    const banks = await owner.query(api.banks.getBanks, {});
    expect(banks).toMatchObject({ problems: [], accounts: [] });
    expect(banks?.checkedAt).toBeUndefined();
  });

  test("a link that was turned off asks for a new code, until there is one", async () => {
    const { owner, banks } = await connected(() => new Response("{}", { status: 403 }));
    expect((await banks())?.lost).toBeUndefined();
    await owner.action(api.banks.checkNow, {});
    expect((await banks())?.lost).toBe(true);
    simplefin();
    await owner.action(api.banks.connect, { code: CODE });
    expect(await banks()).toMatchObject({ problems: [], accounts: [{ balance: 100.23 }] });
    expect((await banks())?.lost).toBeUndefined();
  });

  test("a passing problem does not ask for a new code", async () => {
    const { owner, banks } = await connected(() => new Response("", { status: 500 }));
    await owner.action(api.banks.checkNow, {});
    expect((await banks())?.lost).toBeUndefined();
  });

  test("no banks added yet is said, not shown as nothing", async () => {
    const { owner, banks } = await connected(() => Response.json(reply([])));
    await owner.action(api.banks.checkNow, {});
    expect(await banks()).toMatchObject({ problems: [expect.stringMatching(/no accounts/)], accounts: [{ balance: 100.23 }] });
  });

  test("stays inside the 24 checks a day SimpleFIN allows, and leaves room for the ones on a timer", async () => {
    const { t, owner, calls } = await connected();
    let refused = 0;
    for (let i = 0; i < 30; i++) if (!(await owner.action(api.banks.checkNow, {})).ok) refused++;
    expect(calls.length).toBe(19); // the first check, when he connected, was the 20th
    expect(refused).toBe(11);
    for (let i = 0; i < 10; i++) await t.action(internal.banks.checkBanks, {});
    expect(calls.length).toBe(23);
    vi.setSystemTime(NOW + DAY + 1);
    expect(await owner.action(api.banks.checkNow, {})).toEqual({ ok: true });
  });

  test("with nothing connected there is nothing to ask", async () => {
    const { t, owner } = setup();
    const calls = simplefin();
    await t.action(internal.banks.checkBanks, {});
    expect(await owner.action(api.banks.checkNow, {})).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  test("an answer that arrives after he disconnected is dropped", async () => {
    const { t, owner } = setup();
    simplefin();
    await owner.action(api.banks.connect, { code: CODE });
    const [row] = await link(t);
    await owner.mutation(api.banks.disconnect, {});
    await t.mutation(internal.banks.keepReply, { from: row.connectedAt, accounts: [], problems: [] });
    expect(await link(t)).toEqual([]);
  });
});

describe("his say over a connected account", () => {
  const connected = async () => {
    const s = setup();
    simplefin();
    await s.owner.action(api.banks.connect, { code: CODE });
    return { ...s, first: async () => (await s.owner.query(api.banks.getBanks, {}))!.accounts[0] };
  };

  test("he can name it, say what it is, hide it, and take all of that back", async () => {
    const { owner, first } = await connected();
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", label: " Rent money ", as: "savings", off: true });
    expect(await first()).toMatchObject({ label: "Rent money", as: "savings", off: true, name: "Everyday Checking", balance: 100.23 });
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", off: false });
    expect(await first()).toMatchObject({ label: "Rent money", as: "savings" });
    expect((await first()).off).toBeUndefined();
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", label: "" });
    expect((await first()).label).toBeUndefined();
  });

  test("a balance he typed over stays until the bank has a newer one", async () => {
    const { owner, first } = await connected();
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", balance: 80.5 });
    const typed = await first();
    expect(typed).toMatchObject({ balance: 80.5, byHand: true });
    expect(typed.at).toBeGreaterThanOrEqual(NOW);

    // The bank sends the same old number again.
    simplefin();
    await owner.action(api.banks.checkNow, {});
    expect(await first()).toEqual(typed);

    // Then one from after he typed.
    vi.setSystemTime(NOW + DAY);
    simplefin({ read: () => Response.json(reply([account({ balance: "64.10", "balance-date": NOW / 1000 + 3600 })])) });
    await owner.action(api.banks.checkNow, {});
    expect(await first()).toMatchObject({ balance: 64.1, at: NOW + 3_600_000 });
    expect((await first()).byHand).toBeUndefined();
  });

  test("a typed balance can be nothing at all, and has to be a real amount", async () => {
    const { owner, first } = await connected();
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", balance: 0 });
    expect(await first()).toMatchObject({ balance: 0, byHand: true });
    for (const bad of [NaN, Infinity, 1e13]) await expect(owner.mutation(api.banks.changeAccount, { key: "c1/1", balance: bad })).rejects.toThrow();
    await owner.mutation(api.banks.changeAccount, { key: "c1/1", label: "Rent money" });
    expect(await first()).toMatchObject({ balance: 0, byHand: true, label: "Rent money" });
  });

  test("an account that is gone can't be changed", async () => {
    const { owner } = await connected();
    await expect(owner.mutation(api.banks.changeAccount, { key: "nope", off: true })).rejects.toThrow();
    await expect(owner.mutation(api.banks.changeAccount, { key: "c1/1", label: "x".repeat(600) })).rejects.toThrow(/too long/);
  });

  test("disconnecting forgets the link and everything it brought", async () => {
    const { t, owner } = await connected();
    await owner.mutation(api.dashboard.upsertAccount, { name: "Typed", type: "checking", balance: 5 });
    await owner.mutation(api.banks.disconnect, {});
    expect(await link(t)).toEqual([]);
    expect(await owner.query(api.banks.getBanks, {})).toBeNull();
    expect(await owner.query(api.dashboard.getAccounts, {})).toHaveLength(1);
  });
});

describe("taking off an account he typed", () => {
  const typed = async () => {
    const s = setup();
    await s.owner.mutation(api.dashboard.upsertAccount, { name: "Old Bank", type: "checking", balance: 585 });
    await s.owner.mutation(api.dashboard.upsertAccount, { name: "Kept Bank", type: "checking", balance: 5 });
    const list = () => s.owner.query(api.dashboard.getAccounts, {});
    return { ...s, list, old: (await list())[0] };
  };

  test("it leaves every list, and can come back just as it was", async () => {
    const { owner, list, old } = await typed();
    await owner.mutation(api.dashboard.setAccountRemoved, { id: old._id, removed: true });
    expect((await list()).map((a) => a.name)).toEqual(["Kept Bank"]);
    await owner.mutation(api.dashboard.setAccountRemoved, { id: old._id, removed: false });
    expect(await list()).toContainEqual(old);
  });

  test("a page that still has it open can't bring it back by saving", async () => {
    const { owner, list, old } = await typed();
    await owner.mutation(api.dashboard.setAccountRemoved, { id: old._id, removed: true });
    await expect(owner.mutation(api.dashboard.upsertAccount, { id: old._id, name: "Old Bank", type: "checking", balance: 9, expectedBalance: 585 })).rejects.toThrow();
    expect(await list()).toHaveLength(1);
  });

  test("the assistant starts a new one instead of changing one that was taken off", async () => {
    const { t, owner, list, old } = await typed();
    await owner.mutation(api.dashboard.setAccountRemoved, { id: old._id, removed: true });
    expect(await t.mutation(internal.dashboard.upsertAccountsFromDump, { accounts: [{ name: "Old Bank", type: "checking", balance: 20 }] })).toEqual(["Added Old Bank (checking): $20"]);
    expect((await list()).map((a) => a.balance)).toEqual([5, 20]);
  });
});

test("the assistant leaves a connected bank's balance alone", async () => {
  const { t, owner } = setup();
  simplefin();
  await owner.action(api.banks.connect, { code: CODE });
  const say = (name: string, type?: "checking" | "debt") => t.mutation(internal.dashboard.upsertAccountsFromDump, { accounts: [{ name, ...(type && { type }), balance: 1 }] });
  const refused = "I didn't save $1 for First Bank. That one is connected, so its balance comes straight from the bank.";
  expect(await say("First Bank", "checking")).toEqual([refused]);
  expect(await say("First Bank")).toEqual([refused]);
  expect(await owner.query(api.dashboard.getAccounts, {})).toEqual([]);
  expect(await say("Third Bank", "checking")).toEqual(["Added Third Bank (checking): $1"]);
});

test("the balances are read on a timer, away from the top of the hour", async () => {
  const { default: crons } = (await import("../convex/crons")) as unknown as { default: { crons: Record<string, { schedule: { type: string; cron: string } }> } };
  const jobs = Object.values(crons.crons);
  expect(jobs).toHaveLength(1);
  expect(jobs[0].schedule).toMatchObject({ type: "cron", cron: expect.stringMatching(/^([1-9]|[1-5]\d) /) });
});
