// Draws what is printed on the dashboard of a US 2014 Corolla with the plain radio and the four-speed automatic:
// dials, radio, air knobs, gear plate. All drawn here, from photos of a real one. corolla.py puts it on the model.
//
//   node scripts/garage/dials.mjs chromium-binary out.png      (needs playwright-core)
import { chromium } from "playwright-core";

const [binary, out] = process.argv.slice(2);
const W = 1440, H = 960;
const at = (cx, cy, r, deg) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)].map((n) => n.toFixed(1)); };
const line = (a, b, w, c = "#e9ecef") => `<path d="M${a} L${b}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const say = (x, y, size, t, c = "#e9ecef", more = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${c}" text-anchor="middle" dominant-baseline="central" ${more}>${t}</text>`;

/** Marks round a dial: from and to are degrees, clockwise, 0 to the right. */
function marks(cx, cy, r, from, to, steps, every, long, short, w) {
  let s = "";
  for (let i = 0; i <= steps; i++) { const a = from + ((to - from) * i) / steps, big = i % every === 0; s += line(at(cx, cy, r, a), at(cx, cy, r - (big ? long : short), a), big ? w : w * 0.6); }
  return s;
}
function numbers(cx, cy, r, from, to, list, size, c) {
  return list.map((t, i) => (t === "" ? "" : say(...at(cx, cy, r, from + ((to - from) * i) / (list.length - 1)), size, t, c))).join("");
}
function dial(cx, cy, r, inner) {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#face)"/>${inner}<circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="none" stroke="#2b2f34" stroke-width="5"/>`;
}
const hub = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#0b0c0d"/><circle cx="${cx}" cy="${cy}" r="${r * 0.7}" fill="#1b1d20"/>`;
const needle = (cx, cy, r, deg) => line(at(cx, cy, r * 0.12, deg), at(cx, cy, r, deg), 7, "#f7f8f8");

// ── Dials, 1080 by 480. The number on the little screen is put there by the page. ──
const speed = [540, 236, 214], tach = [236, 262, 150], fuel = [846, 300, 150];
const cluster = `
  <rect width="1080" height="480" fill="#08090a"/>
  ${dial(...tach, `<path d="M${at(tach[0], tach[1], 134, 283)} A134 134 0 0 1 ${at(tach[0], tach[1], 134, 318)}" stroke="#a02a2a" stroke-width="14" fill="none"/>
    ${marks(...tach.slice(0, 2), 142, 152, 318, 16, 2, 16, 9, 4)}${numbers(tach[0], tach[1], 106, 152, 318, [0, 1, 2, 3, 4, 5, 6, 7, 8], 27)}
    ${say(tach[0] + 6, tach[1] - 52, 11, "x1000r/min", "#9aa1a8")}<path d="M112 338 Q176 300 210 300 L270 306" stroke="#dfe3e6" stroke-width="3" fill="none"/>${needle(tach[0], tach[1], 136, 152)}${hub(tach[0], tach[1], 27)}`)}
  ${dial(...fuel, `${marks(fuel[0], fuel[1], 142, 332, 412, 8, 4, 18, 10, 4)}${say(...at(fuel[0], fuel[1], 108, 334), 27, "F")}${say(...at(fuel[0], fuel[1], 108, 410), 27, "E")}
    <path d="M786 352 Q826 352 846 380 L892 440" stroke="#dfe3e6" stroke-width="3" fill="none"/>${needle(fuel[0], fuel[1], 130, 398)}${hub(fuel[0], fuel[1], 27)}
    <g transform="translate(926 214)" fill="none" stroke="#e9ecef" stroke-width="2.5"><rect x="-8" y="-9" width="12" height="18"/><path d="M-10 9h16M4 -4h4v9q2 3 4 0v-10l-4 -4"/></g>`)}
  ${dial(...speed, `<circle cx="540" cy="236" r="170" fill="none" stroke="#1d2a3d" stroke-width="62"/><circle cx="540" cy="236" r="138" fill="#111315"/>
    ${marks(540, 236, 202, 152, 368, 30, 2, 20, 11, 5)}${numbers(540, 236, 154, 152, 353.6, [0, 20, 40, 60, 80, 100, 120, 140], 35)}
    ${say(540, 101, 13, "MPH", "#b9c0c7")}${numbers(540, 236, 116, 166, 370, [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240], 16, "#b9c0c7")}${say(540, 146, 11, "km/h", "#8f969d")}
    <path d="M346 326 Q420 288 474 292 L736 330" stroke="#dfe3e6" stroke-width="4" fill="none"/>
    <path d="M478 306 L720 340 Q690 402 636 430 Q560 452 472 420 Z" fill="#76806a"/>${needle(540, 236, 198, 152)}${hub(540, 236, 38)}`)}`;

