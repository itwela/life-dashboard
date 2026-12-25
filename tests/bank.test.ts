import { describe, expect, test } from "vitest";
import { addUp, asOf, balancesFrom, bankTrouble, cardAmount, cardName, formatDollars, goalKind, goalMood, goalsInOrder, isInHand, monthsShown, parseAmount, roundUp, savingsProgress, share, withLive, splitEmpty, waitingText } from "../app/dashboard/components/bank/logic";

describe("a savings goal's character", () => {
  test.each([
    ["New car", "car"],
    ["Model 3 down payment", "car"],
    ["Used Honda", "car"],
    ["Corvette", "coupe"],
    ["A used Mustang", "coupe"],
    ["Two door coupe", "coupe"],
    ["Somewhere to live", "home"],
    ["First apartment", "home"],
    ["Clear the debt", "bill"],
    ["Student loans", "bill"],
    ["Emergency fund", "coin"],
    // Whole words only.
    ["Scarf and gloves", "coin"],
    ["Replace my laptop", "coin"],
  ])("%s is a %s", (name, kind) => {
    expect(goalKind(name)).toBe(kind);
  });

  test("cheers up on the way there", () => {
    expect([0, 9.9, 10, 40, 80, 99.9, 100].map(goalMood)).toEqual([0, 0, 1, 2, 3, 3, 4]);
  });

  test("with no target there is nothing to be sad about", () => {
    expect(goalMood(null)).toBe(2);
  });
});

describe("which goal comes first", () => {
  const names = (...goals: string[]) => goalsInOrder(goals.map((name) => ({ name }))).map((g) => g.name);

  test("what he owes, then a place to live, then everything he wants", () => {
    expect(names("Used Honda", "First apartment", "Student loans", "Corvette")).toEqual(["Student loans", "First apartment", "Used Honda", "Corvette"]);
  });

  test("two of a kind stay in the order he added them", () => {
    expect(names("Laptop", "Corvette", "Emergency fund", "Student loans", "Credit card debt")).toEqual(["Student loans", "Credit card debt", "Laptop", "Corvette", "Emergency fund"]);
  });

  test("the list it was given is left alone", () => {
    const goals = [{ name: "Corvette" }, { name: "Student loans" }];
    goalsInOrder(goals);
    expect(goals.map((g) => g.name)).toEqual(["Corvette", "Student loans"]);
  });
});

describe("how far along a goal is", () => {
  test.each([
    [50, 200, 25],
    [300, 200, 100],
    [-20, 200, 0],
    [50, undefined, null],
    [50, 0, null],
  ])("$%s of %s", (current, target, pct) => {
    expect(savingsProgress(current, target)).toBe(pct);
  });
});

describe("an amount typed by hand", () => {
  test.each([
    ["1,500.25", 1500.25],
    ["$20", 20],
    [" 14 ", 14],
    ["", null],
    ["soon", "invalid"],
    ["1e999", "invalid"],
  ])("%j", (raw, value) => {
    expect(parseAmount(raw)).toBe(value);
  });
});

