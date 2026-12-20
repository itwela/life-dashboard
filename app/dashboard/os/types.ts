import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { AppId } from "./apps";

export interface Reminder {
  id: string;
  app: AppId;
  title: string;
  detail: string;
}

export interface TodayEvent {
  id: string;
  title: string;
  /** "8:30 am", or "All day" when the event has no start time. */
  time: string;
  /** Minutes since midnight, for timed events only. */
  start?: number;
  end?: number;
  location?: string;
}

export interface GaugeStat {
  app: AppId;
  title: string;
  detail: string;
  value: number;
  color: string;
}

export interface Person {
  url?: string | null;
  scale?: number;
  tx?: number;
  ty?: number;
}

/** Everything the two home screens show. Worked out once in page.tsx. */
export interface HomeData {
  now: Date;
  person: Person;
  reminders: Reminder[];
  todos: Doc<"todos">[];
  todosDone: number;
  tickingTodoId: string | null;
  completeTodo: (todo: Doc<"todos">) => void;
  events: TodayEvent[];
  bank: { total: string; cash: string; invested: string; debt: string; accounts: number; hidden: boolean; toggle: () => void };
  gauges: GaugeStat[];
  /** Last 30 days, oldest first: was there a workout that day. */
  workoutDays: boolean[];
  goal: { id: Id<"savingsGoals">; name: string; saved: string; left: string | null; pct: number | null; count: number } | null;
  /** One live line per app, used in the app list and the home rows. */
  previews: Record<AppId, string>;
  dots: Partial<Record<AppId, boolean>>;
}

export type OpenApp = (id: AppId) => void;
