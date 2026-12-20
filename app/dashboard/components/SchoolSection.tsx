"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useState, useEffect } from "react";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";

const ACCENT = "#3b82f0";

type SchoolProgress = {
  totalCU: number;
  earnedCU: number;
  activeCount: number;
  termsCompleted: number;
  termsTotal: number;
};

interface Props {
  courses: Doc<"courses">[];
  upsertCourse: (args: { id?: Id<"courses">; name: string; creditUnits: number; status: "not_started" | "in_progress" | "completed"; notes?: string }) => Promise<unknown>;
  schoolProgress: SchoolProgress;
  setSchoolProgress: (args: { totalCU: number; earnedCU: number; activeCount: number; termsCompleted: number; termsTotal: number }) => Promise<unknown>;
  seedSchoolData: () => Promise<{ courses: number }>;
  isDark?: boolean;
}

const statusMeta = {
  completed:   { label: "Done",        color: "var(--os-good)", bg: "rgba(74,222,128,0.15)" },
  in_progress: { label: "In Progress", color: "var(--os-info)", bg: "rgba(96,165,250,0.15)" },
  not_started: { label: "Not Started", color: "var(--os-ink-2)", bg: "rgba(148,163,184,0.12)" },
};

export default function SchoolSection({ courses, upsertCourse, schoolProgress, setSchoolProgress, seedSchoolData, isDark = true }: Props) {
  const [open, setOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [seedLoading, setSeedLoading] = useState(false);
  const [seedSuccess, setSeedSuccess] = useState(false);
  const [seedConfirming, setSeedConfirming] = useState(false);
  const [editing, setEditing] = useState<Doc<"courses"> | null>(null);
  const [name, setName]   = useState("");
  const [cu, setCu]       = useState("3");
  const [status, setStatus] = useState<"not_started" | "in_progress" | "completed">("not_started");
  const [notes, setNotes] = useState("");

  const [totalCUInput, setTotalCUInput] = useState(String(schoolProgress.totalCU));
  const [earnedCUInput, setEarnedCUInput] = useState(String(schoolProgress.earnedCU));
  const [activeCountInput, setActiveCountInput] = useState(String(schoolProgress.activeCount));
  const [termsDoneInput, setTermsDoneInput] = useState(String(schoolProgress.termsCompleted));
  const [termsTotalInput, setTermsTotalInput] = useState(String(schoolProgress.termsTotal));

  const current     = courses.filter((c) => c.status === "in_progress");
  const completed   = courses.filter((c) => c.status === "completed");
  const queued      = courses.filter((c) => c.status === "not_started");
  const earnedCU    = completed.reduce((s, c) => s + c.creditUnits, 0);
  const pct         = schoolProgress.totalCU > 0 ? Math.round((earnedCU / schoolProgress.totalCU) * 100) : 0;
  const cuRemaining = schoolProgress.totalCU - earnedCU;

  const textMain  = "text-[var(--os-ink)]";
  const text80    = "text-[var(--os-ink)]";
  const text60    = "text-[var(--os-ink-2)]";
  const text40    = "text-[var(--os-ink-2)]";
  const text35    = "text-[var(--os-ink-2)]";
  const text30    = "text-[var(--os-ink-2)]";
  const hoverRow  = "hover:bg-[var(--os-line)]";
  const softFill  = "var(--os-card)";
  const softBorder = "1px solid var(--os-line)";
  const trackFill = "var(--os-card-2)";

  function openAdd() { setEditing(null); setName(""); setCu("3"); setStatus("not_started"); setNotes(""); setOpen(true); }
  function openEdit(c: Doc<"courses">) { setEditing(c); setName(c.name); setCu(String(c.creditUnits)); setStatus(c.status); setNotes(c.notes ?? ""); setOpen(true); }
  function openProgress() {
    setTotalCUInput(String(schoolProgress.totalCU));
    setEarnedCUInput(String(schoolProgress.earnedCU));
    setActiveCountInput(String(schoolProgress.activeCount));
    setTermsDoneInput(String(schoolProgress.termsCompleted));
    setTermsTotalInput(String(schoolProgress.termsTotal));
    setProgressOpen(true);
  }

  async function handleSubmit() {
    if (!name.trim()) return;
    await upsertCourse({ id: editing?._id, name: name.trim(), creditUnits: Number(cu) || 3, status, notes: notes || undefined });
    setOpen(false);
  }

  async function handleProgressSubmit() {
    await setSchoolProgress({
      totalCU: Number(totalCUInput) || 119,
      earnedCU: Number(earnedCUInput) || 0,
      activeCount: Number(activeCountInput) || 0,
      termsCompleted: Number(termsDoneInput) || 0,
      termsTotal: Number(termsTotalInput) || 11,
    });
    setProgressOpen(false);
  }

  function handleSeedClick() {
    if (seedConfirming) {
      runSeed();
      return;
    }
    setSeedConfirming(true);
  }

  async function runSeed() {
    setSeedConfirming(false);
    setSeedLoading(true);
    setSeedSuccess(false);
    try {
      await seedSchoolData();
      setSeedSuccess(true);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Seed failed");
    } finally {
      setSeedLoading(false);
    }
  }

  useEffect(() => {
    if (!seedConfirming) return;
    const t = setTimeout(() => setSeedConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [seedConfirming]);

  useEffect(() => {
    if (!seedSuccess) return;
    const t = setTimeout(() => setSeedSuccess(false), 2200);
    return () => clearTimeout(t);
  }, [seedSuccess]);

  return (
    <AppPanel
      note={"WGU, Software Engineering"}
      actions={
        <>
          <button type="button" className="os-btn" data-quiet data-tone={seedSuccess ? "good" : seedConfirming ? "warn" : undefined} onClick={handleSeedClick} disabled={seedLoading}>
            {seedLoading ? "Restoring…" : seedSuccess ? "Restored" : seedConfirming ? "Sure? Click again" : "Restore my WGU data"}
          </button>
          <button type="button" className="os-btn" onClick={openAdd}>Add course</button>
        </>
      }
    >
      {/* 2-col layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:flex-1 md:min-h-0">

        {/* Left: progress + active courses */}
        <div className="flex flex-col gap-4">
          {/* Progress */}
          <div className="space-y-2 shrink-0">
            <div className="flex items-end justify-between">
              <span className={`text-sm ${text60}`}>Program completed</span>
              <span className="text-2xl font-bold" style={{ color: ACCENT }}>
                {pct}%<span className={`text-sm font-normal ${text40}`}> · {cuRemaining} CU left</span>
              </span>
            </div>
            <div className="h-3 rounded-full overflow-hidden" style={{ background: trackFill }}>
              <div className="h-full rounded-full relative overflow-hidden"
                style={{ width: "100%", background: ACCENT, transform: `scaleX(${pct / 100})`, transformOrigin: "left center", transition: "transform 300ms ease-out" }} />
            </div>
            <p className={`text-xs ${text40}`}>{schoolProgress.termsCompleted} / {schoolProgress.termsTotal} terms completed</p>
            <button
              type="button"
              onClick={openProgress}
              className={`text-[13px] underline underline-offset-2 ${text35} ${"hover:text-[var(--os-ink)]"} mt-1`}
            >
              Edit WGU progress
            </button>
          </div>

          {/* Stats pills — derived from live course data */}
          <div className="grid grid-cols-3 gap-2 shrink-0">
            {[
              { label: "Done", value: completed.length, color: "var(--os-good)" },
              { label: "Active", value: current.length, color: ACCENT },
              { label: "Queued", value: queued.length, color: "var(--os-ink-2)" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl p-3 text-center" style={{ background: softFill, border: softBorder }}>
                <p className="text-xl font-semibold" style={{ color: s.color }}>{s.value}</p>
                <p className={`text-xs ${text35} mt-0.5`}>{s.label}</p>
              </div>
            ))}
          </div>

          {/* Currently in progress */}
          {current.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className={`text-xs ${text40} uppercase tracking-wider`}>Currently Enrolled</p>
              {current.map((c) => (
                <div key={c._id} className="rounded-xl p-3 flex items-center gap-3 cursor-pointer transition-colors"
                  style={{ background: "rgba(96,165,250,0.1)", border: "1px solid rgba(96,165,250,0.25)" }}
                  onClick={() => openEdit(c)}>
                  <div className="w-2 h-2 rounded-full bg-blue-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold ${textMain} truncate`}>{c.name}</p>
                    <p className={`text-xs ${text40}`}>{c.creditUnits} CU</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: all other courses */}
        <div className="flex flex-col min-h-0">
          <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>All Courses</p>
          {courses.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <p className={`text-sm ${text30} text-center`}>No courses yet.</p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-1.5 pr-1">
              {[...courses]
                .sort((a, b) => {
                  const order = { in_progress: 0, completed: 1, not_started: 2 };
                  return (order[a.status] ?? 3) - (order[b.status] ?? 3);
                })
                .map((course) => {
                  const meta = statusMeta[course.status];
                  return (
                    <div key={course._id}
                      className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer ${hoverRow} transition-colors`}
                      onClick={() => openEdit(course)}>
                      <span className="text-sm shrink-0" style={{ color: meta.color }}>
                        {course.status === "completed" ? "✓" : course.status === "in_progress" ? "●" : "○"}
                      </span>
                      <span className={`flex-1 text-sm ${text80} truncate`}>{course.name}</span>
                      <span className={`text-xs ${text30} shrink-0`}>{course.creditUnits} CU</span>
                      <span className="text-xs px-2 py-0.5 rounded-full shrink-0" style={{ color: meta.color, background: meta.bg }}>{meta.label}</span>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      </div>

      <AddModal title={editing ? "Edit Course" : "Add Course"} open={open} onClose={() => setOpen(false)} onSubmit={handleSubmit} accentColor={ACCENT} isDark={isDark}>
        <FormField label="Course Name" isDark={isDark}><FormInput value={name} onChange={setName} placeholder="e.g. C955 Applied Probability" isDark={isDark} /></FormField>
        <FormField label="Credit Units" isDark={isDark}><FormInput value={cu} onChange={setCu} type="number" placeholder="3" isDark={isDark} /></FormField>
        <FormField label="Status" isDark={isDark}><FormSelect value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: "not_started", label: "Not Started" }, { value: "in_progress", label: "In Progress" }, { value: "completed", label: "Completed" }]} isDark={isDark} /></FormField>
        <FormField label="Notes (optional)" isDark={isDark}><FormInput value={notes} onChange={setNotes} placeholder="Any notes..." isDark={isDark} /></FormField>
      </AddModal>

      <AddModal title="WGU progress" open={progressOpen} onClose={() => setProgressOpen(false)} onSubmit={handleProgressSubmit} accentColor={ACCENT} submitLabel="Save" isDark={isDark}>
        <FormField label="Total CU (degree)" isDark={isDark}><FormInput value={totalCUInput} onChange={setTotalCUInput} type="number" placeholder="119" isDark={isDark} /></FormField>
        <FormField label="Earned CU (done)" isDark={isDark}><FormInput value={earnedCUInput} onChange={setEarnedCUInput} type="number" placeholder="43" isDark={isDark} /></FormField>
        <FormField label="Active (in progress now)" isDark={isDark}><FormInput value={activeCountInput} onChange={setActiveCountInput} type="number" placeholder="13" isDark={isDark} /></FormField>
        <FormField label="Terms completed" isDark={isDark}><FormInput value={termsDoneInput} onChange={setTermsDoneInput} type="number" placeholder="5" isDark={isDark} /></FormField>
        <FormField label="Terms total" isDark={isDark}><FormInput value={termsTotalInput} onChange={setTermsTotalInput} type="number" placeholder="11" isDark={isDark} /></FormField>
      </AddModal>
    </AppPanel>
  );
}
