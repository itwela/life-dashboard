import { describe, expect, test } from "vitest";
import { bareTitle, hoursIn, moneyOf, named, ownTime, sameThing, timeOf, withTime } from "../convex/calendarLogic";
import { msAt, nowIn, repeatDays, sayDay } from "../convex/lib/when";

describe("what day and time it is for him", () => {
  test("goes by where he is, not by where the server is", () => {
    const at = Date.parse("2030-01-02T03:30:00Z");
    expect(nowIn("America/New_York", at)).toEqual({ day: "2030-01-01", time: "22:30", weekday: "Tuesday", zone: "America/New_York", label: "ET" });
    expect(nowIn("America/Los_Angeles", at)).toMatchObject({ day: "2030-01-01", time: "19:30", label: "PT" });
    expect(nowIn("Asia/Tokyo", at)).toMatchObject({ day: "2030-01-02", time: "12:30", label: "GMT+9" });
  });

  test("midnight is 00:00, and a place that doesn't exist means home", () => {
    expect(nowIn("America/New_York", Date.parse("2030-01-02T05:00:00Z"))).toMatchObject({ day: "2030-01-02", time: "00:00" });
    for (const zone of ["", "Not/AZone", undefined]) expect(nowIn(zone, Date.parse("2030-01-02T17:00:00Z"))).toMatchObject({ zone: "America/New_York", time: "12:00" });
  });
});

describe("a time on his clock", () => {
  test("is the same moment in summer and winter", () => {
    expect(msAt("2030-01-15", 12 * 60, "America/New_York")).toBe(Date.parse("2030-01-15T12:00:00-05:00"));
    expect(msAt("2030-07-15", 0, "America/New_York")).toBe(Date.parse("2030-07-15T00:00:00-04:00"));
    expect(msAt("2030-07-15", 0, "Asia/Tokyo")).toBe(Date.parse("2030-07-15T00:00:00+09:00"));
  });

  test("is right on the days the clocks change", () => {
    // In New York they go forward on March 10, 2030 and back on November 3, 2030, at 2 AM.
    for (const [day, midnight, noon] of [["2030-03-10", "-05:00", "-04:00"], ["2030-11-03", "-04:00", "-05:00"]]) {
      expect(msAt(day, 0, "America/New_York")).toBe(Date.parse(`${day}T00:00:00${midnight}`));
      expect(msAt(day, 12 * 60, "America/New_York")).toBe(Date.parse(`${day}T12:00:00${noon}`));
    }
  });
});

describe("saying a day", () => {
  test("has the year only when it isn't this one", () => {
    expect(sayDay("2030-05-20", "2030-01-01")).toBe("Mon May 20");
    expect(sayDay("2031-01-05", "2030-12-24")).toBe("Sun Jan 5, 2031");
  });
});

describe("something that repeats", () => {
  test("every week, on the days given, up to and with the last one", () => {
    // 2030-01-01 is a Tuesday.
    expect(repeatDays("2030-01-01", { every: "week", until: "2030-01-22" })).toEqual(["2030-01-01", "2030-01-08", "2030-01-15", "2030-01-22"]);
    expect(repeatDays("2030-01-01", { every: "week", on: ["mon", "wed"], until: "2030-01-10" })).toEqual(["2030-01-02", "2030-01-07", "2030-01-09"]);
    expect(repeatDays("2030-01-01", { every: "week", step: 2, until: "2030-02-01" })).toEqual(["2030-01-01", "2030-01-15", "2030-01-29"]);
    expect(repeatDays("2030-01-01", { every: "week", step: 2, on: ["tue", "thu"], until: "2030-01-20" })).toEqual(["2030-01-01", "2030-01-03", "2030-01-15", "2030-01-17"]);
  });

  test("every day, month and year", () => {
    expect(repeatDays("2030-02-27", { every: "day", until: "2030-03-02" })).toEqual(["2030-02-27", "2030-02-28", "2030-03-01", "2030-03-02"]);
    expect(repeatDays("2030-01-05", { every: "month", until: "2030-04-30" })).toEqual(["2030-01-05", "2030-02-05", "2030-03-05", "2030-04-05"]);
    expect(repeatDays("2028-02-29", { every: "year", until: "2030-12-31" })).toEqual(["2028-02-29", "2029-02-28", "2030-02-28"]);
  });

  test("the 31st is the last day of a shorter month, and goes back to the 31st after", () => {
    expect(repeatDays("2030-01-31", { every: "month", until: "2030-05-01" })).toEqual(["2030-01-31", "2030-02-28", "2030-03-31", "2030-04-30"]);
  });

  test("goes on for a year when no end is given, and five when it is once a year", () => {
    const weekly = repeatDays("2030-01-01", { every: "week" });
    expect([weekly.length, weekly.at(-1)]).toEqual([53, "2030-12-31"]);
    expect(repeatDays("2030-03-03", { every: "month" }).at(-1)).toBe("2031-02-03");
    expect(repeatDays("2030-03-03", { every: "year" })).toEqual(["2030-03-03", "2031-03-03", "2032-03-03", "2033-03-03", "2034-03-03"]);
  });
});

