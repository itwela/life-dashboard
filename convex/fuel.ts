"use node";

import { v } from "convex/values";
import { ownerAction } from "./lib/owner";
import { checkDay } from "./lib/validate";
import { nowIn } from "./lib/when";

// FuelLog is the source of truth for training, weight and food: Itwela logs them there and
// the dashboard only reads. Everything goes through the server so the key never reaches a browser.

/** One read from FuelLog's agent API, or null when it is not set up or does not answer. */
async function read<T>(path: string): Promise<T | null> {
  const key = process.env.FUEL_API_KEY;
  const base = process.env.FUEL_BASE_URL;
  if (!key || !base) {
    console.error("FuelLog not configured (FUEL_API_KEY / FUEL_BASE_URL)");
    return null;
  }
  try {
    const res = await fetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`FuelLog ${path} returned ${res.status}`);
      return null;
    }
    return ((await res.json())?.data ?? null) as T | null;
  } catch (error) {
    console.error("FuelLog fetch failed:", error);
    return null;
  }
}

export interface Session {
  day: string;
  name: string;
  exercises: number;
  /** null when FuelLog holds no real length, as with a workout added after the fact. */
  minutes: number | null;
}

/** The distinct days (YYYY-MM-DD) with a finished workout, and the workouts, newest first. */
export const getWorkoutDays = ownerAction({
  args: { zone: v.optional(v.string()) }, // his time zone, like "America/New_York"
  handler: async (_ctx, { zone }): Promise<{ days: string[]; sessions: Session[] }> => {
    const all = await read<{ name?: string; startedAt?: number; completedAt?: number; exerciseIds?: string[] }[]>("/agent/workouts");
    const days = new Set<string>();
    const sessions: (Session & { at: number })[] = [];
    for (const s of all ?? []) {
      // Count a session as a worked-out day only if it was completed.
      if (!s.completedAt) continue;
      const at = s.startedAt ?? s.completedAt;
      const { day } = nowIn(zone, at);
      const minutes = Math.round((s.completedAt - at) / 60_000);
      days.add(day);
      sessions.push({ at, day, name: (s.name ?? "").replace(/^\P{L}+/u, "") || "Workout", exercises: s.exerciseIds?.length ?? 0, minutes: minutes >= 5 ? minutes : null });
    }
    sessions.sort((a, b) => b.at - a.at);
    return { days: [...days], sessions: sessions.map(({ day, name, exercises, minutes }) => ({ day, name, exercises, minutes })) };
  },
});

export interface Body {
  weight: { value: number; unit: string; date: string; change: number | null } | null;
  goal: { calories: number; protein: number } | null;
  eaten: { meals: number; calories: number; protein: number } | null;
}

/** The last weigh-in, the daily goal, and what has been eaten on `date`. Any part can be missing. */
export const getBody = ownerAction({
  args: { date: v.string() },
  handler: async (_ctx, { date }): Promise<Body> => {
    if (!date) throw new Error("Pick a day");
    checkDay(date, "Date");
    const [weight, goal, meals] = await Promise.all([
      read<{ latest: { weight: number; unit: string; date: string } | null; changeFromPrevious: number | null }>("/agent/weight/summary"),
      read<{ calories: number; protein: number }>("/agent/goals"),
      read<{ calories?: number; protein?: number; quantity?: number }[]>(`/agent/meals?date=${date}`),
    ]);
    // FuelLog keeps the numbers for one serving, with the servings beside them.
    const total = (field: "calories" | "protein") => Math.round((meals ?? []).reduce((sum, m) => sum + (m[field] ?? 0) * (m.quantity ?? 1), 0));
    return {
      weight: weight?.latest ? { value: weight.latest.weight, unit: weight.latest.unit, date: weight.latest.date, change: weight.changeFromPrevious ?? null } : null,
      goal: goal ? { calories: goal.calories, protein: goal.protein } : null,
      eaten: meals ? { meals: meals.length, calories: total("calories"), protein: total("protein") } : null,
    };
  },
});
