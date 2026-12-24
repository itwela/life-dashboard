"use client";

import "./school/school.css";
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { fromDayKey } from "@/convex/memberLogic";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";
import ClassPin from "./school/ClassPin";
import DegreeMap from "./school/DegreeMap";
import { cityOf } from "./school/city";
import { goalOf, nameOf, type Goal } from "./school/logic";

type Course = Doc<"courses">;
type Progress = { totalCU: number; earnedCU: number; activeCount: number; termsCompleted: number; termsTotal: number };

interface Props {
  courses: Course[];
  upsertCourse: (args: { id?: Id<"courses">; name: string; creditUnits: number; status: Course["status"]; notes?: string }) => Promise<unknown>;
  schoolProgress: Progress;
  setSchoolProgress: (args: Progress) => Promise<unknown>;
  /** The calendar, for the date each class should be done by. */
  events: Doc<"calendarEvents">[];
  today: string;
}

const STATUS = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "Taking it now" },
  { value: "completed", label: "Passed" },
];
const TABS = [
  { id: "in_progress", label: "Now" },
  { id: "not_started", label: "Next" },
  { id: "completed", label: "Passed" },
] as const;

const day = (key: string) => fromDayKey(key).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const howFar = ({ days }: Goal) => (days < 0 ? `${-days} day${days === -1 ? "" : "s"} ago` : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days left`);
const credits = (n: number) => `${n} credit${n === 1 ? "" : "s"}`;

/** A class the way the game describes a place: its name, a line about it, then the facts. */
function ClassCard({ course, goal }: { course: Course; goal: Goal | null }) {
  const { code, title } = nameOf(course.name);
  return (
    <>
      <strong>{title}</strong>
      {course.notes && <span className="sch-note">{course.notes}</span>}
      <span className="sch-facts">
        {goal && <><span>Goal<b>{goal.what}</b></span><span>By<b data-late={goal.days < 0 || undefined}>{day(goal.date)}, {howFar(goal)}</b></span></>}
        {course.status !== "in_progress" && <span>Status<b>{STATUS.find((s) => s.value === course.status)!.label}</b></span>}
        {code && <span>Class<b>{code}</b></span>}
        <span>Worth<b>{credits(course.creditUnits)}</b></span>
      </span>
    </>
  );
}

const EMPTY = { name: "", cu: "3", status: "not_started" as Course["status"], notes: "" };

export default function SchoolSection({ courses, upsertCourse, schoolProgress, setSchoolProgress, events, today }: Props) {
  const [tab, setTab] = useState<Course["status"]>("in_progress");
  const [at, setAt] = useState<string | null>(null);
  const [onMap, setOnMap] = useState(false);
  /** The class being changed, or "new". null: closed. */
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [degree, setDegree] = useState<Record<keyof Progress, string> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const city = useMemo(() => cityOf(courses), [courses]);
  const goals = useMemo(() => new Map(courses.filter((c) => c.status !== "completed").map((c) => [c._id as string, goalOf(nameOf(c.name).code, events, today)])), [courses, events, today]);
  const of = (status: Course["status"]) => courses.filter((c) => c.status === status);
  // The soonest goal is on top; a class with no date on the calendar goes last.
  const now = of("in_progress").sort((a, b) => (goals.get(a._id)?.date ?? "9").localeCompare(goals.get(b._id)?.date ?? "9"));
  const lists = { in_progress: now, not_started: of("not_started"), completed: of("completed").reverse() };

  const earned = lists.completed.reduce((sum, c) => sum + c.creditUnits, 0);
  const total = schoolProgress.totalCU;
  const pct = total > 0 ? Math.round((earned / total) * 100) : 0;
  const pointed = courses.find((c) => c._id === at);

  function openClass(course: Course | "new") {
    setForm(course === "new" ? EMPTY : { name: course.name, cu: String(course.creditUnits), status: course.status, notes: course.notes ?? "" });
    setError(null);
    setEditing(course);
  }
  function openDegree() {
    const { totalCU, earnedCU, activeCount, termsCompleted, termsTotal } = schoolProgress;
    setDegree({ totalCU: String(totalCU), earnedCU: String(earnedCU), activeCount: String(activeCount), termsCompleted: String(termsCompleted), termsTotal: String(termsTotal) });
    setError(null);
  }

  async function saveClass() {
    if (!form.name.trim()) { setError("Give the class a name."); return; }
    try {
      await upsertCourse({ id: editing && editing !== "new" ? editing._id : undefined, name: form.name.trim(), creditUnits: Number(form.cu) || 3, status: form.status, notes: form.notes || undefined });
      setEditing(null);
    } catch {
      setError("That didn't save. Try again.");
    }
  }
  async function saveDegree() {
    if (!degree) return;
    try {
      await setSchoolProgress({
        totalCU: Number(degree.totalCU) || 119, earnedCU: Number(degree.earnedCU) || 0, activeCount: Number(degree.activeCount) || 0,
        termsCompleted: Number(degree.termsCompleted) || 0, termsTotal: Number(degree.termsTotal) || 11,
      });
      setDegree(null);
    } catch {
      setError("That didn't save. Try again.");
    }
  }

  // Pointing at a class in the list lights up its block.
  const light = (id: string | null) => { setAt(id); setOnMap(false); };
  const point = (id: string) => ({ onMouseEnter: () => light(id), onMouseLeave: () => light(null), onFocus: () => light(id), onBlur: () => light(null) });
  const field = (key: keyof Progress, label: string) => (
    <FormField label={label}><FormInput value={degree?.[key] ?? ""} onChange={(v) => setDegree((d) => d && { ...d, [key]: v })} type="number" placeholder="0" /></FormField>
  );

  return (
    <div className="sch">
      <div className="sch-stage">
        <DegreeMap
          city={city} at={at} next={now[0]?._id ?? null} onPoint={(id) => { setAt(id); setOnMap(true); }}
          nameOf={(id) => courses.find((c) => c._id === id)!.name}
          codeOf={(id) => { const { code, title } = nameOf(courses.find((c) => c._id === id)!.name); return code || title.slice(0, 4); }}
          onPick={(id) => openClass(courses.find((c) => c._id === id)!)}
          card={onMap && pointed && <ClassCard course={pointed} goal={goals.get(pointed._id) ?? null} />}
        />
      </div>

      <div className="sch-side">
        <header>
          <div>
            <h2>Software Engineering, WGU</h2>
            <button type="button" onClick={openDegree}>Edit</button>
          </div>
          <p><strong>{pct}%</strong><span>{earned} of {total} credits, {Math.max(0, total - earned)} to go<em>{schoolProgress.termsCompleted} of {schoolProgress.termsTotal} terms done</em></span></p>
          <i role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Degree done"><u style={{ width: `${pct}%` }} /></i>
        </header>

        <nav className="sch-tabs" aria-label="Classes">
          {TABS.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}<em>{lists[t.id].length}</em></button>)}
          <button type="button" className="sch-add" onClick={() => openClass("new")} aria-label="Add a class" title="Add a class"><Plus size={20} /></button>
        </nav>

        <ul className={tab === "in_progress" ? "sch-missions" : "sch-rows"}>
          {lists[tab].map((c) => {
            const { code, title } = nameOf(c.name);
            return (
              <li key={c._id}>
                <button type="button" onClick={() => openClass(c)} {...point(c._id)}>
                  {tab === "in_progress" ? <ClassCard course={c} goal={goals.get(c._id) ?? null} /> : (
                    <>
                      <ClassPin name={c.name} passed={tab === "completed"} />
                      <span><strong>{title}</strong>{c.notes && <em>{c.notes}</em>}</span>
                      <span className="sch-code">{code}<em>{credits(c.creditUnits)}</em></span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
          {lists[tab].length === 0 && <li className="sch-none">{tab === "in_progress" ? "No class going right now." : tab === "completed" ? "Nothing passed yet." : "Nothing left to start."}</li>}
        </ul>
      </div>

      <AddModal title={editing === "new" ? "Add a class" : "Edit class"} open={editing !== null} onClose={() => setEditing(null)} onSubmit={saveClass} accentColor="">
        <FormField label="Class"><FormInput value={form.name} onChange={(name) => setForm({ ...form, name })} placeholder="C955 Applied Probability" /></FormField>
        <FormField label="Credits"><FormInput value={form.cu} onChange={(cu) => setForm({ ...form, cu })} type="number" placeholder="3" /></FormField>
        <FormField label="Status"><FormSelect value={form.status} onChange={(v) => setForm({ ...form, status: v as Course["status"] })} options={STATUS} /></FormField>
        <FormField label="Notes (optional)"><FormInput value={form.notes} onChange={(notes) => setForm({ ...form, notes })} placeholder="OA, planned for January 2" /></FormField>
        {error && <p role="alert" className="sch-error">{error}</p>}
      </AddModal>

      <AddModal title="WGU progress" open={degree !== null} onClose={() => setDegree(null)} onSubmit={saveDegree} accentColor="">
        {field("totalCU", "Credits in the degree")}
        {field("earnedCU", "Credits earned")}
        {field("activeCount", "Classes going now")}
        {field("termsCompleted", "Terms done")}
        {field("termsTotal", "Terms in all")}
        {error && <p role="alert" className="sch-error">{error}</p>}
      </AddModal>
    </div>
  );
}