test("one that goes on until the end of time still stops", () => {
  expect(repeatDays("9999-12-25", { every: "day", until: "9999-12-31" })).toHaveLength(7);
  for (const every of ["day", "week", "month", "year"] as const) expect(repeatDays("2030-01-01", { every, until: "9999-12-31" }).length).toBeLessThanOrEqual(1_000);
  expect(repeatDays("2030-01-01", { every: "week", on: ["mon", "tue"], until: "9999-12-31" }).length).toBeLessThanOrEqual(1_001);
});

describe("a time in a title", () => {
  test("is written the way the rest of the calendar is, and reads back the same", () => {
    const cases: [number, number | undefined, string, number | null][] = [
      [13 * 60, undefined, "🤝 Meeting, 1:00 PM ET", null],
      [17 * 60, 23 * 60, "🤝 Meeting, 5:00–11:00 PM ET", 6],
      [9 * 60 + 30, 13 * 60, "🤝 Meeting, 9:30 AM–1:00 PM ET", 3.5],
      [0, 60, "🤝 Meeting, 12:00–1:00 AM ET", 1],
      [12 * 60, 14 * 60, "🤝 Meeting, 12:00–2:00 PM ET", 2],
      [22 * 60, 26 * 60, "🤝 Meeting, 10:00 PM–2:00 AM ET", 4],
    ];
    for (const [start, end, title, hours] of cases) {
      expect(withTime("🤝 Meeting", { start, end }, "ET")).toBe(title);
      expect(timeOf({ title })).toEqual({ start, end });
      expect(hoursIn(title)).toBe(hours);
      expect(bareTitle(title)).toBe("🤝 Meeting");
    }
  });

  test("replaces the one that was there, wherever it was", () => {
    const at = { start: 15 * 60, end: 16 * 60 };
    expect(withTime("🤝 Meeting, 1:00 PM ET", at, "ET")).toBe("🤝 Meeting, 3:00–4:00 PM ET");
    expect(withTime("Pottery shift (11:30am-4pm)", at, "ET")).toBe("Pottery shift, 3:00–4:00 PM ET");
    expect(withTime("📚 Study, 10:00–11:00 AM ET (paper due Oct 12)", at, "ET")).toBe("📚 Study, 3:00–4:00 PM ET (paper due Oct 12)");
    expect(withTime("🤝 Meeting, 1:00 PM ET", null, "ET")).toBe("🤝 Meeting");
    expect(withTime("📚 Study, 10:00–11:00 AM ET (paper due Oct 12)", null, "ET")).toBe("📚 Study (paper due Oct 12)");
    expect(withTime("Read pages 5-9", null, "ET")).toBe("Read pages 5-9");
  });

  test("a range with a plain dash is a time too", () => {
    for (const [title, bare] of [["Call with Sam — 8:00-8:30 AM", "Call with Sam"], ["Pottery shift 5-9:30pm", "Pottery shift"], ["Pottery shift 2-7pm", "Pottery shift"]]) {
      expect(bareTitle(title)).toBe(bare);
      expect(withTime(title, { start: 15 * 60 }, "ET")).toBe(`${bare}, 3:00 PM ET`);
    }
    expect(bareTitle("Read chapters 5-9")).toBe("Read chapters 5-9");
  });

  test("a title that starts with its time gets it at the end instead", () => {
    expect(withTime("3:30–4:00 PM — Interview — Sam", { start: 15 * 60 }, "ET")).toBe("Interview — Sam, 3:00 PM ET");
    expect(withTime("10 AM — Cancel the trial", null, "ET")).toBe("Cancel the trial");
  });

  test("in every place he could be, it is written so that it reads back", () => {
    for (const zone of ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "America/Puerto_Rico", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney", "America/Sao_Paulo", "UTC"]) {
      for (const at of ["2030-01-15T12:00:00Z", "2030-07-15T12:00:00Z"]) {
        const { label } = nowIn(zone, Date.parse(at));
        const title = withTime("🍜 Lunch", { start: 14 * 60, end: 15 * 60 }, label);
        expect([zone, bareTitle(title), timeOf({ title })]).toEqual([zone, "🍜 Lunch", { start: 14 * 60, end: 15 * 60 }]);
        expect(withTime(title, { start: 16 * 60 }, label)).toBe(`🍜 Lunch, 4:00 PM ${label}`);
      }
    }
  });

  test("a word after the time isn't a place", () => {
    for (const [title, moved] of [["🎤 Choir 5 PM Mt. Zion", "🎤 Choir, 6:00 PM ET Mt. Zion"], ["🍝 Dinner 5 PM at Luigi's", "🍝 Dinner, 6:00 PM ET at Luigi's"], ["🚌 Bus 5 PM Pt. Lookout", "🚌 Bus, 6:00 PM ET Pt. Lookout"], ["☕ Cafe 9:30-10:15 am downtown", "☕ Cafe, 6:00 PM ET downtown"]]) {
      expect(bareTitle(title)).toBe(title);
      expect(withTime(title, { start: 18 * 60 }, "ET")).toBe(moved);
    }
    // However he types his own.
    for (const title of ["🤝 Call 5pm et", "🤝 Call At 5PM EST", "🤝 Call, From 5 To 6 pm Est"]) expect(bareTitle(title)).toBe("🤝 Call");
  });

  test("away from home it says so, and still comes off", () => {
    expect(withTime("Lunch", { start: 720 }, "PT")).toBe("Lunch, 12:00 PM PT");
    expect(bareTitle("Lunch, 12:00 PM PT")).toBe("Lunch");
  });
});

