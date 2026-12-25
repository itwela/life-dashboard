import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type Project = FunctionReturnType<typeof api.dashboard.getProjects>[number] & { picture?: { wide: string; tall: string } };
export type Status = Project["status"];

const ORDER: Record<Status, number> = { active: 0, paused: 1, shipped: 2 };

/** What is going now, then what is on hold, then what is out in the world. */
export const ordered = <T extends { status: Status }>(projects: T[]): T[] => [...projects].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

/** What to save when only the status changes. Saving replaces the whole project, so everything written about it goes along. */
export const moved = (p: Pick<Project, "name" | "description" | "revenue" | "notes"> & { _id: string }, status: Status) =>
  ({ id: p._id as Id<"projects">, name: p.name, description: p.description, status, revenue: p.revenue, notes: p.notes });

/** "Today", "5 days ago", "2 months ago". Counted in calendar days. */
export function ago(then: number, now: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(then)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const [n, unit] = days < 7 ? [days, "day"] : days < 30 ? [Math.floor(days / 7), "week"] : days < 365 ? [Math.floor(days / 30), "month"] : [Math.floor(days / 365), "year"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}
