import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { GRADES, gradeName, isGrade, type Grade } from "@/convex/bizLogic";
import type { SaveResult } from "@/convex/lib/files";
import { uploadFile } from "../../uploadFile";
import AddModal, { FormField, FormInput, FormSelect, FormTextarea } from "../AddModal";
import { findTowns, homeOf, money, readLines, readPrices, spotOf, writeLines, writePrices, type At, type Business, type Fact, type Move, type Paper, type Person, type Phone } from "./logic";

const FAILED = "That didn't save. Check your connection and try again.";
export const FILES = ".pdf,.doc,.docx,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif";

export type Say = (text: string, undo?: () => void) => void;

/** Saves once, closes when it has, and keeps what he typed when it hasn't. */
function useSaving(close: () => void) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return {
    error, setError, busy,
    async run(work: () => Promise<unknown>) {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        const said = (await work()) as SaveResult | undefined;
        if (said && typeof said === "object" && said.ok === false) { setError(said.error); setBusy(false); } else close();
      } catch { setError(FAILED); setBusy(false); }
    },
  };
}

function Form({ title, saving, submit, close, size, off, children }: { title: string; saving: ReturnType<typeof useSaving>; submit: () => void; close: () => void; size?: "lg"; off?: { says: string; run: () => void }; children: ReactNode }) {
  return (
    <AddModal title={title} open onClose={close} onSubmit={submit} submitLabel={saving.busy ? "Saving" : "Save"} accentColor="" size={size}>
      {children}
      {off && <button type="button" className="biz-off" onClick={off.run}>{off.says}</button>}
      {saving.error && <p className="biz-error" role="alert">{saving.error}</p>}
    </AddModal>
  );
}

/** Takes it off the page, with a way back. */
function useOff(saving: ReturnType<typeof useSaving>, say: Say) {
  const setGone = useMutation(api.biz.setGone);
  return (id: Parameters<typeof setGone>[0]["id"], says: string, name: string) => ({
    says,
    run: () => void saving.run(async () => {
      await setGone({ id, gone: true });
      say(`${name} taken off`, () => void setGone({ id, gone: false }));
    }),
  });
}

/** A town or a state, looked up in our own list. Nothing he types here is sent anywhere. */
function PlaceField({ label, value, set }: { label: string; value: At | null; set: (at: At | null | undefined) => void }) {
  const [text, setText] = useState(value?.place ?? "");
  const [open, setOpen] = useState(false);
  const [towns, setTowns] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    import("./towns.json").then((m) => live.current && setTowns(m.default), () => {});
    return () => { live.current = false; };
  }, []);
  const hits = open && towns ? findTowns(towns, text) : [];
  // Empty is no place. Text that was not picked from the list is not one yet.
  const type = (t: string) => { setText(t); setOpen(true); set(t.trim() ? undefined : null); };
  const pick = (at: At) => { setText(at.place); setOpen(false); set(at); };
  return (
    <div className="biz-place" onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { e.preventDefault(); e.stopPropagation(); pick(hits[0]); } }}>
      <FormField label={label}><FormInput value={text} onChange={type} placeholder="A town or a state" /></FormField>
      {hits.length > 0 && <ul>{hits.map((h) => <li key={h.place}><button type="button" onClick={() => pick(h)}>{h.place}</button></li>)}</ul>}
      {open && towns && text.trim().length > 1 && !hits.length && <p className="biz-hint">No town by that name. Try the nearest bigger one.</p>}
    </div>
  );
}
const PICK = "Pick the place from the list, or leave it empty.";

export function BusinessForm({ business, added, generateUploadUrl, say, close }: { business?: Business; added: (id: Id<"businesses">) => void; generateUploadUrl: () => Promise<string>; say: Say; close: () => void }) {
  const save = useMutation(api.biz.saveBusiness), setLogo = useMutation(api.biz.setLogo);
  const [name, setName] = useState(business?.name ?? "");
  const [kind, setKind] = useState<Business["kind"]>(business?.kind ?? "work");
  const [home, setHome] = useState<At | null | undefined>(business ? homeOf(business) : null);
  const [logo, setLogoFile] = useState<File | null>(null);
  const made = useRef<Id<"businesses"> | null>(null);
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    if (!name.trim()) return saving.setError("Give it a name.");
    if (home === undefined) return saving.setError(PICK);
    void saving.run(async () => {
      // If the logo is what failed, a second try must not make a second business.
      const id = business?._id ?? made.current;
      const saved = await save({ ...(id ? { id } : { kind }), name, homePlace: home?.place ?? null, homeLng: home?.lng ?? null, homeLat: home?.lat ?? null });
      made.current = saved;
      if (logo) {
        const said = await setLogo({ id: saved, file: await uploadFile(logo, generateUploadUrl) });
        if (!said.ok) return said;
      }
      if (!business) added(saved);
    });
  }
  return (
    <Form title={business ? "Change this business" : "Add a business"} saving={saving} submit={submit} close={close} off={business && off(business._id, "Take this business off", business.name)}>
      <FormField label="Name"><FormInput value={name} onChange={setName} onEnter={submit} /></FormField>
      {!business && <FormField label="What it does"><FormSelect value={kind} onChange={(k) => setKind(k as Business["kind"])} options={[{ value: "work", label: "Clients pay me" }, { value: "flip", label: "I buy phones and sell them" }]} /></FormField>}
      <PlaceField label="Where you work from" value={home ?? null} set={setHome} />
      <FormField label="Logo (PNG, JPEG or WebP)"><input type="file" className="os-field" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)} /></FormField>
    </Form>
  );
}