describe("a title with more than one time in it", () => {
  const both: [title: string, start: number, end: number | undefined, moved: string][] = [
    ["☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)", 17 * 60, 23 * 60, "☕ Cafe shift, 9:00 AM ET (break 6:45–7:00 PM)"],
    ["☕ Cafe shift (break 6:45–7:00 PM), 5:00–11:00 PM ET", 17 * 60, 23 * 60, "☕ Cafe shift (break 6:45–7:00 PM), 9:00 AM ET"],
    ["✈️ Flight to Lisbon, 7:45 AM ET, lands 8:20 PM", 7 * 60 + 45, undefined, "✈️ Flight to Lisbon, 9:00 AM ET, lands 8:20 PM"],
    ["✈️ Flight to Lisbon, departs 7:45 AM, arrives 8:20 PM ET (conf. AB1CD2)", 7 * 60 + 45, undefined, "✈️ Flight to Lisbon, departs, 9:00 AM ET, arrives 8:20 PM ET (conf. AB1CD2)"],
    ["🎭 Rehearsal for the 7 PM show, 3:00 PM ET", 15 * 60, undefined, "🎭 Rehearsal for the 7 PM show, 9:00 AM ET"],
    ["📚 Essay, 1:00–1:30 PM ET (due Fri Jun 7, 5:00 PM ET)", 13 * 60, 13 * 60 + 30, "📚 Essay, 9:00 AM ET (due Fri Jun 7, 5:00 PM ET)"],
    ["🎬 Glass Harbor (7 PM, doors 6:30 PM)", 19 * 60, undefined, "🎬 Glass Harbor, 9:00 AM ET, doors 6:30 PM)"],
  ];

  test("its own is the one that stands apart, and only that one moves", () => {
    for (const [title, start, end, moved] of both.slice(0, 6)) {
      expect([title, timeOf({ title })]).toEqual([title, { start, end }]);
      expect(withTime(title, { start: 9 * 60 }, "ET")).toBe(moved);
      expect(timeOf({ title: moved })).toEqual({ start: 9 * 60, end: undefined });
    }
    expect(timeOf({ title: both[6][0] })).toEqual({ start: 19 * 60, end: undefined });
  });

  test("the time of something in it doesn't count as its own, though it is better than none", () => {
    const title = "☕ Cafe shift (break 6:45–7:00 PM)";
    expect(ownTime(title)).toBeUndefined();
    expect(timeOf({ title })).toEqual({ start: 18 * 60 + 45, end: 19 * 60 });
    expect(withTime(title, null, "ET")).toBe(title);
    expect(withTime(title, { start: 17 * 60, end: 23 * 60 }, "ET")).toBe("☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)");
  });

  test("only its own comes off, and nothing is left hanging", () => {
    for (const title of ["✈️ Flight to Lisbon, 7:45 AM ET, lands 8:20 PM", "☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)"]) expect(bareTitle(title)).toBe(title);
    expect(bareTitle("🎭 Rehearsal for the 7 PM show, 3:00 PM ET")).toBe("🎭 Rehearsal for the 7 PM show");
    expect(withTime("✈️ Flight to Lisbon, 7:45 AM ET, lands 8:20 PM", null, "")).toBe("✈️ Flight to Lisbon, lands 8:20 PM");
  });

  test("a new name keeps the times it has in it, beside when it is", () => {
    const at = { start: 15 * 60 };
    const cases = [
      ["🎭 Rehearsal for the 7 PM show", "🎭 Rehearsal for the 7 PM show, 3:00 PM ET"],
      ["☕ Cafe shift with Jo (break 6:45–7:00 PM)", "☕ Cafe shift with Jo, 3:00 PM ET (break 6:45–7:00 PM)"],
      ["✈️ Flight to Porto, lands 8:20 PM", "✈️ Flight to Porto, 3:00 PM ET, lands 8:20 PM"],
      ["🎭 Rehearsal for the 7 PM show (bring shoes)", "🎭 Rehearsal for the 7 PM show (bring shoes), 3:00 PM ET"],
      // One that stands apart, or says the same, is when it is.
      ["🤝 Meeting with Sam, 2:00 PM", "🤝 Meeting with Sam, 3:00 PM ET"],
      ["🍝 Dinner 3 PM downtown", "🍝 Dinner, 3:00 PM ET downtown"],
      ["🍝 Dinner 4pm", "🍝 Dinner, 3:00 PM ET"],
    ];
    for (const [name, title] of cases) {
      expect(named(name, at, "ET")).toBe(title);
      expect(timeOf({ title })).toEqual({ start: 15 * 60, end: undefined });
    }
    expect(named("🎭 Rehearsal for the 7 PM show", null, "ET")).toBe("🎭 Rehearsal for the 7 PM show");
  });

  test("the end of a longer number isn't a time", () => {
    for (const title of ["🚌 Bus 305 pm route", "🎟️ Raffle, $5pm", "🏫 Room 1205 AM wing"]) {
      expect([title, timeOf({ title }), ownTime(title)]).toEqual([title, null, undefined]);
      expect(withTime(title, { start: 15 * 60 }, "ET")).toBe(`${title}, 3:00 PM ET`);
    }
  });

  test("a shift is paid for its own hours, wherever the break is written", () => {
    const rules = [{ kind: "income" as const, name: "Cafe", match: "cafe shift", per: "hour" as const, amount: 10 }];
    const pay = (title: string, note?: string) => moneyOf({ title, date: "2030-05-22", note }, rules)?.amount;
    expect(pay("☕ Cafe shift, 5:00–11:00 PM ET (break 6:45–7:00 PM)")).toBe(60);
    expect(pay("☕ Cafe shift (break 6:45–7:00 PM), 5:00–11:00 PM ET")).toBe(60);
    // No end yet, so nobody knows. The break doesn't say.
    expect(pay("☕ Cafe shift, 5:00 PM ET (break 6:45–7:00 PM)")).toBeNull();
    expect(pay("☕ Cafe shift, 5:00 PM ET", "5:00-9:00 PM")).toBe(40);
  });
});

describe("whether two titles are the same thing", () => {
  test("whatever the time, the emoji, the case and the dots", () => {
    expect(sameThing("🎳 Bowling with Sam", "bowling with sam, 2:00 PM ET")).toBe(true);
    expect(sameThing("🤝 Dr. Lee: check-up", "Dr Lee check up")).toBe(true);
    expect(sameThing("🏺 Pottery", "🏺 Pottery class")).toBe(false);
    expect(sameThing("🎉", "🎂")).toBe(false);
    expect(sameThing("📚 Study, 10:00–11:00 AM ET (paper due Oct 12)", "Study (paper due Oct 12)")).toBe(true);
    expect(sameThing("🎬 The 5 PM show", "🎬 The 7 PM show")).toBe(false);
  });
});
