"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { bars, carTitle, dueNext, estimate, isAbout, isPart, partName, readings, sayDate, sayMiles, spent, wearOf, workOn, type PartId, type State } from "@/convex/garageLogic";
import { Amount, Cash, MoneyEye, MoneyShown, OwnEye } from "@/components/money/Money";
import { useIsLaptop, useShortcuts } from "../os/hooks";
import { cardAmount, coverAmounts } from "./bank/logic";
import { bodyOf, NO_PAINT, PAINTS, SHOP_NAME, spotOf, type Place } from "./garage/bodies";
import { CarForm, MilesForm, PlanForm, WorkForm, type Say } from "./garage/forms";
import { recordsOf, sectionName, TABS, tag, whatItTakes, type Car, type Garage, type Job, type Miles, type Section } from "./garage/logic";
import type { Shop } from "./garage/scene";
import Stage from "./garage/Stage";

interface Props {
  garage: Garage | undefined;
  today: string;
  isDark: boolean;
  /** It is the app on the screen, with nothing over it. */
  open: boolean;
  say: Say;
  leave: () => void;
}

/** One square in the strip along the bottom of an open section. */
interface Tile {
  id: string;
  name: ReactNode;
  /** Read out, since the square itself is a picture. */
  label: string;
  price?: ReactNode;
  sub?: ReactNode;
  /** The last line: how things stand. */
  says?: ReactNode;
  state?: State;
  tag?: string;
  colour?: string;
  place?: Place;
  adds?: boolean;
  /** What Enter does to it, for the prompt. */
  does?: string;
  run: () => void;
}

type Dialog = { is: "work"; part?: PartId; job?: Job } | { is: "miles"; reading?: Miles } | { is: "plan"; part: PartId } | { is: "car"; car?: Car };

const EMPTY: Garage = { cars: [], work: [], miles: [], plans: [] };
const KEPT = "garage-car";
const PAGES = ["Name only", "Condition", "Facts"];
const pressing = (s: State | undefined) => s === "now" || s === "soon";
const PLACES: Partial<Record<Section, Place>> = { due: "home", log: "all", miles: "odometer", paint: "paint", car: "home", cars: "home" };
const placeOf = (s: Section): Place => PLACES[s] ?? (s as PartId);

/** His words, with any amounts in them hidden like the rest. */
function Words({ children }: { children: string }) {
  return <MoneyShown.Consumer>{(eye) => (eye.shown ? children : coverAmounts(children))}</MoneyShown.Consumer>;
}

/** "$90 to $130". What a job usually costs says nothing about his own money, so the eye doesn't cover it. */
const range = (low: number, high: number) => (low === 0 && high === 0 ? "free" : high > low ? `${cardAmount(low)} to ${cardAmount(high)}` : cardAmount(low));

function Vin({ car }: { car: Car }) {
  const [open, setOpen] = useState(false);
  const vin = useQuery(api.garage.getVin, open ? { car: car._id } : "skip");
  if (!car.vinEnd) return <>Not added</>;
  return <button type="button" className="gar-vin" aria-expanded={open} onClick={() => setOpen(!open)}>{open && vin ? vin : `••••• ${car.vinEnd}`}<em>{open ? "Hide" : "Show all"}</em></button>;
}

/** The yellow diamond that marks what needs doing. */
const Mark = () => <i className="gar-mark" aria-hidden />;