// ── Radio, 1080 by 400 ──
const knob = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r + 7}" fill="#050506"/><circle cx="${x}" cy="${y}" r="${r}" fill="#101113" stroke="#aeb4b9" stroke-width="6"/><circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="#1a1c1f"/>`;
const tiny = (x, y, t, s = 16) => say(x, y, s, t, "#c3c8cd");
const radio = `
  <rect width="1080" height="400" fill="#060607"/><rect width="1080" height="150" fill="url(#sheen)"/>
  <rect x="170" y="34" width="640" height="330" rx="10" fill="#0a0b0c" stroke="#1d1f22" stroke-width="3"/>
  <rect x="196" y="48" width="112" height="32" rx="4" fill="#15171a" stroke="#2a2d31" stroke-width="2"/><path d="M252 56l9 10h-18zM243 69h18v3h-18z" fill="#d5d9dd"/>
  <rect x="318" y="58" width="370" height="13" rx="6" fill="#000" stroke="#2a2d31" stroke-width="2"/>
  <rect x="702" y="50" width="92" height="30" rx="4" fill="#15171a" stroke="#2a2d31" stroke-width="2"/>${tiny(748, 66, "SETUP")}
  <rect x="318" y="104" width="352" height="102" rx="5" fill="#59604c" stroke="#24272a" stroke-width="5"/>
  ${tiny(214, 106, "PWR")}${tiny(292, 106, "VOL")}${knob(250, 158, 31)}${tiny(700, 106, "TUNE")}${tiny(776, 106, "SCROLL")}${knob(738, 158, 31)}${tiny(738, 210, "ENTER", 11)}
  ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${318 + i * 59}" y="226" width="55" height="38" rx="3" fill="#141619"/><circle cx="${345 + i * 59}" cy="245" r="4" fill="#d5d9dd"/>`).join("")}
  <rect x="196" y="272" width="588" height="4" fill="#b7bdc2"/>
  ${tiny(238, 246, "SEEK ︿")}${tiny(238, 300, "TRACK ﹀")}${["SCAN", "RADIO", "MEDIA", "TEXT"].map((t, i) => `<rect x="${306 + i * 92}" y="284" width="86" height="34" rx="3" fill="#141619"/>${tiny(349 + i * 92, 302, t, 15)}`).join("")}${tiny(730, 246, "PHONE")}${tiny(730, 300, "PHONE")}
  <rect x="38" y="104" width="100" height="124" rx="8" fill="#101113" stroke="#24272a" stroke-width="3"/><path d="M88 138l30 52H58z" fill="none" stroke="#d2473d" stroke-width="7"/><path d="M88 156l13 24H75z" fill="none" stroke="#d2473d" stroke-width="4"/>
  <path d="M850 112h180l-34 112H850z" fill="#0c0d0e" stroke="#24272a" stroke-width="3"/>${tiny(930, 134, "PASSENGER")}<circle cx="892" cy="178" r="12" fill="none" stroke="#3a3e43" stroke-width="3"/><circle cx="952" cy="178" r="12" fill="none" stroke="#3a3e43" stroke-width="3"/>`;

// ── The three air knobs, 220 each ──
const air = (inner) => `<rect width="220" height="220" fill="#0b0c0d"/><circle cx="110" cy="110" r="104" fill="#08090a"/><circle cx="110" cy="110" r="96" fill="#111315" stroke="#c4c9cd" stroke-width="9"/><circle cx="110" cy="110" r="44" fill="#1a1c1f" stroke="#2c3034" stroke-width="3"/>${inner}`;
const person = (x, y) => `<g transform="translate(${x} ${y})" stroke="#e1e5e8" stroke-width="3" fill="none"><circle cx="-3" cy="-7" r="3"/><path d="M-3 -3v8h8v6M9 -4h6"/></g>`;
const mode = air([-160, -118, -76, -34, 8].map((a) => person(...at(110, 110, 70, a))).join("") + `<path d="M94 112q0 -12 14 -12h10q10 0 12 10v6H92z" fill="none" stroke="#c3c8cd" stroke-width="4"/>`);
const fan = air([0, 1, 2, 3, 4].map((n, i) => say(...at(110, 110, 71, -172 + i * 38), 25, n)).join("") + `<g stroke="#c3c8cd" stroke-width="4" fill="none"><rect x="92" y="96" width="36" height="24" rx="4"/><path d="M100 126v-22M110 126v-22M120 126v-22"/></g>`);
const heat = air(`<path d="M${at(110, 110, 76, 140)} A76 76 0 0 1 ${at(110, 110, 76, 268)}" stroke="#2f6fd6" stroke-width="13" fill="none"/><path d="M${at(110, 110, 76, 272)} A76 76 0 0 1 ${at(110, 110, 76, 400)}" stroke="#cf3b34" stroke-width="13" fill="none"/>${say(110, 111, 26, "A/C")}`);

// ── The gear plate, 300 by 440, and the clock, 300 by 130 ──
const gate = `<rect width="300" height="440" fill="#0b0c0d"/>
  <path d="M150 36h72q14 0 14 14v104h24q12 0 12 12v58l-22 20v72q0 14 -14 14h-10v52q0 14 -14 14h-56q-14 0 -14 -14V240h-12V150h20z" fill="#c9cdd0" stroke="#7b8085" stroke-width="3"/>
  <path d="M176 60h30v112h38v40h-30v86h-24v58h-22v-130h-10v-40h18z" fill="#050506"/>
  ${[["P", 74, "#e9ecef"], ["R", 134, "#e0563f"], ["N", 178, "#3fae6a"], ["3-D", 222, "#e9ecef"], ["2", 272, "#e9ecef"], ["L", 334, "#e9ecef"]].map(([t, y, c]) => say(82, y, 34, t, c)).join("")}`;
const clock = `<rect width="300" height="130" rx="6" fill="#0d0e10"/><rect x="26" y="26" width="248" height="78" rx="6" fill="#050607" stroke="#24272b" stroke-width="3"/>${tiny(58, 62, ":00", 18)}${tiny(242, 48, "H", 18)}${tiny(242, 82, "M", 18)}`;

const place = (x, y, art) => `<g transform="translate(${x} ${y})">${art}</g>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Barlow, 'Avenir Next', Helvetica, sans-serif" font-weight="600">
  <defs><radialGradient id="face"><stop offset="0" stop-color="#1a1d20"/><stop offset="1" stop-color="#0e1012"/></radialGradient><linearGradient id="sheen" x2="0" y2="1"><stop offset="0" stop-color="#2a2d31"/><stop offset="1" stop-color="#060607"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="#0b0c0d"/>${place(0, 0, cluster)}${place(0, 490, radio)}${place(1110, 0, gate)}${place(1110, 450, clock)}${place(1100, 590, `<g transform="scale(.8)">${mode}</g>`)}${place(1100, 775, `<g transform="scale(.8)">${fan}</g>`)}<g transform="translate(1282 775) scale(.72)">${heat}</g></svg>`;
const browser = await chromium.launch({ executablePath: binary });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<body style="margin:0">${svg}</body>`);
await page.screenshot({ path: out });
await browser.close();
