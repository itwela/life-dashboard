"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useState } from "react";
import { BookOpen, Check } from "lucide-react";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";

const ACCENT = "#16958c";

interface Props {
  books: Doc<"books">[];
  upsertBook: (args: { id?: Id<"books">; title: string; author: string; status: "want_to_read" | "reading" | "completed"; notes?: string }) => Promise<unknown>;
  isDark?: boolean;
}

export default function ReadingSection({ books, upsertBook, isDark = true }: Props) {
  const [open, setOpen]         = useState(false);
  const [editing, setEditing]   = useState<Doc<"books"> | null>(null);
  const [title, setTitle]       = useState("");
  const [author, setAuthor]     = useState("");
  const [status, setStatus]     = useState<"want_to_read" | "reading" | "completed">("want_to_read");
  const [notes, setNotes]       = useState("");

  const textMain  = "text-[var(--os-ink)]";
  const text70    = "text-[var(--os-ink)]";
  const text60    = "text-[var(--os-ink-2)]";
  const text40    = "text-[var(--os-ink-2)]";
  const text35    = "text-[var(--os-ink-2)]";
  const text30    = "text-[var(--os-ink-2)]";
  const text25    = "text-[var(--os-ink-2)]";
  const hoverRow  = "hover:bg-[var(--os-line)]";
  const softFill  = "var(--os-card)";
  const softBorder = "1px solid var(--os-line)";
  const dashedFill  = "var(--os-card)";
  const dashedBorder = isDark ? "1px dashed rgba(255,255,255,0.08)" : "1px dashed rgba(0,0,0,0.1)";

  const reading   = books.filter((b) => b.status === "reading");
  const completed = books.filter((b) => b.status === "completed");
  const queue     = books.filter((b) => b.status === "want_to_read");

  function openAdd() { setEditing(null); setTitle(""); setAuthor(""); setStatus("want_to_read"); setNotes(""); setOpen(true); }
  function openEdit(b: Doc<"books">) { setEditing(b); setTitle(b.title); setAuthor(b.author); setStatus(b.status); setNotes(b.notes ?? ""); setOpen(true); }

  async function handleSubmit() {
    if (!title.trim()) return;
    await upsertBook({ id: editing?._id, title: title.trim(), author: author.trim(), status, notes: notes || undefined });
    setOpen(false);
  }

  return (
    <AppPanel
      note={`${completed.length} completed, ${queue.length} in the queue`}
      actions={<button type="button" onClick={openAdd} className="os-btn">Add book</button>}
    >
      {/* 2-col layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:flex-1 md:min-h-0">

        {/* Left: stats + currently reading */}
        <div className="flex flex-col gap-4">
          {/* Stats */}
          <div className="grid grid-cols-3 gap-2 shrink-0">
            {[
              { label: "Reading",   value: reading.length,   color: ACCENT },
              { label: "Completed", value: completed.length, color: "var(--os-good)" },
              { label: "Queue",     value: queue.length,     color: "var(--os-ink-2)" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-3 text-center" style={{ background: softFill, border: softBorder }}>
                <p className="text-xl font-semibold" style={{ color: s.color }}>{s.value}</p>
                <p className={`text-xs ${text35} mt-0.5`}>{s.label}</p>
              </div>
            ))}
          </div>

          {/* Currently reading */}
          <div className="flex flex-col gap-2 flex-1 min-h-0">
            <p className={`text-xs ${text40} uppercase tracking-wider shrink-0`}>Currently Reading</p>
            {reading.length === 0 ? (
              <div className={`rounded-xl p-4 text-center text-sm ${text25} flex-1 flex items-center justify-center`}
                style={{ background: dashedFill, border: dashedBorder }}>
                Pick up a book. A wealthy mind reads.
              </div>
            ) : (
              <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-2 pr-1">
                {reading.map((b) => (
                  <div key={b._id} className="rounded-xl p-3 flex items-center gap-3 cursor-pointer transition-colors"
                    style={{ background: "var(--os-card)", border: "1px solid var(--os-line)" }}
                    onClick={() => openEdit(b)}>
                    <BookOpen size={18} className="shrink-0" style={{ color: ACCENT }} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-semibold ${textMain} truncate`}>{b.title}</p>
                      <p className={`text-xs ${text40}`}>{b.author}</p>
                    </div>
                    <div className="w-2 h-2 rounded-full shrink-0" style={{ background: ACCENT }} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: queue + completed */}
        <div className="flex flex-col min-h-0 gap-4">
          {queue.length > 0 && (
            <div className="flex flex-col min-h-0" style={{ flex: queue.length }}>
              <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>Up Next</p>
              <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-1.5 pr-1">
                {queue.map((b) => (
                  <div key={b._id} className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer ${hoverRow} transition-colors`} onClick={() => openEdit(b)}>
                    <span className={`text-sm ${text30}`}>○</span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${text70} truncate`}>{b.title}</p>
                      <p className={`text-xs ${text30}`}>{b.author}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {completed.length > 0 && (
            <div className="flex flex-col min-h-0" style={{ flex: completed.length }}>
              <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>Completed ({completed.length})</p>
              <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-1.5 pr-1">
                {completed.map((b) => (
                  <div key={b._id} className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer ${hoverRow} transition-colors`} onClick={() => openEdit(b)}>
                    <Check size={15} className="shrink-0 text-[var(--os-good)]" />
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${text60} truncate line-through ${isDark ? "decoration-white/20" : "decoration-black/20"}`}>{b.title}</p>
                      <p className={`text-xs ${text25}`}>{b.author}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {queue.length === 0 && completed.length === 0 && (
            <div className="flex-1 flex items-center justify-center">
              <p className={`text-sm ${text25} text-center`}>Add books to your list.</p>
            </div>
          )}
        </div>
      </div>

      <AddModal title={editing ? "Edit Book" : "Add Book"} open={open} onClose={() => setOpen(false)} onSubmit={handleSubmit} accentColor={ACCENT} isDark={isDark}>
        <FormField label="Title" isDark={isDark}><FormInput value={title} onChange={setTitle} placeholder="e.g. The Richest Man in Babylon" isDark={isDark} /></FormField>
        <FormField label="Author" isDark={isDark}><FormInput value={author} onChange={setAuthor} placeholder="e.g. George S. Clason" isDark={isDark} /></FormField>
        <FormField label="Status" isDark={isDark}><FormSelect value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: "want_to_read", label: "Want to Read" }, { value: "reading", label: "Currently Reading" }, { value: "completed", label: "Completed" }]} isDark={isDark} /></FormField>
        <FormField label="Notes (optional)" isDark={isDark}><FormInput value={notes} onChange={setNotes} placeholder="Key takeaways..." isDark={isDark} /></FormField>
      </AddModal>
    </AppPanel>
  );
}
