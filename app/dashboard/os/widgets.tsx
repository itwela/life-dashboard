"use client";

import { ChevronRight, Eye, EyeOff } from "lucide-react";
import { APP, AppIcon, type AppId } from "./apps";
import { Ring } from "./ui";
import type { HomeData, OpenApp, Reminder } from "./types";

interface WidgetProps { data: HomeData; open: OpenApp }

function WidgetHead({ app, title, detail, open }: { app: AppId; title?: string; detail?: string; open: OpenApp }) {
  return (
    <button type="button" className="os-w-head" onClick={() => open(app)}>
      <AppIcon id={app} size={22} />
      <strong>{title ?? APP[app].name}</strong>
      {detail && <span>{detail}</span>}
      <ChevronRight size={15} aria-hidden />
    </button>
  );
}

export function ReminderRow({ item, open }: { item: Reminder; open: OpenApp }) {
  return (
    <button type="button" className="os-rem-row" onClick={() => open(item.app)}>
      <AppIcon id={item.app} />
      <span><strong>{item.title}</strong><em>{item.detail}</em></span>
    </button>
  );
}

const countText = (n: number) => (n === 0 ? "Nothing waiting" : `${n} Notification${n === 1 ? "" : "s"}`);

/** The phone's lock card: one line, tap for the list. */
export function RemindersCard({ data, open }: WidgetProps) {
  return (
    <button type="button" className="os-w os-w-dark os-rem-card" onClick={() => open("reminders")}>
      <span><AppIcon id="reminders" size={24} /><strong>Reminders</strong></span>
      <em>{countText(data.reminders.length)}</em>
    </button>
  );
}

/** The laptop has room to show the first few straight away. */
export function RemindersWidget({ data, open }: WidgetProps) {
  const shown = data.reminders.slice(0, 3);
  const more = data.reminders.length - shown.length;
  return (
    <section className="os-w os-w-dark">
      <WidgetHead app="reminders" detail={countText(data.reminders.length)} open={open} />
      {shown.length > 0 && (
        <div className="os-rem-list">
          {shown.map((r) => <ReminderRow key={r.id} item={r} open={open} />)}
        </div>
      )}
      {more > 0 && <button type="button" className="os-more" onClick={() => open("reminders")}>{more} more</button>}
    </section>
  );
}

