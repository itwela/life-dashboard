// components/CalendarView.tsx
"use client";

import "./calendar/calendar.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useMutation } from "convex/react";
import { ChevronLeft, ChevronRight, Ellipsis, ExternalLink, Plus, Smile, X } from "lucide-react";
import { formatDollars, share } from "@/app/dashboard/components/bank/logic";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { bareTitle, eventStatus, isOpen, moneyByMonth, moneyOf } from "@/convex/calendarLogic";
import { holidayOn, photoOf, type Holiday } from "@/convex/holidays";
import { byClock, dayTotals, openFirst, linkName, signedAmount, splitPrice, timeBeside } from "./calendar/logic";
import { ItemDetails, KindPicker, Outcomes, StatusBox, StatusIcon, type Kind } from "./calendar/parts";
import { Cash, MoneyDisc, MoneyHud } from "./money/Money";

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

const ADD_HINT: Record<Kind, string> = { event: "Add to this day", income: "Like Logo job $200", charge: "Like Phone bill $45" };
interface NewItem { date: string; raw: string; kind: Kind }

type DragPayload =
  | { kind: "event"; id: Id<"calendarEvents"> }
  | { kind: "todo"; title: string };

interface Props {
  /** Jobs and bills. */
  rules: Doc<"moneyRules">[];
  openBank: () => void;
  onCheckIn: () => void;
}