describe("the months on the money chart", () => {
  test("runs from the first month with money to three ahead, with no gaps", () => {
    expect(monthsShown(["2026-08", "2026-12", "2027-10"], "2026-12")).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
  });

  test("goes back eight months at most, and never shows fewer than six", () => {
    expect(monthsShown(["2025-01"], "2026-12")).toHaveLength(12);
    expect(monthsShown(["2025-01"], "2026-12")[0]).toBe("2026-04");
    expect(monthsShown([], "2026-02")).toEqual(["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]);
  });

  test.each([[0, 100], [64, 100], [100, 100], [1064, 1200], [1300, 1500], [2100, 2500], [8300, 10000]])("%s sits under a round %s", (n, top) => {
    expect(roundUp(n)).toBe(top);
  });
});

describe("an amount in dollars", () => {
  test.each([[84, "$84"], [1200.5, "$1,200.50"], [20.49, "$20.49"], [0, "$0"], [-12.5, "-$12.50"], [29.999, "$30"]])("%s is %s", (amount, text) => {
    expect(formatDollars(amount)).toBe(text);
  });
});

describe("cash in hand", () => {
  test.each(["Cash", "cash ", "Wallet", "Cash on me", "Cash on hand", "Pocket cash", "My wallet"])("%s goes in the wallet", (name) => {
    expect(isInHand({ name })).toBe(true);
  });
  // These have "cash" in the name and are still a bank or a card.
  test.each(["Cash App", "Cashback Visa", "Cash Management Account", "Savings", "Google Wallet card"])("%s does not", (name) => {
    expect(isInHand({ name })).toBe(false);
  });
});

describe("what he has and owes", () => {
  const accounts = [
    { name: "First Bank", type: "checking", balance: 100 },
    { name: "Rainy day", type: "savings", balance: 50 },
    { name: "Cash", type: "other", balance: 40 },
    { name: "Index fund", type: "investment", balance: 500 },
    { name: "Gift card", type: "other", balance: 25 },
    { name: "Student loan", type: "debt", balance: 1000 },
  ] as const;

  test("keeps the bank and the wallet apart", () => {
    expect(addUp(accounts)).toEqual({ bank: 150, inHand: 40, invested: 500, other: 25, owed: 1000, worth: -285 });
  });

  test("cash counts once, whatever type it was saved as", () => {
    expect(addUp([{ name: "Cash", type: "checking", balance: 40 }])).toEqual({ bank: 0, inHand: 40, invested: 0, other: 0, owed: 0, worth: 40 });
  });

  test("owing cash is still owing", () => {
    expect(addUp([{ name: "Cash", type: "debt", balance: 40 }])).toMatchObject({ inHand: 0, owed: 40, worth: -40 });
  });
});

describe("how full a ring is", () => {
  test.each([[30, 60, 0.5], [30, 20, 1], [-5, 20, 0], [0, 0, 0], [5, 0, 0]])("%d of %d", (part, whole, full) => {
    expect(share(part, whole)).toBe(full);
  });
});

describe("connected banks beside the cards he typed", () => {
  const typed = (name: string, type: "checking" | "debt" | "other", balance: number) => ({ _id: name, name, type, balance, updatedAt: 1 });
  const live = (key: string, bank: string, name: string, balance: number, type: "checking" | "debt" | "savings", over = {}) => ({ key, bank, name, balance, at: 9, type, ...over });

  test("a connected bank takes over from the card he typed for it", () => {
    const all = withLive([typed("First Bank", "checking", 138), typed("Third Bank", "checking", 7), typed("Cash", "other", 60)], [live("a", "First Bank", "Checking", 726.36, "checking"), live("b", "First Bank", "Savings", 50, "savings")]);
    expect(all.map((a) => [a.name, a.balance, a.updatedAt, !!a.live])).toEqual([
      ["First Bank Checking", 726.36, 9, true],
      ["First Bank Savings", 50, 9, true],
      ["Third Bank", 7, 1, false],
      ["Cash", 60, 1, false],
    ]);
    expect(addUp(all)).toMatchObject({ bank: 783.36, inHand: 60 });
  });

  test("what is owed counts as owed, however the bank writes it", () => {
    const all = withLive([typed("First Bank", "debt", 900)], [live("a", "First Bank", "Travel Card", -512, "debt"), live("b", "Second Bank", "Student Loan", 1000, "debt")]);
    expect(all.map((a) => a.balance)).toEqual([512, 1000]);
    expect(addUp(all)).toMatchObject({ owed: 1512, worth: -1512 });
  });

  test("a hidden account is left out, and the typed card stays", () => {
    expect(withLive([typed("First Bank", "checking", 138)], [live("a", "First Bank", "Checking", 5, "checking", { off: true })]).map((a) => a.balance)).toEqual([138]);
  });

  test("with nothing connected nothing changes", () => {
    const mine = [typed("First Bank", "checking", 138)];
    expect(withLive(mine, [])).toEqual(mine);
  });
});

describe("what the Bank says about the connection", () => {
  const now = new Date(2026, 11, 23, 15).getTime();
  const DAY = 86_400_000;

  test("the first thing that needs him, or nothing", () => {
    expect(bankTrouble(null, now)).toBeNull();
    expect(bankTrouble({ checkedAt: now - DAY, connectedAt: 1, problems: [] }, now)).toBeNull();
    expect(bankTrouble({ checkedAt: now, connectedAt: 1, problems: ["First Bank needs you to sign in again.", "Two"] }, now)).toBe("First Bank needs you to sign in again.");
  });

  test("three days of silence is worth a word", () => {
    expect(bankTrouble({ checkedAt: now - 3.5 * DAY, connectedAt: 1, problems: [] }, now)).toBe("SimpleFIN hasn't answered since Dec 20.");
    expect(bankTrouble({ connectedAt: now - 3.5 * DAY, problems: [] }, now)).toBe("SimpleFIN hasn't answered since Dec 20.");
  });
});

describe("which accounts get a card", () => {
  const a = (name: string, balance: number, type: "checking" | "savings" | "investment" | "debt" | "other" = "checking") => ({ name, balance, type });
  const names = (list: { name: string }[]) => list.map((x) => x.name);

  test("empty ones get a line instead, in the order they came", () => {
    const { cards, empty } = splitEmpty([a("One", 5), a("Two", 0), a("Loan", 0, "debt"), a("Three", -3), a("Four", 0, "savings")]);
    expect(names(cards)).toEqual(["One", "Three"]);
    expect(names(empty)).toEqual(["Two", "Four"]);
  });

  test("cash keeps its card, so it can be filled in", () => {
    expect(names(splitEmpty([a("One", 5), a("Cash", 0, "other")]).cards)).toEqual(["One", "Cash"]);
  });

  test("when they are all empty, they all get a card", () => {
    expect(splitEmpty([a("One", 0), a("Two", 0)])).toEqual({ cards: [a("One", 0), a("Two", 0)], empty: [] });
    expect(splitEmpty([a("Loan", 9, "debt")])).toEqual({ cards: [], empty: [] });
  });

  test.each([[1540.71, "$1,541"], [36.2, "$36"], [0.75, "$0.75"], [9.5, "$9.50"], [5, "$5"], [0, "$0"], [-3.2, "-$3.20"], [-40.4, "-$40"]])("%s reads %s", (n, says) => {
    expect(cardAmount(n)).toBe(says);
  });
});

describe("connected, with nothing in yet", () => {
  const now = 1_800_000_000_000, MIN = 60_000;
  test("says they are on their way, then that it is taking long", () => {
    expect(waitingText({ connectedAt: now - 2 * MIN, problems: [] }, now)).toMatch(/on their way/);
    expect(waitingText({ connectedAt: now - 11 * MIN, problems: [] }, now)).toMatch(/hasn't sent/);
  });
  test("and nothing once they came, or when something needs him", () => {
    expect(waitingText({ connectedAt: now, checkedAt: now, problems: [] }, now)).toBeNull();
    expect(waitingText({ connectedAt: now, problems: ["First Bank needs you to sign in again."] }, now)).toBeNull();
    expect(waitingText(null, now)).toBeNull();
  });
});

describe("the name on a card", () => {
  const live = (name: string, type: "checking" | "savings" | "debt", over = {}) => withLive([], [{ key: "a", bank: "First Bank", name, balance: 1, at: 9, type, ...over }])[0];
  test.each([
    ["Checking", "checking", "First Bank"],
    ["First Bank Savings Account", "savings", "First Bank"],
    ["360 Checking", "checking", "First Bank 360"],
    // The kind under it says something else, so the word stays.
    ["Checking", "savings", "First Bank Checking"],
    ["Checking Plus", "checking", "First Bank Checking Plus"],
  ] as const)("%s (%s) is %s", (name, type, says) => {
    expect(cardName(live(name, type))).toBe(says);
  });

  test("his own words are left alone", () => {
    expect(cardName(live("Checking", "checking", { label: "Rent checking" }))).toBe("Rent checking");
    expect(cardName({ _id: "x", name: "Chase Checking", type: "checking", balance: 1, updatedAt: 1 } as never)).toBe("Chase Checking");
    expect(cardName(live("Checking", "checking", { bank: "Savings" }))).toBe("Savings");
  });
});

describe("when a balance is from", () => {
  const now = new Date(2026, 11, 23, 15, 0).getTime();
  test.each([
    [new Date(2026, 11, 23, 7, 17), "Today"],
    [new Date(2026, 11, 22, 23, 59), "Yesterday"],
    [new Date(2026, 2, 14), "Mar 14"],
    [new Date(2025, 11, 30), "Dec 2025"],
    [new Date(2026, 11, 24), "Today"],
  ])("%s", (at, says) => {
    expect(asOf(at.getTime(), now)).toBe(says);
  });
});

describe("how old the bank's own balances are", () => {
  const now = new Date(2030, 4, 20, 15).getTime();
  const at = (day: number, hour = 9) => new Date(2030, 4, day, hour, 5).getTime();

  test("is said with the day and the time", () => {
    expect(balancesFrom([{ at: at(20) }], now)).toBe("Balances from today, 9:05 AM");
    expect(balancesFrom([{ at: at(19) }, { at: at(19) + 20_000 }], now)).toBe("Balances from yesterday, 9:05 AM");
    expect(balancesFrom([{ at: at(12) }], now)).toBe("Balances from May 12, 9:05 AM");
  });

  test("goes by the oldest one when they differ", () => {
    expect(balancesFrom([{ at: at(20) }, { at: at(18) }], now)).toBe("Oldest balance from May 18, 9:05 AM");
  });

  test("leaves out what he typed or hid", () => {
    expect(balancesFrom([{ at: at(19) }, { at: at(20), byHand: true }, { at: at(2), off: true }], now)).toBe("Balances from yesterday, 9:05 AM");
    expect(balancesFrom([{ at: at(20), byHand: true }], now)).toBeNull();
    expect(balancesFrom([], now)).toBeNull();
  });
});
