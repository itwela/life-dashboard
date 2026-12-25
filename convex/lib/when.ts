import { addDays, daysBetween, fromDayKey } from "../memberLogic";

/** Days and times on his own clock. The server's clock is somewhere else. */

const HOME = "America/New_York";

export interface Now { /** "YYYY-MM-DD" */ day: string; /** "HH:MM" */ time: string; weekday: string; zone: string; /** "ET" */ label: string }

function partsAt(zone: string, at: number, more: Intl.DateTimeFormatOptions = {}): Record<string, string> {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", ...more });
  return Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
}

/** The day and time where he is. A place that can't be read counts as home. */
export function nowIn(zone: string | undefined, at: number): Now {
  let p: Record<string, string>;
  try {
    p = partsAt((zone ||= HOME), at, { weekday: "long", timeZoneName: "shortGeneric" });
  } catch {
    return nowIn(HOME, at);
  }
  // "ET" and "PT" have short names. Elsewhere it is "HST" or "GMT+9". calendarLogic.ts reads every one of them back.
  const label = /^[ECMP]T$/.test(p.timeZoneName) ? p.timeZoneName : partsAt(zone, at, { timeZoneName: "short" }).timeZoneName;
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday, zone, label };
}

/** The moment it is `minutes` past midnight on `day` where he is. */
export function msAt(day: string, minutes: number, zone: string): number {
  const wanted = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  const offset = (at: number) => {
    const p = partsAt(zone, at);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at;
  };
  // Asked twice, because the clocks may change between the first guess and the answer.
  return wanted - offset(wanted - offset(wanted));
}

/** "Thu Dec 24", and the year when it isn't this one. */
export function sayDay(day: string, today: string): string {
  const said = fromDayKey(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
  return day.slice(0, 4) === today.slice(0, 4) ? said : `${said}, ${day.slice(0, 4)}`;
}

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export interface Repeat { every: "day" | "week" | "month" | "year"; /** 2 is every other one. */ step?: number; on?: (typeof WEEKDAYS)[number][]; until?: string }

/** The same date `n` months on, or the last day of that month when it is shorter. */
function monthsOn(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0));
  return `${last.toISOString().slice(0, 8)}${String(Math.min(d, last.getUTCDate())).padStart(2, "0")}`;
}

/** Far more than fits on the calendar at once, so whoever asked can tell it was too much. */
const MOST = 1_000;

/** Every day something that repeats falls on. With no end it goes on for a year, or five when it is once a year. */
export function repeatDays(first: string, { every, step = 1, on, until }: Repeat): string[] {
  const end = until ?? addDays(monthsOn(first, every === "year" ? 60 : 12), -1);
  const days: string[] = [];
  // The year 10000 has a digit more, and would sort before 9999.
  const inTime = (day: string) => day.length === 10 && day <= end;
  if (every === "week" && on?.length) {
    const sunday = addDays(first, -fromDayKey(first).getDay());
    const wanted = WEEKDAYS.flatMap((name, i) => (on.includes(name) ? [i] : []));
    for (let week = sunday; inTime(week) && days.length < MOST; week = addDays(week, 7 * step)) for (const i of wanted) days.push(addDays(week, i));
    return days.filter((day) => day >= first && inTime(day));
  }
  for (let i = 0, day = first; inTime(day) && days.length < MOST; day = every === "day" || every === "week" ? addDays(first, i * step * (every === "week" ? 7 : 1)) : monthsOn(first, i * step * (every === "year" ? 12 : 1))) {
    days.push(day);
    i++;
  }
  return days;
}

/** Moves a last day along with a first day, so a trip stays as long as it was. */
export const moveEnd = (from: string, to: string, end: string) => addDays(end, daysBetween(from, to));
