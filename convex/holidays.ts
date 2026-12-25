/**
 * US holidays, worked out for any year. Nothing is saved: they are not things to do, so they
 * have no tick, no money and no row in the calendar.
 */
export interface Holiday {
  /** Also the name of its photo, in public/holidays. */
  id: string;
  name: string;
  /** "YYYY-MM-DD" */
  date: string;
}

/** The small photo is for a day of the month, the large one for the day picked. Kept by browsers for a month, so a new photo needs a new name. */
export const photoOf = (id: string, size: "s" | "l") => `/holidays/${id}-${size}.webp`;

const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** The nth weekday of a month (0 = Sunday), or its last one with n = -1. */
function nth(y: number, m: number, weekday: number, n: number): string {
  if (n === -1) {
    const last = new Date(Date.UTC(y, m, 0));
    return day(y, m, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return day(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}
/** Western Easter, by the anonymous Gregorian algorithm. */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return day(y, Math.floor(n / 31), (n % 31) + 1);
}

const RULES: [id: string, name: string, on: (y: number) => string][] = [
  ["new-years-day", "New Year's Day", (y) => day(y, 1, 1)],
  ["mlk-day", "MLK Day", (y) => nth(y, 1, 1, 3)],
  ["valentines-day", "Valentine's Day", (y) => day(y, 2, 14)],
  ["presidents-day", "Presidents' Day", (y) => nth(y, 2, 1, 3)],
  ["st-patricks-day", "St. Patrick's Day", (y) => day(y, 3, 17)],
  ["easter", "Easter", easter],
  ["mothers-day", "Mother's Day", (y) => nth(y, 5, 0, 2)],
  ["memorial-day", "Memorial Day", (y) => nth(y, 5, 1, -1)],
  ["juneteenth", "Juneteenth", (y) => day(y, 6, 19)],
  ["fathers-day", "Father's Day", (y) => nth(y, 6, 0, 3)],
  ["independence-day", "Fourth of July", (y) => day(y, 7, 4)],
  ["labor-day", "Labor Day", (y) => nth(y, 9, 1, 1)],
  ["indigenous-peoples-day", "Indigenous Peoples' Day", (y) => nth(y, 10, 1, 2)],
  ["halloween", "Halloween", (y) => day(y, 10, 31)],
  ["veterans-day", "Veterans Day", (y) => day(y, 11, 11)],
  ["thanksgiving", "Thanksgiving", (y) => nth(y, 11, 4, 4)],
  ["christmas-eve", "Christmas Eve", (y) => day(y, 12, 24)],
  ["christmas-day", "Christmas", (y) => day(y, 12, 25)],
  ["new-years-eve", "New Year's Eve", (y) => day(y, 12, 31)],
];

const years = new Map<number, Holiday[]>();
/** Every holiday of a year, in order. */
export function holidaysOf(year: number): Holiday[] {
  let all = years.get(year);
  if (!all) years.set(year, all = RULES.map(([id, name, on]) => ({ id, name, date: on(year) })).sort((a, b) => a.date.localeCompare(b.date)));
  return all;
}

/** The holiday on a day. Two can meet, like Juneteenth and Father's Day in 2033: both are named, under the first one's painting. */
export function holidayOn(date: string): Holiday | undefined {
  const all = holidaysOf(Number(date.slice(0, 4))).filter((h) => h.date === date);
  return all.length > 1 ? { ...all[0], name: all.map((h) => h.name).join(" and ") } : all[0];
}
