"use client";

import { useState, type ReactNode, type SVGProps } from "react";
import { Ban, Calendar, Check, Minus, SkipForward } from "lucide-react";
import { MoneyDisc } from "@/components/money/Money";
import type { Doc } from "@/convex/_generated/dataModel";
import type { EventStatus, Money, MoneyKind, Outcome, Progress } from "@/convex/calendarLogic";
import { moneyToSave } from "./logic";

/** A ring that stops part of the way round: started, not finished. */
function PartRing(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden {...props}>
      <circle cx="12" cy="12" r="9" opacity={0.3} />
      <path d="M12 3a9 9 0 1 1-7.794 13.5" />
    </svg>
  );
}

const ICON = { done: Check, in_progress: Minus, didnt_hit: PartRing, skipped: SkipForward, cancelled: Ban };
/** What one press of the box does. */
const NEXT: Record<EventStatus, { status: Progress; says: string }> = {
  todo: { status: "in_progress", says: "Mark in progress" },
  in_progress: { status: "done", says: "Mark done" },
  done: { status: "todo", says: "Mark not started" },
  didnt_hit: { status: "todo", says: "Didn't hit. Press to clear" },
  skipped: { status: "todo", says: "Skipped. Press to clear" },
  cancelled: { status: "todo", says: "Cancelled. Press to clear" },
};
const OUTCOMES: { id: Outcome; label: string; hint: string }[] = [
  { id: "didnt_hit", label: "Didn't hit", hint: "Started it but didn't finish" },
  { id: "skipped", label: "Skipped", hint: "Never did it" },
  { id: "cancelled", label: "Cancelled", hint: "It was called off" },
];

export function StatusIcon({ status }: { status: EventStatus }) {
  if (status === "todo") return null;
  const Icon = ICON[status];
  return <Icon aria-hidden />;
}

export function StatusBox({ status, set }: { status: EventStatus; set: (status: EventStatus) => void }) {
  const { status: next, says } = NEXT[status];
  return <button type="button" className="cal-mark" data-status={status} title={says} aria-label={says} onClick={() => set(next)}><StatusIcon status={status} /></button>;
}

/** For the things that did not get done. Pressing the one that is on clears it. */
export function Outcomes({ status, set }: { status: EventStatus; set: (status: EventStatus) => void }) {
  return OUTCOMES.map(({ id, label, hint }) => (
    <button type="button" key={id} aria-pressed={status === id} title={status === id ? "Press again to clear it" : hint} onClick={() => set(status === id ? "todo" : id)}>
      <StatusIcon status={id} />{label}
    </button>
  ));
}

export type Kind = "event" | MoneyKind;
const KINDS = [{ id: "event", label: "Event" }, { id: "income", label: "Income" }, { id: "charge", label: "Charge" }] as const;

export function KindPicker({ value, pick }: { value: Kind; pick: (kind: Kind) => void }) {
  return (
    <div className="cal-kinds" role="group" aria-label="What it is">
      {KINDS.map(({ id, label }) => (
        <button type="button" key={id} data-kind={id} aria-pressed={value === id} onClick={() => pick(id)}>{id === "event" ? <Calendar aria-hidden /> : <MoneyDisc of={id} />}{label}</button>
      ))}
    </div>
  );
}

interface DetailsProps {
  event: Doc<"calendarEvents">;
  money: Money | null;
  /** What the jobs and bills make of it on their own. */
  known: Money | null;
  saveMoney: (money: { kind: MoneyKind | "none"; amount?: number } | null) => Promise<unknown>;
  setEnd: (day: string) => void;
  openBank: () => void;
  /** Adding a note, and deleting. */
  children: ReactNode;
}

/** The parts of an item that rarely change, behind its "more" button. */
export function ItemDetails({ event, money, known, saveMoney, setEnd, openBank, children }: DetailsProps) {
  const own = event.money?.amount === undefined ? "" : String(event.money.amount);
  const [amount, setAmount] = useState(own);
  const [error, setError] = useState("");
  const kind = money?.kind ?? "event";

  async function save(next: Kind, text: string) {
    const value = moneyToSave(next, text, known?.kind ?? null);
    if (value === "invalid") return setError("Enter it as a number, like 84 or 9.99.");
    setError("");
    try {
      await saveMoney(value);
    } catch {
      setError("That didn't save. Try again.");
    }
  }

  return (
    <div className="cal-more">
      <KindPicker value={kind} pick={(next) => void save(next, amount)} />
      {kind !== "event" && (
        <div>
          <label htmlFor={`worth-${event._id}`}>Amount ($)</label>
          <input
            id={`worth-${event._id}`}
            className="cal-field"
            inputMode="decimal"
            value={amount}
            placeholder={money?.amount != null ? String(money.amount) : "How much?"}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={() => { if (amount.trim() !== own) void save(kind, amount); }}
          />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {known && known.kind === kind && <p><button type="button" onClick={openBank}>Change what {known.name} {kind === "income" ? "pays" : "costs"}</button></p>}
      <div>
        <label htmlFor={`end-${event._id}`}>Last day</label>
        {/* Empty makes it one day again. An end before the start is moved up to the start. */}
        <input id={`end-${event._id}`} className="cal-field" type="date" value={event.endDate ?? ""} min={event.date} onChange={(e) => setEnd(e.target.value && e.target.value < event.date ? event.date : e.target.value)} />
      </div>
      <div>{children}</div>
    </div>
  );
}