/** The shop: the car fills the screen, and the menu is drawn over it. */
export default function GarageSection({ garage, today, isDark, open, say, leave }: Props) {
  const g = garage ?? EMPTY;
  const isLaptop = useIsLaptop() === true;
  const [carId, setCarId] = useState<string | null>(() => (typeof window === "undefined" ? null : localStorage.getItem(KEPT)));
  const car = g.cars.find((c) => c._id === carId) ?? g.cars[0];
  const records = useMemo(() => recordsOf(g, car), [g, car]);
  const [tab, setTab] = useState(0);
  /** The lit row of each tab, kept so coming back to one finds it as he left it. */
  const [lit, setLit] = useState<number[]>(TABS.map(() => 0));
  const [section, setSection] = useState<Section | null>(null);
  const [at, setAt] = useState(0);
  const [page, setPage] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const savePaint = useMutation(api.garage.saveCar);

  const day = sayDate;
  const now = readings(records)[0];
  const due = useMemo(() => dueNext(records, today), [records, today]);
  const body = car ? bodyOf(car.body) : null;
  const wear = (part: PartId) => wearOf(records, part, today);
  const stateOf = (s: Section): State | undefined => (s === "due" ? due[0]?.state : isPart(s) ? wear(s).state : undefined);

  const enter = (s: Section) => { setAt(s === "paint" ? Math.max(0, PAINTS.findIndex((p) => p.hex === car?.paint)) : 0); setSection(s); };
  const back = () => { setTried(null); setSection(null); };
  const toTab = (i: number) => { back(); setTab((i + TABS.length) % TABS.length); };
  const choose = (id: string) => { setCarId(id); localStorage.setItem(KEPT, id); back(); setTab(0); };

  // ── The list ──
  const rows = TABS[tab].rows, on = lit[tab], row = rows[on];
  const light = (i: number) => setLit(lit.map((n, t) => (t === tab ? i : n)));
  const valueOf = (s: Section): string => {
    if (isPart(s)) return tag(wear(s), day);
    const late = due.filter((w) => w.state === "now").length;
    return { due: late ? `${late} now` : due.length ? `${due.length} planned` : "Nothing set", log: records.work.length ? `${records.work.length} logged` : "None yet", miles: now ? "" : "Not logged", paint: car?.paint ? car.paintName ?? "Your own" : "Not set", car: car?.trim ?? "", cars: String(g.cars.length) }[s];
  };
  const guessOf = (parts: string[]) => {
    const e = estimate(records.plans, parts);
    if (!e.priced) return "";
    return `${e.low || e.high ? "about " : ""}${range(e.low, e.high)}${parts.length > 1 && e.unpriced ? `, ${e.unpriced} without a price` : ""}`;
  };
  /** What to buy or ask for, out of the first line of the note on the part: "Oil type: 0W-20 full synthetic, …". */
  const needs = (s: Section | null) => (s && isPart(s) ? whatItTakes(records.plans.find((p) => p.part === s)?.note) : undefined);
  const capital = (t: string) => t[0].toUpperCase() + t.slice(1);
  const priceOf = (part: string) => { const g = guessOf([part]); return g ? <p className="gar-guess">{capital(g)}</p> : undefined; };
  const pressed = due.filter((w) => pressing(w.state)).map((w) => w.part), later = due.filter((w) => !pressing(w.state)).map((w) => w.part);
  const aboutOf = (s: Section): ReactNode => {
    if (isPart(s)) {
      const w = wear(s);
      return <>{needs(s) && <b>{needs(s)} </b>}{w.says}.{guessOf([s]) && ` ${capital(guessOf([s]))}.`}{w.last && <> Last: <Words>{w.last.title}</Words>, {day(w.last.date)}{w.last.shop && `, ${w.last.shop}`}.</>}</>;
    }
    return {
      due: due.length ? `What needs doing first.${guessOf(pressed) && ` Due now or soon: ${guessOf(pressed)}.`}${guessOf(later) && ` Later: ${guessOf(later)}.`}` : "Set when a part is due and it shows up here.",
      log: "Everything done to the car, newest first.",
      miles: now ? `${sayMiles(now)}, read ${day(now.date)}.` : "Log it now and then, and parts that go by miles can count down.",
      paint: "The colour it has in here.",
      car: "Its details and its VIN.",
      cars: "Change car, or add one.",
    }[s];
  };

  // ── What is in an open section ──
  const jobTile = (job: Job, place: Place): Tile => ({
    id: job._id, place, label: `${job.title}, ${day(job.date)}`, name: <Words>{job.title}</Words>, tag: day(job.date),
    price: job.cost === undefined ? undefined : <Cash><Amount>{cardAmount(job.cost)}</Amount></Cash>,
    sub: [day(job.date), job.miles === undefined ? "mileage not logged" : sayMiles({ miles: job.miles, about: job.about }), job.shop].filter(Boolean).join(", "),
    says: job.notes ? <Words>{job.notes}</Words> : job.cost === undefined ? "No price logged" : undefined, does: "Change", run: () => setDialog({ is: "work", job }),
  });
  const logTile = (part?: PartId): Tile => ({ id: "add", adds: true, label: "Log work", name: "Log work", sub: "What was done, when, where and for how much", does: "Log", run: () => setDialog({ is: "work", part }) });
  const tilesOf = (s: Section): Tile[] => {
    if (isPart(s)) {
      const w = wear(s), plan = records.plans.find((p) => p.part === s), set = !!plan && !!(plan.everyMiles || plan.everyMonths || plan.atMiles || plan.flaggedOn);
      return [
        ...workOn(records.work, s).map((j) => jobTile(j, s)),
        { ...logTile(s), says: w.says, state: w.state },
        { id: "plan", price: priceOf(s), label: "When it’s due", name: "When it’s due", tag: set ? tag({ ...w, last: undefined }, day) : "Not set", place: s, sub: set ? w.says : "No limit set", says: plan?.note ? <Words>{plan.note}</Words> : "Your owner’s manual has the numbers", state: set ? w.state : undefined, does: set ? "Change" : "Set", run: () => setDialog({ is: "plan", part: s }) },
      ];
    }
    switch (s) {
      case "due": return due.map((w) => ({ id: w.part, price: priceOf(w.part), label: partName(w.part), name: partName(w.part), tag: w.state === "now" ? "Due now" : w.state === "soon" ? "Due soon" : "Planned", place: w.part as PartId, sub: w.last ? `Last done ${day(w.last.date)}` : "Not logged yet", says: w.says, state: w.state, run: () => enter(w.part as PartId) }));
      case "log": return [...records.work.map((j) => jobTile(j, (j.parts[0] as PartId) ?? "all")), logTile()];
      case "miles": return [
        ...records.miles.map((r): Tile => ({ id: r._id, label: `${sayMiles(r)}, ${day(r.date)}`, name: sayMiles(r), tag: day(r.date), sub: day(r.date), says: r.about ? "An estimate. Change it when you have the exact number." : "Read off the dash", place: "odometer", does: "Change", run: () => setDialog({ is: "miles", reading: r }) })),
        { id: "add", adds: true, label: "Log the odometer", name: "Log the odometer", sub: "An estimate is fine, and it will say that it is one", does: "Log", run: () => setDialog({ is: "miles" }) },
      ];
      case "paint": return PAINTS.map((p) => ({
        id: p.hex, label: p.name, name: p.name, colour: p.hex, sub: car?.paint === p.hex ? "The colour it has now" : "Trying it on", says: car?.paint === p.hex ? "On the car" : "Not on it yet", does: "Paint it",
        run: () => { if (car) savePaint({ id: car._id, paint: p.hex, paintName: p.name }).then(() => say(`painted ${p.name.toLowerCase()}`, car.paint ? () => void savePaint({ id: car._id, paint: car.paint!, paintName: car.paintName ?? null }) : undefined), () => say("That didn't save. Try again.")); },
      }));
      case "car": return car ? [{ id: "edit", label: "Change its details", name: carTitle(car), place: "home", sub: now ? sayMiles(now) : "Odometer not logged", says: car.notes ? <Words>{car.notes}</Words> : undefined, does: "Change", run: () => setDialog({ is: "car", car }) }] : [];
      case "cars": return [
        ...g.cars.map((c): Tile => ({ id: c._id, label: c.name, name: c.name, colour: c.paint ?? NO_PAINT, sub: carTitle(c), says: c._id === car?._id ? "In the shop" : "Parked", does: "Bring it in", run: () => choose(c._id) })),
        { id: "new", adds: true, label: "Add a car", name: "Add a car", sub: "Each car keeps its own work, mileage and plans", does: "Add", run: () => setDialog({ is: "car" }) },
      ];
    }
  };
  const tiles = section ? tilesOf(section) : [];
  const picked = Math.min(at, Math.max(0, tiles.length - 1)), tile = tiles[picked] as Tile | undefined;
  const pick = (i: number) => { setAt(i); if (section === "paint") setTried(tiles[i]?.colour ?? null); };

  // The camera goes to whatever is lit.
  const place: Place = section ? tile?.place ?? placeOf(section) : placeOf(row);
  const spot = useMemo(() => spotOf(body ?? bodyOf(undefined), place), [body, place]);

  // ── Where the car may stand: what the menu leaves free ──
  const root = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, []);
  const inside = section !== null;
  const edges = useMemo(() => {
    const { w, h } = size;
    if (isLaptop) return inside ? { left: w * 0.12, right: w * 0.16, top: h * 0.04, bottom: h * 0.12 } : { left: w * 0.2, right: w * 0.05, top: h * 0.1, bottom: h * 0.06 };
    return { left: 0, right: 0, top: 96, bottom: inside ? h * 0.42 : h * 0.55 };
  }, [size, isLaptop, inside]);

  // ── Small pictures for the tiles, taken off the stage itself ──
  const shop = useRef<Shop | null>(null);
  const [standing, setStanding] = useState(0);
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const wanted = [...new Set(tiles.flatMap((t) => (t.place && !t.adds ? [t.place] : [])))].join(" ");
  const look = `${standing} ${car?.paint} ${isDark}`;
  useEffect(() => {
    if (!standing || !wanted || !shop.current) return;
    // One at a time, once the camera has mostly arrived, and never one that is already there.
    const left = wanted.split(" ").filter((p) => !pictures[`${look} ${p}`]);
    let timer = window.setTimeout(function next() {
      const p = left.shift();
      const taken = p && shop.current?.snap(spotOf(body ?? bodyOf(undefined), p as Place));
      if (taken) setPictures((old) => ({ ...old, [`${look} ${p}`]: taken }));
      if (left.length) timer = window.setTimeout(next, 50);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, look]);

  // ── Keys ──
  const moved = useRef(false);
  useEffect(() => {
    const el = (inside ? strip : list).current?.children[inside ? picked : on] as HTMLElement | undefined;
    if (moved.current) el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [inside, picked, on, tab]);
  useEffect(() => { root.current?.querySelector(".gar-tabs [aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [tab]);
  const key = (does: () => void) => () => { moved.current = true; does(); };
  const upDown = (by: number) => key(() => (inside ? tiles.length && pick((picked + by + tiles.length) % tiles.length) : light((on + by + rows.length) % rows.length)));
  const sideways = (by: number) => key(() => (inside ? tiles.length && pick((picked + by + tiles.length) % tiles.length) : toTab(tab + by)));
  const select = () => (inside ? tile?.run() : enter(row));
  const press = () => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.matches("button, a")) { moved.current = true; el.click(); } else key(select)();
  };
  const nearer = () => shop.current?.zoom(1), further = () => shop.current?.zoom(-1);
  const flip = () => setPage((shown + 1) % PAGES.length);
  const logWork = () => setDialog({ is: "work", part: section && isPart(section) ? section : undefined });
  useShortcuts({
    "+": nearer, "=": nearer, PageUp: nearer, "-": further, PageDown: further, "/": () => {},
    ...(car && {
      ArrowDown: upDown(1), ArrowUp: upDown(-1), ArrowRight: sideways(1), ArrowLeft: sideways(-1), Enter: press, r: flip,
      q: key(() => toTab(tab - 1)), "[": key(() => toTab(tab - 1)), e: key(() => toTab(tab + 1)), "]": key(() => toTab(tab + 1)),
      n: logWork, m: () => setDialog({ is: "miles" }),
    }),
    ...(inside && { Escape: key(back), Backspace: key(back) }),
  }, isLaptop && open && !dialog, root, true);

  // A swipe across the list changes tab, the way the two keycaps do.
  const from = useRef<{ x: number; y: number } | null>(null);
  const swipe = {
    onTouchStart: (e: TouchEvent) => { from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; },
    onTouchEnd: (e: TouchEvent) => {
      const a = from.current, b = e.changedTouches[0];
      from.current = null;
      if (a && Math.abs(b.clientX - a.x) > 60 && Math.abs(b.clientX - a.x) > 2 * Math.abs(b.clientY - a.y)) toTab(tab + (b.clientX < a.x ? 1 : -1));
    },
  };

  const shown = page ?? (isLaptop ? 1 : 0);
  const cost = spent(records.work), toCome = estimate(records.plans, pressed);
  const toLog = () => { setTab(TABS.findIndex((t) => t.rows.includes("log"))); enter("log"); };
  const close = () => setDialog(null);
  const first = due.find((w) => pressing(w.state));

  return (
    <div className="gar" ref={root} data-inside={inside || undefined}>
      <Stage shop={shop} body={body} paint={tried ?? car?.paint ?? NO_PAINT} miles={now && !isAbout(now) ? String(now.miles) : ""} spot={spot} night={isDark} open={open} ready={() => setStanding((n) => n + 1)} edges={edges} />
      <div className="gar-shade" aria-hidden />

      <OwnEye id="garage">
        <header className="gar-top">
          {section ? (
            <button type="button" className="gar-crumb" onClick={back} aria-label={`Back to ${TABS[tab].name}`}><ChevronLeft aria-hidden /><span>{TABS[tab].name} /</span><b>{sectionName(section)}</b></button>
          ) : (
            <div className="gar-head">
              <button type="button" className="gar-back" onClick={leave} aria-label="Back to home" title="Back to home"><ChevronLeft aria-hidden /></button>
              <h2>{SHOP_NAME}</h2>
            </div>
          )}
          {car && !section && (
            <div className="gar-tabs">
              <button type="button" className="gar-key" onClick={() => toTab(tab - 1)} aria-label="Tab before">Q</button>
              <div role="tablist" aria-label="Garage" className="hide-scrollbar">
                {TABS.map((t, i) => (
                  <button type="button" role="tab" key={t.name} aria-selected={i === tab} tabIndex={i === tab ? 0 : -1} onClick={() => { moved.current = false; toTab(i); }}>
                    <span>{t.rows.some((s) => pressing(stateOf(s))) && <><Mark /><span className="sr-only">Something is due: </span></>}{t.name}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="gar-key" onClick={() => toTab(tab + 1)} aria-label="Next tab">E</button>
            </div>
          )}
        </header>

        {car && (
          <div className="gar-cash">
            {cost.priced > 0 && (
              <button type="button" onClick={toLog} aria-label="Spent so far. Open the work log" title={cost.unpriced ? `${cost.unpriced} logged without a price, so it was more than this` : "Open the work log"}>
                <span>Spent so far</span><Cash><Amount>{cardAmount(cost.total)}</Amount></Cash>
              </button>
            )}
            <MoneyEye of="what the car has cost" />
            {toCome.priced > 0 && <p>Due now or soon <b>{capital(guessOf(pressed))}</b></p>}
          </div>
        )}

        {garage === undefined ? <p className="gar-none">Looking up your cars</p> : !car ? (
          <div className="gar-none"><p>No car in here yet.</p><button type="button" className="gar-go" onClick={() => setDialog({ is: "car" })}>Add your car</button></div>
        ) : !section ? (
          <div className="gar-list" {...swipe}>
            <div className="gar-rows hide-scrollbar" ref={list} data-long={rows.length > 8 || undefined}>
              {rows.map((s, i) => {
                const state = stateOf(s);
                return (
                  <button type="button" key={s} aria-current={i === on || undefined} data-state={state}
                    onFocus={(e) => { if (i !== on && e.currentTarget.matches(":focus-visible")) light(i); }}
                    onClick={() => { moved.current = false; if (isLaptop || i === on) enter(s); light(i); }}>
                    {pressing(state) && <Mark />}<span>{sectionName(s)}</span><em>{valueOf(s)}</em>
                  </button>
                );
              })}
            </div>
            <p className="gar-count" aria-hidden><b>{on + 1}</b> / {rows.length}</p>
            <p className="gar-about" aria-live="polite">{aboutOf(row)}</p>
          </div>
        ) : (
          <div className="gar-pick">
            {tile ? (
              <div className="gar-what" aria-live="polite">
                {tile.price}
                <div><h3>{tile.name}</h3><p className="gar-count" aria-hidden><b>{picked + 1}</b> / {tiles.length}</p></div>
                {tile.sub && <p>{tile.sub}</p>}
                {tile.id !== "plan" && needs(section) && <p className="gar-needs">{needs(section)}</p>}
              </div>
            ) : <div className="gar-what"><h3>Nothing planned</h3><p>Open a part and set when it&apos;s due.</p></div>}
            <div className="gar-tiles hide-scrollbar" ref={strip}>
              {tiles.map((t, i) => {
                const picture = t.place && pictures[`${look} ${t.place}`];
                return (
                  <button type="button" key={t.id} aria-label={t.label} aria-current={i === picked || undefined} data-colour={t.colour ? "" : undefined}
                    style={t.colour ? ({ "--c": t.colour } as CSSProperties) : picture ? { backgroundImage: `url(${picture})` } : undefined}
                    onFocus={(e) => { if (i !== picked && e.currentTarget.matches(":focus-visible")) pick(i); }}
                    onClick={() => { moved.current = false; if (i === picked) t.run(); else pick(i); }}>
                    {t.adds && <Plus aria-hidden />}{t.tag && <span data-state={t.state}>{t.tag}</span>}
                  </button>
                );
              })}
              {section === "paint" && (
                <label className="gar-own" aria-label="Any other colour"><Plus aria-hidden /><input type="color" value={tried ?? car.paint ?? NO_PAINT} onChange={(e) => setTried(e.target.value)} onBlur={(e) => { if (e.target.value !== car.paint && !PAINTS.some((p) => p.hex === e.target.value)) void savePaint({ id: car._id, paint: e.target.value, paintName: null }); }} /></label>
              )}
            </div>
            <div className="gar-says">
              <p>{pressing(tile?.state) && <Mark />}{tile?.says}</p>
              {tile && <button type="button" className="gar-go" onClick={tile.run}>{tile.does ?? "Open"}</button>}
            </div>
          </div>
        )}

        {car && (
          <aside className="gar-card" data-page={shown} aria-label="The car">
            <div className="gar-dots">
              {PAGES.map((p, i) => <button type="button" key={p} aria-label={p} aria-pressed={i === shown} onClick={() => setPage(i)} />)}
              <button type="button" className="gar-key" onClick={flip} aria-label="Next page of the card">R</button>
            </div>
            <button type="button" className="gar-name" onClick={flip} aria-expanded={shown > 0}>
              <span>{car.make ?? "Your car"}</span><b>{car.make && car.model ? [car.year, car.model, car.trim].filter(Boolean).join(" ") : car.name}</b>
              {body?.standIn && <i>Stand-in shape</i>}
            </button>
            {shown === 1 && (
              <ul>
                {bars(records, today).map((b) => (
                  <li key={b.name} data-state={b.state} title={b.says}>
                    <strong>{b.name}</strong><em>{b.left !== null && b.state !== "now" ? `${Math.round(b.left * 100)}%` : tag(b, day)}</em>
                    <i data-empty={b.left === null || undefined} style={{ "--left": b.left ?? 0 } as CSSProperties} {...(b.left !== null && { role: "meter", "aria-label": b.name, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(b.left * 100) })} />
                    <span className="sr-only">{b.says}</span>
                  </li>
                ))}
              </ul>
            )}
            {shown === 2 && (
              <dl>
                {([["Year", car.year], ["Trim", car.trim], ["Paint", car.paint ? car.paintName ?? "Your own" : undefined], ["Tires", car.tireSize]] as const).map(([k, value]) => <div key={k}><dt>{k}</dt><dd>{value ?? "Not added"}</dd></div>)}
                <div><dt>VIN</dt><dd><Vin key={car._id} car={car} /></dd></div>
                <div><dt>Work</dt><dd>{records.work.length ? `${records.work.length} logged${cost.unpriced ? `, ${cost.unpriced} without a price` : ""}` : "None logged"}</dd></div>
              </dl>
            )}
            {shown > 0 && <p><strong>Odometer</strong><b>{now ? sayMiles(now) : "Not logged"}</b></p>}
            {shown === 2 && body?.credit && <small>3D model by <a href={body.credit.link} target="_blank" rel="noopener noreferrer">{body.credit.by}</a>, <a href={body.credit.licenceLink} target="_blank" rel="noopener noreferrer">{body.credit.licence}</a>, modified</small>}
          </aside>
        )}
      </OwnEye>

      {first && !inside && <p className="gar-next"><b>{partName(first.part)}</b> {first.state === "now" ? "is due" : "is due soon"}</p>}
      <div className="gar-hints">
        <span>Zoom <button type="button" className="gar-key" onClick={nearer} aria-label="Zoom in">+</button><button type="button" className="gar-key" onClick={further} aria-label="Zoom out">−</button></span>
        {car && <button type="button" onClick={logWork}>Log work <kbd>N</kbd></button>}
        {car && <button type="button" onClick={select}>{inside ? tile?.does ?? "Open" : "Select"} <kbd>↵</kbd></button>}
        <button type="button" onClick={inside ? back : leave}>{inside ? "Back" : "Home"} <kbd>esc</kbd></button>
      </div>

      {dialog?.is === "work" && car && <WorkForm car={car} records={records} today={today} part={dialog.part} job={dialog.job} say={say} close={close} />}
      {dialog?.is === "miles" && car && <MilesForm car={car} records={records} today={today} reading={dialog.reading} say={say} close={close} />}
      {dialog?.is === "plan" && car && <PlanForm car={car} records={records} today={today} part={dialog.part} close={close} />}
      {dialog?.is === "car" && <CarForm car={dialog.car} added={choose} say={say} close={close} />}
    </div>
  );
}
