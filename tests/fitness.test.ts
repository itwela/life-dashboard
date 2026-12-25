import { describe, expect, test } from "vitest";
import { inARow, kindOf, planned, sessionsOf, thisWeek, weeksWith, workoutWindow } from "../app/dashboard/components/fitness/logic";

// 2026-12-23 is a Wednesday. The plan is Monday, Wednesday, Friday.
const today = "2026-12-23";
const plan = [1, 3, 5];

describe("what kind of workout it was", () => {
  test("goes by the name, and lifting is the default", () => {
    expect(["running", "Basketball at the gym", "HIIT", "cardio", "Long walk"].map(kindOf)).toEqual(Array(5).fill("cardio"));
    expect(["strength", "Full Body", "Chest / Triceps + Core", "Barbell rows", "Monday", "other"].map(kindOf)).toEqual(Array(6).fill("strength"));
    expect(kindOf("yoga")).toBe("stretch");
  });

  test("sports and anything else that gets you moving count as cardio", () => {
    for (const name of ["Ice skating", "skated", "Soccer", "pickup football", "Tennis", "Dance class", "Skiing", "Jump rope", "Stairs", "Elliptical"]) {
      expect([name, kindOf(name)]).toEqual([name, "cardio"]);
    }
  });
});

describe("one list of sessions", () => {
  test("puts what was logged here and in FuelLog together, newest first", () => {
    const here = [{ date: new Date("2026-12-22T18:00:00").getTime(), exerciseType: "running", duration: 30, notes: "Easy" }];
    const fuel = [{ day: "2026-12-23", name: "Full Body", exercises: 7, minutes: null }, { day: "2026-12-01", name: "Legs", exercises: 1, minutes: 45 }];
    expect(sessionsOf(here, fuel)).toEqual([
      { day: "2026-12-23", name: "Full Body", detail: "7 exercises", kind: "strength" },
      { day: "2026-12-22", name: "Running", detail: "30 min, Easy", kind: "cardio" },
      { day: "2026-12-01", name: "Legs", detail: "1 exercise, 45 min", kind: "strength" },
    ]);
  });
});

describe("a workout with no minutes written down", () => {
  test("says nothing about minutes, and its name starts with a capital", () => {
    const at = new Date("2026-12-22T18:00:00").getTime();
    expect(sessionsOf([{ date: at, exerciseType: "pickleball", duration: 0, notes: "Two sets" }], [])).toEqual([
      { day: "2026-12-22", name: "Pickleball", detail: "Two sets", kind: "cardio" },
    ]);
    expect(sessionsOf([{ date: at, exerciseType: "strength", duration: 0 }], [])[0].detail).toBe("");
  });
});

describe("the last few weeks", () => {
  test("a week counts once, however many days it had, and the newest is last", () => {
    expect(weeksWith(["2026-12-23", "2026-12-20", "2026-12-16", "2026-11-26", "2026-11-25"], today)).toEqual([true, false, true, true]);
    expect(weeksWith([], today)).toEqual([false, false, false, false]);
  });
});

describe("this week", () => {
  test("starts on Sunday and counts each day once", () => {
    expect(thisWeek(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-21"], today)).toBe(2);
    expect(thisWeek(["2026-12-20"], "2026-12-20")).toBe(1);
  });
});

describe("the plan", () => {
  test("lists the planned days around today", () => {
    expect(planned(plan, today, -6, 7)).toEqual(["2026-12-18", "2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30"]);
  });

  test("still lists them across a new year", () => {
    expect(planned(plan, "2027-01-02", -3, 3)).toEqual(["2026-12-30", "2027-01-01", "2027-01-04"]);
  });

  test("counts planned days done in a row, and today only once it is done", () => {
    const done = ["2026-12-21", "2026-12-18", "2026-12-14"];
    expect(inARow(plan, today, done)).toBe(2);
    expect(inARow(plan, today, [today, ...done])).toBe(3);
    expect(inARow(plan, today, ["2026-12-18"])).toBe(0);
    expect(inARow([], today, done)).toBe(0);
  });
});

describe("the workout window", () => {
  const at = (h: number, m = 0) => h * 60 + m;
  const base = { plan, today, now: at(15), done: [] as string[], missed: [] as string[] };

  test("on a planned day it is open, and runs down to midnight", () => {
    expect(workoutWindow(base)).toEqual({ state: "open", left: 0.5, minutes: 540, next: "2026-12-25" });
    expect(workoutWindow({ ...base, now: at(5) })).toMatchObject({ state: "open", left: 1 });
  });

  test("it closes once the workout is in, or marked as missed", () => {
    expect(workoutWindow({ ...base, done: [today] })).toMatchObject({ state: "done", left: 1 });
    expect(workoutWindow({ ...base, missed: [today] })).toMatchObject({ state: "missed", left: 0, next: "2026-12-25" });
  });

  test("on a day off it says when the next one is", () => {
    expect(workoutWindow({ ...base, today: "2026-12-26" })).toEqual({ state: "rest", left: 0, minutes: 0, next: "2026-12-28" });
    expect(workoutWindow({ ...base, plan: [] })).toMatchObject({ state: "rest", next: null });
  });
});
