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
import { MoneyShown } from "../components/money/Money";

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
const draw = (shown: boolean, what: ReactNode) =>
  words(renderToStaticMarkup(h(ConvexProvider, { client }, h(MoneyShown.Provider, { value: { shown, toggle: () => {} } }, what))));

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
