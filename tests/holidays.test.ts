import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { holidayOn, holidaysOf } from "../convex/holidays";

const on = (year: number) => Object.fromEntries(holidaysOf(year).map((h) => [h.id, h.date.slice(5)]));

test("the ones that move land on the right day", () => {
  expect(on(2026)).toMatchObject({ "mlk-day": "01-19", "presidents-day": "02-16", easter: "04-05", "mothers-day": "05-10", "memorial-day": "05-25", "fathers-day": "06-21", "labor-day": "09-07", "indigenous-peoples-day": "10-12", thanksgiving: "11-26" });
  expect(on(2027)).toMatchObject({ "mlk-day": "01-18", "presidents-day": "02-15", easter: "03-28", "mothers-day": "05-09", "memorial-day": "05-31", "fathers-day": "06-20", "labor-day": "09-06", "indigenous-peoples-day": "10-11", thanksgiving: "11-25" });
});

test("Easter is right in its earliest, latest and leap years", () => {
  expect([2008, 2011, 2024, 2028, 2030, 2038].map((y) => on(y).easter)).toEqual(["03-23", "04-24", "03-31", "04-16", "04-21", "04-25"]);
});

test("a day is asked for by its date", () => {
  expect(holidayOn("2027-01-01")).toMatchObject({ name: "New Year's Day" });
  expect(holidayOn("2027-01-02")).toBeUndefined();
});

test("two on one day are both named", () => {
  expect(holidayOn("2033-06-19")).toMatchObject({ name: "Juneteenth and Father's Day", id: "juneteenth" });
});

test("each has its photo in both sizes, and there are no spare ones", () => {
  expect(readdirSync("public/holidays").sort()).toEqual(holidaysOf(2026).flatMap((h) => [`${h.id}-l.webp`, `${h.id}-s.webp`]).sort());
});
