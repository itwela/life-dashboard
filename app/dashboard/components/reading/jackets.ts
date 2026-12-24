import { titleOf } from "./logic";

/** Jackets we draw ourselves, for books with no cover to show. Each book always gets the same one. */
export const LOOKS = ["sun", "steps", "rings", "stripes", "arrow", "dots", "peaks", "waves"] as const;
export type Look = (typeof LOOKS)[number];

export interface Ink { base: string; text: string; accent: string }
export const INKS: Ink[] = [
  { base: "#12324f", text: "#ffffff", accent: "#f2b632" },
  { base: "#a3201d", text: "#ffffff", accent: "#ff9c80" },
  { base: "#0d5c4f", text: "#ffffff", accent: "#f58f6c" },
  { base: "#f0c02e", text: "#15171d", accent: "#d8402b" },
  { base: "#1d2027", text: "#ffffff", accent: "#ff6a3d" },
  { base: "#4a2378", text: "#ffffff", accent: "#ff8fc7" },
  { base: "#e6ebf2", text: "#142a5c", accent: "#2f6bde" },
  { base: "#0a5f7d", text: "#ffffff", accent: "#9fe0d0" },
  { base: "#6d1733", text: "#ffffff", accent: "#f3a58f" },
  { base: "#ffffff", text: "#b51f38", accent: "#1b2440" },
  { base: "#f0714a", text: "#1c1530", accent: "#8a1f4d" },
  { base: "#8fd0c6", text: "#12313a", accent: "#e5604d" },
];

/** The same text always gives the same number (FNV-1a). */
function numberOf(text: string): number {
  let n = 0x811c9dc5;
  for (const c of text) n = Math.imul(n ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  // Stir it once more, so titles that differ by a letter do not end up alike.
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) >>> 0;
  return (n ^ (n >>> 12)) >>> 0;
}

export interface Jacket { look: Look; ink: Ink; size: number }

/** `size` is the title's height, in hundredths of the jacket's width. */
export function jacketOf({ title, author }: { title: string; author: string }): Jacket {
  const { main } = titleOf(title);
  const n = numberOf(`${title}|${author}`);
  const longest = Math.max(1, ...main.split(/\s+/).map((w) => w.length));
  const size = Math.min(main.length <= 9 ? 27 : main.length <= 18 ? 21 : main.length <= 30 ? 17 : main.length <= 42 ? 14.5 : 12.5, 84 / (0.47 * longest));
  return { look: LOOKS[n % LOOKS.length], ink: INKS[Math.floor(n / LOOKS.length) % INKS.length], size: Math.floor(size * 10) / 10 };
}
