import { api } from "../../_generated/api";
import { addUp, formatDollars, kindOf, withLive } from "../../bankLogic";
import { moneyByMonth, moneyOf, timeOf, type EventStatus, type MoneyRule } from "../../calendarLogic";
import { addDays, daysBetween, repeatLabel } from "../../memberLogic";
import { holidaysOf } from "../../holidays";
import { dueNext, partName, readings, sayMiles, spent } from "../../garageLogic";
import { GRADES, phoneSums } from "../../bizLogic";
import { startOf } from "../shape";
import { sayDay, WEEKDAYS } from "../when";
import type { Session } from "./session";
import { capital, dayOf, type Event } from "./things";

/** What an AI can look up, and how each thing reads in a line. */

export const STATE = { todo: "to do", in_progress: "in progress", done: "done", didnt_hit: "didn't hit", skipped: "skipped", cancelled: "cancelled" } satisfies Record<EventStatus, string>;

interface Query { words?: string; from?: string; to?: string }
interface Look { what: string; find(s: Session, q: Query): Promise<string> }

const MOST = 120;
/** With only a few found, their notes are given whole. */
const FEW = 5;

const line = (...parts: (string | false | 0 | null | undefined)[]) => parts.filter(Boolean).join(" | ");
const cut = (text: string | undefined, most: number) => {
  const flat = text?.replace(/\s*\n\s*/g, " / ").trim();
  return flat && flat.length > most ? `${startOf(flat, most)}…` : flat;
};
const note = (text: string | undefined, found: number) => { const t = cut(text, found <= FEW ? 6_000 : 200); return t && `note: ${t}`; };
const has = (q: Query, ...texts: (string | undefined)[]) => {
  const all = texts.join(" ").toLowerCase();
  return (q.words ?? "").toLowerCase().split(/\s+/).every((w) => all.includes(w));
};
const during = (q: Query, day: string | undefined, last = day) => (!q.from || (!!last && last >= q.from)) && (!q.to || (!!day && day <= q.to));
const tell = (lines: string[], none = "Nothing found. Try one shorter word, or other days.", left = lines.length - MOST) =>
  !lines.length ? none : [...lines.slice(0, MOST), ...(left > 0 ? [`${left} more. Narrow it down with words, from or to.`] : [])].join("\n");

/** A calendar item. With the jobs and bills given, it says what it is worth too. */
export function eventLine(s: Session, e: Event, found = Infinity, rules?: MoneyRule[]): string {
  const money = rules ? moneyOf(e, rules) : null;
  return line(
    s.ref("event", e._id),
    e.endDate && e.endDate > e.date ? `${e.date} to ${e.endDate}` : e.date,
    e.title,
    e.state !== "todo" && STATE[e.state],
    money && `${money.amount === null ? "amount not known" : formatDollars(money.amount)} ${money.kind === "income" ? "coming in" : "going out"}`,
    note(e.note, found),
    e.link && `link: ${e.link}`,
  );
}

