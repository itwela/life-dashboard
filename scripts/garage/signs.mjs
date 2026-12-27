/**
 * Draws what is painted in the shop: the round floor emblem, the same mark for the wall, the red wall
 * with its arrows, and the small notices. All of it is original. Lettering: Archivo Black (SIL OFL).
 *
 *   node signs.mjs <playwright folder> <ArchivoBlack-Regular.ttf> <out folder>
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const [where, font, out] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(where);

function paint() {
  const INK = "#15161a", WHITE = "#eef0ee", YELLOW = "#e6e53a", RED = "#d61f2c", all = {};
  const sheet = (w, h, fill) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.textAlign = "center"; g.textBaseline = "middle"; if (fill) { g.fillStyle = fill; g.fillRect(0, 0, w, h); } return g; };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), span = (a, b) => a + (b - a) * rnd();
  const ring = (g, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
  /** Letters round a circle, clockwise, their feet to the middle. */
  const round = (g, words, r, size, from, fill, gap) => { g.font = `${size}px Shop`; g.fillStyle = fill; let a = from; for (const ch of words) { const w = (g.measureText(ch).width + gap) / r; g.save(); g.rotate(a + w / 2); g.translate(0, -r); g.fillText(ch, 0, 0); g.restore(); a += w; } return a; };
  const wide = (g, words, r, size, gap) => { g.font = `${size}px Shop`; return [...words].reduce((s, ch) => s + (g.measureText(ch).width + gap) / r, 0); };
  /** The mark: a cog with a bolt cut through it. */
  function mark(g, r, fill, cut, line) {
    const teeth = 10, cog = (k) => { g.beginPath(); for (let i = 0; i < teeth; i++) { const a = (i / teeth) * 2 * Math.PI, s = (2 * Math.PI) / teeth; for (const [t, q] of [[-0.27, 0.8], [-0.19, 1], [0.19, 1], [0.27, 0.8]]) g.lineTo(Math.cos(a + t * s) * r * q * k, Math.sin(a + t * s) * r * q * k); g.arc(0, 0, r * 0.8 * k, a + 0.27 * s, a + 0.73 * s); } g.closePath(); };
    if (line) { g.lineJoin = "round"; g.lineWidth = line; g.strokeStyle = cut; cog(1); g.stroke(); }
    g.fillStyle = fill; cog(1); g.fill();
    const bolt = [[0.2, -0.78], [-0.42, 0.12], [-0.06, 0.12], [-0.22, 0.78], [0.44, -0.16], [0.07, -0.16]];
    g.beginPath(); for (const [x, y] of bolt) g.lineTo(x * r, y * r); g.closePath(); g.fillStyle = cut; g.fill();
  }
  const worn = (g, w, h, n) => { for (let i = 0; i < n; i++) { g.strokeStyle = rnd() < 0.5 ? `rgba(20,20,22,${span(0.03, 0.12)})` : `rgba(240,240,240,${span(0.03, 0.14)})`; g.lineWidth = span(0.5, 2); const x = span(0, w), y = span(0, h), a = span(0, 6.3), l = span(8, 90); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } };
  const NAME = "ITWELA’S GARAGE";

  // The floor. Clear outside the circle, so the epoxy shows. The car's nose points up.
  { const n = 2048, g = sheet(n, n), R = n / 2 - 6; g.save(); g.translate(n / 2, n / 2);
    ring(g, R, INK); ring(g, R * 0.972, YELLOW); ring(g, R * 0.955, INK); ring(g, R * 0.715, YELLOW);
    ring(g, R * 0.695, INK); g.save(); g.beginPath(); g.arc(0, 0, R * 0.68, 0, 7); g.clip();
    g.rotate(-0.42); g.fillStyle = YELLOW; const s = R * 0.155; for (let i = -6; i <= 6; i++) g.fillRect(-R, i * 2 * s - s / 2, 2 * R, s); g.restore();
    g.save(); g.rotate(0.2); mark(g, R * 0.5, RED, INK, R * 0.035); g.restore();
    const size = R * 0.225, r = R * 0.833; let gap = R * 0.05;
    // Once round, with a star between the end and the start.
    const free = 2 * Math.PI - wide(g, NAME, r, size, 0) - 0.34; gap = (free / NAME.length) * r;
    const end = round(g, NAME, r, size, -2.55, WHITE, gap);
    g.save(); g.rotate(end + 0.17); g.translate(0, -r); g.fillStyle = RED; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283 - 1.571, q = i % 2 ? 0.42 : 1; g.lineTo(Math.cos(a) * size * 0.42 * q, Math.sin(a) * size * 0.42 * q); } g.fill(); g.restore();
    g.restore(); g.globalCompositeOperation = "source-atop"; worn(g, n, n, 700); all.emblem = g.canvas; }

  // On the charcoal wall: the same mark, white on black.
  { const n = 900, g = sheet(n, n, "#23252a"); g.translate(n / 2, n / 2); const R = 430; ring(g, R, "#d9dbd8"); ring(g, R - 12, "#23252a"); ring(g, R * 0.69, "#d9dbd8"); ring(g, R * 0.665, "#23252a");
    const r = R * 0.83, size = 88, free = 2 * Math.PI - wide(g, NAME, r, size, 0) - 0.4; round(g, NAME, r, size, -2.4, "#d9dbd8", (free / NAME.length) * r); mark(g, R * 0.56, "#d9dbd8", "#23252a"); all.roundel = g.canvas; }

  // Red wall, arrows running one way.
  { const w = 1600, h = 1000, g = sheet(w, h, "#a5141f"); g.fillStyle = "#d9dcda"; g.fillRect(w * 0.42, 0, w, h); for (let i = 0; i < 3; i++) { const x = w * (0.5 + i * 0.15), t = w * 0.075, d = h * 0.24; g.fillStyle = "#b51824"; g.beginPath(); for (const [a, b] of [[0, h * 0.18], [t, h * 0.18], [t + d, h * 0.5], [t, h * 0.82], [0, h * 0.82], [d, h * 0.5]]) g.lineTo(x + a, b); g.fill(); }
    for (let i = 0; i < 2; i++) { const x = w * (0.05 + i * 0.15), t = w * 0.075, d = h * 0.24; g.fillStyle = "#e4e6e3"; g.beginPath(); for (const [a, b] of [[0, h * 0.18], [t, h * 0.18], [t + d, h * 0.5], [t, h * 0.82], [0, h * 0.82], [d, h * 0.5]]) g.lineTo(x + a, b); g.fill(); } worn(g, w, h, 160); all.arrows = g.canvas; }

  const notice = (name, w, h, bg, head, headInk, lines, ink) => { const g = sheet(w, h, bg); g.fillStyle = head; g.fillRect(0, 0, w, h * 0.32); const fit = (t, y, s, c) => { g.font = `${s}px Shop`; g.fillStyle = c; g.fillText(t, w / 2, y, w - 24); }; fit(lines[0], h * 0.17, h * 0.2, headInk); lines.slice(1).forEach((l, i) => fit(l, h * (0.5 + i * 0.22), h * 0.15, ink)); all[name] = g.canvas; };
  notice("notice-red", 260, 180, "#eef0ee", RED, WHITE, ["NOTICE", "EYES ON", "THE JACK"], INK);
  notice("notice-yellow", 180, 240, "#e8d63a", INK, "#e8d63a", ["LIFT", "CHECK", "ARMS"], INK);
  notice("notice-blue", 160, 260, "#2d63b8", "#1f4a90", WHITE, ["9,000", "POUND", "LIMIT"], WHITE);
  { const g = sheet(640, 200, INK); g.font = "78px Shop"; g.fillStyle = "#c9ccc9"; g.fillText("ITWELA’S", 320, 74); g.font = "34px Shop"; g.letterSpacing = "10px"; g.fillText("GARAGE", 325, 142); all.plate = g.canvas; }
  return Object.fromEntries(Object.entries(all).map(([k, c]) => [k, c.toDataURL("image/png")]));
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage();
await page.setContent(`<style>@font-face{font-family:Shop;src:url(data:font/ttf;base64,${readFileSync(font).toString("base64")})}</style><p style="font-family:Shop">a</p>`);
await page.evaluate(() => document.fonts.ready);
for (const [name, data] of Object.entries(await page.evaluate(paint))) writeFileSync(`${out}/${name}.png`, Buffer.from(data.split(",")[1], "base64"));
await browser.close();