export default function CalendarView({ rules, openBank, onCheckIn }: Props) {
  const events = useQuery(api.dashboard.getCalendarEvents, {}) ?? [];
  const todos = useQuery(api.dashboard.getTodos, {}) ?? [];
  const addEvent = useMutation(api.dashboard.addCalendarEvent);
  const deleteEvent = useMutation(api.dashboard.deleteCalendarEvent);
  const updateEvent = useMutation(api.dashboard.updateCalendarEvent);
  const setStatus = useMutation(api.dashboard.setCalendarEventStatus);
  const paused = useQuery(api.memberData.getPausedSeries, {}) ?? [];
  const setSeriesActive = useMutation(api.memberData.setRecurringActive);
  const fillSeries = useMutation(api.memberData.materializeRecurring);

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selected, setSelected] = useState<string>(fmt(now.getFullYear(), now.getMonth(), now.getDate()));
  const [newTitle, setNewTitle] = useState("");
  const [newKind, setNewKind] = useState<Kind>("event");
  // Enter and the button both add; one press at a time, or the event is saved twice.
  const adding = useRef(false);
  // Events that did not save, each with its own day.
  const [unsaved, setUnsaved] = useState<NewItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragPayload | null>(null);
  const [editingId, setEditingId] = useState<Id<"calendarEvents"> | null>(null);
  const [editText, setEditText] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<Id<"calendarEvents"> | null>(null);
  const [noteText, setNoteText] = useState("");
  /** The to-do shown in full. One at a time. */
  const [fullTodo, setFullTodo] = useState<string | null>(null);
  /** The day's item whose note is shown in full. One at a time. */
  const [fullItem, setFullItem] = useState<Id<"calendarEvents"> | null>(null);
  /** One click on the words edits them, two open the item. So an edit waits to see if a second click comes. */
  const editTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editSoon = (edit: () => void) => { clearTimeout(editTimer.current); editTimer.current = setTimeout(edit, 300); };
  const toggleItem = (id: Id<"calendarEvents">, on: EventTarget) => {
    if ((on as Element).closest("button, a, input, textarea, select")) return;
    clearTimeout(editTimer.current);
    window.getSelection()?.removeAllRanges();
    setFullItem((now) => (now === id ? null : id));
  };
  /** The item with its details open. */
  const [opened, setOpened] = useState<Id<"calendarEvents"> | null>(null);
  /** What a button on an item could not save. */
  const [failed, setFailed] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: Id<"calendarEvents">; title: string } | null>(null);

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

  const toggleTodo = (id: string) => setFullTodo((now) => (now === id ? null : id));
  const openTodos = [...todos].filter((t) => !t.done).slice(0, 40);

  const selectedEvents = byClock(eventsOn(selected));
  const worth = (e: Doc<"calendarEvents">) => moneyOf(e, rules);
  const months = useMemo(() => moneyByMonth(events, rules, todayStr), [events, rules, todayStr]);
  const thisMonth = months.find((m) => m.month === fmt(year, month, 1).slice(0, 7));
  const monthTotals = (["income", "charge"] as const).map((kind) => {
    const { soFar, ahead } = thisMonth?.[kind] ?? { soFar: 0, ahead: 0 };
    const amount = soFar + ahead;
    return { of: kind, worth: amount, amount: signedAmount({ kind, amount }, true), full: share(soFar, amount), says: `${kind === "income" ? "In" : "Out"} this month${ahead > 0 ? `, ${formatDollars(Math.round(soFar))} so far` : ""}` };
  }).filter((t) => t.worth > 0);
  const selectedHoliday = holidayOn(selected);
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
    setNewKind("event");
    return saveNew({ date: selected, raw, kind: newKind });
  };

  const saveNew = async (item: NewItem) => {
    if (adding.current) return;
    adding.current = true;
    setSaving(true);
    const { date, raw, kind } = item;
    // Pull a pasted URL out of the text so it becomes a clickable link on the event.
    const link = raw.match(/https?:\/\/\S+/)?.[0];
    const text = (link ? raw.replace(link, "") : raw).replace(/\s+/g, " ").trim();
    try {
      if (kind === "event") {
        await addEvent({ date, title: text || "Link", link });
      } else {
        const { title, amount } = splitPrice(text);
        await addEvent({ date, title: title || (kind === "income" ? "Income" : "Charge"), link, money: { kind, amount } });
      }
    } catch {
      setUnsaved((list) => [...list, item]);
    } finally {
      adding.current = false;
      setSaving(false);
    }
  };

  /** Runs a button's save, and says so when it didn't go through. */
  const keep = async (work: () => Promise<unknown>) => {
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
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
    <div className="cal">
      <header className="cal-head">
        <h2>{monthName}</h2>
        <button type="button" className="cal-step" onClick={() => nav(-1)} aria-label="Earlier month"><ChevronLeft size={18} /></button>
        <button type="button" className="cal-step" onClick={() => nav(1)} aria-label="Later month"><ChevronRight size={18} /></button>
        {monthTotals.length > 0 && (
          <button type="button" className="cal-totals" onClick={openBank} title="Money this month. Bank has every month.">
            <MoneyHud rows={monthTotals} />
          </button>
        )}
        <button type="button" className="cal-check" onClick={onCheckIn} aria-label="Check in"><Smile size={17} /><span>Check in</span></button>
      </header>

      <div className="cal-body">
        <section className="cal-todos">
          <h3>To-do</h3>
          <p>{openTodos.length === 0 ? "Nothing open." : "Drag onto a day. Double-click to read."}</p>
          <ul>
            {openTodos.map((t) => (
              <li key={t._id} draggable onDragStart={() => setDrag({ kind: "todo", title: t.text })} onDragEnd={() => { setDrag(null); setDragOver(null); }} title={fullTodo === t._id ? undefined : t.text} tabIndex={0} data-full={fullTodo === t._id || undefined} onDoubleClick={() => toggleTodo(t._id)} onKeyDown={(e) => { if (e.key === "Enter") toggleTodo(t._id); }}><span>{t.text}</span></li>
            ))}
          </ul>
        </section>

        <section className="cal-month">
          <div className="cal-names">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
          <div className="cal-weeks">
            {weeks.map((week, wi) => (
              // Multi-day bars float over the week, so its days leave them room.
              <div key={wi} className="cal-week" style={{ ["--lanes" as string]: weekLaneCount[wi] }}>
                {week.map((day, di) => {
                  if (day === null) return <span key={di} />;
                  const date = fmt(year, month, day);
                  const all = openFirst(eventsOn(date));
                  const money = dayTotals(all.map(worth));
                  const holiday = holidayOn(date);
                  return (
                    <div
                      key={di}
                      className="cal-day"
                      data-today={date === todayStr || undefined}
                      data-picked={date === selected || undefined}
                      data-over={dragOver === date || undefined}
                      data-holiday={!!holiday || undefined}
                      onClick={() => setSelected(date)}
                      onDragOver={(e) => { e.preventDefault(); if (dragOver !== date) setDragOver(date); }}
                      onDragLeave={() => setDragOver((prev) => (prev === date ? null : prev))}
                      onDrop={() => dropOnDay(date)}
                    >
                      {holiday && <Photo of={holiday} size="s" />}
                      <button type="button" aria-pressed={date === selected} aria-label={`${new Date(year, month, day).toLocaleDateString("en-US", { month: "long", day: "numeric" })}, ${holiday ? `${holiday.name}, ` : ""}${all.length === 1 ? "1 item" : `${all.length} items`}`}>
                        <b>{day}</b>
                        {holiday && <em>{holiday.name}</em>}
                        {/* The whole day's count, so a short day never hides that there is more. */}
                        {all.length > 2 && <small>{all.length}</small>}
                      </button>
                      <span className="cal-cash">{money.map((m) => <span key={m.kind} data-kind={m.kind}>{signedAmount(m, true)}</span>)}</span>
                      <span className="cal-dots">{all.slice(0, 4).map((e) => <i key={e._id} data-kind={worth(e)?.kind} data-settled={!isOpen(e) || undefined} />)}</span>
                      <div className="cal-chips">
                        {openFirst(singleByDate.get(date) ?? []).map((e) => (
                          <Chip key={e._id} event={e} money={worth(e)} onDragStart={() => setDrag({ kind: "event", id: e._id })} onDragEnd={() => { setDrag(null); setDragOver(null); }} />
                        ))}
                      </div>
                    </div>
                  );
                })}
                {weekSegments[wi].length > 0 && (
                  <div className="cal-spans">
                    {weekSegments[wi].map((seg) => (
                      <Chip key={seg.key} event={seg.event} money={worth(seg.event)} style={{ gridColumn: `${seg.startCol + 1} / span ${seg.span}`, gridRow: 1, ["--lane" as string]: seg.lane }} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="cal-panel">
          {selectedHoliday && <div className="cal-holiday" key={selected}><Photo of={selectedHoliday} size="s" /><Photo of={selectedHoliday} size="l" /><p>{selectedHoliday.name}</p></div>}
          <header>
            <h3>{selectedLabel}</h3>
            {/* With one amount the total would only say it twice. */}
            {selectedEvents.filter((e) => worth(e)?.counts && worth(e)?.amount).length > 1 && <p>{dayTotals(selectedEvents.map(worth)).map((m) => <Cash key={m.kind}>{signedAmount(m)}</Cash>)}</p>}
          </header>
          <div className="cal-list">
            {selectedEvents.length === 0 && <p className="cal-none">Nothing planned.</p>}
            {selectedEvents.map((e) => {
              const status = eventStatus(e);
              const money = worth(e);
              const known = moneyOf({ ...e, money: undefined }, rules);
              const link = linkName(e.link);
              const isOpened = opened === e._id;
              const still = editingId !== e._id && editingNoteId !== e._id && !isOpened;
              const mark = (next: typeof status) => void keep(() => setStatus({ id: e._id, status: next }));
              const editNote = () => { setEditingNoteId(e._id); setNoteText(openWith(e._id, "note", draftOf(e._id, "note") ?? e.note ?? "")); };
              const facts = [
                timeBeside(e),
                money?.hours !== undefined && money.rate !== undefined && `${money.hours} hour${money.hours === 1 ? "" : "s"} at ${formatDollars(money.rate)}`,
                isMultiDay(e) && `until ${new Date(`${e.endDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
              ].filter(Boolean).join(", ");
              return (
                <article
                  key={e._id}
                  className="cal-item"
                  data-status={status}
                  data-settled={!isOpen(e) || undefined}
                  data-full={fullItem === e._id || undefined}
                  draggable={still}
                  onDoubleClick={(ev) => toggleItem(e._id, ev.target)}
                  onDragStart={(ev) => { ev.stopPropagation(); setDrag({ kind: "event", id: e._id }); }}
                  onDragEnd={() => { setDrag(null); setDragOver(null); }}
                >
                  <StatusBox status={status} set={mark} />
                  <div>
                    <div className="cal-top">
                      {editingId === e._id ? (
                        <input
                          autoFocus
                          className="cal-edit"
                          aria-label="Title"
                          value={editText}
                          onChange={(ev) => setEditText(ev.target.value)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter") saveEdit(e._id, openedAs(e._id, "title"));
                            if (ev.key === "Escape") setEditingId(null);
                          }}
                          onBlur={() => saveEdit(e._id, openedAs(e._id, "title"))}
                        />
                      ) : (
                        <p onClick={() => editSoon(() => { setEditingId(e._id); setEditText(openWith(e._id, "title", draftOf(e._id, "title") ?? e.title)); })} title="Click to edit, double-click to open">{timeBeside(e) ? bareTitle(e.title) : e.title}</p>
                      )}
                      {money && (
                        <button type="button" className="cal-worth" data-kind={money.kind} data-off={!money.counts || undefined} data-ask={money.amount === null || undefined} onClick={() => setOpened(isOpened ? null : e._id)} title={money.kind === "income" ? "Income" : "Charge"}>
                          {money.amount === null ? <b>Add amount</b> : <Cash>{signedAmount(money)}</Cash>}<MoneyDisc of={money.kind} />
                        </button>
                      )}
                    </div>
                    {facts && <p className="cal-facts">{facts}</p>}
                    {editingNoteId === e._id ? (
                      <textarea
                        autoFocus
                        className="cal-edit"
                        aria-label="Note"
                        rows={3}
                        placeholder="Add a note"
                        value={noteText}
                        onChange={(ev) => setNoteText(ev.target.value)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); saveNote(e._id, openedAs(e._id, "note")); }
                          if (ev.key === "Escape") setEditingNoteId(null);
                        }}
                        onBlur={() => saveNote(e._id, openedAs(e._id, "note"))}
                      />
                    ) : e.note && e.note !== e.title ? (
                      <p className="cal-note" onClick={() => editSoon(editNote)} title="Click to edit, double-click to open">{e.note}</p>
                    ) : null}
                    {link && <a className="cal-link" href={e.link} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />{link}</a>}
                  </div>
                  <div className="cal-ends">
                    <Outcomes status={status} set={mark} />
                    <button type="button" aria-expanded={isOpened} aria-label="More" title="More" onClick={() => setOpened(isOpened ? null : e._id)}><Ellipsis aria-hidden /></button>
                  </div>
                  {isOpened && (
                    <ItemDetails
                      event={e} money={money} known={known} openBank={openBank}
                      saveMoney={(value) => updateEvent({ id: e._id, money: value })}
                      setEnd={(endDate) => void keep(() => updateEvent({ id: e._id, endDate }))}
                    >
                      <button type="button" onClick={editNote}>{e.note ? "Edit note" : "Add a note"}</button>
                      <button type="button" data-danger onClick={() => setPendingDelete({ id: e._id, title: e.title })}>Delete</button>
                    </ItemDetails>
                  )}
                </article>
              );
            })}
          </div>

          <div className="cal-add">
            <KindPicker value={newKind} pick={setNewKind} />
            <div className="cal-new">
              <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submitNew(); }} placeholder={ADD_HINT[newKind]} aria-label="Add to this day" />
              <button type="button" onClick={submitNew} disabled={saving} aria-label={saving ? "Saving" : "Add to this day"}><Plus size={20} /></button>
            </div>
            {saving && <p role="status" className="cal-say">Saving…</p>}
            {failed && <p role="alert" className="cal-say">That didn&apos;t save. Try again.</p>}
            {failedNote && <p role="alert" className="cal-say">{failedNote}</p>}
            {unsaved.map((u, i) => (
              <div key={`${u.date} ${u.raw} ${i}`} role="alert" className="cal-say">
                <p>Not saved for {u.date}: {u.raw}</p>
                <button type="button" className="os-btn" disabled={saving} onClick={() => { setUnsaved((list) => list.filter((x) => x !== u)); saveNew(u); }}>Try again</button>
                <button type="button" className="os-btn" data-quiet disabled={!!newTitle} onClick={() => { setUnsaved((list) => list.filter((x) => x !== u)); setSelected(u.date); setNewTitle(u.raw); setNewKind(u.kind); }}>Edit</button>
                <button type="button" aria-label="Forget it" onClick={() => setUnsaved((list) => list.filter((x) => x !== u))}><X size={16} /></button>
              </div>
            ))}
            {paused.map((s) => (
              <p key={s._id} className="cal-break">
                <span>{s.title} is on a break.</span>
                <button type="button" onClick={() => void keep(async () => {
                  await setSeriesActive({ id: s._id, active: true, today: todayStr });
                  await fillSeries({ from: todayStr, to: addDaysStr(todayStr, 364), id: s._id });
                })}>Bring it back</button>
              </p>
            ))}
          </div>
        </section>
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
              <p className="text-base font-bold mb-1">Delete this event?</p>
              <p className="text-sm mb-4" style={{ color: "var(--os-ink-2)" }}>
                &ldquo;{pendingDelete.title}&rdquo; will be removed from the calendar. This can&apos;t be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  className="px-3.5 py-2 rounded-xl text-sm font-medium"
                  style={{ border: "1px solid var(--os-line)", color: "var(--os-ink-2)" }}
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

/** A holiday's picture. Its name is always written beside it. */
const Photo = ({ of, size }: { of: Holiday; size: "s" | "l" }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img className="cal-art" src={photoOf(of.id, size)} alt="" decoding="async" draggable={false} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
);

/** One line in a day of the month: how it ended, what it is, and what it is worth. */
function Chip({ event, money, style, onDragStart, onDragEnd }: { event: Doc<"calendarEvents">; money: ReturnType<typeof moneyOf>; style?: CSSProperties; onDragStart?: () => void; onDragEnd?: () => void }) {
  const status = eventStatus(event);
  return (
    <span
      className="cal-chip"
      style={style}
      data-status={status}
      data-kind={money?.kind}
      data-settled={!isOpen(event) || undefined}
      data-off={(money && !money.counts) || undefined}
      draggable={!!onDragStart}
      onDragStart={(e) => { e.stopPropagation(); onDragStart?.(); }}
      onDragEnd={onDragEnd}
      title={event.note ? `${event.title}\n${event.note}` : event.title}
    >
      <StatusIcon status={status} />
      <span>{bareTitle(event.title)}</span>
      {money && (money.amount === null ? <MoneyDisc of={money.kind} /> : <b>{signedAmount(money, true)}</b>)}
    </span>
  );
}
