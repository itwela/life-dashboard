"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useState } from "react";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";

const ACCENT = "#c7851a";

interface Props {
  projects: Doc<"projects">[];
  upsertProject: (args: { id?: Id<"projects">; name: string; description?: string; status: "active" | "paused" | "shipped"; revenue?: number; notes?: string }) => Promise<unknown>;
  deleteProject: (args: { id: Id<"projects"> }) => Promise<unknown>;
  isDark?: boolean;
}

const statusMeta = {
  active: { label: "Active",  color: "var(--os-good)", bg: "rgba(74,222,128,0.15)" },
  paused: { label: "Paused",  color: "var(--os-warn)", bg: "rgba(251,191,36,0.15)" },
  shipped:{ label: "Shipped", color: "var(--os-info)", bg: "rgba(96,165,250,0.15)" },
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export default function ProjectsSection({ projects, upsertProject, deleteProject, isDark = true }: Props) {
  const [open, setOpen]           = useState(false);
  const [editing, setEditing]     = useState<Doc<"projects"> | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<Id<"projects"> | null>(null);
  const [confirmModalDelete, setConfirmModalDelete] = useState(false);
  const [name, setName]           = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus]       = useState<"active" | "paused" | "shipped">("active");
  const [revenue, setRevenue]     = useState("0");
  const [notes, setNotes]         = useState("");
  // Hidden by default on every load — safe for streaming/screen-share. Never persisted.
  const [showRevenue, setShowRevenue] = useState(false);

  const textMain  = "text-[var(--os-ink)]";
  const text40    = "text-[var(--os-ink-2)]";
  const text35    = "text-[var(--os-ink-2)]";
  const text30    = "text-[var(--os-ink-2)]";
  const text25    = "text-[var(--os-ink-2)]";
  const softFill  = "var(--os-card)";
  const softBorder = "1px solid var(--os-line)";
  const cardFill  = "var(--os-card)";
  const cardBorder = "1px solid var(--os-line)";

  const rel = (ts: number) => {
    const d = Math.floor((Date.now() - ts) / 86400000);
    if (d <= 0) return "today";
    if (d === 1) return "yesterday";
    if (d < 7) return `${d}d ago`;
    if (d < 30) return `${Math.floor(d / 7)}w ago`;
    if (d < 365) return `${Math.floor(d / 30)}mo ago`;
    return `${Math.floor(d / 365)}y ago`;
  };

  const totalRevenue = projects.reduce((s, p) => s + p.revenue, 0);
  const active       = projects.filter((p) => p.status === "active");
  const paused       = projects.filter((p) => p.status === "paused");
  const shipped      = projects.filter((p) => p.status === "shipped");

  function openAdd() { setEditing(null); setConfirmModalDelete(false); setName(""); setDescription(""); setStatus("active"); setRevenue("0"); setNotes(""); setOpen(true); }
  function openEdit(p: Doc<"projects">) { setEditing(p); setConfirmModalDelete(false); setName(p.name); setDescription(p.description ?? ""); setStatus(p.status); setRevenue(String(p.revenue)); setNotes(p.notes ?? ""); setOpen(true); }

  async function handleDelete(id: Id<"projects">) {
    await deleteProject({ id });
    setPendingDeleteId(null);
    setConfirmModalDelete(false);
    setOpen(false);
  }

  async function handleSubmit() {
    if (!name.trim()) return;
    await upsertProject({ id: editing?._id, name: name.trim(), description: description || undefined, status, revenue: Number(revenue) || 0, notes: notes || undefined });
    setOpen(false);
  }

  return (
    <AppPanel
      note={`${active.length} active, ${paused.length} paused, ${shipped.length} shipped`}
      actions={<button type="button" onClick={openAdd} className="os-btn">New project</button>}
    >
      {/* 2-col layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:flex-1 md:min-h-0">

        {/* Left: revenue stats + status breakdown */}
        <div className="flex flex-col gap-4">
          {/* Revenue */}
          <div className="rounded-xl p-5 shrink-0" style={{ background: "rgba(251,191,36,0.1)", border: "1px solid rgba(251,191,36,0.2)" }}>
            <div className="flex items-center justify-between mb-1">
              <p className={`text-xs ${text40} uppercase tracking-widest`}>Total Revenue</p>
              <button
                onClick={() => setShowRevenue((v) => !v)}
                className={`text-[11px] px-2 py-0.5 rounded-md font-semibold ${text40} hover:text-[var(--os-warn)] transition-colors`}
                style={{ background: softFill, border: softBorder }}
              >
                {showRevenue ? "Hide" : "Show"}
              </button>
            </div>
            <p className="text-4xl font-semibold" style={{ color: ACCENT }}>
              {showRevenue ? fmt(totalRevenue) : "••••••"}
            </p>
          </div>

          {/* Status counts */}
          <div className="grid grid-cols-3 gap-2 shrink-0">
            {[
              { label: "Active",  value: active.length,  color: "var(--os-good)" },
              { label: "Paused",  value: paused.length,  color: ACCENT },
              { label: "Shipped", value: shipped.length, color: "var(--os-info)" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-3 text-center" style={{ background: softFill, border: softBorder }}>
                <p className="text-xl font-semibold" style={{ color: s.color }}>{s.value}</p>
                <p className={`text-xs ${text35} mt-0.5`}>{s.label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right: project list */}
        <div className="flex flex-col min-h-0">
          <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>All Projects</p>
          {projects.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <p className={`text-sm ${text25} text-center`}>No projects yet. Every empire started as an idea.</p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-2 pr-1">
              {[...active, ...paused, ...shipped].map((p) => {
                const sm = statusMeta[p.status];
                return (
                  <div key={p._id} onClick={() => openEdit(p)}
                    className="rounded-2xl cursor-pointer transition-colors overflow-hidden flex"
                    style={{ background: cardFill, border: cardBorder }}>
                    {/* status accent bar */}
                    <div style={{ width: 4, background: sm.color, flexShrink: 0 }} />
                    <div className="flex-1 min-w-0 p-4">
                      {/* name + status */}
                      <div className="flex items-start justify-between gap-3 mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: sm.color }} />
                          <p className={`text-[15px] font-bold ${textMain} truncate`}>{p.name}</p>
                        </div>
                        <span className="text-[11px] px-2.5 py-1 rounded-full font-semibold shrink-0" style={{ color: sm.color, background: sm.bg }}>{sm.label}</span>
                      </div>
                      {/* full description */}
                      {p.description && <p className={`text-xs ${text40} leading-relaxed mb-2`}>{p.description}</p>}
                      {/* full notes */}
                      {p.notes && (
                        <div className="rounded-lg px-3 py-2 mb-2" style={{ background: softFill, border: softBorder }}>
                          <p className={`text-xs ${text35} leading-relaxed`}>{p.notes}</p>
                        </div>
                      )}
                      {/* meta footer */}
                      <div className="flex items-center justify-between gap-2 pt-2 mt-0.5" style={{ borderTop: softBorder }}>
                        <span className={`text-[11px] ${text30}`}>Added {rel(p._creationTime)}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {pendingDeleteId === p._id ? (
                            <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              <span className="text-[11px]" style={{ color: "var(--os-bad)" }}>Delete?</span>
                              <button
                                type="button"
                                className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md text-white"
                                style={{ background: "#dc2626" }}
                                onClick={(e) => { e.stopPropagation(); void handleDelete(p._id); }}
                              >
                                Yes
                              </button>
                              <button
                                type="button"
                                className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md"
                                style={{ color: "var(--os-ink-2)", border: softBorder }}
                                onClick={(e) => { e.stopPropagation(); setPendingDeleteId(null); }}
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={`text-[11px] font-semibold ${text30} hover:text-[var(--os-bad)]`}
                              title="Delete this project"
                              onClick={(e) => { e.stopPropagation(); setPendingDeleteId(p._id); }}
                            >
                              Delete
                            </button>
                          )}
                          {p.revenue > 0
                            ? <span className="text-sm font-bold text-[var(--os-warn)]">{showRevenue ? fmt(p.revenue) : "••••"}</span>
                            : <span className={`text-[11px] ${text30}`}>no revenue yet</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <AddModal title={editing ? "Edit Project" : "New Project"} open={open} onClose={() => setOpen(false)} onSubmit={handleSubmit} accentColor={ACCENT} isDark={isDark}>
        <FormField label="Project Name" isDark={isDark}><FormInput value={name} onChange={setName} placeholder="e.g. Beat Pack Vol. 1" isDark={isDark} /></FormField>
        <FormField label="Description (optional)" isDark={isDark}><FormInput value={description} onChange={setDescription} placeholder="What is this?" isDark={isDark} /></FormField>
        <FormField label="Status" isDark={isDark}><FormSelect value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: "active", label: "Active" }, { value: "paused", label: "Paused" }, { value: "shipped", label: "Shipped" }]} isDark={isDark} /></FormField>
        <FormField label="Revenue ($)" isDark={isDark}><FormInput value={revenue} onChange={setRevenue} type="number" placeholder="0" isDark={isDark} /></FormField>
        <FormField label="Notes (optional)" isDark={isDark}><FormInput value={notes} onChange={setNotes} placeholder="Next steps, ideas..." isDark={isDark} /></FormField>
        {editing && (
          confirmModalDelete ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <p className="text-xs" style={{ color: "var(--os-bad)" }}>Delete &ldquo;{editing.name}&rdquo;?</p>
              <div className="flex gap-2 shrink-0">
                <button type="button" className={`text-xs font-semibold px-2 py-1 rounded-lg ${text40}`} onClick={() => setConfirmModalDelete(false)}>Cancel</button>
                <button type="button" className="text-xs font-semibold px-2 py-1 rounded-lg text-white" style={{ background: "#dc2626" }} onClick={() => void handleDelete(editing._id)}>Delete</button>
              </div>
            </div>
          ) : (
            <button type="button" className="text-xs font-semibold text-left" style={{ color: "var(--os-bad)" }} onClick={() => setConfirmModalDelete(true)}>
              Delete project
            </button>
          )
        )}
      </AddModal>
    </AppPanel>
  );
}
