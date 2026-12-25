"use client";

import { useMemo, useState } from "react";
import { Eye, EyeOff, Pause, Pencil, Plus } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { Cash, MoneyHud } from "@/components/money/Money";
import AddModal, { FormField, FormInput, FormSelect, FormTextarea } from "./AddModal";
import Progress, { Choice, DoneMark, Prompt } from "./progress/Progress";
import { ago, moved, ordered, type Project, type Status } from "./projects/logic";
import { shownFor, type Picture, type Shown } from "./projects/pictures";

interface Props {
  projects: Project[];
  upsertProject: (args: { id?: Id<"projects">; name: string; description?: string; status: Status; revenue?: number; notes?: string }) => Promise<unknown>;
  deleteProject: (args: { id: Id<"projects"> }) => Promise<unknown>;
  now: number;
}

const STATUS = [{ value: "active", label: "Active" }, { value: "paused", label: "Paused" }, { value: "shipped", label: "Shipped" }] as const;
const EMPTY = { name: "", description: "", status: "active" as Status, revenue: "0", notes: "" };
const FAILED = "That didn't save. Try again.";

const dollars = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

/** Wide, but upright on a phone held upright, where the tiles are tall cards. */
function Shot({ picture, wide }: { picture: Shown; wide?: boolean }) {
  // Still on its way.
  if (!picture.wide || (!wide && !picture.tall)) return null;
  return (
    <picture>
      {!wide && <source media="(max-width: 1023px) and (orientation: portrait)" srcSet={picture.tall} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={picture.wide} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
    </picture>
  );
}

const Credit = ({ picture }: { picture?: Picture }) => picture && (
  <p className="prg-credit">Photo by <a href={`https://unsplash.com/photos/${picture.page}`} target="_blank" rel="noopener noreferrer">{picture.by}</a></p>
);

export default function ProjectsSection({ projects, upsertProject, deleteProject, now }: Props) {
  const [tab, setTab] = useState<Status | "all">("all");
  const [at, setAt] = useState<string | null>(null);
  /** The project being changed, or "new". null: closed. */
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Hidden every time the page loads, so it is safe to share the screen. Never remembered.
  const [showMoney, setShowMoney] = useState(false);

  const all = useMemo(() => ordered(projects), [projects]);
  // Stock photos go out in the order they were added, so a new project never changes the picture of an old one.
  const pictures = useMemo(() => shownFor(projects), [projects]);
  const of = (status: Status) => all.filter((p) => p.status === status);
  const items = tab === "all" ? all : of(tab);
  const picked = items.find((p) => p._id === at) ?? items[0];

  function openEdit(p: Project | "new") {
    setForm(p === "new" ? EMPTY : { name: p.name, description: p.description ?? "", status: p.status, revenue: String(p.revenue), notes: p.notes ?? "" });
    setSure(false);
    setError(null);
    setEditing(p);
  }
  async function save() {
    if (!form.name.trim()) { setError("Give the project a name."); return; }
    try {
      await upsertProject({
        id: editing && editing !== "new" ? editing._id : undefined, name: form.name.trim(), description: form.description.trim() || undefined,
        status: form.status, revenue: Number(form.revenue) || 0, notes: form.notes.trim() || undefined,
      });
      setEditing(null);
    } catch {
      setError(FAILED);
    }
  }
  async function remove(id: Id<"projects">) {
    try {
      await deleteProject({ id });
      setEditing(null);
    } catch {
      setError("That didn't delete. Try again.");
    }
  }
  async function setStatus(p: Project, status: Status) {
    setError(null);
    // Stay on this project, wherever its new status puts it.
    setAt(p._id);
    try {
      await upsertProject(moved(p, status));
      if (tab !== "all") setTab(status);
    } catch {
      setError(FAILED);
    }
  }

  const edit = () => { if (picked) openEdit(picked); };
  const total = projects.reduce((sum, p) => sum + p.revenue, 0);

  return (
    <>
      <Progress
        shape="photo" name="Projects"
        tabs={[{ id: "all", label: "All", count: all.length }, ...STATUS.map((s) => ({ id: s.value, label: s.label, count: of(s.value).length }))]}
        tab={tab} onTab={(id) => setTab(id as Status | "all")}
        items={items} picked={picked} onPick={(p) => { setAt(p._id); setError(null); }}
        labelOf={(p) => `${p.name}, ${p.status}`}
        tile={(p) => (
          <>
            <span className="prg-shot" data-off={p.status === "paused" || undefined}><Shot picture={pictures.get(p._id)!} /></span>
            {p.status === "shipped" && <DoneMark />}
            {p.status === "paused" && <Pause className="prg-mark prg-paused" aria-hidden />}
            <span className="prg-name">{p.name}</span>
          </>
        )}
        onEnter={edit}
        keys={{ n: () => openEdit("new"), m: () => setShowMoney((s) => !s) }}
        tools={
          <>
            {showMoney && <MoneyHud rows={[{ of: "cash", amount: dollars(total), says: "Made from every project" }]} />}
            <Prompt label={showMoney ? "Hide money" : "Show money"} keyText="M" icon={showMoney ? <EyeOff /> : <Eye />} onClick={() => setShowMoney((s) => !s)} />
            <Prompt label="New project" keyText="N" icon={<Plus />} onClick={() => openEdit("new")} />
          </>
        }
        foot={picked && <Credit picture={pictures.get(picked._id)!.stock} />}
        empty={projects.length === 0 ? "No projects yet. Every empire started as an idea." : `Nothing ${tab} right now.`}
      >
        {picked && (
          <div className="prg-about" key={picked._id}>
            <div className="prg-cover"><Shot picture={pictures.get(picked._id)!} wide /><Credit picture={pictures.get(picked._id)!.stock} /></div>
            <h2>{picked.name}</h2>
            <hr />
            <div className="prg-words">
              {picked.description && <p>{picked.description}</p>}
              {picked.notes && <p>{picked.notes}</p>}
              {!picked.description && !picked.notes && <p>Nothing written about it yet.</p>}
            </div>
            {error && !editing && <p role="alert" className="prg-error">{error}</p>}
            <dl className="prg-facts">
              <div><dt>Status</dt><dd><Choice label="Status" value={picked.status} options={STATUS} onChange={(s) => void setStatus(picked, s)} /></dd></div>
              <div><dt>Made</dt><dd>{showMoney ? <Cash>{dollars(picked.revenue)}</Cash> : <span aria-label="Hidden">••••</span>}</dd></div>
              <div><dt>Added</dt><dd>{ago(picked._creationTime, now)}</dd></div>
            </dl>
            <div className="prg-prompts"><Prompt label="Edit" keyText="↵" icon={<Pencil />} onClick={edit} /></div>
          </div>
        )}
      </Progress>

      <AddModal title={editing === "new" ? "New project" : "Edit project"} open={editing !== null} onClose={() => setEditing(null)} onSubmit={() => void save()} accentColor="">
        <FormField label="Name"><FormInput value={form.name} onChange={(name) => setForm({ ...form, name })} placeholder="e.g. Beat Pack Vol. 1" /></FormField>
        <FormField label="What is it?"><FormTextarea value={form.description} onChange={(description) => setForm({ ...form, description })} placeholder="One or two lines. The words here also choose its picture." rows={3} /></FormField>
        <FormField label="Status"><FormSelect value={form.status} onChange={(v) => setForm({ ...form, status: v as Status })} options={[...STATUS]} /></FormField>
        <FormField label="Made so far ($)"><FormInput value={form.revenue} onChange={(revenue) => setForm({ ...form, revenue })} type="number" placeholder="0" /></FormField>
        <FormField label="Notes (optional)"><FormTextarea value={form.notes} onChange={(notes) => setForm({ ...form, notes })} placeholder="Next steps, ideas" rows={3} /></FormField>
        {editing && editing !== "new" && (
          <div className="prg-delete">
            {sure ? (
              <>
                <span>Delete “{editing.name}” for good?</span>
                <button type="button" className="os-btn" data-quiet onClick={() => setSure(false)}>Keep it</button>
                <button type="button" className="os-btn" data-danger onClick={() => void remove(editing._id)}>Delete</button>
              </>
            ) : <button type="button" onClick={() => setSure(true)}>Delete project</button>}
          </div>
        )}
        {error && <p role="alert" className="prg-error">{error}</p>}
      </AddModal>
    </>
  );
}
