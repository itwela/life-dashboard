import { isOpen, type StatusFields } from "../../../../convex/calendarLogic";
import { daysBetween } from "../../../../convex/memberLogic";
import type { Subject } from "./icons";

/** "Version Control – D197" as its code and its title. The code can come first or last. */
export function nameOf(name: string): { code: string; title: string } {
  const code = name.match(/\b[A-Z]{1,3}\d{1,4}\b/)?.[0] ?? "";
  const title = code ? name.replace(code, "").replace(/^[\s–—-]+|[\s–—-]+$/g, "") : name;
  return { code, title: title || name };
}

/** What each kind of class is about. The first match wins, so the narrow ones come first. */
const SUBJECTS: [RegExp, Subject][] = [
  [/capstone/i, "trophy"],
  [/javascript/i, "braces"], [/\bjava\b/i, "coffee"], [/python/i, "snake"], [/mobile|android/i, "phone"], [/version control/i, "branch"],
  [/front-?end/i, "layout"], [/back-?end/i, "server"], [/user experience/i, "tap"], [/interface/i, "brush"], [/\bweb\b/i, "browser"],
  [/data structure|algorithm/i, "tree"], [/\bdata\b.*application/i, "table"], [/\bdata\b/i, "database"],
  [/security|network/i, "lock"], [/cloud/i, "cloud"], [/hardware|operating system/i, "chip"], [/quality|testing/i, "bug"],
  [/project management/i, "board"], [/leadership/i, "flag"], [/business/i, "briefcase"],
  [/script|programming/i, "terminal"], [/software/i, "gear"], [/introduction to it\b/i, "desktop"],
  [/ethics|\blaw\b/i, "scales"], [/politic|government|constitution|history/i, "capitol"], [/geography/i, "globe"], [/science|biology|chemistry|physics/i, "flask"],
  [/health|fitness|wellness/i, "heart"], [/probability|statistics/i, "dice"], [/algebra|math|calculus/i, "math"], [/thinking/i, "puzzle"],
  [/composition|writing|english/i, "pen"], [/communication/i, "speech"], [/orientation/i, "signpost"],
];

export const subjectOf = (name: string): Subject => SUBJECTS.find(([words]) => words.test(name))?.[1] ?? "book";

export interface Goal { what: string; date: string; /** Below 0 when it has gone by. */ days: number }
type GoalEvent = StatusFields & { title: string; date: string };

const TARGET = /🎯|\b(target|OA|PA|assessment|exam|due)\b/i;
const STUDY = /📚|\bstudy\b/i;

/** The next open target on the calendar for a class, or the last one that went by. */
export function goalOf(code: string, events: GoalEvent[], today: string): Goal | null {
  if (!code) return null;
  const targets = events
    .filter((e) => e.title.includes(code) && TARGET.test(e.title) && !STUDY.test(e.title) && isOpen(e))
    .sort((a, b) => a.date.localeCompare(b.date));
  const next = targets.find((e) => e.date >= today) ?? targets.at(-1);
  if (!next) return null;
  const said = next.title.match(/\b(pass|finish|submit|take|start)\b[^:(,]*/i)?.[0].trim();
  const what = said ?? (/\bOA\b|objective/i.test(next.title) ? "take the OA" : /\bPA\b|performance/i.test(next.title) ? "finish the PA" : "due");
  return { what: what[0].toUpperCase() + what.slice(1), date: next.date, days: daysBetween(today, next.date) };
}
