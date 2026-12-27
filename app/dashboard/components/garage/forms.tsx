"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { clash, cleanVin, partName, PARTS, readings, type PartId } from "@/convex/garageLogic";
import AddModal, { FormField, FormInput, FormSelect, FormTextarea } from "../AddModal";
import { BODIES } from "./bodies";
import { partsOf, typed, type Car, type CarRecords, type Job, type Miles } from "./logic";

const FAILED = "That didn't save. Check your connection and try again.";

export type Say = (text: string, undo?: () => void) => void;

/** Saves once, closes when it has, and keeps what he typed when it hasn't. */
function useSaving(close: () => void) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return {
    error, setError,
    async run(work: () => Promise<unknown>) {
      if (busy) return;
      setBusy(true);
      setError("");
      try { await work(); close(); } catch { setError(FAILED); setBusy(false); }
    },
  };
}

function Form({ title, error, submit, label = "Save", close, size, extra, children }: { title: string; error: string; submit: () => void; label?: string; close: () => void; size?: "lg"; extra?: ReactNode; children: ReactNode }) {
  return (
    <AddModal title={title} open onClose={close} onSubmit={submit} submitLabel={label} accentColor="" size={size}>
      {children}
      {extra}
      {error && <p className="gar-error" role="alert">{error}</p>}
    </AddModal>
  );
}

function Check({ on, set, children }: { on: boolean; set: (on: boolean) => void; children: ReactNode }) {
  return <label className="gar-check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{children}</label>;
}

const shown = (n: number | undefined) => (n === undefined ? "" : n.toLocaleString("en-US"));

export function WorkForm({ car, records, today, part, job, say, close }: { car: Car; records: CarRecords; today: string; part?: PartId; job?: Job; say: Say; close: () => void }) {
  const save = useMutation(api.garage.saveWork), setGone = useMutation(api.garage.setGone);
  const [title, setTitle] = useState(job?.title ?? "");
  const [date, setDate] = useState(job?.date ?? today);
  const [parts, setParts] = useState<string[]>(job?.parts ?? (part ? [part] : []));
  const [all, setAll] = useState(!part && !job);
  const [miles, setMiles] = useState(shown(job?.miles));
  const [about, setAbout] = useState(!!job?.about);
  const [cost, setCost] = useState(job?.cost === undefined ? "" : String(job.cost));
  const [shop, setShop] = useState(job?.shop ?? "");
  const [notes, setNotes] = useState(job?.notes ?? "");
  const { error, setError, run } = useSaving(close);

  const near = part ? partsOf(PARTS.find((p) => p.id === part)!.area) : [];
  const offered = all ? PARTS : PARTS.filter((p) => near.some((n) => n.id === p.id) || parts.includes(p.id));

  function submit() {
    const m = typed(miles), c = typed(cost);
    if (!parts.length) return setError("Pick the part it was for.");
    if (!date) return setError("Pick the day it was done.");
    if (m === undefined) return setError("The mileage has to be a number.");
    if (c === undefined) return setError("The cost has to be a number.");
    if (m !== null) {
      const why = clash(readings({ work: records.work.filter((w) => w._id !== job?._id), miles: records.miles }), { date, miles: m, about }, today);
      if (why) return setError(why);
    }
    void run(() => save({
      ...(job && { id: job._id }), car: car._id, title: title.trim() || parts.map(partName).join(", "), date, parts,
      miles: m, about: m !== null && about, cost: c, shop: shop.trim() || null, notes: notes.trim() || null,
    }));
  }

  return (
    <Form title={job ? "Change this job" : "Log work"} size="lg" error={error} submit={submit} close={close} extra={job && (
      <button type="button" className="gar-off" onClick={() => void run(async () => {
        await setGone({ id: job._id, gone: true });
        say("job taken off", () => void setGone({ id: job._id, gone: false }));
      })}>Take this job off</button>
    )}>
      <FormField label="What was done"><FormInput value={title} onChange={setTitle} placeholder={parts.length ? parts.map(partName).join(", ") : "Oil change"} /></FormField>
      <fieldset className="gar-parts">
        <legend className="os-label">Part of the car</legend>
        {offered.map((p) => (
          <button type="button" key={p.id} aria-pressed={parts.includes(p.id)} onClick={() => setParts((now) => (now.includes(p.id) ? now.filter((x) => x !== p.id) : [...now, p.id]))}>{p.name}</button>
        ))}
        {!all && <button type="button" data-more onClick={() => setAll(true)}>More parts</button>}
      </fieldset>
      <div className="gar-two">
        <FormField label="Date"><FormInput type="date" value={date} onChange={setDate} /></FormField>
        <FormField label="Cost"><FormInput value={cost} onChange={setCost} placeholder="Leave empty if you don't know" /></FormField>
        <FormField label="Mileage"><FormInput value={miles} onChange={setMiles} placeholder="Leave empty if you don't know" /></FormField>
        <FormField label="Shop"><FormInput value={shop} onChange={setShop} placeholder="Who did it" /></FormField>
      </div>
      {miles.trim() && <Check on={about} set={setAbout}>The mileage is an estimate</Check>}
      <FormField label="Notes"><FormTextarea value={notes} onChange={setNotes} placeholder="Brand, size, warranty, what they told you" /></FormField>
    </Form>
  );
}

