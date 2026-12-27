"use client";

import "./garage/garage.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { AREAS, bars, carTitle, dueNext, partName, readings, sayDate, sayMiles, spent, wearOf, workOn, type PartId, type State, type Wear } from "@/convex/garageLogic";
import { Amount, Cash, MoneyEye, MoneyShown, OwnEye } from "@/components/money/Money";
import { useIsLaptop, useShortcuts } from "../os/hooks";
import { cardAmount, coverAmounts } from "./bank/logic";
import { bodyOf, NO_PAINT, PAINTS, spotOf, type Place } from "./garage/bodies";
import { CarForm, MilesForm, PlanForm, WorkForm, type Say } from "./garage/forms";
import { areaName, headOf, openArea, partsOf, recordsOf, tag, type Car, type Garage, type Job, type Level, type Miles } from "./garage/logic";
import type { Shop } from "./garage/scene";
import Stage from "./garage/Stage";

interface Props {
  garage: Garage | undefined;
  today: string;
  isDark: boolean;
  /** It is the app on the screen, with nothing over it. */
  open: boolean;
  say: Say;
}

interface Row {
  id: string;
  name: ReactNode;
  value?: ReactNode;
  state?: State;
  /** Said under the list while this row is lit. */
  about?: ReactNode;
  place?: Place;
  run?: () => void;
  goes?: boolean;
  paint?: string;
}

type Dialog = { is: "work"; part?: PartId; job?: Job } | { is: "miles"; reading?: Miles } | { is: "plan"; part: PartId } | { is: "car"; car?: Car };

const EMPTY: Garage = { cars: [], work: [], miles: [], plans: [] };
const KEPT = "garage-car";

/** His words, with any amounts in them hidden like the rest. */
function Words({ children }: { children: string }) {
  return <MoneyShown.Consumer>{(eye) => (eye.shown ? children : coverAmounts(children))}</MoneyShown.Consumer>;
}

function Vin({ car }: { car: Car }) {
  const [open, setOpen] = useState(false);
  const vin = useQuery(api.garage.getVin, open ? { car: car._id } : "skip");
  if (!car.vinEnd) return <>Not added</>;
  return <button type="button" className="gar-vin" aria-expanded={open} onClick={() => setOpen(!open)}>{open && vin ? vin : `••••• ${car.vinEnd}`}<em>{open ? "Hide" : "Show all"}</em></button>;
}

function Bars({ list }: { list: ReturnType<typeof bars> }) {
  return (
    <ul className="gar-bars" aria-label="How it is doing">
      {list.map((b) => (
        <li key={b.name} data-state={b.state}>
          <strong>{b.name}</strong>
          <i data-empty={b.left === null || undefined} style={{ ["--left" as string]: b.left ?? 0 }} {...(b.left !== null && { role: "meter", "aria-label": b.name, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(b.left * 100) })} />
          <em>{b.says}</em>
        </li>
      ))}
    </ul>
  );
}

