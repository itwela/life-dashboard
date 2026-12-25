// @vitest-environment node
import { createElement as h, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { describe, expect, test } from "vitest";
import FinancesSection from "../app/dashboard/components/FinancesSection";
import { BanksDialog, LiveForm } from "../app/dashboard/components/bank/Banks";
import Goals from "../app/dashboard/components/bank/Goals";
import MoneyFlow from "../app/dashboard/components/bank/MoneyFlow";
import { withLive } from "../app/dashboard/components/bank/logic";
import { BankWidget, GoalWidget } from "../app/dashboard/os/widgets";
import type { HomeData } from "../app/dashboard/os/types";
import { eyeFor, MoneyShown, type Eye } from "../components/money/Money";

// Every number here is made up, and none of them turns up anywhere else on the page.
const NOW = Date.parse("2030-05-20T15:00:00Z");
const today = "2030-05-20";
const typed = [
  { _id: "a1", _creationTime: 0, name: "Cash", type: "other", balance: 61.5, updatedAt: NOW },
  { _id: "a2", _creationTime: 0, name: "Coins", type: "investment", investmentType: "crypto", balance: 7311, updatedAt: NOW },
  { _id: "a3", _creationTime: 0, name: "Class loan", type: "debt", balance: 9444, updatedAt: NOW },
];
const live = [
  { key: "k1", bank: "First Bank", name: "Checking", type: "checking", balance: 3222.81, at: NOW },
  { key: "k2", bank: "First Bank", name: "Credit Card", type: "debt", balance: -655, at: NOW },
];
const banks = { connectedAt: NOW, checkedAt: NOW, problems: [], lost: undefined, skipped: [], accounts: live };
const goals = [
  { _id: "g1", _creationTime: 0, name: "Class loan", current: 1833, target: 8900, notes: "Pay $275 a month, then $1,150.75 in June", createdAt: 0, updatedAt: 0 },
  { _id: "g2", _creationTime: 0, name: "Pottery wheel", current: 47, notes: "Kiln later", createdAt: 0, updatedAt: 0 },
];
const events = [
  { _id: "e1", _creationTime: 0, title: "Pottery class, 9 AM", date: "2030-05-06", status: "done", money: { kind: "income", amount: 1417 } },
  { _id: "e2", _creationTime: 0, title: "Studio rent", date: "2030-05-28", money: { kind: "charge", amount: 583 } },
];
const rules = [
  { _id: "r1", _creationTime: 0, kind: "income", name: "Pottery", match: "pottery", amount: 1417, per: "item", createdAt: 0 },
  { _id: "r2", _creationTime: 0, kind: "charge", name: "Studio", match: "studio", amount: 583, per: "item", createdAt: 0 },
];
const AMOUNTS = ["61.5", "7,311", "9,444", "3,222", "3,223", "655", "1,833", "8,900", "7,067", "275", "1,150", "47", "1,417", "583", "834"];

const nothing = async () => undefined;
const loose = (props: unknown) => props as never;
const client = new ConvexReactClient("https://example.convex.cloud");
/** The words on the page with every label and tooltip, without the numbers that only draw things. */
const words = (page: string) => page.replace(/<svg[^]*?<\/svg>/g, "").replace(/ (style|class|aria-valuenow|aria-valuemin|aria-valuemax)="[^"]*"/g, "");
/** With every amount showing, none, or only what these eyes have been pressed for. */
const draw = (shown: boolean | string[], what: ReactNode) =>
  words(renderToStaticMarkup(h(ConvexProvider, { client }, h(MoneyShown.Provider, { value: eyeFor(Array.isArray(shown) ? shown : shown ? [""] : [], () => {}) }, what))));

const bankPage = h(FinancesSection, loose({
  accounts: withLive(typed as never, live as never), typed, banks, now: NOW, financeFiles: [],
  setAccountRemoved: nothing, takenOff: () => {}, upsertAccount: nothing, generateUploadUrl: nothing, saveFinanceFile: nothing, deleteFinanceFile: nothing,
  goals: h(Goals, loose({ goals, addSavingsGoal: nothing, updateSavingsGoal: nothing, deleteSavingsGoal: nothing })),
  money: h(MoneyFlow, loose({ events, rules, today, saveRule: nothing, deleteRule: nothing })),
}));
const data = { bank: { inBank: "$3,222.81", cash: "$61.50", owed: "$9,444", editCash: () => {} }, goal: goals[0] } as unknown as HomeData;

const PLACES: Record<string, { what: ReactNode; amounts: string[] }> = {
  "the Bank page": { what: bankPage, amounts: ["7,311", "9,444", "3,223", "655", "1,833", "7,067", "275", "1,150", "1,417", "583"] },
  "the bank card at home": { what: h(BankWidget, { data, open: () => {} }), amounts: ["3,222", "61.5", "9,444"] },
  "the goal at home": { what: h(GoalWidget, { data, open: () => {} }), amounts: ["1,833", "7,067"] },
  "a connected account's form": { what: h(LiveForm, loose({ account: live[0], now: NOW, close: () => {}, takenOff: () => {} })), amounts: ["3,222"] },
  "the list of banks": { what: h(BanksDialog, loose({ banks, typed, now: NOW, close: () => {} }) as ComponentProps<typeof BanksDialog>), amounts: ["3,222", "655"] },
};

describe.each(Object.entries(PLACES))("%s", (_name, { what, amounts }) => {
  test("shows amounts once he asks", () => {
    const page = draw(true, what);
    for (const amount of amounts) expect(page).toContain(amount);
  });

  test("has none anywhere until then, not in a label or a tooltip either", () => {
    const page = draw(false, what);
    expect(page).toContain("••••");
    expect(page).not.toMatch(/\$\s?\d/);
    for (const amount of AMOUNTS) expect(page).not.toContain(amount);
  });
});

test("money starts hidden", () => {
  const page = words(renderToStaticMarkup(h(ConvexProvider, { client }, PLACES["the bank card at home"].what)));
  expect(page).toContain("••••");
  expect(page).not.toMatch(/\$\s?\d/);
});

test("both the bank card at home and the Bank page have the eye", () => {
  for (const place of ["the bank card at home", "the Bank page"]) {
    expect(draw(false, PLACES[place].what)).toContain("Show your money");
    expect(draw(true, PLACES[place].what)).toContain("Hide your money");
  }
});

describe("one card at a time", () => {
  /** The big eye, and what has been pressed so far. */
  function eyes() {
    let pressed: readonly string[] = [];
    return (): Eye => eyeFor(pressed, (change) => { pressed = change(pressed); });
  }

  test("a card's eye shows that card and nothing else, and hides it again", () => {
    const big = eyes();
    big().of("a1").toggle();
    expect([big().shown, big().of("a1").shown, big().of("a2").shown, big().of("a11").shown]).toEqual([false, true, false, false]);
    big().of("a1").toggle();
    expect(big().of("a1").shown).toBe(false);
  });

  test("the big eye shows everything, then hides everything, whatever single cards were doing", () => {
    const big = eyes();
    big().of("a1").toggle();
    big().toggle();
    expect([big().shown, big().of("a1").shown, big().of("a2").shown]).toEqual([true, true, true]);
    big().of("a2").toggle();
    expect([big().shown, big().of("a1").shown, big().of("a2").shown]).toEqual([true, true, false]);
    big().toggle();
    expect([big().shown, big().of("a1").shown, big().of("a2").shown]).toEqual([false, false, false]);
  });

  test("a box shows all its rows, and one row can still show alone", () => {
    const big = eyes();
    const row = (id: string) => big().of("owe").of(id);
    row("a3").toggle();
    expect([big().of("owe").shown, row("a3").shown, row("k2").shown]).toEqual([false, true, false]);
    big().of("owe").toggle();
    expect([big().of("owe").shown, row("a3").shown, row("k2").shown, big().of("a1").shown]).toEqual([true, true, true, false]);
    big().of("owe").toggle();
    expect([row("a3").shown, row("k2").shown]).toEqual([false, false]);
  });

  test("on the Bank page only that card's amount is there", () => {
    const only: Record<string, string[]> = {
      "k1/": ["3,223"],
      "a2/": ["7,311"],
      "owe/k2/": ["655"],
      "g1/": ["1,833", "7,067", "275", "1,150"],
      "g2/": ["47"],
      "owe/": ["9,444", "655"],
    };
    for (const [eye, seen] of Object.entries(only)) {
      const page = draw([eye], bankPage);
      expect([eye, AMOUNTS.filter((amount) => page.includes(amount)).sort()]).toEqual([eye, [...seen].sort()]);
      expect(page).toContain("Show your money");
    }
  });

  test("every card, goal and debt has its own eye, and it says which one it is", () => {
    const page = draw(false, bankPage);
    for (const name of ["First Bank Checking", "Coins", "Class loan", "Pottery wheel", "First Bank Credit Card", "what you owe", "what comes in and goes out"]) {
      expect(page).toContain(`aria-label="Show ${name}"`);
    }
    expect(draw(["k1/"], bankPage)).toContain('aria-label="Hide First Bank Checking"');
    expect(draw(false, PLACES["a connected account's form"].what)).toContain('aria-label="Show First Bank Checking"');
  });

  test("no eye sits inside another button", () => {
    for (const button of draw(false, bankPage).split("<button").slice(1)) expect(button.split("</button>")[0]).not.toContain("<button");
    expect(draw(false, bankPage)).not.toMatch(/<button[^>]*>(?:(?!<\/button>)[^])*<button/);
  });
});