export function PersonForm({ biz, person, today, added, say, close }: { biz: Business; person?: Person; today: string; added: (id: Id<"bizPeople">) => void; say: Say; close: () => void }) {
  const save = useMutation(api.biz.savePerson), flip = biz.kind === "flip";
  const [f, setF] = useState({ name: person?.name ?? "", hint: person?.hint ?? "", what: person?.what ?? "", about: person?.about ?? "", link: person?.link ?? "", priceNote: person?.priceNote ?? "", pricedOn: person?.pricedOn ?? "" });
  const set = (k: keyof typeof f) => (value: string) => setF((now) => ({ ...now, [k]: value }));
  const [at, setAt] = useState<At | null | undefined>(person ? spotOf(person) : null);
  const [pays, setPays] = useState(!!person?.pays);
  const [lines, setLines] = useState(writeLines(person?.lines));
  const [prices, setPrices] = useState(writePrices(person?.prices));
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    if (!f.name.trim()) return saving.setError("Give it a name.");
    if (at === undefined) return saving.setError(PICK);
    if (f.link.trim() && !/^https?:\/\/\S+\.\S+/.test(f.link.trim())) return saving.setError("The website has to start with https://");
    const l = readLines(lines), p = readPrices(prices);
    if (typeof l === "string") return saving.setError(l);
    if (typeof p === "string") return saving.setError(p);
    // A list he just changed was checked today, unless he says otherwise.
    const pricedOn = !p.length ? null : prices !== writePrices(person?.prices) && f.pricedOn === (person?.pricedOn ?? "") ? today : f.pricedOn || null;
    void saving.run(async () => {
      const id = await save({
        ...(person && { id: person._id }), biz: biz._id, name: f.name, place: at?.place ?? null, lng: at?.lng ?? null, lat: at?.lat ?? null,
        hint: f.hint || null, what: f.what || null, about: f.about || null, link: f.link.trim() || null,
        ...(flip ? { prices: p, pricedOn, priceNote: f.priceNote || null } : { pays, lines: l }),
      });
      if (!person) added(id);
    });
  }
  return (
    <Form title={`${person ? "Change this" : "Add a"} ${flip ? "buyer" : "client"}`} size="lg" saving={saving} submit={submit} close={close} off={person && off(person._id, `Take this ${flip ? "buyer" : "client"} off`, person.name)}>
      <div className="biz-two">
        <FormField label="Name"><FormInput value={f.name} onChange={set("name")} /></FormField>
        <PlaceField label="Where they are" value={at ?? null} set={setAt} />
        <FormField label="In a few words"><FormInput value={f.what} onChange={set("what")} placeholder={flip ? "Buys phones by mail" : "Paying client"} /></FormField>
        <FormField label="Beside the name, if they have no place"><FormInput value={f.hint} onChange={set("hint")} placeholder={flip ? "Get a quote" : "Launch day"} /></FormField>
      </div>
      <FormField label="What to remember"><FormTextarea value={f.about} onChange={set("about")} rows={2} placeholder={flip ? "How many at a time, how they pay" : "What you're doing for them"} /></FormField>
      {flip ? (
        <>
          <FormField label="What they pay"><FormTextarea value={prices} onChange={setPrices} rows={6} placeholder={"iPhone 15 Pro, 300, 250, 170, 50"} /></FormField>
          <p className="biz-hint">One phone on each line, then the price for excellent, good, fair and broken. Use a dash for one they don&apos;t have.</p>
          <div className="biz-two">
            <FormField label="The prices are for"><FormInput value={f.priceNote} onChange={set("priceNote")} placeholder="Unlocked" /></FormField>
            <FormField label="Checked on"><FormInput type="date" value={f.pricedOn} onChange={set("pricedOn")} /></FormField>
          </div>
        </>
      ) : (
        <>
          <label className="biz-check"><input type="checkbox" checked={pays} onChange={(e) => setPays(e.target.checked)} />They pay you now</label>
          <FormField label="On their card"><FormTextarea value={lines} onChange={setLines} rows={3} placeholder={"Work: In progress +\nYou need: The logo files !\nAsk: Dana"} /></FormField>
          <p className="biz-hint">One line each, with a colon. End it with + to make it green, or ! for something you&apos;re waiting on.</p>
        </>
      )}
      <FormField label="Website"><FormInput value={f.link} onChange={set("link")} placeholder="https://" /></FormField>
    </Form>
  );
}

