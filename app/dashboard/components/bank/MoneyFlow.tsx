"use client";

import { useContext, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { moneyByMonth, type MoneyKind, type MoneyLine, type MoneyMonth } from "@/convex/calendarLogic";
import AddModal, { FormField, FormInput, FormSelect } from "../AddModal";
import { Amount, MoneyDisc, MoneyEye, MoneyShown } from "@/components/money/Money";
import { formatDollars, monthsShown, parseAmount, roundUp, share } from "./logic";

type Rule = Doc<"moneyRules">;

interface Props {
  events: Doc<"calendarEvents">[];
  /** Jobs and bills. */
  rules: Rule[];
  today: string;
  saveRule: (args: { id?: Id<"moneyRules">; kind: MoneyKind; name: string; match: string; amount?: number; per: "hour" | "item"; from?: string }) => Promise<unknown>;
  deleteRule: (args: { id: Id<"moneyRules"> }) => Promise<unknown>;
}

const EMPTY: Omit<MoneyMonth, "month"> = { income: { soFar: 0, ahead: 0 }, charge: { soFar: 0, ahead: 0 }, lines: [] };
const total = (s: { soFar: number; ahead: number }) => s.soFar + s.ahead;
const monthName = (key: string, style: "short" | "long") => new Date(`${key}-15T12:00:00`).toLocaleDateString("en-US", { month: style });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function lineDetail(l: MoneyLine): string {
  if (l.hours) return `${count(Math.round(l.hours * 10) / 10, "hour")}, ${count(l.count, "shift")}`;
  return l.count === 1 ? (l.kind === "income" ? "Once" : "One charge") : `${l.count} times`;
}

/** What the calendar says is coming in and going out, one month at a time. */
export default function MoneyFlow({ events, rules, today, saveRule, deleteRule }: Props) {
  const { shown } = useContext(MoneyShown);
  const now = today.slice(0, 7);
  const [month, setMonth] = useState(now);
  const [form, setForm] = useState<{ rule?: Rule; key: number } | null>(null);
  const forms = useRef(0);

  const found = useMemo(() => new Map(moneyByMonth(events, rules, today).map((m) => [m.month, m])), [events, rules, today]);
  const months = monthsShown([...found.keys()], now);
  const at = (key: string) => found.get(key) ?? { month: key, ...EMPTY };
  const { income, charge, lines } = at(month);
  const inTop = roundUp(Math.max(...months.map((m) => total(at(m).income))));
  // One scale for both, so a tall bar is always more money. The bills' side just stops sooner.
  const outTop = Math.max(inTop * 0.12, ...months.map((m) => total(at(m).charge)));
  const tall = (n: number) => `${(n / (inTop + outTop)) * 100}%`;
  const step = (by: number) => setMonth(months[Math.min(months.length - 1, Math.max(0, months.indexOf(month) + by))]);

  const openForm = (rule?: Rule) => setForm({ rule, key: ++forms.current });
  // The newest price that had started by the end of that month.
  const ruleFor = (l: MoneyLine) => rules.filter((r) => r.kind === l.kind && r.name === l.name && (r.from ?? "") <= `${month}-31`).sort((a, b) => (b.from ?? "").localeCompare(a.from ?? ""))[0];

  return (
    <section className="bk-box bk-flow">
      <header>
        <button type="button" onClick={() => step(-1)} disabled={month === months[0]} aria-label="Earlier month"><ChevronLeft size={20} /></button>
        <h2>{monthName(month, "long")} {month.slice(0, 4)} <MoneyEye of="what comes in and goes out" /></h2>
        <button type="button" onClick={() => step(1)} disabled={month === months.at(-1)} aria-label="Later month"><ChevronRight size={20} /></button>
      </header>

      <dl className="bk-sums">
        {([["income", month > now ? "Planned in" : "Coming in", income], ["charge", month > now ? "Planned out" : "Going out", charge]] as const).map(([kind, label, sum]) => (
          <div key={kind}>
            <dt>{label}</dt>
            <dd><Amount>{formatDollars(total(sum))}</Amount><MoneyDisc of={kind} full={share(sum.soFar, total(sum))} /></dd>
            {month === now && sum.ahead > 0 && <small><Amount>{formatDollars(sum.soFar)}</Amount> so far</small>}
          </div>
        ))}
        <div>
          <dt>Left over</dt>
          <dd><Amount>{formatDollars(total(income) - total(charge))}</Amount></dd>
        </div>
      </dl>

      <div className="bk-chart" role="group" aria-label="Money in and out by month">
        <span style={{ ["--at" as string]: 1 }}><em><Amount>{formatDollars(inTop)}</Amount></em></span>
        <span style={{ ["--at" as string]: (outTop + inTop / 2) / (outTop + inTop) }} />
        {months.map((key) => {
          const m = at(key);
          const says = monthName(key, "long") + (shown ? `: ${formatDollars(total(m.income))} in, ${formatDollars(total(m.charge))} out` : "");
          return (
            <button type="button" key={key} aria-pressed={key === month} aria-label={says} data-tip={says} onClick={() => setMonth(key)}>
              <i>
                <span data-kind="income" style={{ bottom: tall(outTop), height: tall(total(m.income)) }}>
                  {m.income.ahead > 0 && <b data-ahead style={{ flexGrow: m.income.ahead }} />}
                  {m.income.soFar > 0 && <b style={{ flexGrow: m.income.soFar }} />}
                </span>
                <span data-kind="charge" style={{ top: tall(inTop), height: total(m.charge) > 0 ? `max(3px, ${tall(total(m.charge))})` : 0 }}>
                  {m.charge.soFar > 0 && <b style={{ flexGrow: m.charge.soFar }} />}
                  {m.charge.ahead > 0 && <b data-ahead style={{ flexGrow: m.charge.ahead }} />}
                </span>
                <u style={{ bottom: tall(outTop) }} />
              </i>
              <em>{monthName(key, "short")}</em>
            </button>
          );
        })}
      </div>
      <p className="bk-key"><i data-kind="income" /> In <i data-kind="charge" /> Out <i data-ahead /> Lighter is still to come</p>

      {lines.length === 0 ? (
        <p className="bk-none">{found.size === 0 ? "Nothing on your calendar has an amount yet." : `No money on the calendar in ${monthName(month, "long")}.`}</p>
      ) : (
        <ul className="bk-lines">
          {lines.map((l) => {
            const rule = ruleFor(l);
            const body = (
              <>
                <MoneyDisc of={l.kind} />
                <span><strong>{l.name}</strong><em>{lineDetail(l)}{l.missing > 0 && l.missing < l.count ? `, ${l.missing} with no amount` : ""}</em></span>
                {l.missing === l.count ? <b data-missing>{rule ? "Add amount" : "No amount"}</b> : <b><Amount>{formatDollars(l.total)}</Amount></b>}
              </>
            );
            return <li key={l.kind + l.name}>{rule ? <button type="button" onClick={() => openForm(rule)} title={`Edit ${l.name}`}>{body}</button> : <div>{body}</div>}</li>;
          })}
        </ul>
      )}
      <footer>
        <p>Worked out from your calendar, before tax.</p>
        <button type="button" className="os-btn" data-quiet onClick={() => openForm()}>Add a job or bill</button>
      </footer>
      {form && <RuleForm key={form.key} rule={form.rule} close={() => setForm(null)} saveRule={saveRule} deleteRule={deleteRule} />}
    </section>
  );
}

function RuleForm({ rule, close, saveRule, deleteRule }: { rule?: Rule; close: () => void } & Pick<Props, "saveRule" | "deleteRule">) {
  const [kind, setKind] = useState<MoneyKind>(rule?.kind ?? "charge");
  const [name, setName] = useState(rule?.name ?? "");
  const [match, setMatch] = useState(rule?.match ?? "");
  const [amount, setAmount] = useState(rule?.amount === undefined ? "" : String(rule.amount));
  const [per, setPer] = useState<"hour" | "item">(rule?.per ?? "item");
  const [from, setFrom] = useState(rule?.from ?? "");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const busy = useRef(false);

  // One press at a time, and the form only closes once it is really saved.
  async function run(work: () => Promise<unknown>) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      await work();
      close();
    } catch {
      setError("That didn't save. Check the amount, then try again.");
    } finally {
      busy.current = false;
    }
  }

  function submit() {
    const dollars = parseAmount(amount);
    if (!name.trim()) return setError("Give it a name.");
    if (dollars === "invalid" || (dollars !== null && dollars < 0)) return setError("Enter the amount as a number, like 14 or 9.99, or leave it blank.");
    // A new price with a new start day is a change from that day on, so the old price stays for the months before it.
    const priceChange = rule !== undefined && from !== "" && from !== rule.from && (dollars ?? undefined) !== rule.amount;
    void run(() => saveRule({
      id: priceChange ? undefined : rule?._id,
      kind, per,
      name: name.trim(),
      match: match.trim() || name.trim(),
      amount: dollars ?? undefined,
      from: from || undefined,
    }));
  }

  return (
    <AddModal title={rule ? rule.name : "Add a job or bill"} open onClose={close} onSubmit={submit} accentColor="">
      <FormField label="Type">
        <FormSelect value={kind} onChange={(v) => setKind(v as MoneyKind)} options={[{ value: "income", label: "Income" }, { value: "charge", label: "Charge" }]} />
      </FormField>
      <FormField label="Name"><FormInput value={name} onChange={setName} placeholder={kind === "income" ? "Where you work" : "Who charges you"} /></FormField>
      <FormField label="Words in the calendar title"><FormInput value={match} onChange={setMatch} placeholder={name || "Every item with these words counts"} /></FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Amount ($)"><FormInput value={amount} onChange={setAmount} placeholder="Blank if you don't know yet" /></FormField>
        <FormField label="Paid"><FormSelect value={per} onChange={(v) => setPer(v as "hour" | "item")} options={[{ value: "hour", label: "By the hour" }, { value: "item", label: "Each time" }]} /></FormField>
      </div>
      <FormField label="Starting from (blank for all of it)"><FormInput type="date" value={from} onChange={setFrom} /></FormField>
      {rule && <p className="text-[13px]" style={{ color: "var(--os-ink-2)" }}>For a raise or a new price, change the amount and set the day it starts. Earlier months keep the old one.</p>}
      {error && <p role="alert" className="text-sm" style={{ color: "var(--os-bad)" }}>{error}</p>}
      {rule && (asking ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm" style={{ color: "var(--os-bad)" }}>Remove the {rule.name} amount? Your calendar items stay.</p>
          <div className="flex gap-2 shrink-0">
            <button type="button" className="os-btn" data-quiet onClick={() => setAsking(false)}>Keep</button>
            <button type="button" className="os-btn" data-danger onClick={() => void run(() => deleteRule({ id: rule._id }))}>Remove</button>
          </div>
        </div>
      ) : (
        <button type="button" className="text-sm font-medium text-left" style={{ color: "var(--os-bad)" }} onClick={() => setAsking(true)}>Remove</button>
      ))}
    </AddModal>
  );
}
