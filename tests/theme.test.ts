// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../app/dashboard/${path}`, import.meta.url), "utf8");

/** The colours one style file sets for a theme. Night only lists what it changes. */
function colours(css: string, theme: "day" | "night") {
  const block = (start: RegExp) => css.slice(css.search(start)).match(/\{([^}]*)\}/)![1];
  const list = (text: string) => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]));
  return { ...list(block(/^\.os \{/m)), ...(theme === "night" ? list(block(/^\.os\[data-theme="night"\]/m)) : {}) } as Record<string, string>;
}

/** How much light a colour gives off, from 0 (black) to 1 (white). */
function light(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

const SCREENS = [
  { name: "the windows", css: read("os/os.css"), on: ["--os-win", "--os-card", "--os-card-2"], ink: ["--os-ink", "--os-ink-2", "--os-good", "--os-bad", "--os-info", "--os-warn", "--os-alt", "--os-in", "--os-out"] },
  { name: "the list of apps and the bar", css: read("os/os.css"), on: ["--os-side"], ink: ["--os-ink", "--os-ink-2"] },
  { name: "the bank", css: read("components/bank/bank.css"), on: ["--bk-page", "--bk-head", "--bk-card", "--bk-track"], ink: ["--bk-ink", "--bk-ink-2", "--bk-purple", "--bk-bad"] },
  // Drawn over the shop in the same colours by day and by night.
  { name: "the Garage", oneLook: true, css: read("components/garage/garage.css"), on: ["--gar-shade", "--gar-card"], ink: ["--gar-white", "--gar-grey", "--gar-yellow", "--gar-pink"] },
  { name: "Business", oneLook: true, css: read("components/business/business.css"), on: ["--biz-night", "--biz-card", "--biz-box"], ink: ["--biz-white", "--biz-dim", "--biz-pink", "--biz-green", "--biz-gold", "--biz-orange", "--biz-teal"] },
  { name: "the forms in Projects and Reading", css: read("components/progress/progress.css"), on: ["--prg-sheet", "--prg-field"], ink: ["--prg-ink", "--prg-ink-2"] },
];

describe.each(SCREENS)("$name", ({ css, on, ink, oneLook }) => {
  test("nothing glares by day", () => {
    const set = colours(css, "day");
    expect(on.map((s) => [s, light(set[s])] as const).filter(([, y]) => y > 0.8)).toEqual([]);
  });

  test.each(["day", "night"] as const)("every colour of text reads on every surface by %s", (theme) => {
    const set = colours(css, oneLook ? "day" : theme);
    const low = on.flatMap((s) => ink.map((i) => [i, s, Number(contrast(set[i], set[s]).toFixed(2))] as const)).filter(([, , r]) => !(r >= 4.5));
    expect(low).toEqual([]);
  });
});