export function PaperForm({ biz, paper, generateUploadUrl, say, close }: { biz: Business; paper?: Paper; generateUploadUrl: () => Promise<string>; say: Say; close: () => void }) {
  const save = useMutation(api.biz.savePaper);
  const [title, setTitle] = useState(paper?.title ?? "");
  const [state, setState] = useState<Paper["state"]>(paper?.state ?? "have");
  const [hint, setHint] = useState(paper?.hint ?? "");
  const [note, setNote] = useState(paper?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    const name = title.trim() || file?.name.replace(/\.[^.]+$/, "") || "";
    if (!name) return saving.setError("Give it a title.");
    void saving.run(async () => save({ ...(paper && { id: paper._id }), biz: biz._id, title: name, state, hint: hint || null, note: note || null, ...(file && { file: await uploadFile(file, generateUploadUrl) }) }));
  }
  // A paper he was still missing is no longer missing once its file is here.
  const take = (f: File | null) => { setFile(f); if (f && state === "need") setState("have"); };
  return (
    <Form title={paper ? "Change this paper" : "Add a paper"} saving={saving} submit={submit} close={close} off={paper && off(paper._id, "Take this paper off", paper.title)}>
      <FormField label={paper?.url ? "Swap the file (PDF, photo or Word)" : "File (PDF, photo or Word)"}><input type="file" className="os-field" accept={FILES} onChange={(e) => take(e.target.files?.[0] ?? null)} /></FormField>
      <FormField label="Title"><FormInput value={title} onChange={setTitle} onEnter={submit} placeholder={file ? file.name.replace(/\.[^.]+$/, "") : ""} /></FormField>
      <FormField label="How it stands"><FormSelect value={state} onChange={(s) => setState(s as Paper["state"])} options={[{ value: "have", label: "I have it" }, { value: "fix", label: "Something on it needs fixing" }, { value: "need", label: "I still need it" }]} /></FormField>
      <FormField label="A few words beside it"><FormInput value={hint} onChange={setHint} placeholder="Ends in March" /></FormField>
      <FormField label="Note"><FormTextarea value={note} onChange={setNote} rows={2} placeholder="What it's for, or what's wrong with it" /></FormField>
    </Form>
  );
}

export function FactForm({ biz, fact, say, close }: { biz: Business; fact?: Fact; say: Say; close: () => void }) {
  const save = useMutation(api.biz.saveFact);
  const hidden = !!fact && "kept" in fact && !!fact.kept;
  const [label, setLabel] = useState(fact?.label ?? "");
  const [value, setValue] = useState(fact && "value" in fact ? fact.value ?? "" : "");
  const [secret, setSecret] = useState(!!fact?.secret);
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    if (!label.trim()) return saving.setError("Say what it is.");
    // One that is hidden isn't here to show, so an empty box leaves it alone.
    void saving.run(() => save({ ...(fact && { id: fact._id }), biz: biz._id, label, secret, ...((value.trim() || !hidden) && { value: value || null }) }));
  }
  return (
    <Form title={fact ? "Change this" : "Add something to remember"} saving={saving} submit={submit} close={close} off={fact && off(fact._id, "Take this off", fact.label)}>
      <FormField label="What it is"><FormInput value={label} onChange={setLabel} placeholder="Legal name" /></FormField>
      <FormField label="What it says"><FormInput value={value} onChange={setValue} onEnter={submit} placeholder={hidden ? "Saved. Type here only to replace it" : ""} /></FormField>
      <label className="biz-check"><input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />Keep it hidden until I press Show</label>
    </Form>
  );
}

