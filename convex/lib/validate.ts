/** Limits on what gets stored. Generous for real use; they stop runaway or broken input. */

export const TITLE = 500;
export const NOTES = 20_000;
export const JOURNAL = 50_000;
export const MONEY = 1e12;

export function checkText(value: string | null | undefined, name: string, max = TITLE): void {
  if (value != null && value.length > max) throw new Error(`${name} is too long (${max} characters at most)`);
}

/** v.number() lets NaN and Infinity through, and one of those breaks every total. */
export function checkNumber(value: number | null | undefined, name: string, min = -MONEY, max = MONEY): void {
  if (value == null) return;
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} is out of range`);
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Empty means "clear this", so it passes. */
export function checkDay(value: string | null | undefined, name: string): void {
  if (value && !isDay(value)) throw new Error(`${name} must be a real date, YYYY-MM-DD`);
}

export function checkWeekdays(days: number[]): void {
  if (days.length > 7 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    throw new Error("Days must be 0 (Sun) – 6 (Sat)");
  }
}

export function checkCount(list: unknown[], name: string, max: number): void {
  if (list.length > max) throw new Error(`Too many ${name} (${max} at most)`);
}

/** Only web links are stored. Empty means "clear this". */
export function checkLink(value: string | null | undefined): void {
  if (!value) return;
  checkText(value, "Link", 2_000);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Link must be a full web address, starting with https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Link must start with https://");
}