export function MilesForm({ car, records, today, reading, say, close }: { car: Car; records: CarRecords; today: string; reading?: Miles; say: Say; close: () => void }) {
  const save = useMutation(api.garage.saveMiles), setGone = useMutation(api.garage.setGone);
  const [date, setDate] = useState(reading?.date ?? today);
  const [miles, setMiles] = useState(shown(reading?.miles));
  const [upTo, setUpTo] = useState(shown(reading?.upTo));
  const [about, setAbout] = useState(!!reading?.about);
  const { error, setError, run } = useSaving(close);

  function submit() {
    const m = typed(miles), u = about ? typed(upTo) : null;
    if (m == null) return setError("Type the number on the odometer.");
    if (u === undefined || (u !== null && u <= m)) return setError("The second number has to be higher than the first.");
    if (!date) return setError("Pick the day you read it.");
    const next = { date, miles: m, ...(about && { about }), ...(u !== null && { upTo: u }) };
    const why = clash(readings({ work: records.work, miles: records.miles.filter((r) => r._id !== reading?._id) }), next, today);
    if (why) return setError(why);
    void run(() => save({ ...(reading && { id: reading._id }), car: car._id, date, miles: m, upTo: u, about }));
  }

  return (
    <Form title={reading ? "Change this reading" : "Log the odometer"} error={error} submit={submit} close={close} extra={reading && (
      <button type="button" className="gar-off" onClick={() => void run(async () => {
        await setGone({ id: reading._id, gone: true });
        say("reading taken off", () => void setGone({ id: reading._id, gone: false }));
      })}>Take this reading off</button>
    )}>
      <FormField label={about ? "At least" : "Miles on the odometer"}><FormInput value={miles} onChange={setMiles} onEnter={submit} placeholder="Just the number" /></FormField>
      <Check on={about} set={setAbout}>It&apos;s an estimate</Check>
      {about && <FormField label="At most (leave empty if you don't know)"><FormInput value={upTo} onChange={setUpTo} onEnter={submit} /></FormField>}
      <FormField label="Date"><FormInput type="date" value={date} onChange={setDate} /></FormField>
    </Form>
  );
}

export function PlanForm({ car, records, today, part, close }: { car: Car; records: CarRecords; today: string; part: PartId; close: () => void }) {
  const save = useMutation(api.garage.savePlan);
  const plan = records.plans.find((p) => p.part === part);
  const [miles, setMiles] = useState(shown(plan?.everyMiles));
  const [months, setMonths] = useState(shown(plan?.everyMonths));
  const [at, setAt] = useState(shown(plan?.atMiles));
  const [flagged, setFlagged] = useState(plan?.flaggedOn ?? "");
  const [low, setLow] = useState(shown(plan?.costLow));
  const [high, setHigh] = useState(shown(plan?.costHigh));
  const [note, setNote] = useState(plan?.note ?? "");
  const { error, setError, run } = useSaving(close);

  function submit() {
    const [everyMiles, everyMonths, atMiles] = [typed(miles), typed(months), typed(at)];
    if ([everyMiles, everyMonths, atMiles].some((n) => n === undefined || n === 0)) return setError("Those have to be numbers above zero, or empty.");
    if (everyMonths && !Number.isInteger(everyMonths)) return setError("Months have to be a whole number.");
    const [costLow, costHigh] = [typed(low), typed(high)];
    if (costLow === undefined || costHigh === undefined) return setError("The cost has to be a number.");
    if (costHigh !== null && (costLow === null || costHigh < costLow)) return setError("The second cost can't be lower than the first.");
    void run(() => save({
      car: car._id, part, costLow, costHigh, everyMiles, everyMonths, atMiles, flaggedOn: flagged || null, note: note.trim() || null,
      // A new mileage counts from today, so work from before it doesn't tick it off.
      ...(atMiles !== (plan?.atMiles ?? null) && { setOn: atMiles === null ? null : today }),
    }));
  }

  return (
    <Form title={`${partName(part)}: when it's due`} error={error} submit={submit} close={close}>
      <p className="gar-hint">Your owner&apos;s manual has the right numbers. Fill in the ones you know, and the nearest one counts.</p>
      <div className="gar-two">
        <FormField label="Every so many miles"><FormInput value={miles} onChange={setMiles} /></FormField>
        <FormField label="Every so many months"><FormInput value={months} onChange={setMonths} /></FormField>
        <FormField label="Once, at this mileage"><FormInput value={at} onChange={setAt} /></FormField>
        <FormField label="A shop said it needs doing, on"><FormInput type="date" value={flagged} onChange={setFlagged} /></FormField>
        <FormField label="Should cost about, from"><FormInput value={low} onChange={setLow} placeholder="$" /></FormField>
        <FormField label="And up to"><FormInput value={high} onChange={setHigh} placeholder="$" /></FormField>
      </div>
      <FormField label="Note"><FormTextarea value={note} onChange={setNote} rows={2} /></FormField>
    </Form>
  );
}