export function MoveForm({ biz, move, say, close }: { biz: Business; move?: Move; say: Say; close: () => void }) {
  const save = useMutation(api.biz.saveMove);
  const [title, setTitle] = useState(move?.title ?? "");
  const [note, setNote] = useState(move?.note ?? "");
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    if (!title.trim()) return saving.setError("Say what to do.");
    void saving.run(() => save({ ...(move && { id: move._id }), biz: biz._id, title, note: note || null }));
  }
  return (
    <Form title={move ? "Change this move" : "Add a next move"} saving={saving} submit={submit} close={close} off={move && off(move._id, "Take this off", move.title)}>
      <FormField label="What to do"><FormInput value={title} onChange={setTitle} onEnter={submit} /></FormField>
      <FormField label="What it takes"><FormTextarea value={note} onChange={setNote} /></FormField>
    </Form>
  );
}

/** A phone he bought, or the sale of one. */
export function PhoneForm({ biz, phone, selling, models, buyers, today, added, say, close }: { biz: Business; phone?: Phone; selling?: boolean; models: string[]; buyers: string[]; today: string; added: (id: Id<"bizPhones">) => void; say: Say; close: () => void }) {
  const save = useMutation(api.biz.savePhone);
  const text = (n: number | undefined) => (n === undefined ? "" : String(n));
  const sale = selling || !!phone?.soldOn;
  const [model, setModel] = useState(phone?.model ?? models[0] ?? "");
  const [grade, setGrade] = useState<Grade>(phone && isGrade(phone.grade) ? phone.grade : "good");
  const [storage, setStorage] = useState(phone?.storage ?? "");
  const [paid, setPaid] = useState(text(phone?.paid));
  const [boughtOn, setBoughtOn] = useState(phone ? phone.boughtOn ?? "" : today);
  const [soldFor, setSoldFor] = useState(text(phone?.soldFor));
  const [soldOn, setSoldOn] = useState(phone?.soldOn ?? (selling ? today : ""));
  const [soldTo, setSoldTo] = useState(phone?.soldTo ?? "");
  const [notes, setNotes] = useState(phone?.notes ?? "");
  const saving = useSaving(close), off = useOff(saving, say);
  function submit() {
    const p = money(paid), s = money(soldFor);
    if (!model.trim()) return saving.setError("Say which phone it is.");
    if (p === undefined || s === undefined) return saving.setError("A price has to be a number.");
    if (selling && s === null) return saving.setError("Say what it sold for.");
    if (sale && !soldOn && s !== null) return saving.setError("Pick the day it sold.");
    void saving.run(async () => {
      const id = await save({
        ...(phone && { id: phone._id }), biz: biz._id, model, grade, storage: storage || null, paid: p, boughtOn: boughtOn || null, notes: notes || null,
        ...(sale && { soldFor: s, soldOn: soldOn || null, soldTo: soldTo || null }),
      });
      if (!phone) added(id);
    });
  }
  return (
    <Form title={selling ? "Mark it sold" : phone ? "Change this phone" : "Add a phone"} size="lg" saving={saving} submit={submit} close={close} off={phone && !selling ? off(phone._id, "Take this phone off", phone.model) : undefined}>
      <datalist id="biz-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
      <datalist id="biz-buyers">{buyers.map((b) => <option key={b} value={b} />)}</datalist>
      {!selling && (
        <div className="biz-two">
          <FormField label="Phone"><input className="os-field" list="biz-models" value={model} onChange={(e) => setModel(e.target.value)} /></FormField>
          <FormField label="Condition"><FormSelect value={grade} onChange={(g) => setGrade(g as Grade)} options={GRADES.map((g) => ({ value: g, label: gradeName(g) }))} /></FormField>
          <FormField label="What you paid"><FormInput value={paid} onChange={setPaid} placeholder="Leave empty if you don't know" /></FormField>
          <FormField label="Bought on"><FormInput type="date" value={boughtOn} onChange={setBoughtOn} /></FormField>
          <FormField label="Storage"><FormInput value={storage} onChange={setStorage} placeholder="256 GB" /></FormField>
        </div>
      )}
      {sale && (
        <div className="biz-two">
          <FormField label="Sold for"><FormInput value={soldFor} onChange={setSoldFor} /></FormField>
          <FormField label="Sold on"><FormInput type="date" value={soldOn} onChange={setSoldOn} /></FormField>
          <FormField label="Sold to"><input className="os-field" list="biz-buyers" value={soldTo} onChange={(e) => setSoldTo(e.target.value)} /></FormField>
        </div>
      )}
      <FormField label="Notes"><FormTextarea value={notes} onChange={setNotes} rows={2} placeholder="Carrier, battery, scratches" /></FormField>
    </Form>
  );
}
