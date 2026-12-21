// components/CalendarView.tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { X, ChevronLeft, ChevronRight, Plus, Trash2, Check, Smile, ExternalLink, Minus } from "lucide-react";

const ACCENT = "#d8323d";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function fmt(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// "YYYY-MM-DD" math. Dates are zero-padded so string comparison is chronological.
function addDaysStr(dateStr: string, delta: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return fmt(dt.getFullYear(), dt.getMonth(), dt.getDate());
}
function diffDays(from: string, to: string) {
  const [ay, am, ad] = from.split("-").map(Number);
  const [by, bm, bd] = to.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}
type EvLike = { date: string; endDate?: string };
function isMultiDay(e: EvLike) {
  return !!(e.endDate && e.endDate > e.date);
}
function coversDate(e: EvLike, date: string) {
  if (isMultiDay(e)) return e.date <= date && date <= (e.endDate as string);
  return e.date === date;
}

type EvStatus = "todo" | "in_progress" | "done";
function statusOf(e: { status?: EvStatus | string; done?: boolean }): EvStatus {
  if (e.status === "todo" || e.status === "in_progress" || e.status === "done") return e.status;
  return e.done ? "done" : "todo";
}
const NEXT_STATUS: Record<EvStatus, EvStatus> = { todo: "in_progress", in_progress: "done", done: "todo" };
const STATUS_RANK: Record<EvStatus, number> = { todo: 0, in_progress: 1, done: 2 };

type DragPayload =
  | { kind: "event"; id: Id<"calendarEvents"> }
  | { kind: "todo"; title: string };

export default function CalendarView({
  onCheckIn,
}: {
  onCheckIn?: (date: string) => void;
}) {
  const events = useQuery(api.dashboard.getCalendarEvents, {}) ?? [];
  const todos = useQuery(api.dashboard.getTodos, {}) ?? [];
  const addEvent = useMutation(api.dashboard.addCalendarEvent);
  const deleteEvent = useMutation(api.dashboard.deleteCalendarEvent);
  const updateEvent = useMutation(api.dashboard.updateCalendarEvent);
  const setStatus = useMutation(api.dashboard.setCalendarEventStatus);

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selected, setSelected] = useState<string>(fmt(now.getFullYear(), now.getMonth(), now.getDate()));
  const [newTitle, setNewTitle] = useState("");
  // Enter and the button both add; one press at a time, or the event is saved twice.
  const adding = useRef(false);
  // Events that did not save, each with its own day.
  const [unsaved, setUnsaved] = useState<{ date: string; raw: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragPayload | null>(null);
  const [editingId, setEditingId] = useState<Id<"calendarEvents"> | null>(null);
  const [editText, setEditText] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<Id<"calendarEvents"> | null>(null);
  const [noteText, setNoteText] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ id: Id<"calendarEvents">; title: string } | null>(null);

  const textMain = "text-[var(--os-ink)]";
  const text40 = "text-[var(--os-ink-2)]";
  const text60 = "text-[var(--os-ink-2)]";
  const rowFill = "var(--os-card)";
  const rowBorder = "1px solid var(--os-line)";
  const mutedText = "var(--os-ink-2)";

  // Single-day events keyed by their day (desktop in-cell chips). Multi-day events
  // are drawn separately as spanning bars, so they're excluded here to avoid double-render.
  const singleByDate = new Map<string, typeof events>();
  for (const e of events) {
    if (isMultiDay(e)) continue;
    if (!singleByDate.has(e.date)) singleByDate.set(e.date, []);
    singleByDate.get(e.date)!.push(e);
  }
  const multiDayEvents = events.filter(isMultiDay);
  // All events (single + multi) that touch a given day — for mobile dots.
  const eventsOn = (date: string) => events.filter((e) => coversDate(e, date));

  const todayStr = fmt(now.getFullYear(), now.getMonth(), now.getDate());
  const monthName = new Date(year, month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  // Spanning-bar layout constants (px). Bars float in a per-week overlay below the day number.
  const BAR_H = 18;
  const BAR_TOP = 22;
  const DAY_NUM_H = 16;

  // Chunk the flat cell list into week rows so bars can be laid out and wrapped per week.
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  // For each week, build the multi-day bar segments (clamped to the visible days),
  // then greedily pack overlapping spans into stacked lanes.
  type Seg = {
    key: string;
    startCol: number;
    span: number;
    leftRound: boolean; // the event truly starts here (not continued from a prior week)
    rightRound: boolean; // the event truly ends here
    lane: number;
    event: (typeof events)[number];
  };
  const weekSegments: Seg[][] = [];
  const weekLaneCount: number[] = [];
  for (const week of weeks) {
    const dates = week.map((d) => (d === null ? null : fmt(year, month, d)));
    const raw: Omit<Seg, "lane">[] = [];
    for (const e of multiDayEvents) {
      const cols = dates.map((dt, i) => (dt && coversDate(e, dt) ? i : -1)).filter((i) => i >= 0);
      if (cols.length === 0) continue;
      const startCol = cols[0];
      const endCol = cols[cols.length - 1];
      raw.push({
        key: e._id,
        startCol,
        span: endCol - startCol + 1,
        leftRound: dates[startCol] === e.date,
        rightRound: dates[endCol] === e.endDate,
        event: e,
      });
    }
    raw.sort((a, b) => a.startCol - b.startCol);
    const laneEnds: number[] = []; // last occupied column index per lane
    const segs: Seg[] = raw.map((r) => {
      let lane = laneEnds.findIndex((end) => end < r.startCol);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(-1); }
      laneEnds[lane] = r.startCol + r.span - 1;
      return { ...r, lane };
    });
    weekSegments.push(segs);
    weekLaneCount.push(laneEnds.length);
  }

  const nav = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const openTodos = [...todos].filter((t) => !t.done).slice(0, 40);

  const selectedEvents = events.filter((e) => coversDate(e, selected)).slice().sort(
    (a, b) => STATUS_RANK[statusOf(a)] - STATUS_RANK[statusOf(b)] || a.title.localeCompare(b.title)
  );
  const selectedLabel = new Date(selected + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const submitNew = () => {
    const raw = newTitle.trim();
    if (!raw || adding.current) return;
    // Cleared at once, so the next thing typed starts fresh.
    setNewTitle("");
    return saveNew(selected, raw);
  };

  const saveNew = async (date: string, raw: string) => {
    if (adding.current) return;
    adding.current = true;
    setSaving(true);
    // Pull a pasted URL out of the text so it becomes a clickable link on the event.
    const urlMatch = raw.match(/https?:\/\/\S+/);
    const link = urlMatch ? urlMatch[0] : undefined;
    const title = (link ? raw.replace(link, "").trim() : raw).replace(/\s+/g, " ") || "Link";
    try {
      await addEvent({ date, title, note: link ? raw : undefined, link });
    } catch {
      setUnsaved((list) => [...list, { date, raw }]);
    } finally {
      adding.current = false;
      setSaving(false);
    }
  };

  // Apply a drop onto a day cell: move an event to that day, or turn a todo into an event.
  const dropOnDay = async (date: string) => {
    setDragOver(null);
    const payload = drag;
    setDrag(null);
    if (!payload) return;
    if (payload.kind === "event") {
      const ev = events.find((x) => x._id === payload.id);
      if (!ev) return;
      if (ev.endDate) {
        // Shift the stored end with the start, including same-day ends.
        // Only shifting strict multi-day spans (endDate > date) left the old
        // end behind, so dragging Aug 16 → Aug 18 stored endDate before date.
        const delta = diffDays(ev.date, date);
        const shiftedEnd = addDaysStr(ev.endDate, delta);
        const endDate = shiftedEnd < date ? date : shiftedEnd;
        await updateEvent({ id: payload.id, date, endDate });
      } else {
        await updateEvent({ id: payload.id, date });
      }
    } else {
      await addEvent({ date, title: payload.title });
    }
    setSelected(date);
  };

  // Text sent for a title or note, kept until its latest save is through. Opening the editor
  // again shows it, not the older text still on screen; a failed one waits to be taken back.
  const drafts = useRef(new Map<string, { text: string; turn: number; failed: boolean }>());
  const turns = useRef(0);
  // The note is worked out from the drafts on every render, so it names the event and goes
  // away when that event is gone or already holds the text.
  const [, redraw] = useState(0);
  const showFailed = () => redraw((n) => n + 1);
  const failedNow = [...drafts.current.entries()].flatMap(([key, d]) => {
    const [id, field] = key.split(" ") as [string, "title" | "note"];
    const event = events.find((e) => e._id === id);
    return d.failed && event && (field === "title" ? event.title : event.note ?? "") !== d.text ? [event] : [];
  });
  const failedNote = !failedNow.length ? "" : failedNow.length === 1
    ? `An edit to "${failedNow[0].title.slice(0, 60)}" on ${failedNow[0].date} didn't save. Click it to get the text back; a note may be too long.`
    : `${failedNow.length} edits didn't save, on ${[...new Set(failedNow.map((e) => e.date))].join(", ")}. Click each event to get the text back.`;
  // A deleted event has nothing left to take back.
  const forgetDrafts = (id: string) => {
    for (const field of ["title", "note"]) drafts.current.delete(`${id} ${field}`);
    showFailed();
  };
  // What the open editor started with. Clicking away without changing it saves nothing, even
  // if the event was changed meanwhile somewhere else.
  // One snapshot per event and field, so opening another editor first can't change this one's.
  const openedWith = useRef(new Map<string, string>());
  const openWith = (id: string, field: "title" | "note", text: string) => {
    openedWith.current.set(`${id} ${field}`, text);
    return text;
  };
  const openedAs = (id: string, field: "title" | "note") => openedWith.current.get(`${id} ${field}`) ?? "";
  const draftOf = (id: string, field: "title" | "note") => drafts.current.get(`${id} ${field}`)?.text;

  const saveField = async (id: Id<"calendarEvents">, field: "title" | "note", text: string, unchanged: boolean) => {
    const key = `${id} ${field}`;
    // Clicking away without a change saves nothing, unless that text never got through.
    if (unchanged && !drafts.current.has(key)) return;
    const turn = ++turns.current;
    drafts.current.set(key, { text, turn, failed: false });
    showFailed();
    try {
      await updateEvent({ id, [field]: text });
      if (drafts.current.get(key)?.turn === turn) drafts.current.delete(key);
    } catch {
      const draft = drafts.current.get(key);
      if (draft?.turn === turn) draft.failed = true;
    }
    showFailed();
  };

  // Compared before trimming: "Call " opened and left alone is unchanged.
  const saveEdit = (id: Id<"calendarEvents">, shown: string) => {
    const title = editText.trim();
    setEditingId(null);
    if (title) return saveField(id, "title", title, editText === shown);
  };

  const saveNote = (id: Id<"calendarEvents">, shown: string) => {
    setEditingNoteId(null);
    return saveField(id, "note", noteText.trim(), noteText === shown);
  };

  // A failed draft whose text has since reached the event (from another tab, say) is done. Checked after every render, so a draft that fails after its text arrived is caught too.
  useEffect(() => {
    for (const [key, d] of drafts.current) {
      const [id, field] = key.split(" ");
      const event = events.find((e) => e._id === id);
      if (d.failed && event && (field === "title" ? event.title : event.note ?? "") === d.text) drafts.current.delete(key);
    }
  });

  return (
    <div className="relative flex-1 min-h-0 w-full p-3 sm:p-5 flex flex-col overflow-hidden">
        {/* Month, and how to move around it */}
        <div className="shrink-0 flex items-center gap-2 mb-4">
          <div className="flex-1 min-w-0">
            <h2 className={`text-xl sm:text-2xl font-semibold truncate ${textMain}`}>{monthName}</h2>
            <p className={`text-sm hidden lg:block ${text40}`}>Drag a to-do onto a day, drag an event to move it, click an event to edit.</p>
          </div>
          {onCheckIn && (
            <button
              onClick={() => onCheckIn(selected)}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
              style={{ border: rowBorder, color: mutedText }}
              title="Mood check-in for the selected day"
            >
              <Smile size={15} /> <span className="hidden sm:inline">Check-in</span>
            </button>
          )}
          <button onClick={() => nav(-1)} className="p-2 sm:p-2.5 rounded-xl shrink-0" style={{ border: rowBorder, color: mutedText }}>
            <ChevronLeft size={17} />
          </button>
          <button onClick={() => nav(1)} className="p-2 sm:p-2.5 rounded-xl shrink-0" style={{ border: rowBorder, color: mutedText }}>
            <ChevronRight size={17} />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-4 md:gap-5 overflow-x-hidden overflow-y-auto md:overflow-hidden">
          {/* Todo drag source */}
          <div className="w-36 xl:w-48 2xl:w-60 shrink-0 hidden md:flex flex-col">
            <p className={`text-sm font-bold uppercase tracking-wide mb-3 ${text40}`}>To-do</p>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
              {openTodos.length === 0 ? (
                <p className={`text-base ${text40}`}>No open todos.</p>
              ) : (
                openTodos.map((t) => (
                  <div
                    key={t._id}
                    draggable
                    onDragStart={() => setDrag({ kind: "todo", title: t.text })}
                    onDragEnd={() => { setDrag(null); setDragOver(null); }}
                    className="px-3 py-2.5 rounded-lg text-sm leading-snug cursor-grab active:cursor-grabbing"
                    style={{ background: rowFill, border: rowBorder, color: "var(--os-ink)" }}
                    title={t.text}
                  >
                    <span className="line-clamp-2">{t.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Month grid */}
          <div className="md:flex-[2] min-w-0 flex flex-col shrink-0 h-[46vh] md:h-auto">
            <div className="grid grid-cols-7 mb-1.5">
              {WEEKDAYS.map((w) => (
                <div key={w} className={`text-center text-[10px] sm:text-[11px] font-semibold py-1 ${text40}`}>{w}</div>
              ))}
            </div>
            <div className="flex flex-col gap-1 sm:gap-1.5 flex-1 min-h-0">
              {weeks.map((week, wi) => {
                const segs = weekSegments[wi];
                const lanes = weekLaneCount[wi];
                // Reserve vertical room in each cell below the day number so single-day
                // chips don't sit under the floating bars.
                const spacerH = lanes > 0 ? BAR_TOP - DAY_NUM_H + lanes * BAR_H : 0;
                return (
                  <div key={wi} className="relative grid grid-cols-7 gap-1 sm:gap-1.5 flex-1 min-h-0">
                    {week.map((day, di) => {
                      const i = wi * 7 + di;
                      if (day === null) return <div key={i} />;
                      const date = fmt(year, month, day);
                      const singleEvents = singleByDate.get(date) ?? [];
                      const mobileEvents = eventsOn(date);
                      const isToday = date === todayStr;
                      const isSelected = date === selected;
                      const isDragTarget = dragOver === date;
                      return (
                        <div
                          key={i}
                          onClick={() => setSelected(date)}
                          onDragOver={(e) => { e.preventDefault(); if (dragOver !== date) setDragOver(date); }}
                          onDragLeave={() => setDragOver((prev) => (prev === date ? null : prev))}
                          onDrop={() => dropOnDay(date)}
                          className="rounded-lg sm:rounded-xl p-1 sm:p-1.5 text-left flex flex-col overflow-hidden transition-colors cursor-pointer"
                          style={{
                            background: isDragTarget ? `color-mix(in srgb, ${ACCENT} 20%, transparent)` : isSelected ? `color-mix(in srgb, ${ACCENT} 12%, transparent)` : rowFill,
                            border: isToday
                              ? `1.5px solid ${ACCENT}`
                              : isDragTarget
                                ? `1.5px dashed ${ACCENT}`
                                : isSelected
                                  ? `1px solid color-mix(in srgb, ${ACCENT} 40%, transparent)`
                                  : rowBorder,
                          }}
                        >
                          <span
                            className="shrink-0 flex items-baseline justify-between text-[11px] sm:text-[12px] font-bold mb-0.5"
                            style={{ color: isToday ? ACCENT : "var(--os-ink)" }}
                          >
                            {day}
                            {/* The whole day's count, so a short cell never hides that there is more. */}
                            {mobileEvents.length > 2 && <small className={`hidden md:inline text-[10px] font-medium ${text40}`} title={`${mobileEvents.length} events`}>{mobileEvents.length}</small>}
                          </span>
                          {/* Reserve space for the spanning bars floating in the week overlay (desktop) */}
                          {spacerH > 0 && <div className="hidden md:block shrink-0" style={{ height: spacerH }} />}
                          {/* Mobile: compact dots — includes multi-day events (no overlay on mobile) */}
                          {mobileEvents.length > 0 && (
                            <div className="flex md:hidden flex-wrap gap-0.5 mt-auto">
                              {mobileEvents.slice(0, 4).map((e) => {
                                const st = statusOf(e);
                                return (
                                <span
                                  key={e._id}
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ background: st === "in_progress" ? "var(--os-warn)" : st === "done" ? ("var(--os-ink-2)") : e.source === "manual" ? "var(--os-good)" : ACCENT }}
                                />
                                );
                              })}
                            </div>
                          )}
                          {/* Desktop: full text chips for single-day events only */}
                          <div className="hidden md:flex flex-col gap-0.5 min-h-0 overflow-hidden">
                            {singleEvents.slice(0, 6).map((e) => {
                              const st = statusOf(e);
                              return (
                              <span
                                key={e._id}
                                draggable
                                onDragStart={(ev) => { ev.stopPropagation(); setDrag({ kind: "event", id: e._id }); }}
                                onDragEnd={() => { setDrag(null); setDragOver(null); }}
                                className="shrink-0 text-[10px] leading-tight px-1 py-0.5 rounded truncate cursor-grab active:cursor-grabbing"
                                style={{
                                  background: st === "done" ? ("var(--os-card-2)") : st === "in_progress" ? "rgba(234,179,8,0.18)" : e.source === "manual" ? "rgba(52,211,153,0.18)" : "rgba(56,189,248,0.16)",
                                  color: st === "done" ? ("var(--os-ink-2)") : st === "in_progress" ? "var(--os-warn)" : e.source === "manual" ? "var(--os-good)" : ACCENT,
                                  textDecoration: st === "done" ? "line-through" : undefined,
                                }}
                                title={e.note || e.title}
                              >
                                {e.title}
                              </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    {/* Desktop spanning-bar overlay — same 7-col grid geometry so bars align to day columns */}
                    {segs.length > 0 && (
                      <div className="hidden md:grid grid-cols-7 gap-1 sm:gap-1.5 absolute inset-0 pointer-events-none">
                        {segs.map((seg) => {
                          const e = seg.event;
                          const st = statusOf(e);
                          return (
                            <div
                              key={seg.key}
                              className="text-[10px] leading-tight px-1.5 flex items-center overflow-hidden whitespace-nowrap font-medium"
                              style={{
                                gridColumn: `${seg.startCol + 1} / span ${seg.span}`,
                                gridRow: 1,
                                marginTop: BAR_TOP + seg.lane * BAR_H,
                                marginLeft: seg.leftRound ? 2 : 0,
                                marginRight: seg.rightRound ? 2 : 0,
                                height: BAR_H - 3,
                                background: st === "done" ? ("var(--os-card-2)") : st === "in_progress" ? "rgba(234,179,8,0.22)" : e.source === "manual" ? "rgba(52,211,153,0.22)" : "rgba(56,189,248,0.20)",
                                color: st === "done" ? ("var(--os-ink-2)") : st === "in_progress" ? "var(--os-warn)" : e.source === "manual" ? "var(--os-good)" : ACCENT,
                                borderTopLeftRadius: seg.leftRound ? 5 : 0,
                                borderBottomLeftRadius: seg.leftRound ? 5 : 0,
                                borderTopRightRadius: seg.rightRound ? 5 : 0,
                                borderBottomRightRadius: seg.rightRound ? 5 : 0,
                                textDecoration: st === "done" ? "line-through" : undefined,
                              }}
                              title={e.note || e.title}
                            >
                              {seg.leftRound ? `${e.title}` : ""}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Day panel */}
          <div className="w-full md:w-56 xl:w-64 2xl:w-80 shrink-0 flex flex-col min-h-0 md:min-h-full">
            <p className={`text-base sm:text-lg font-bold mb-3 ${textMain}`}>{selectedLabel}</p>
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-2.5 md:pr-1">
              {selectedEvents.length === 0 ? (
                <p className={`text-base ${text40} py-3`}>Nothing scheduled. Drag a todo here or add one below.</p>
              ) : (
                selectedEvents.map((e) => {
                  const draggableCard = editingId !== e._id && editingNoteId !== e._id;
                  const st = statusOf(e);
                  return (
                  <div
                    key={e._id}
                    draggable={draggableCard}
                    onDragStart={(ev) => { ev.stopPropagation(); setDrag({ kind: "event", id: e._id }); }}
                    onDragEnd={() => { setDrag(null); setDragOver(null); }}
                    className={`group flex items-start gap-2.5 px-3 py-3 rounded-lg ${draggableCard ? "cursor-grab active:cursor-grabbing" : ""}`}
                    style={{ background: rowFill, border: rowBorder, opacity: e.done ? 0.6 : 1 }}
                    title={draggableCard ? "Drag onto any day to move it there" : undefined}
                  >
                    <button
                      className="mt-0.5 w-5 h-5 rounded-md shrink-0 flex items-center justify-center transition-colors"
                      title={st === "todo" ? "Mark in progress" : st === "in_progress" ? "Mark done" : "Mark not started"}
                      onClick={() => setStatus({ id: e._id, status: NEXT_STATUS[st] })}
                      style={{
                        background: st === "done" ? "var(--os-good)" : st === "in_progress" ? "var(--os-warn)" : "transparent",
                        border: `1.5px solid ${st === "done" ? "var(--os-good)" : st === "in_progress" ? "var(--os-warn)" : ("var(--os-ink-2)")}`,
                        color: "#fff",
                      }}
                    >
                      {st === "done" ? <Check size={13} /> : st === "in_progress" ? <Minus size={13} /> : null}
                    </button>
                    <div className="min-w-0 flex-1">
                      {editingId === e._id ? (
                        <input
                          autoFocus
                          value={editText}
                          onChange={(ev) => setEditText(ev.target.value)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter") saveEdit(e._id, openedAs(e._id, "title"));
                            if (ev.key === "Escape") setEditingId(null);
                          }}
                          onBlur={() => saveEdit(e._id, openedAs(e._id, "title"))}
                          className={`w-full px-2 py-1.5 rounded text-sm outline-none ${textMain}`}
                          style={{ background: "var(--os-card-2)", border: `1px solid color-mix(in srgb, ${ACCENT} 40%, transparent)` }}
                        />
                      ) : (
                        <p
                          className={`text-[15px] font-medium leading-snug cursor-text [overflow-wrap:anywhere] ${textMain}`}
                          onClick={() => { setEditingId(e._id); setEditText(openWith(e._id, "title", draftOf(e._id, "title") ?? e.title)); }}
                          title="Click to edit"
                          style={{ textDecoration: e.done ? "line-through" : undefined }}
                        >
                          {e.title}
                        </p>
                      )}
                      {editingNoteId === e._id ? (
                        <textarea
                          autoFocus
                          value={noteText}
                          onChange={(ev) => setNoteText(ev.target.value)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); saveNote(e._id, openedAs(e._id, "note")); }
                            if (ev.key === "Escape") setEditingNoteId(null);
                          }}
                          onBlur={() => saveNote(e._id, openedAs(e._id, "note"))}
                          rows={2}
                          placeholder="Add a note…"
                          className={`w-full mt-1 px-2 py-1.5 rounded text-sm outline-none resize-none ${textMain}`}
                          style={{ background: "var(--os-card-2)", border: `1px solid color-mix(in srgb, ${ACCENT} 40%, transparent)` }}
                        />
                      ) : e.note && e.note !== e.title ? (
                        <p
                          className={`text-sm mt-1 leading-snug cursor-text [overflow-wrap:anywhere] ${text60}`}
                          onClick={() => { setEditingNoteId(e._id); setNoteText(openWith(e._id, "note", draftOf(e._id, "note") ?? (e.note || ""))); }}
                          title="Click to edit note"
                        >
                          {e.note}
                        </p>
                      ) : (
                        <button
                          className={`text-xs mt-1 ${text40} hover:underline`}
                          onClick={() => { setEditingNoteId(e._id); setNoteText(openWith(e._id, "note", draftOf(e._id, "note") ?? "")); }}
                        >
                          + add note
                        </button>
                      )}
                      {e.link && /^https?:\/\//i.test(e.link) && (
                        <a
                          href={e.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(ev) => ev.stopPropagation()}
                          className="inline-flex items-center gap-1 text-sm mt-1.5 font-medium hover:underline"
                          style={{ color: ACCENT }}
                        >
                          <ExternalLink size={13} /> Open link
                        </a>
                      )}
                      {/* Multi-day span: set an end date to draw this as a bar across days */}
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        <span className={`text-[11px] ${text40}`}>{isMultiDay(e) ? "ends" : "spans to"}</span>
                        <input
                          type="date"
                          value={e.endDate ?? ""}
                          min={e.date}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={(ev) => {
                            const value = ev.target.value;
                            // "" clears the span. An end before the start is clamped up to the start.
                            const endDate = value && value < e.date ? e.date : value;
                            updateEvent({ id: e._id, endDate });
                          }}
                          className="text-[11px] px-1.5 py-0.5 rounded outline-none"
                          style={{ background: "var(--os-card-2)", border: rowBorder, color: mutedText }}
                        />
                        {isMultiDay(e) && (
                          <button
                            className={`text-[11px] ${text40} hover:underline`}
                            onClick={() => updateEvent({ id: e._id, endDate: "" })}
                            title="Make it a single-day event again"
                          >
                            clear
                          </button>
                        )}
                      </div>
                      <p className={`text-[11px] uppercase tracking-wide mt-1.5 ${text40}`}>
                        {e.source === "manual" ? "added" : "from vault"}
                        {st === "in_progress" && <span style={{ color: "var(--os-warn)" }}> · in progress</span>}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity shrink-0">
                      {editingId === e._id ? (
                        <button onMouseDown={(ev) => ev.preventDefault()} onClick={() => saveEdit(e._id, openedAs(e._id, "title"))} style={{ color: "var(--os-good)" }} title="Save">
                          <Check size={15} />
                        </button>
                      ) : null}
                      <button
                        style={{ color: mutedText }}
                        title="Delete"
                        onClick={() => setPendingDelete({ id: e._id, title: e.title })}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
            <div className="shrink-0 flex gap-2 mt-3">
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") submitNew(); }}
                placeholder="Add to this day…"
                className={`flex-1 min-w-0 px-4 py-3 rounded-xl text-base outline-none ${textMain}`}
                style={{ background: rowFill, border: rowBorder }}
              />
              <button onClick={submitNew} disabled={saving} aria-label={saving ? "Saving" : "Add to this day"} className="px-4 rounded-xl flex items-center justify-center disabled:opacity-40" style={{ background: ACCENT, color: "#fff" }}>
                <Plus size={19} />
              </button>
            </div>
            {saving && <p role="status" className={`text-sm mt-2 ${text60}`}>Saving…</p>}
            {failedNote && <p role="alert" className="text-sm mt-2" style={{ color: "var(--os-bad)" }}>{failedNote}</p>}
            {unsaved.map((u, i) => (
              <div key={`${u.date} ${u.raw} ${i}`} role="alert" className="text-sm mt-2 flex flex-wrap items-center gap-2">
                <span className="basis-full line-clamp-3 break-all" style={{ color: "var(--os-bad)" }}>Not saved for {u.date}: {u.raw}</span>
                <button type="button" className="os-btn" disabled={saving} onClick={() => { setUnsaved((list) => list.filter((x) => x !== u)); saveNew(u.date, u.raw); }}>Try again</button>
                <button type="button" className="os-btn" data-quiet disabled={!!newTitle} onClick={() => { setUnsaved((list) => list.filter((x) => x !== u)); setSelected(u.date); setNewTitle(u.raw); }}>Edit</button>
                <button type="button" aria-label="Forget it" onClick={() => setUnsaved((list) => list.filter((x) => x !== u))}><X size={15} /></button>
              </div>
            ))}
            <p className={`text-[11px] mt-2 ${text60}`}>
              Red came from the vault, green was added or moved here. Your edits to a vault event are kept.
            </p>
          </div>
        </div>

        {/* Delete confirmation */}
        {pendingDelete && (
          <div
            data-os-dialog
            className="absolute inset-0 z-10 flex items-center justify-center p-4"
            style={{ background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)", borderRadius: "inherit" }}
            onClick={() => setPendingDelete(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl p-5"
              style={{
                background: "var(--os-win)",
                border: "1px solid var(--os-line)",
                boxShadow: "0 24px 60px rgba(0,0,0,0.4)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className={`text-base font-bold mb-1 ${textMain}`}>Delete this event?</p>
              <p className={`text-sm mb-4 ${text60}`}>
                &ldquo;{pendingDelete.title}&rdquo; will be removed from the calendar. This can&apos;t be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  className="px-3.5 py-2 rounded-xl text-sm font-medium"
                  style={{ border: rowBorder, color: mutedText }}
                  onClick={() => setPendingDelete(null)}
                >
                  Cancel
                </button>
                <button
                  className="px-3.5 py-2 rounded-xl text-sm font-semibold text-white"
                  style={{ background: "#dc2626" }}
                  onClick={() => { const id = pendingDelete.id; deleteEvent({ id }).then(() => forgetDrafts(id), () => {}); setPendingDelete(null); }}
                >
                  Yes, delete
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
