import { useEffect, useRef, useState } from "react";
import { askFor, bookKey, coverUrl, groups, matchCovers, PAUSE } from "./covers";
import type { Book } from "./logic";

const KEPT = "dashboard-covers";

/**
 * Every book's real cover: the one picked for it, or else the one Open Library has.
 * What Open Library says is kept on this device, so each book is looked up a single time.
 */
export function useCovers(books: Book[], keepCover: (book: Pick<Book, "title" | "author"> & { id: Book["_id"]; number: number }) => Promise<unknown>) {
  /** Cover numbers by book. null: not read from this device yet. */
  const [known, setKnown] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(KEPT) ?? "null"); } catch { /* Unreadable: the same as none. */ }
    setKnown(kept ?? {});
  }, []);
  const keep = (next: Record<string, number>) => {
    setKnown(next);
    try { localStorage.setItem(KEPT, JSON.stringify(next)); } catch { /* No room: they last until the page is closed. */ }
  };

  const missing = known ? books.filter((b) => b.cover === undefined && !(bookKey(b) in known)) : [];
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

  // A cover found for a new book is saved with it, one at a time, and then never looked up again on any device.
  const sent = useRef(new Set<string>());
  const found = known ? books.find((b) => b.cover === undefined && known[bookKey(b)] > 0 && !sent.current.has(`${b._id} ${bookKey(b)}`)) : undefined;
  const [, next] = useState(0);
  useEffect(() => {
    if (!found || !known) return;
    sent.current.add(`${found._id} ${bookKey(found)}`);
    // Not saved: it still shows from Open Library, and the next visit tries again.
    keepCover({ id: found._id, title: found.title, author: found.author, number: known[bookKey(found)] }).catch(() => {}).finally(() => next((n) => n + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found?._id, found && bookKey(found)]);

  return {
    failed,
    left: missing.length,
    /** Its cover's address, or "" for our own jacket. */
    coverOf: (b: Book) => b.cover ?? coverUrl(known?.[bookKey(b)] ?? 0),
    again: () => setFailed(false),
  };
}
