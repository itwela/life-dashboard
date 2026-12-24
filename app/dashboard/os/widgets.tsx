"use client";

import { ChevronRight, Eye, EyeOff, PiggyBank, ReceiptText } from "lucide-react";
import { BankCardFace, GoalCard } from "../components/bank/cards";
import { APP, AppIcon, type AppId } from "./apps";
import { GLYPH, Ring } from "./ui";
import { signedAmount } from "@/components/calendar/logic";
import { Cash, MoneyDisc } from "@/components/money/Money";
import type { HomeData, OpenApp, Reminder, TodayEvent } from "./types";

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
  // With no end written down, it is taken to last an hour.
  const endOf = (e: TodayEvent) => e.end ?? e.start! + 60;
  // What is on now or still ahead comes first; once the day is done, show the whole list.
  const ahead = events.filter((e) => e.start === undefined || endOf(e) >= mins);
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
            <b key={e.id} style={{ left: along(e.start!), width: `max(6px, calc(${along(endOf(e))} - ${along(e.start!)}))` }} data-past={endOf(e) < mins || undefined} />
          ))}
          <i style={{ left: along(mins) }} />
          <span>6 am</span><span>noon</span><span>6 pm</span><span>midnight</span>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="os-events">
          {shown.map((e) => (
            <li key={e.id}><em>{e.time}</em><span title={e.title}>{e.name}</span>{e.money && <b data-kind={e.money.kind}>{signedAmount(e.money)}<MoneyDisc of={e.money.kind} /></b>}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BankWidget({ data, open }: WidgetProps) {
  const { bank } = data;
  const dots = bank.hidden && <><span className="sr-only">hidden</span><i aria-hidden>••••</i></>;
  const money = (amount: string) => dots || <Cash>{amount}</Cash>;
  const eye = bank.hidden ? "Show your money" : "Hide your money";
  return (
    <section className="bk-card os-w-bank">
      <BankCardFace name="bank">
        <span className="money-hud">
          <span title="In the bank"><span className="sr-only">In the bank</span>{money(bank.inBank)}<MoneyDisc of="bank" /></span>
          <button type="button" onClick={bank.editCash} title={bank.cash === null ? "Say how much cash you have" : "Change your cash"}>
            <span className="sr-only">Cash</span>{bank.cash === null ? <u>Add your cash</u> : money(bank.cash)}<MoneyDisc of="cash" />
          </button>
        </span>
      </BankCardFace>
      <span className="bk-pill"><ReceiptText aria-hidden /><b>Debt</b><em>{dots || bank.owed}</em></span>
      <button type="button" className="os-cover" onClick={() => open("finances")} aria-label="Open Bank" />
      <button type="button" className="os-bank-eye" onClick={bank.toggle} aria-label={eye} title={eye}>
        {bank.hidden ? <EyeOff /> : <Eye />}
      </button>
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
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>{GAUGE_GLYPH[i]}</svg>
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

const GAUGE_GLYPH = [GLYPH.heart, APP.school.glyph, GLYPH.eye];

/** The goal he is closest to working on, exactly as it looks in the bank. */
export function GoalWidget({ data, open }: WidgetProps) {
  if (data.goal) return <GoalCard goal={data.goal} onClick={() => open("finances")} />;
  return (
    <button type="button" className="os-w os-w-save" onClick={() => open("finances")}>
      <PiggyBank aria-hidden /><span><strong>Goals</strong><em>Add something to save for</em></span>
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

const HOME_ROWS: AppId[] = ["projects", "reading", "records", "sayless"];

export function RowsWidget({ data, open }: WidgetProps) {
  return (
    <section className="os-w-rows">
      {HOME_ROWS.map((id) => <AppRow key={id} id={id} preview={data.previews[id]} dot={data.dots[id]} onClick={() => open(id)} />)}
    </section>
  );
}