export function TodoWidget({ data, open, limit }: WidgetProps & { limit?: number }) {
  const rows = limit ? data.todos.slice(0, limit) : data.todos;
  return (
    <section className="os-w os-w-todo">
      <WidgetHead app="todos" detail={`${data.todos.length} open`} open={open} />
      {rows.length === 0 ? (
        <p className="os-empty">All clear. Nothing left to do.</p>
      ) : (
        <ul className="os-todo hide-scrollbar">
          {rows.map((t) => {
            const ticking = data.tickingTodoId === t._id;
            return (
              <li key={t._id}>
                <button type="button" data-ticking={ticking || undefined} onClick={() => data.completeTodo(t)} title={t.text} aria-label={`Complete: ${t.text}`}>
                  <i aria-hidden><svg viewBox="0 0 12 12"><path d="M2.500 6.300 5 8.700l4.600-5.200" /></svg></i>
                  <span>{t.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const DAY_START = 6 * 60;
const DAY_END = 24 * 60;
const along = (min: number) => `${Math.min(100, Math.max(0, ((min - DAY_START) / (DAY_END - DAY_START)) * 100))}%`;

export function TodayWidget({ data, open, limit = 3 }: WidgetProps & { limit?: number }) {
  const { events, now } = data;
  const mins = now.getHours() * 60 + now.getMinutes();
  const timed = events.filter((e) => e.start !== undefined);
  // What is still ahead comes first; once the day is done, show the whole list.
  const ahead = events.filter((e) => e.start === undefined || (e.end ?? e.start) >= mins);
  const shown = (ahead.length ? ahead : events).slice(0, limit);
  return (
    <section className="os-w os-w-today">
      <WidgetHead
        app="calendar"
        title={now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        detail={events.length === 0 ? "Nothing planned" : `${events.length} today`}
        open={open}
      />
      {timed.length > 0 && (
        <div className="os-day" aria-hidden>
          {timed.map((e) => (
            <b key={e.id} style={{ left: along(e.start!), width: `max(6px, calc(${along(e.end ?? e.start! + 30)} - ${along(e.start!)}))` }} data-past={(e.end ?? e.start!) < mins || undefined} />
          ))}
          <i style={{ left: along(mins) }} />
          <span>6 am</span><span>noon</span><span>6 pm</span><span>midnight</span>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="os-events">
          {shown.map((e) => (
            <li key={e.id}><em>{e.time}</em><span title={e.title}>{e.title}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BankWidget({ data, open }: WidgetProps) {
  const { bank } = data;
  return (
    <section className="os-w os-w-bank">
      <svg viewBox="0 0 24 24" className="os-bank-mark" fill="currentColor" aria-hidden>{APP.finances.glyph}</svg>
      <button type="button" className="os-cover" onClick={() => open("finances")} aria-label="Open Bank" />
      <span className="os-bank-top">
        <strong>Bank</strong>
        <button type="button" onClick={bank.toggle} aria-label={bank.hidden ? "Show balance" : "Hide balance"} title={bank.hidden ? "Show balance" : "Hide balance"}>
          {bank.hidden ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
      <span className="os-money" data-hidden={bank.hidden || undefined}>{bank.hidden ? "••••••" : bank.total}</span>
      <span className="os-bank-foot">
        <b>Net worth</b>
        <em>{bank.hidden ? `${bank.accounts} account${bank.accounts === 1 ? "" : "s"}` : `Cash ${bank.cash} · Invested ${bank.invested} · Debt ${bank.debt}`}</em>
      </span>
    </section>
  );
}

export function FitnessWidget({ data, open }: WidgetProps) {
  return (
    <section className="os-w os-w-fit">
      {data.gauges.map((g, i) => (
        <div key={g.app}>
          <button type="button" className="os-gauge" onClick={() => open(g.app)} style={{ ["--c" as string]: g.color }}>
            <span><strong>{g.title}</strong><em>{g.detail}</em></span>
            <Ring value={g.value} color={g.color}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><GaugeGlyph index={i} /></svg>
            </Ring>
          </button>
          {i === 0 && (
            <div className="os-window" role="img" aria-label={`${data.workoutDays.filter(Boolean).length} workout days in the last 30`}>
              <span>Last 30 days <b>{data.workoutDays.filter(Boolean).length}</b></span>
              <i>{data.workoutDays.map((on, d) => <u key={d} data-on={on || undefined} />)}</i>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

function GaugeGlyph({ index }: { index: number }) {
  if (index === 0) return <path d="M12 20.500C5.500 16 3 12.700 3 9.100 3 6.200 5.200 4 7.900 4c1.600 0 3.100.800 4.100 2.100C13 4.800 14.500 4 16.100 4 18.800 4 21 6.200 21 9.100c0 3.600-2.500 6.900-9 11.400Z" />;
  if (index === 1) return <>{APP.school.glyph}</>;
  return <path fillRule="evenodd" d="M12 5c5 0 8.700 3.600 10 6.300.200.500.200.900 0 1.400C20.700 15.400 17 19 12 19s-8.700-3.600-10-6.300a1.700 1.700 0 0 1 0-1.400C3.300 8.600 7 5 12 5Zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600Z" />;
}

export function SavingsWidget({ data, open }: WidgetProps) {
  const { goal } = data;
  return (
    <button type="button" className="os-w os-w-save" onClick={() => open("savings")}>
      <AppIcon id="savings" size={40} />
      {goal ? (
        <>
          <span className="os-save-text"><strong>{goal.name}</strong><em>{goal.left ?? "No target set yet"}</em></span>
          <span className="os-save-amt">{goal.saved}</span>
          {goal.pct !== null && <i><b style={{ transform: `scaleX(${goal.pct / 100})` }} /></i>}
        </>
      ) : (
        <span className="os-save-text"><strong>Savings</strong><em>Add your first goal</em></span>
      )}
    </button>
  );
}

/** Conversation-style rows: round icon, bold name, one live line. */
export function AppRow({ id, preview, dot, selected, onClick }: { id: AppId; preview: string; dot?: boolean; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="os-row" aria-current={selected ? "page" : undefined} onClick={onClick} title={APP[id].name}>
      <AppIcon id={id} dot={dot} />
      <span><strong>{APP[id].name}</strong><em>{preview}</em></span>
    </button>
  );
}

const HOME_ROWS: AppId[] = ["projects", "leads", "reading", "content", "records", "team"];

export function RowsWidget({ data, open }: WidgetProps) {
  return (
    <section className="os-w-rows">
      {HOME_ROWS.map((id) => <AppRow key={id} id={id} preview={data.previews[id]} dot={data.dots[id]} onClick={() => open(id)} />)}
    </section>
  );
}
