import { describe, expect, test } from "vitest";
import { byClock, dayTotals, openFirst, linkName, moneyToSave, signedAmount, splitPrice, timeBeside } from "../components/calendar/logic";

describe("the order of a day", () => {
  const meeting = { title: "Meeting, 11 AM", status: "done" as const };
  const gym = { title: "Gym, 9 AM", outcome: "skipped" as const };
  const titles = (events: { title: string }[]) => events.map((e) => e.title);

  test("goes by the clock, then the ones with no time", () => {
    expect(titles(byClock([{ title: "Wash the car" }, { title: "Shift, 5:00–11:00 PM" }, { title: "Lunch, 1 PM" }, { title: "Call Sam" }, { title: "Meeting, 11:00 AM–12:30 PM" }])))
      .toEqual(["Meeting, 11:00 AM–12:30 PM", "Lunch, 1 PM", "Shift, 5:00–11:00 PM", "Call Sam", "Wash the car"]);
  });

  test("stays put when something is marked", () => {
    expect(titles(byClock([{ title: "Shift, 5 PM" }, meeting, gym]))).toEqual(["Gym, 9 AM", "Meeting, 11 AM", "Shift, 5 PM"]);
  });

  test("where only a few fit, anything settled goes last", () => {
    expect(titles(openFirst([meeting, gym, { title: "Read", status: "in_progress" as const }, { title: "Shift, 5 PM" }])))
      .toEqual(["Shift, 5 PM", "Read", "Gym, 9 AM", "Meeting, 11 AM"]);
  });
});

describe("the time beside a title", () => {
  test.each([
    [{ title: "Shift, 5:00–11:00 PM ET" }, "5:00 – 11:00 pm"],
    [{ title: "Meeting, 11:00 AM–12:30 PM ET" }, "11:00 am – 12:30 pm"],
    [{ title: "Consultation, 1:00 PM ET" }, "1:00 pm"],
    [{ title: "Late shift, 8 PM–1 AM" }, "8:00 pm – 1:00 am"],
    [{ title: "Dinner", startTime: "18:30" }, "6:30 pm"],
    [{ title: "Dinner" }, ""],
    // The title already says it.
    [{ title: "Doors at 5 PM for the show" }, ""],
  ])("%o", (event, text) => expect(timeBeside(event)).toBe(text));
});

describe("money on a card", () => {
  test("says which way it goes", () => {
    expect(signedAmount({ kind: "income", amount: 84 })).toBe("+$84");
    expect(signedAmount({ kind: "charge", amount: 20.49 })).toBe("−$20.49");
    expect(signedAmount({ kind: "charge", amount: null })).toBe("");
  });

  test("drops the cents where there is no room", () => {
    expect(signedAmount({ kind: "charge", amount: 1020.49 }, true)).toBe("−$1,020");
  });
});

describe("a day's money", () => {
  test("adds up what counts, in before out", () => {
    const item = (kind: "income" | "charge", amount: number | null, counts = true) => ({ kind, amount, counts, name: "" });
    expect(dayTotals([item("charge", 5), null, item("income", 84), item("income", 20.5), item("income", 60, false), item("charge", null)]))
      .toEqual([{ kind: "income", amount: 104.5 }, { kind: "charge", amount: 5 }]);
    expect(dayTotals([null, item("charge", null), item("income", 60, false)])).toEqual([]);
  });
});

describe("saying what an item is", () => {
  test("an amount is kept with its kind", () => {
    expect(moneyToSave("income", "$1,200", null)).toEqual({ kind: "income", amount: 1200 });
    expect(moneyToSave("charge", "9.99", "charge")).toEqual({ kind: "charge", amount: 9.99 });
  });

  test("with no amount, a job or a bill goes back to working it out", () => {
    expect(moneyToSave("income", "", "income")).toBeNull();
    expect(moneyToSave("charge", " ", null)).toEqual({ kind: "charge" });
    expect(moneyToSave("charge", "", "income")).toEqual({ kind: "charge" });
  });

  test("a plain event has none, even when its title matches a job", () => {
    expect(moneyToSave("event", "", null)).toBeNull();
    expect(moneyToSave("event", "50", "income")).toEqual({ kind: "none" });
  });

  test("anything that is not an amount is not saved", () => {
    expect(moneyToSave("income", "a lot", null)).toBe("invalid");
    expect(moneyToSave("charge", "-5", null)).toBe("invalid");
  });
});

describe("an amount typed with a new item", () => {
  test.each([
    ["Logo job $200", { title: "Logo job", amount: 200 }],
    ["$1,045.50 rent", { title: "rent", amount: 1045.5 }],
    ["Phone bill, $45, due today", { title: "Phone bill, due today", amount: 45 }],
    ["Logo job", { title: "Logo job" }],
    ["$20", { title: "", amount: 20 }],
    ["iPhone 17 case", { title: "iPhone 17 case" }],
  ])("%s", (text, parts) => expect(splitPrice(text)).toEqual(parts));
});

describe("a link's button", () => {
  test.each([
    ["https://meet.google.com/abc-defg-hij", "Join Google Meet"],
    ["https://us02web.zoom.us/j/123", "Join Zoom"],
    ["https://teams.microsoft.com/l/meetup-join/1", "Join Teams"],
    ["https://www.example.com/a?b=c", "Open example.com"],
    ["https://notzoom.us.example.com/", "Open notzoom.us.example.com"],
    ["javascript:alert(1)", null],
    ["not a link", null],
    [undefined, null],
  ])("%s", (link, name) => expect(linkName(link)).toBe(name));
});
