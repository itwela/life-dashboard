import { describe, expect, test } from "vitest";
import { amount, clock, count, day, fields, flag, list, oneOf, orNone, readInput, text } from "../convex/lib/shape";

const plant = fields(
  { name: text("What it is"), planted: day() },
  { pots: amount("How many", 1, 50), kind: oneOf(["herb", "tree"]), water: clock(), shade: flag("Keep it out of the sun"), note: orNone(text()) },
);
const garden = fields({ plants: list(plant, 1, 3) }, {});
const read = (value: unknown) => garden.read(value, "");

describe("what a tool accepts", () => {
  test("the model is told the same rules that are checked", () => {
    expect(garden.json).toEqual({
      type: "object",
      properties: {
        plants: {
          type: "array", minItems: 1, maxItems: 3,
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "What it is" },
              planted: { type: "string", format: "date", description: "YYYY-MM-DD" },
              pots: { type: "number", description: "How many" },
              kind: { type: "string", enum: ["herb", "tree"] },
              water: { type: "string", description: "HH:MM on a 24 hour clock" },
              shade: { type: "boolean", description: "Keep it out of the sun" },
              note: { type: ["string", "null"] },
            },
            required: ["name", "planted"],
            additionalProperties: false,
          },
        },
      },
      required: ["plants"],
      additionalProperties: false,
    });
  });

  test("what fits comes through, tidied", () => {
    expect(read({ plants: [{ name: "  Basil ", planted: "2030-05-20", pots: 2, kind: "herb", water: "07:05", shade: true, note: null }] })).toEqual({
      plants: [{ name: "Basil", planted: "2030-05-20", pots: 2, kind: "herb", water: 425, shade: true, note: null }],
    });
    expect(read({ plants: [{ name: "Mint", planted: "2030-05-20" }] })).toEqual({ plants: [{ name: "Mint", planted: "2030-05-20" }] });
  });

  test("what doesn't is refused, and says where and why", () => {
    const ok = { name: "Basil", planted: "2030-05-20" };
    const cases: [unknown, RegExp][] = [
      [null, /must be an object/], ["basil", /must be an object/], [[], /must be an object/],
      [{}, /plants is missing/],
      [{ plants: [] }, /plants needs 1 to 3/], [{ plants: [ok, ok, ok, ok] }, /plants needs 1 to 3/], [{ plants: ok }, /plants must be a list/],
      [{ plants: [{ name: "Basil" }] }, /plants\[0\]\.planted is missing/],
      [{ plants: [ok, { ...ok, colour: "green" }] }, /plants\[1\] has no field "colour"/],
      [{ plants: [{ ...ok, name: " " }] }, /name is empty/], [{ plants: [{ ...ok, name: 5 }] }, /name must be text/], [{ plants: [{ ...ok, name: null }] }, /name must be text/],
      [{ plants: [{ ...ok, name: "x".repeat(501) }] }, /name is too long/],
      [{ plants: [{ ...ok, planted: "2030-02-30" }] }, /planted must be a real day/], [{ plants: [{ ...ok, planted: "tomorrow" }] }, /planted must be a real day/],
      [{ plants: [{ ...ok, pots: 0 }] }, /pots must be a number from 1 to 50/], [{ plants: [{ ...ok, pots: "2" }] }, /pots must be a number/], [{ plants: [{ ...ok, pots: NaN }] }, /pots must be a number/],
      [{ plants: [{ ...ok, kind: "bush" }] }, /kind must be one of herb, tree/],
      [{ plants: [{ ...ok, water: "7pm" }] }, /water must be a time like 17:30/], [{ plants: [{ ...ok, water: "24:00" }] }, /water must be a time/],
      [{ plants: [{ ...ok, shade: "yes" }] }, /shade must be true or false/],
    ];
    for (const [value, why] of cases) expect(() => read(value)).toThrow(why);
  });

  test("a field with an odd name is never taken for a real one", () => {
    expect(() => read(JSON.parse('{"plants":[],"__proto__":{"x":1}}'))).toThrow(/has no field/);
    expect(() => read({ plants: [], constructor: 1 })).toThrow(/has no field/);
  });
});

describe("what the model wrote", () => {
  const jar = fields({ balance: amount("Dollars", -1e9, 1e9) }, { name: text(), days: count("Days", 1, 9) });

  test("plain numbers are read, and text with digits in it is left alone", () => {
    expect(readInput(jar, '{"balance": 1234.5, "name": "Acct 1e5 \\" 2e9", "days": 3}')).toEqual({ balance: 1234.5, name: 'Acct 1e5 " 2e9', days: 3 });
    for (const n of ["0", "-20", "0.00", "10.50", "1.66666667", "0.000001", "99999999.99"]) expect(readInput(jar, `{"balance":${n}}`).balance).toBe(Number(n));
  });

  test("a number that would turn into another one is refused, and so is broken JSON", () => {
    for (const n of ["1e-999", "1e3", "1E3", "1e999", `0.${"0".repeat(324)}1`, "1234567890123456789", "0.0000001"]) expect(() => readInput(jar, `{"balance":${n}}`)).toThrow(/plainly/);
    for (const bad of ["{", "nope", '{"balance":0x20}', '{"balance":.5}']) expect(() => readInput(jar, bad)).toThrow(/couldn't be read/);
    expect(() => readInput(jar, '{"balance":1,"days":1.5}')).toThrow(/days must be a whole number/);
  });
});