export const LOOKS: Record<string, Look> = {
  calendar: {
    what: "any day, with notes, links and what each is worth",
    async find(s, q) {
      const [events, rules] = await Promise.all([s.list("event"), s.list("rule")]);
      const found = events.filter((e) => during(q, e.date, e.endDate ?? e.date) && has(q, e.title, e.note, e.link, STATE[e.state]));
      // With too many, the ones nearest today matter most.
      const far = (e: Event) => Math.abs(daysBetween(s.now.day, e.date));
      const near = found.length > MOST ? [...found].sort((a, b) => far(a) - far(b)) : found;
      const lines = near.slice(0, MOST).sort((a, b) => a.date.localeCompare(b.date) || (timeOf(a)?.start ?? -1) - (timeOf(b)?.start ?? -1)).map((e) => eventLine(s, e, found.length, rules));
      // Holidays are known, not saved, so there is nothing here to change or take off.
      const first = Number((q.from ?? s.now.day).slice(0, 4)), last = q.to ? Number(q.to.slice(0, 4)) : first + 1;
      const years = Array.from({ length: Math.min(Math.max(last - first + 1, 0), 5) }, (_, i) => first + i);
      const holidays = q.from || q.to || q.words ? years.flatMap(holidaysOf).filter((h) => during(q, h.date) && has(q, h.name, "holiday")).map((h) => `Holiday: ${h.date} | ${h.name}`) : [];
      return [holidays.join("\n"), !(holidays.length && !found.length) && tell(lines, undefined, found.length - MOST)].filter(Boolean).join("\n");
    },
  },
  todos: {
    what: "done ones too",
    async find(s, q) {
      const found = (await s.list("todo")).filter((t) => has(q, t.text, t.category, t.notes, t.done ? "done" : "open") && during(q, t.dueDate)).sort((a, b) => Number(a.done) - Number(b.done));
      return tell(found.map((t) => line(s.ref("todo", t._id), t.text, t.category, t.dueDate && `due ${t.dueDate}`, t.priority && t.priority !== "medium" && `${t.priority} priority`, t.done && "done", note(t.notes, found.length))));
    },
  },
  fitness: {
    what: "workouts, workout days and missed days",
    async find(s, q) {
      const [here, [{ days }], missed, fuel] = await Promise.all([s.list("workout"), s.list("plan"), s.list("missed"), s.ctx.runAction(api.fuel.getWorkoutDays, { zone: s.now.zone })]);
      const found = [
        ...here.map((w) => ({ day: dayOf(w.date, s.now), text: `${w.exerciseType} ${w.notes ?? ""}`, say: (found: number) => line(s.ref("workout", w._id), dayOf(w.date, s.now), capital(w.exerciseType), w.duration > 0 && `${w.duration} min`, note(w.notes, found)) })),
        // Logged in FuelLog, which can only be read from here.
        ...fuel.sessions.map((f) => ({ day: f.day, text: f.name, say: () => line("in FuelLog", f.day, f.name, f.minutes !== null && `${f.minutes} min`, f.exercises > 0 && `${f.exercises} exercises`) })),
      ].filter((w) => has(q, w.text) && during(q, w.day)).sort((a, b) => b.day.localeCompare(a.day));
      const plan = `Workout days: ${days.map((d) => capital(WEEKDAYS[d])).join(", ") || "none"}.`;
      const marked = missed.map((m) => dayOf(m.date, s.now)).filter((d) => during(q, d)).sort();
      return [plan, marked.length && `Marked missed: ${marked.join(", ")}.`, tell(found.map((w) => w.say(found.length)), "No workouts found.")].filter(Boolean).join("\n");
    },
  },
  check_ins: {
    what: "how they felt and what they wrote",
    async find(s, q) {
      const found = (await s.list("checkIn")).filter((c) => during(q, c.date) && has(q, c.journal, ...c.emotions, ...(c.tags ?? []))).sort((a, b) => b.date.localeCompare(a.date));
      return tell(found.map((c) => line(c.date, c.timeOfDay, c.emotions.join(", "), c.tags?.length && `tags: ${c.tags.join(", ")}`, cut(c.journal, found.length <= FEW ? 6_000 : 400))));
    },
  },
  reading: {
    what: "books",
    async find(s, q) {
      const found = (await s.list("book")).filter((b) => has(q, b.title, b.author, b.status.replaceAll("_", " "), b.notes));
      return tell(found.map((b) => line(s.ref("book", b._id), b.title, b.author, b.status.replaceAll("_", " "), note(b.notes, found.length))));
    },
  },
  projects: {
    what: "their projects and what they made",
    async find(s, q) {
      const found = (await s.list("project")).filter((p) => has(q, p.name, p.description, p.status, p.notes));
      return tell(found.map((p) => line(s.ref("project", p._id), p.name, p.status, p.revenue > 0 && `${formatDollars(p.revenue)} made`, cut(p.description, found.length <= FEW ? 6_000 : 200), note(p.notes, found.length))));
    },
  },
  school: {
    what: "classes and the degree",
    async find(s, q) {
      const [all, [degree]] = await Promise.all([s.list("course"), s.list("degree")]);
      const found = all.filter((c) => has(q, c.name, c.status.replaceAll("_", " "), c.notes));
      const earned = all.reduce((sum, c) => sum + (c.status === "completed" ? c.creditUnits : 0), 0);
      const top = degree && `Degree: ${earned} of ${degree.totalCU} credits from completed classes, ${degree.termsCompleted} of ${degree.termsTotal} terms done.`;
      return [top, tell(found.map((c) => line(s.ref("course", c._id), c.name, `${c.creditUnits} credits`, c.status.replaceAll("_", " "), note(c.notes, found.length))))].filter(Boolean).join("\n");
    },
  },
  goals: {
    what: "savings goals",
    async find(s, q) {
      const found = (await s.list("goal")).filter((g) => has(q, g.name, g.notes));
      return tell(found.map((g) => line(s.ref("goal", g._id), g.name, `${formatDollars(g.current)} saved${g.target === undefined ? ", no set amount" : ` of ${formatDollars(g.target)}`}`, note(g.notes, found.length))));
    },
  },
  jobs_and_bills: {
    what: "what each pays or costs",
    async find(s, q) {
      const found = (await s.list("rule")).filter((r) => has(q, r.name, r.match, r.kind));
      return tell(found.map((r) => line(s.ref("rule", r._id), r.name, r.kind === "income" ? "comes in" : "goes out", r.amount === undefined ? "amount not known" : `${formatDollars(r.amount)} ${r.per === "hour" ? "an hour" : "each time"}`, r.from && `from ${r.from}`, `for titles with "${r.match}"`)));
    },
  },
  accounts: {
    what: "balances and totals",
    async find(s, q) {
      const [typed, banks] = await Promise.all([s.list("account"), s.list("bank")]);
      const all = withLive(typed, banks);
      const sums = addUp(all);
      const found = all.filter((a) => has(q, a.name, a.type));
      const totals = [["in the bank", sums.bank], ["in cash", sums.inHand], ["invested", sums.invested], ["elsewhere", sums.other], ["owed", sums.owed]] as const;
      return [
        tell(found.map((a) => line(s.ref(a.live ? "bank" : "account", a._id), a.name, a.live ? kindOf(a.live) : a.type, formatDollars(a.balance), `${a.live ? (a.live.byHand ? "from the bank, typed over by hand" : "from the bank") : "typed in"}, as of ${sayDay(dayOf(a.updatedAt, s.now), s.now.day)}`))),
        all.length && `In all: ${totals.filter(([, n]) => n).map(([where, n]) => `${formatDollars(n)} ${where}`).join(", ")}. That leaves ${formatDollars(sums.worth)}.`,
      ].filter(Boolean).join("\n");
    },
  },
  money_by_month: {
    what: "what came in and went out each month, added up from the calendar",
    async find(s, q) {
      const [events, rules] = await Promise.all([s.list("event"), s.list("rule")]);
      const from = (q.from ?? addDays(s.now.day, -90)).slice(0, 7), to = (q.to ?? addDays(s.now.day, 45)).slice(0, 7);
      const months = moneyByMonth(events, rules, s.now.day).filter((m) => m.month >= from && m.month <= to);
      return tell(months.map(({ month, income, charge, lines }) => {
        const side = (name: string, { soFar, ahead }: { soFar: number; ahead: number }) => `${name} ${formatDollars(soFar)}${ahead ? `, ${formatDollars(ahead)} still to come` : ""}`;
        const each = lines.filter((l) => has(q, l.name)).map((l) => `${l.name} ${l.kind === "income" ? "in" : "out"} ${formatDollars(l.total)} (${l.count} times${l.hours ? `, ${l.hours} hours` : ""}${l.missing ? `, ${l.missing} with no amount yet` : ""})`);
        return line(month, side("in", income), side("out", charge), each.join("; "));
      }), "No money on the calendar in those months.");
    },
  },
  body: {
    what: "weight, the food goal and what was eaten on a day",
    async find(s, q) {
      const date = q.from ?? s.now.day;
      const { weight, goal, eaten } = await s.ctx.runAction(api.fuel.getBody, { date });
      return tell([
        weight && `Weight: ${weight.value} ${weight.unit} on ${weight.date}${weight.change ? `, ${weight.change > 0 ? "up" : "down"} ${Math.abs(weight.change)}` : ""}.`,
        goal && `Goal for a day: ${goal.calories} calories, ${goal.protein} g protein.`,
        eaten && `Eaten on ${date}: ${eaten.meals} meals, ${eaten.calories} calories, ${eaten.protein} g protein.`,
      ].filter((l): l is string => !!l), "FuelLog didn't answer.");
    },
  },
  garage: {
    what: "their cars, what is due, everything done to them and the odometer",
    async find(s, q) {
      const [cars, work, miles, plans] = await Promise.all([s.list("car"), s.list("work"), s.list("miles"), s.list("carPlan")]);
      const names = (parts: string[]) => parts.map(partName).join(" and ");
      const found = work.filter((w) => during(q, w.date) && has(q, w.title, w.shop, w.notes, names(w.parts), cars.find((c) => c._id === w.car)?.name));
      const about = cars.map((c) => {
        const its = { work: work.filter((w) => w.car === c._id), miles: miles.filter((m) => m.car === c._id), plans: plans.filter((p) => p.car === c._id) };
        const now = readings(its)[0], cost = spent(its.work);
        const due = dueNext(its, s.now.day).slice(0, 12).map((d) => `${partName(d.part)}: ${d.says}`);
        return [
          line(s.ref("car", c._id), c.name, [c.year, c.make, c.model, c.trim].filter(Boolean).join(" "), c.tireSize && `tires ${c.tireSize}`, now && `${sayMiles(now)} on ${now.date}`, cost.priced > 0 && `${formatDollars(cost.total)} spent${cost.unpriced ? `, and ${cost.unpriced} jobs with no price` : ""}`),
          due.length && `Due next: ${due.join(". ")}.`,
          its.plans.some((p) => p.costLow !== undefined || p.note) && `Expected: ${its.plans.filter((p) => p.costLow !== undefined || p.note).map((p) => `${partName(p.part)}${p.costLow === undefined ? "" : ` ${formatDollars(p.costLow)}${p.costHigh ? ` to ${formatDollars(p.costHigh)}` : ""}`}${p.note ? ` (${cut(p.note, 200)})` : ""}`).join(". ")}`,
          its.miles.length && `Odometer: ${its.miles.slice(0, 8).map((m) => `${s.ref("miles", m._id)} ${sayMiles(m)} on ${m.date}`).join(", ")}`,
        ].filter(Boolean).join("\n");
      });
      const jobs = found.map((w) => line(s.ref("work", w._id), w.date, w.title, cars.length > 1 && cars.find((c) => c._id === w.car)?.name, names(w.parts), w.miles !== undefined && sayMiles({ miles: w.miles, about: w.about }), w.cost !== undefined && formatDollars(w.cost), w.shop, note(w.notes, found.length)));
      return cars.length ? [...about, `Work done:\n${tell(jobs, "None found.")}`].join("\n\n") : "There are no cars in the garage.";
    },
  },
  business: {
    what: "their businesses with next steps, papers, people, facts, and phones to flip. Give words to see someone's price list",
    async find(s, q) {
      const [all, moves, papers, people, phones, { facts }] = await Promise.all([s.list("biz"), s.list("move"), s.list("paper"), s.list("person"), s.list("phone"), s.ctx.runQuery(api.biz.getAll, {})]);
      const said = all.map((b) => {
        // The name of a business finds all of it.
        const mine = <T extends { biz: string }>(rows: T[], text: (r: T) => (string | undefined)[]) => rows.filter((r) => r.biz === b._id && has(q, b.name, ...text(r)));
        const part = (title: string, lines: string[]) => lines.length > 0 && `${title}:\n${tell(lines)}`;
        const who = mine(people, (p) => [p.name, p.what, p.hint, p.about, p.place, ...(q.words ? (p.prices ?? []).map((x) => x.item) : [])]);
        const its = mine(phones, (p) => [p.model, p.grade, p.soldTo, p.notes]), sums = phoneSums(its);
        const parts = [
          part("Next steps", mine(moves, (m) => [m.title, m.note]).map((m) => line(s.ref("move", m._id), m.title, m.doneAt && "done", note(m.note, 1)))),
          part("Papers", mine(papers, (p) => [p.title, p.hint, p.note]).map((p) => line(s.ref("paper", p._id), p.title, { have: "have it", fix: "needs fixing", need: "still needed" }[p.state], p.hint, note(p.note, 1)))),
          part("People", who.map((p) => {
            const rows = (p.prices ?? []).filter((x) => who.length <= FEW && !!q.words && (has(q, b.name, p.name) || has(q, x.item)));
            return line(s.ref("person", p._id), p.name, p.what, p.hint, p.place, p.pays && "pays", cut(p.about, 600), ...(p.lines ?? []).map((l) => `${l.label}: ${l.value}${l.tone ? ` (${l.tone})` : ""}`), p.link && `link: ${p.link}`,
              !!p.prices?.length && `${p.prices.length} prices${p.pricedOn ? `, checked ${p.pricedOn}` : ""}`, rows.map((x) => `${x.item} ${GRADES.filter((g) => x[g] !== undefined).map((g) => `${g} ${formatDollars(x[g]!)}`).join(", ")}`).join("; "));
          })),
          part("Phones", its.map((p) => line(s.ref("phone", p._id), p.model, p.storage, p.grade, p.paid !== undefined && `${formatDollars(p.paid)} paid`, p.boughtOn && `bought ${p.boughtOn}`, p.soldOn && `sold ${p.soldOn}`, p.soldFor !== undefined && `for ${formatDollars(p.soldFor)}`, p.soldTo && `to ${p.soldTo}`, note(p.notes, its.length)))),
          its.length > 0 && `Phones in all: ${sums.onHand} on hand with ${formatDollars(sums.tiedUp)} in them, ${sums.sold} sold, ${formatDollars(sums.made)} made${sums.unknown ? `, ${sums.unknown} with no price written down` : ""}.`,
          // A private one never leaves the page he shows it on.
          part("Facts", mine(facts, (f) => [f.label]).map((f) => line(f.label, "value" in f ? f.value : "private, only on the page"))),
        ].filter(Boolean);
        return (parts.length > 0 || has(q, b.name)) && [line(s.ref("biz", b._id), b.name, b.homePlace), ...parts].join("\n");
      }).filter(Boolean);
      return said.join("\n\n") || (all.length ? "Nothing found. Try one shorter word." : "There are no businesses on the dashboard.");
    },
  },
  changes: {
    what: "the latest changes any connected AI made, oldest first, with the numbers undo takes",
    async find(s, q) {
      const all = (await s.history(100)).filter((l) => has(q, l));
      return all.slice(-60).join("\n") || "No changes found.";
    },
  },
  repeating: {
    what: "weekly shows and series, and whether they are on a break",
    async find(s, q) {
      const found = (await s.list("series")).filter((r) => has(q, r.title, r.note));
      return tell(found.map((r) => line(s.ref("series", r._id), r.title, repeatLabel(r.recurDays), r.active ? "on" : `on a break since ${r.breaks?.at(-1)?.from}`)));
    },
  },
};

export const look = (s: Session, at: string, q: Query) => LOOKS[at].find(s, q);