/** The shop: the car on its floor, and a menu of its parts that goes deeper as he picks. */
export default function GarageSection({ garage, today, isDark, open, say }: Props) {
  const g = garage ?? EMPTY;
  const isLaptop = useIsLaptop() === true;
  const [carId, setCarId] = useState<string | null>(() => (typeof window === "undefined" ? null : localStorage.getItem(KEPT)));
  const car = g.cars.find((c) => c._id === carId) ?? g.cars[0];
  const records = useMemo(() => recordsOf(g, car), [g, car]);
  const [path, setPath] = useState<Level[]>([{ at: "root" }]);
  const [lit, setLit] = useState<number[]>([0]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const savePaint = useMutation(api.garage.saveCar);

  const level = path[path.length - 1];
  const go = (to: Level, first = 0) => { setPath([...path, to]); setLit([...lit, first]); };
  const back = () => { setTried(null); setPath(path.slice(0, -1)); setLit(lit.slice(0, -1)); };
  const choose = (id: string) => { setCarId(id); localStorage.setItem(KEPT, id); setPath([{ at: "root" }]); setLit([0]); setTried(null); };

  const day = (d: string) => sayDate(d, today);
  const now = readings(records)[0];
  const due = useMemo(() => dueNext(records, today), [records, today]);
  const pressing = due.filter((w) => w.state === "now").length;
  const body = car ? bodyOf(car.body) : null;

  const lastLine = (w: Wear<Job>) => w.last && <>Last: <Words>{w.last.title}</Words>, {day(w.last.date)}{w.last.shop && `, ${w.last.shop}`}</>;
  const partRow = (part: PartId): Row => {
    const wear = wearOf(records, part, today);
    return { id: part, name: partName(part), value: tag(wear, day), state: wear.state, place: part, about: <><b>{wear.says}</b>{lastLine(wear)}</>, goes: true, run: () => go({ at: "part", part }) };
  };
  const jobRow = (job: Job, place: Place): Row => ({
    id: job._id, place, name: <Words>{job.title}</Words>,
    value: <>{job.cost === undefined ? "No price" : <Amount>{cardAmount(job.cost)}</Amount>}<small>{day(job.date)}</small></>,
    about: (
      <>
        <b>{[day(job.date), job.shop].filter(Boolean).join(", ")}</b>
        <span>{job.miles === undefined ? "Mileage not logged" : `At ${sayMiles({ miles: job.miles, about: job.about })}`}</span>
        {job.notes && <span><Words>{job.notes}</Words></span>}
      </>
    ),
    run: () => setDialog({ is: "work", job }),
  });
  const log = (part?: PartId): Row => ({ id: "add", name: <><Plus size={18} aria-hidden />Log work</>, place: part ?? "all", about: "What was done, when, where, what it cost and the mileage.", run: () => setDialog({ is: "work", part }) });

  const screens: Record<Level["at"], () => { title: string; rows: Row[]; none?: string }> = {
    root: () => ({
      title: "Shop menu",
      rows: [
        { id: "due", name: "Due next", place: "home", goes: true, state: pressing ? "now" : due[0]?.state, value: pressing ? `${pressing} due now` : due.length ? `${due.length} planned` : "Nothing set", about: due.length ? due.slice(0, 2).map((w) => <span key={w.part}><b>{partName(w.part)}</b>{w.says}</span>) : "Set when a part is due and it shows up here.", run: () => go({ at: "due" }) },
        ...AREAS.map((a): Row => {
          const head = headOf(records, a.id, today);
          return { id: a.id, name: a.name, value: tag(head, day), state: head.state, place: head.part as PartId, goes: true, about: <><b>{partName(head.part)}: {head.says}</b>{lastLine(head)}</>, run: () => go(openArea(a.id)) };
        }),
        { id: "log", name: "All work", value: records.work.length ? `${records.work.length} logged` : "None yet", place: "all", goes: true, about: "Everything done to it, newest first.", run: () => go({ at: "log" }) },
        { id: "miles", name: "Odometer", value: now ? sayMiles(now) : "Not logged", place: "odometer", goes: true, about: now ? `Read ${day(now.date)}` : "Log it now and then, and the parts that go by miles can count down.", run: () => go({ at: "miles" }) },
        { id: "paint", name: "Paint", value: car?.paint ? car.paintName ?? "Your own" : "Not set", paint: car?.paint, place: "paint", goes: true, about: "The colour it has in here.", run: () => go({ at: "paint" }, Math.max(0, PAINTS.findIndex((p) => p.hex === car?.paint))) },
        { id: "car", name: "This car", value: car?.trim, place: "home", goes: true, about: "Its details and its VIN.", run: () => go({ at: "car" }) },
        { id: "cars", name: "Your cars", value: String(g.cars.length), place: "home", goes: true, about: "Change car, or add one.", run: () => go({ at: "cars" }) },
      ],
    }),
    due: () => ({
      title: "Due next",
      rows: due.map((w) => ({ ...partRow(w.part as PartId), value: w.state === "now" ? "Due now" : w.state === "soon" ? "Due soon" : "Planned" })),
      none: "Nothing has a limit yet. Open a part and set when it's due.",
    }),
    area: () => ({ title: areaName((level as { area: (typeof AREAS)[number]["id"] }).area), rows: partsOf((level as { area: (typeof AREAS)[number]["id"] }).area).map((p) => partRow(p.id)) }),
    part: () => {
      const { part } = level as { part: PartId };
      const wear = wearOf(records, part, today), plan = records.plans.find((p) => p.part === part);
      const set = !!plan && (plan.everyMiles || plan.everyMonths || plan.atMiles || plan.flaggedOn);
      return {
        title: partName(part),
        rows: [
          log(part),
          { id: "plan", name: "When it's due", place: part, state: wear.state === "open" || wear.state === "none" ? undefined : wear.state, value: set ? tag({ ...wear, last: undefined }, day) : "Not set", about: <><b>{wear.says}</b>{plan?.note && <span><Words>{plan.note}</Words></span>}</>, run: () => setDialog({ is: "plan", part }) },
          ...workOn(records.work, part).map((j) => jobRow(j, part)),
        ],
      };
    },
    log: () => ({ title: "All work", rows: [log(), ...records.work.map((j) => jobRow(j, (j.parts[0] as PartId) ?? "all"))] }),
    miles: () => ({
      title: "Odometer",
      rows: [
        { id: "add", name: <><Plus size={18} aria-hidden />Log the odometer</>, place: "odometer", about: "An estimate is fine, and it will say that it is one.", run: () => setDialog({ is: "miles" }) },
        ...records.miles.map((r): Row => ({ id: r._id, name: sayMiles(r), value: day(r.date), place: "odometer", about: r.about ? "An estimate. Press it to put in the exact number." : "Read off the dash.", run: () => setDialog({ is: "miles", reading: r }) })),
      ],
    }),
    paint: () => ({
      title: "Paint",
      rows: PAINTS.map((p) => ({
        id: p.hex, name: p.name, paint: p.hex, place: "paint", value: car?.paint === p.hex ? "On the car" : undefined, about: "Press to keep it.",
        run: () => { if (car) savePaint({ id: car._id, paint: p.hex, paintName: p.name }).then(() => say(`painted ${p.name.toLowerCase()}`, car.paint ? () => void savePaint({ id: car._id, paint: car.paint!, paintName: car.paintName ?? null }) : undefined), () => say("That didn't save. Try again.")); },
      })),
    }),
    car: () => ({ title: "This car", rows: [{ id: "edit", name: "Change its details", place: "home", run: () => car && setDialog({ is: "car", car }) }] }),
    cars: () => ({
      title: "Your cars",
      rows: [
        ...g.cars.map((c): Row => ({ id: c._id, name: c.name, paint: c.paint, value: c._id === car?._id ? "In the shop" : undefined, place: "home", about: carTitle(c), run: () => choose(c._id) })),
        { id: "new", name: <><Plus size={18} aria-hidden />Add a car</>, place: "home", about: "Each car keeps its own work, mileage and plans.", run: () => setDialog({ is: "car" }) },
      ],
    }),
  };
  const { title, rows, none } = screens[level.at]();
  const at = Math.min(lit[lit.length - 1], Math.max(0, rows.length - 1));
  const row = rows[at] as Row | undefined;
  const light = (i: number) => { setLit([...lit.slice(0, -1), i]); if (level.at === "paint") setTried(rows[i]?.id ?? null); };

  // The camera goes where the lit row is.
  const place: Place = row?.place ?? "home";
  const spot = useMemo(() => spotOf(body ?? bodyOf(undefined), place), [body, place]);

  const root = useRef<HTMLDivElement>(null), menu = useRef<HTMLElement>(null), foot = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: 0, right: 0, top: 0, bottom: 0 });
  useLayoutEffect(() => {
    if (!isLaptop) { setEdges({ left: 0, right: 0, top: 0, bottom: 0 }); return; }
    const measure = () => setEdges({ left: (menu.current?.offsetWidth ?? 0) + 16, right: 0, top: 0, bottom: foot.current?.offsetHeight ?? 0 });
    const watch = new ResizeObserver(measure);
    for (const el of [menu.current, foot.current]) if (el) watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, [isLaptop, !!car]);

  const rowAt = (i: number) => list.current?.children[i] as HTMLElement | undefined;
  const moved = useRef(false), shop = useRef<Shop | null>(null);
  // A new level starts with its lit row in sight, and with the focus if the keyboard brought him here.
  useEffect(() => {
    if (moved.current) rowAt(at)?.focus({ preventScroll: true });
    rowAt(at)?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path.length, at]);
  const move = (by: number) => () => { if (!rows.length) return; moved.current = true; light((at + by + rows.length) % rows.length); };
  const nearer = () => shop.current?.zoom(1), further = () => shop.current?.zoom(-1);
  // Enter picks the lit row, unless the focus is on a button of its own.
  const enter = () => {
    const on = document.activeElement;
    if (on instanceof HTMLElement && on.matches("button, a")) on.click(); else { moved.current = true; row?.run?.(); }
  };
  useShortcuts({
    Enter: enter, "+": nearer, "=": nearer, PageUp: nearer, "-": further, PageDown: further,
    ArrowDown: move(1), ArrowUp: move(-1),
    ArrowRight: () => { moved.current = true; row?.run?.(); },
    ...(path.length > 1 && { ArrowLeft: back, Backspace: back, Escape: back }),
    ...(car && { n: () => setDialog({ is: "work", part: level.at === "part" ? level.part : undefined }), m: () => setDialog({ is: "miles" }) }),
  }, isLaptop && open && !dialog, root, true);

  const cost = spent(records.work);
  const close = () => setDialog(null);

  return (
    <div className="gar" ref={root} data-level={level.at}>
      <div className="gar-top">
        <Stage shop={shop} body={body} paint={tried ?? car?.paint ?? NO_PAINT} spot={spot} night={isDark} open={open} edges={edges} />

        {car && (
          <OwnEye id="garage">
            <div className="gar-hud">
              <span title="What the logged work cost">{cost.priced > 0 && <Cash><Amount>{cardAmount(cost.total)}</Amount></Cash>}<MoneyEye of="what the car has cost" /></span>
              <p>{cost.priced ? `spent on ${cost.priced} ${cost.priced === 1 ? "job" : "jobs"}` : "no prices logged"}{cost.unpriced > 0 && cost.priced > 0 && `, ${cost.unpriced} without a price`}</p>
            </div>
          </OwnEye>
        )}
        {body && (body.standIn || body.credit) && (
          <p className="gar-note">
            {body.standIn ? "Stand-in shape, not this car's own model" : <>Model by <a href={body.credit!.link} target="_blank" rel="noopener noreferrer">{body.credit!.by}</a>, <a href={body.credit!.licenceLink} target="_blank" rel="noopener noreferrer">{body.credit!.licence}</a>, modified</>}
          </p>
        )}
      </div>

      <OwnEye id="garage">
        <section className="gar-menu" ref={menu} aria-label="Garage menu">
          <header>
            <h2>{car ? carTitle(car) : "Garage"}</h2>
            {car && <p>{now ? sayMiles(now) : "Odometer not logged"}</p>}
          </header>
          {garage === undefined ? <p className="gar-none">Looking up your cars</p> : !car ? (
            <div className="gar-none">
              <p>No car in here yet.</p>
              <button type="button" className="os-btn" onClick={() => setDialog({ is: "car" })}>Add your car</button>
            </div>
          ) : (
            <>
              <nav className="gar-strip" aria-label="Where you are">
                {path.length > 1 ? <button type="button" onClick={back}><ChevronLeft size={19} aria-hidden />{title}</button> : <span>{title}</span>}
                {rows.length > 0 && <em aria-hidden>{at + 1} / {rows.length}</em>}
              </nav>
              <div className="gar-scroll">
                {level.at === "car" && (
                  <dl className="gar-facts">
                    {([["Year", car.year], ["Make", car.make], ["Model", car.model], ["Trim", car.trim], ["Paint", car.paint ? car.paintName ?? "Your own" : undefined], ["Tires", car.tireSize]] as const).map(([k, value]) => <div key={k}><dt>{k}</dt><dd>{value ?? "Not added"}</dd></div>)}
                    <div><dt>VIN</dt><dd><Vin key={car._id} car={car} /></dd></div>
                    {car.notes && <div data-long><dt>Notes</dt><dd><Words>{car.notes}</Words></dd></div>}
                  </dl>
                )}
                <div className="gar-rows" ref={list}>
                  {rows.map((r, i) => (
                    <button
                      type="button" key={r.id} aria-current={i === at || undefined} data-state={r.state}
                      onFocus={(e) => { if (i !== at && e.currentTarget.matches(":focus-visible")) light(i); }}
                      onClick={() => { moved.current = false; light(i); r.run?.(); }}
                    >
                      {r.paint && <i className="gar-swatch" style={{ background: r.paint }} />}
                      <span>{r.name}</span>
                      <em>{r.value}</em>
                      {r.goes && <ChevronRight size={17} aria-hidden />}
                    </button>
                  ))}
                </div>
                {level.at === "paint" && (
                  <label className="gar-own">Any other colour<input type="color" value={tried ?? car.paint ?? NO_PAINT} onChange={(e) => setTried(e.target.value)} onBlur={(e) => { if (e.target.value !== car.paint && !PAINTS.some((p) => p.hex === e.target.value)) void savePaint({ id: car._id, paint: e.target.value, paintName: null }); }} /></label>
                )}
                {rows.length === 0 && none && <p className="gar-none">{none}</p>}
              </div>
              {row?.about && <div className="gar-about" aria-live="polite">{typeof row.about === "string" ? <span>{row.about}</span> : row.about}</div>}
            </>
          )}
        </section>
      </OwnEye>

      {car && <div className="gar-foot" ref={foot}><Bars list={bars(records, today)} /></div>}

      {dialog?.is === "work" && car && <WorkForm car={car} records={records} today={today} part={dialog.part} job={dialog.job} say={say} close={close} />}
      {dialog?.is === "miles" && car && <MilesForm car={car} records={records} today={today} reading={dialog.reading} say={say} close={close} />}
      {dialog?.is === "plan" && car && <PlanForm car={car} records={records} today={today} part={dialog.part} close={close} />}
      {dialog?.is === "car" && <CarForm car={dialog.car} added={choose} say={say} close={close} />}
    </div>
  );
}
