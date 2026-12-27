// Draws the Business app's maps once, so the page only has to paint them.
//
//   node scripts/business/map.mjs <folder with geo.js, d3-array.js, d3-geo.js and the Natural Earth files> <US places file>
//
// Everything is Natural Earth (naturalearthdata.com), in the public domain. Town names and where they are
// come from Natural Earth and the US Census Bureau's Gazetteer, both in the public domain.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const [from, places] = process.argv.slice(2);
const to = new URL("../../app/dashboard/components/business/", import.meta.url).pathname;
const text = (f) => readFileSync(join(from, f), "utf8");
const box = { window: {} };
box.self = box.globalThis = box;
vm.createContext(box);
vm.runInContext(text("d3-array.js"), box);
vm.runInContext(text("d3-geo.js"), box);
vm.runInContext(text("geo.js"), box);
const { d3 } = box, GEO = box.window.GEO;

/** Paths as steps from the point before, in whole units. Points closer than `skip` are left out. */
function trace(object, projection, [w, h], skip) {
  const out = [];
  let ring = [];
  const flush = (closed) => {
    if (ring.length > 1) {
      let s = `M${ring[0][0]} ${ring[0][1]}l`, [px, py] = ring[0];
      for (const [x, y] of ring.slice(1)) { s += `${x - px} ${y - py} `; [px, py] = [x, y]; }
      out.push(s.trim().replace(/ -/g, "-") + (closed ? "z" : ""));
    }
    ring = [];
  };
  const add = (x, y, last) => {
    const p = [Math.round(x), Math.round(y)], q = ring.at(-1);
    if (q && !last && Math.hypot(p[0] - q[0], p[1] - q[1]) < skip) return;
    if (!q || p[0] !== q[0] || p[1] !== q[1]) ring.push(p);
  };
  d3.geoPath(projection.clipExtent([[0, 0], [w, h]]), {
    moveTo(x, y) { flush(false); add(x, y, true); }, lineTo(x, y) { add(x, y, false); }, closePath() { flush(true); }, arc() {},
  })(object);
  flush(false);
  return out.join("");
}

// The country: d3's usual Albers for the US, four times as big, moved to fit its sheet. `logic.ts` places the pins the same way.
const US = { width: 6600, height: 4000, scale: 4280, x: 3500, y: 1800 };
const albers = () => d3.geoAlbers().scale(US.scale).translate([US.x, US.y]);
const size = [US.width, US.height];
const us = { width: US.width, height: US.height, layers: {}, states: {} };
for (const [name, skip] of [["land", 5], ["states", 4], ["green", 7], ["parks", 6], ["lakes", 5], ["urb", 5], ["road", 7], ["hwy", 4]]) us.layers[name] = trace(GEO[name], albers(), size, skip);
for (const f of GEO.states.features) us.states[f.properties.n] = trace(f, albers(), size, 4);
delete us.layers.states;
writeFileSync(join(to, "us.json"), JSON.stringify(us));

// The world: plain degrees, ten units to each, without Antarctica's bottom edge.
const WORLD = { width: 3600, height: 1500 };
const flat = () => d3.geoEquirectangular().scale(3600 / (2 * Math.PI)).translate([1800, 850]);
const countries = JSON.parse(text("ne_50m_admin_0_countries.json"));
countries.features = countries.features.filter((f) => f.properties.ADMIN !== "Antarctica");
const world = { width: WORLD.width, height: WORLD.height, layers: { land: trace(countries, flat(), [3600, 1500], 3) } };
writeFileSync(join(to, "world.json"), JSON.stringify(world));

// Towns, so a place can be found without asking an outside service: "Name, State|lng|lat", in hundredths of a
// degree. States first, then the biggest towns, so the likely one is on top.
const near = (n) => Math.round(Number(n) * 100);
const known = JSON.parse(text("ne_10m_populated_places_simple.json")).features.map((f) => f.properties).sort((a, b) => b.pop_max - a.pop_max);
const gazetteer = readFileSync(places, "utf8").split("\n").slice(1).map((l) => l.split("\t").map((c) => c.trim())).filter((c) => c.length > 10);
const states = JSON.parse(text("ne_50m_admin_1_states_provinces_lakes.json")).features.map((f) => f.properties).filter((p) => p.admin === "United States of America");
const short = Object.fromEntries(states.map((p) => [p.name, p.postal]));
const towns = GEO.states.features.map((f) => [f.properties.n, ...d3.geoCentroid(f)]);
for (const p of known) {
  const home = p.adm0name === "United States of America";
  if (!home || short[p.adm1name]) towns.push([`${p.name}, ${home ? short[p.adm1name] : p.adm0name}`, p.longitude, p.latitude]);
}
const kind = / (city and borough|city|town|village|CDP|borough|municipality|comunidad|zona urbana|corporation|(metropolitan|metro|unified|consolidated|urban county).*)( \(balance\))?$/i;
for (const c of gazetteer.sort((a, b) => (a[3] < b[3] ? -1 : 1))) towns.push([`${c[3].replace(kind, "")}, ${c[0]}`, c[11], c[10]]);
const seen = new Set();
const list = towns.filter(([n]) => !seen.has(n) && seen.add(n));
writeFileSync(join(to, "towns.json"), JSON.stringify(list.map(([n, x, y]) => `${n}|${near(x)}|${near(y)}`).join("\n")));
console.log({ us: JSON.stringify(us).length, world: JSON.stringify(world).length, towns: list.length, layers: Object.fromEntries(Object.entries(us.layers).map(([k, v]) => [k, v.length])) });
