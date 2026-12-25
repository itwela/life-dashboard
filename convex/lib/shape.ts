import { isDay, TITLE } from "./validate";

/**
 * What one of the assistant's tools accepts, said once: `json` is what the model is told and
 * `read` checks what it sends, so the two can't drift apart. A complaint goes back to the
 * model, which gets to put it right.
 */
export interface Shape<T> { json: Record<string, unknown>; read(value: unknown, at: string): T }
type Shapes = Record<string, Shape<unknown>>;
type Read<S> = S extends Shape<infer T> ? T : never;

const about = (description?: string) => (description ? { description } : {});

/** The first `most` characters. An emoji can be two of them, and half of one can't be sent. */
export const startOf = (text: string, most: number) => text.slice(0, most).replace(/[\uD800-\uDBFF]$/, "");

export const text = (description?: string, max = TITLE): Shape<string> => ({
  json: { type: "string", ...about(description) },
  read(value, at) {
    if (typeof value !== "string") throw new Error(`${at} must be text`);
    if (!value.trim()) throw new Error(`${at} is empty`);
    if (value.length > max) throw new Error(`${at} is too long (${max} characters at most)`);
    return value.trim();
  },
});

export const day = (description?: string): Shape<string> => ({
  json: { type: "string", format: "date", description: description ? `${description}, YYYY-MM-DD` : "YYYY-MM-DD" },
  read(value, at) {
    if (typeof value !== "string" || !isDay(value)) throw new Error(`${at} must be a real day like 2030-05-20`);
    return value;
  },
});

/** A time of day, read as minutes since midnight. */
export const clock = (): Shape<number> => ({
  json: { type: "string", description: "HH:MM on a 24 hour clock" },
  read(value, at) {
    const m = typeof value === "string" && /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    if (!m) throw new Error(`${at} must be a time like 17:30`);
    return Number(m[1]) * 60 + Number(m[2]);
  },
});

export const amount = (description: string, min: number, max: number): Shape<number> => ({
  json: { type: "number", description },
  read(value, at) {
    if (typeof value !== "number" || !(value >= min && value <= max)) throw new Error(`${at} must be a number from ${min} to ${max}`);
    return value;
  },
});

export const count = (description: string, min: number, max: number): Shape<number> => ({
  json: { type: "integer", description },
  read(value, at) {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw new Error(`${at} must be a whole number from ${min} to ${max}`);
    return value as number;
  },
});

export const flag = (description: string): Shape<boolean> => ({
  json: { type: "boolean", description },
  read(value, at) {
    if (typeof value !== "boolean") throw new Error(`${at} must be true or false`);
    return value;
  },
});

export const oneOf = <const T extends string>(words: readonly T[], description?: string): Shape<T> => ({
  json: { type: "string", enum: [...words], ...about(description) },
  read(value, at) {
    const word = words.find((w) => w === value);
    if (!word) throw new Error(`${at} must be one of ${words.join(", ")}`);
    return word;
  },
});

export const list = <T>(of: Shape<T>, min: number, max: number, description?: string): Shape<T[]> => ({
  json: { type: "array", items: of.json, minItems: min, maxItems: max, ...about(description) },
  read(value, at) {
    if (!Array.isArray(value)) throw new Error(`${at} must be a list`);
    if (value.length < min || value.length > max) throw new Error(`${at} needs ${min} to ${max}, not ${value.length}`);
    return value.map((v, i) => of.read(v, `${at}[${i}]`));
  },
});

/** The same, or null to take it off. */
export const orNone = <T>(of: Shape<T>): Shape<T | null> => ({
  json: { ...of.json, type: [of.json.type, "null"] },
  read: (value, at) => (value === null ? null : of.read(value, at)),
});

export function fields<R extends Shapes, O extends Shapes>(required: R, optional: O): Shape<{ [K in keyof R]: Read<R[K]> } & { [K in keyof O]?: Read<O[K]> }> {
  const all: Shapes = { ...required, ...optional };
  return {
    json: {
      type: "object",
      properties: Object.fromEntries(Object.entries(all).map(([name, shape]) => [name, shape.json])),
      required: Object.keys(required),
      additionalProperties: false,
    },
    read(value, at) {
      const here = at || "The input";
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${here} must be an object`);
      const inside = (name: string) => (at ? `${at}.${name}` : name);
      for (const name of Object.keys(value)) if (!Object.hasOwn(all, name)) throw new Error(`${here} has no field "${startOf(name, 60)}"`);
      for (const name of Object.keys(required)) if (!Object.hasOwn(value, name)) throw new Error(`${inside(name)} is missing`);
      return Object.fromEntries(Object.entries(value).map(([name, v]) => [name, all[name].read(v, inside(name))])) as never;
    },
  };
}

/** Every number in some JSON as it was written, outside its text. "S1E2" in a title is not a number. */
function numbersIn(json: string): string[] {
  return json.replace(/"(?:[^"\\]|\\.)*"/g, '""').match(/-?\d[\d.eE+-]*/g) ?? [];
}

/** Reads back as it was written: no exponent, at most 15 digits, and not so tiny that it turns into 0. */
function plainNumber(written: string): boolean {
  if (!/^-?\d+(\.\d+)?$/.test(written)) return false;
  const digits = written.replace(/[-.]/g, "").replace(/^0+/, "").replace(/0+$/, "");
  const n = Math.abs(Number(written));
  return digits.length <= 15 && (n === 0 ? !/[1-9]/.test(written) : n >= 1e-6);
}

/** What the model wrote for a tool. 1e-999 reads as 0, which would wipe a balance, so odd numbers are refused. */
export function readInput<T>(shape: Shape<T>, written: string): T {
  let value: unknown;
  try {
    value = JSON.parse(written || "{}");
  } catch {
    throw new Error("that couldn't be read as JSON");
  }
  if (!numbersIn(written).every(plainNumber)) throw new Error("write every number plainly, like 1234.5");
  return shape.read(value, "");
}
