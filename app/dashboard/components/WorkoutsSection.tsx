"use client";

import "./fitness/fitness.css";
import { useEffect, useState, type ReactNode } from "react";
import { useAction } from "convex/react";
import { Check, Hourglass } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Body } from "@/convex/fuel";
import { addDays, fromDayKey, toDayKey } from "@/convex/memberLogic";
import { GLYPH, Ring } from "../os/ui";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";
import { inARow, planned, thisWeek, TYPES, weeksWith, workoutWindow, type Session, type Window } from "./fitness/logic";

interface Props {
  now: Date;
  today: string;
  /** Newest first, from here and from FuelLog. */
  sessions: Session[];
  /** Days he plans to work out, 0 = Sunday. */
  plan: number[];
  missedDays: number[];
  /** The last seven days, oldest first: was there a check-in. */
  checkedIn: boolean[];
  openCheckIn: () => void;
  logWorkout: (args: { exerciseType: string; duration: number; notes?: string; date?: number }) => Promise<unknown>;
  addMissedDay: (args: { date: number }) => Promise<unknown>;
  removeMissedDay: (args: { date: number }) => Promise<unknown>;
}

const dateOf = (day: string, opts: Intl.DateTimeFormatOptions) => fromDayKey(day).toLocaleDateString("en-US", opts);
const shortDate = (day: string) => dateOf(day, { month: "short", day: "numeric" });
const howLong = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`);

/** One skill: its name, where it stands, and a ring. Pressing it adds to it. */
function Gauge({ color, title, detail, value, glyph, action, onClick, children }: { color: string; title: string; detail: string; value: number; glyph: ReactNode; action: string; onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className="fit-card fit-gauge" style={{ ["--c" as string]: color }} onClick={onClick} title={action}>
      <span><strong>{title}</strong><em>{detail}</em></span>
      <Ring value={value} color={color}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>{glyph}</svg></Ring>
      {children}
    </button>
  );
}

const WINDOW: Record<Window["state"], string> = { open: "Workout window", done: "Done for today", missed: "Missed today", rest: "Rest day" };

function WorkoutWindow({ state, left, minutes, next }: Window) {
  return (
    <span className="fit-window" data-state={state}>
      <span>{WINDOW[state]}<em>{state === "open" ? <>{howLong(minutes)} left <Hourglass aria-hidden /></> : state === "done" ? <Check aria-hidden /> : next && `Next: ${dateOf(next, { weekday: "long" })}`}</em></span>
      <i><u style={{ width: `${left * 100}%` }} /></i>
    </span>
  );
}

function Meter({ label, have, of, unit = "" }: { label: string; have: number; of: number; unit?: string }) {
  return (
    <div className="fit-meter">
      <span>{label}<em>{have.toLocaleString()} of {of.toLocaleString()}{unit}</em></span>
      <i><u style={{ width: `${Math.min(100, (have / of) * 100)}%` }} /></i>
    </div>
  );
}

/** Weight and food, read from FuelLog. */
function BodyAndFood({ today }: { today: string }) {
  const getBody = useAction(api.fuel.getBody);
  const [body, setBody] = useState<Body | null | undefined>(undefined);
  useEffect(() => {
    let shown = true;
    getBody({ date: today }).then((b) => { if (shown) setBody(b); }, () => { if (shown) setBody(null); });
    return () => { shown = false; };
  }, [getBody, today]);

  const { weight, goal, eaten } = body ?? {};
  const wait = body === undefined;
  if (body === null) return (
    <section>
      <header className="fit-head"><h2>Body &amp; Nutrition</h2><p>From FuelLog</p></header>
      <div className="fit-card fit-facts"><strong>Nothing from FuelLog right now</strong><span>Your weight and meals show here once it answers</span></div>
    </section>
  );
  return (
    <section>
      <header className="fit-head"><h2>Body &amp; Nutrition</h2><p>From FuelLog</p></header>
      <div className="fit-body" aria-busy={wait}>
        <div className="fit-card fit-facts">
          <strong>{weight ? `${weight.value} ${weight.unit}` : wait ? "Weight" : "No weigh-in yet"}</strong>
          <span>{weight ? `Weighed ${shortDate(weight.date)}` : wait ? "Loading" : "Log one in FuelLog and it shows here"}</span>
          {weight && <span>{weight.change ? `${weight.change > 0 ? "Up" : "Down"} ${Math.abs(weight.change).toFixed(1)} ${weight.unit} since the one before` : weight.change === 0 ? "Same as the one before" : "First weigh-in"}</span>}
        </div>
        <div className="fit-card fit-facts">
          <strong>{eaten?.meals ? `${eaten.calories.toLocaleString()} calories today` : wait ? "Food" : "No meals logged today"}</strong>
          {goal && <Meter label="Calories" have={eaten?.calories ?? 0} of={goal.calories} />}
          {goal && <Meter label="Protein" have={eaten?.protein ?? 0} of={goal.protein} unit=" g" />}
          {!goal && <span>{wait ? "Loading" : "Log one in FuelLog and it shows here"}</span>}
        </div>
      </div>
    </section>
  );
}

/** How many sessions show before "Show all". */
const FIRST = 7;

export default function WorkoutsSection({ now, today, sessions, plan, missedDays, checkedIn, openCheckIn, logWorkout, addMissedDay, removeMissedDay }: Props) {
  /** The day being logged, or "" for right now. null: closed. */
  const [logging, setLogging] = useState<string | null>(null);
  const [exerciseType, setExerciseType] = useState("strength");
  const [duration, setDuration] = useState("45");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState<string | null>(null);
  const [markError, setMarkError] = useState(false);
  const [all, setAll] = useState(false);

  const daysOf = (kind?: Session["kind"]) => sessions.filter((s) => !kind || s.kind === kind).map((s) => s.day);
  const done = daysOf();
  const missed = missedDays.map((ts) => toDayKey(new Date(ts)));
  const strength = thisWeek(daysOf("strength"), today);
  const cardio = weeksWith(daysOf("cardio"), today).filter(Boolean).length;
  const checkIns = checkedIn.filter(Boolean).length;
  const row = inARow(plan, today, done);
  const month = Array.from({ length: 30 }, (_, i) => done.includes(addDays(today, i - 29)));
  const inMonth = month.filter(Boolean).length;

  function log(day: string, type = "strength") {
    setLogging(day);
    setExerciseType(type);
    setDuration("45");
    setNotes("");
    setError(null);
  }

  async function save() {
    if (!(Number(duration) > 0)) { setError("How many minutes was it?"); return; }
    try {
      await logWorkout({ exerciseType, duration: Number(duration), notes: notes.trim() || undefined, date: logging ? fromDayKey(logging).getTime() : undefined });
      setLogging(null);
    } catch {
      setError("That didn't save. Try again.");
    }
  }

  async function mark(day: string, isMissed: boolean) {
    setMarking(day);
    setMarkError(false);
    try {
      await (isMissed ? removeMissedDay : addMissedDay)({ date: fromDayKey(day).getTime() });
    } catch {
      setMarkError(true);
    } finally {
      setMarking(null);
    }
  }

  return (
    <div className="fit">
      <div className="fit-grid">
        <div className="fit-gauges">
          <Gauge
            color="var(--os-pink)" title="Strength workout" glyph={GLYPH.heart} action="Log a strength workout" onClick={() => log("")}
            detail={plan.length ? `${strength} of ${plan.length} this week` : `${strength} this week`} value={plan.length ? strength / plan.length : 0}
          >
            <WorkoutWindow {...workoutWindow({ plan, today, now: now.getHours() * 60 + now.getMinutes(), done, missed })} />
          </Gauge>
          <Gauge color="var(--os-mint)" title="Cardio workout" detail={cardio ? `${cardio} of 4 weeks` : "None in 4 weeks"} value={cardio / 4} glyph={GLYPH.bolt} action="Log a cardio workout" onClick={() => log("", "cardio")} />
          <Gauge color="var(--os-violet)" title="Focus" detail={`${checkIns} of 7 check-ins`} value={checkIns / 7} glyph={GLYPH.eye} action="Check in" onClick={openCheckIn} />
        </div>

        <div className="fit-rest">
          <BodyAndFood today={today} />

          <section>
            <header className="fit-head"><h2>Workout days</h2>{row > 1 && <p>{row} in a row</p>}</header>
            <div className="fit-card">
              <ul className="fit-list">
                {planned(plan, today, -6, 0).reverse().map((day) => {
                  const isDone = done.includes(day), isMissed = missed.includes(day);
                  return (
                    <li key={day}>
                      <span><strong>{day === today ? "Today" : dateOf(day, { weekday: "long" })}</strong><em>{shortDate(day)}</em></span>
                      {isDone ? <b data-good><Check aria-hidden />Done</b> : isMissed && <b>Missed</b>}
                      {!isDone && !isMissed && <button type="button" onClick={() => log(day)}>Mark done</button>}
                      {!isDone && <button type="button" data-quiet disabled={marking === day} onClick={() => mark(day, isMissed)}>{isMissed ? "Undo" : "Missed"}</button>}
                    </li>
                  );
                })}
              </ul>
              {markError && <p role="alert" className="fit-error">That didn&rsquo;t save. Try again.</p>}
              {plan.length ? (
                <div className="fit-next"><span>Coming up</span>{planned(plan, today, 1, 14).map((day) => <i key={day}>{dateOf(day, { weekday: "short" })}<b>{dateOf(day, { day: "numeric" })}</b></i>)}</div>
              ) : <p className="fit-none">No workout days picked yet. Tell a connected AI which days you train.</p>}
            </div>
            <div className="os-window" role="img" aria-label={`${inMonth} workout days in the last 30`}>
              <span>Last 30 days <b>{inMonth}</b></span>
              <i>{month.map((on, d) => <u key={d} data-on={on || undefined} />)}</i>
            </div>
          </section>

          <section>
            <header className="fit-head"><h2>Sessions</h2><button type="button" className="os-btn" onClick={() => log("")}>Log workout</button></header>
            <div className="fit-card">
              <ul className="fit-list">
                {(all ? sessions : sessions.slice(0, FIRST)).map((s, i) => (
                  <li key={i}><span><strong>{s.name}</strong><em>{s.detail || "Workout"}</em></span><time dateTime={s.day}>{shortDate(s.day)}</time></li>
                ))}
              </ul>
              {sessions.length === 0 && <p className="fit-none">Nothing logged yet.</p>}
              {sessions.length > FIRST && <button type="button" className="fit-more" onClick={() => setAll((a) => !a)}>{all ? "Show fewer" : `Show all ${sessions.length}`}</button>}
            </div>
          </section>
        </div>
      </div>

      <AddModal
        title={logging ? `Log workout for ${dateOf(logging, { weekday: "short", month: "short", day: "numeric" })}` : "Log workout"}
        open={logging !== null} onClose={() => setLogging(null)} onSubmit={save} accentColor="" submitLabel="Log workout"
      >
        <FormField label="Type"><FormSelect value={exerciseType} onChange={setExerciseType} options={TYPES} /></FormField>
        <FormField label="Minutes"><FormInput value={duration} onChange={setDuration} type="number" placeholder="45" /></FormField>
        <FormField label="Notes (optional)"><FormInput value={notes} onChange={setNotes} placeholder="Records, how it felt" /></FormField>
        {error && <p role="alert" className="fit-error">{error}</p>}
      </AddModal>
    </div>
  );
}
