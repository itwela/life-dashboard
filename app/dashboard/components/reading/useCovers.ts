import { useEffect, useRef, useState } from "react";
import { askFor, bookKey, groups, matchCovers, PAUSE } from "./covers";
import type { Book } from "./logic";

const KEPT = "dashboard-covers";

/**
 * Real covers from Open Library, only once they have been asked for on this device.
 * What comes back is kept here, so each book is looked up a single time.
 */
export function useCovers(books: Book[]) {
  /** Cover numbers by book. null: never asked for. */
  const [known, setKnown] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    try { setKnown(JSON.parse(localStorage.getItem(KEPT) ?? "null")); } catch { /* Unreadable: the same as never asked. */ }
  }, []);
  const keep = (next: Record<string, number>) => {
    setKnown(next);
    try { localStorage.setItem(KEPT, JSON.stringify(next)); } catch { /* No room: they last until the page is closed. */ }
  };

  const missing = known ? books.filter((b) => !(bookKey(b) in known)) : [];
  useEffect(() => {
    if (!known || failed || missing.length === 0) return;
    const stop = new AbortController();
    const wait = Math.max(0, last.current + PAUSE - Date.now());
    const timer = window.setTimeout(async () => {
      last.current = Date.now();
      const [group] = groups(missing);
      try {
        const res = await fetch(askFor(group), { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!res.ok) throw new Error(String(res.status));
        const { docs } = await res.json();
        keep({ ...known, ...matchCovers(group, docs) });
      } catch {
        if (!stop.signal.aborted) setFailed(true);
      }
    }, wait);
    return () => { stop.abort(); window.clearTimeout(timer); };
    // A new answer, or a new book, is what asks the next question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, failed, missing.length]);

  return {
    on: known !== null,
    failed,
    left: missing.length,
    coverOf: (b: Book) => known?.[bookKey(b)] ?? 0,
    start: () => { setFailed(false); if (!known) keep({}); },
  };
}