export function CarForm({ car, added, say, close }: { car?: Car; added: (id: Car["_id"]) => void; say: Say; close: () => void }) {
  const save = useMutation(api.garage.saveCar), setGone = useMutation(api.garage.setGone);
  const [f, setF] = useState({
    name: car?.name ?? "", year: car?.year ? String(car.year) : "", make: car?.make ?? "", model: car?.model ?? "", trim: car?.trim ?? "",
    tireSize: car?.tireSize ?? "", body: car?.body ?? "", vin: "", notes: car?.notes ?? "",
  });
  const set = (k: keyof typeof f) => (value: string) => setF((now) => ({ ...now, [k]: value }));
  const { error, setError, run } = useSaving(close);

  function submit() {
    const year = typed(f.year), name = f.name.trim() || [f.year.trim(), f.make.trim(), f.model.trim(), f.trim.trim()].filter(Boolean).join(" ");
    if (!name) return setError("Give it a name, or a make and model.");
    if (year === undefined || (year !== null && (year < 1885 || year > 2200))) return setError("That year doesn't look right.");
    try { if (f.vin.trim()) cleanVin(f.vin); } catch (e) { return setError(`${(e as Error).message}.`); }
    void run(async () => {
      const id = await save({
        ...(car && { id: car._id }), name, year, make: f.make || null, model: f.model || null, trim: f.trim || null, tireSize: f.tireSize || null, body: f.body || null, notes: f.notes || null,
        ...(f.vin.trim() && { vin: f.vin }),
      });
      if (!car) added(id);
    });
  }

  return (
    <Form title={car ? "Change this car" : "Add a car"} size="lg" error={error} submit={submit} close={close} extra={car && (
      <button type="button" className="gar-off" onClick={() => void run(async () => {
        await setGone({ id: car._id, gone: true });
        say(`${car.name} taken off`, () => void setGone({ id: car._id, gone: false }));
      })}>Take this car off</button>
    )}>
      <div className="gar-two">
        <FormField label="Make"><FormInput value={f.make} onChange={set("make")} /></FormField>
        <FormField label="Model"><FormInput value={f.model} onChange={set("model")} /></FormField>
        <FormField label="Year"><FormInput value={f.year} onChange={set("year")} /></FormField>
        <FormField label="Trim"><FormInput value={f.trim} onChange={set("trim")} /></FormField>
        <FormField label="What you call it"><FormInput value={f.name} onChange={set("name")} placeholder="Made from the above if empty" /></FormField>
        <FormField label="Tire size"><FormInput value={f.tireSize} onChange={set("tireSize")} placeholder="As it says on the tire" /></FormField>
      </div>
      <FormField label="How it looks in the shop"><FormSelect value={f.body} onChange={set("body")} options={[{ value: "", label: "Stand-in sedan" }, ...BODIES.filter((b) => !b.standIn).map((b) => ({ value: b.id, label: b.name }))]} /></FormField>
      <FormField label="VIN (kept private)"><FormInput value={f.vin} onChange={set("vin")} placeholder={car?.vinEnd ? "On file. Type one only to replace it" : "Optional"} /></FormField>
      <FormField label="Notes"><FormTextarea value={f.notes} onChange={set("notes")} rows={2} /></FormField>
    </Form>
  );
}
