"use client";

import "./progress.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useIsLaptop, useShortcuts } from "@/app/dashboard/os/hooks";
import { step, turn } from "./logic";

export interface Tab { id: string; label: string; count: number }

interface Props<T> {
  /** "photo": wide pictures. "book": upright covers. */
  shape: "photo" | "book";
  /** What the tiles are, for a screen reader: "Projects". */
  name: string;
  tabs: Tab[];
  tab: string;
  onTab: (id: string) => void;
  items: T[];
  picked: T | undefined;
  onPick: (item: T) => void;
  labelOf: (item: T) => string;
  tile: (item: T) => ReactNode;
  /** Enter, or a double click, on the picked tile. */
  onEnter: () => void;
  /** This screen's own letters, on top of the arrows and Q and E. */
  keys: Record<string, () => void>;
  tools: ReactNode;
  foot?: ReactNode;
  empty: ReactNode;
  /** Everything about the picked one. */
  children: ReactNode;
}

/**
 * The game's Progress screen: slanted tabs, a grid of pictures, and the picked one described
 * beside it. On a phone the picked one opens over the grid instead.
 */
export default function Progress<T extends { _id: string }>({ shape, name, tabs, tab, onTab, items, picked, onPick, labelOf, tile, onEnter, keys, tools, foot, empty, children }: Props<T>) {
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const isLaptop = useIsLaptop() === true;
  const [open, setOpen] = useState(false);
  const held = open && !isLaptop && picked !== undefined;
  const at = Math.max(0, items.findIndex((it) => it._id === picked?._id));

  const tileAt = (i: number) => grid.current?.children[i] as HTMLElement | undefined;
  // The picked tile stays in sight when it moves, as it does when a book changes shelf.
  useEffect(() => { if (isLaptop) tileAt(at)?.scrollIntoView({ block: "nearest" }); }, [at, tab, isLaptop]);

  const arrow = (key: string) => () => {
    // An empty tab has no grid to move around in.
    if (!grid.current) return;
    const columns = getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
    const to = step(at, key, columns, items.length);
    if (!items[to]) return;
    onPick(items[to]);
    tileAt(to)?.focus({ preventScroll: true });
  };
  const flip = (by: number) => () => onTab(turn(tabs.map((t) => t.id), tab, by));
  useShortcuts({
    q: flip(-1), e: flip(1), ...keys,
    ...Object.fromEntries(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].map((k) => [k, arrow(k)])),
  }, isLaptop, root);

  // Opened, it takes the focus. Put back, the tile it came from has it again.
  const wasHeld = useRef(false);
  useEffect(() => {
    if (held) back.current?.focus({ preventScroll: true });
    else if (wasHeld.current) tileAt(at)?.focus();
    wasHeld.current = held;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);
  const close = () => setOpen(false);

  return (
    <div className="prg" data-shape={shape} ref={root}>
      <header className="prg-top" inert={held}>
        <div className="prg-tabs">
          <kbd aria-hidden>Q</kbd>
          <nav aria-label={name}>
            {tabs.map((t) => (
              <button type="button" key={t.id} aria-pressed={t.id === tab} onClick={() => onTab(t.id)}><span>{t.label}<em>{t.count}</em></span></button>
            ))}
          </nav>
          <kbd aria-hidden>E</kbd>
        </div>
        <div className="prg-tools">{tools}</div>
      </header>

      <div className="prg-list" inert={held}>
        {items.length === 0 ? <div className="prg-empty">{empty}</div> : (
          <div className="prg-grid" ref={grid}>
            {items.map((item, i) => (
              <button
                type="button" key={item._id} className="prg-tile" aria-label={labelOf(item)} aria-current={i === at || undefined}
                tabIndex={i === at || !isLaptop ? 0 : -1}
                onClick={() => { onPick(item); setOpen(true); }}
                onDoubleClick={isLaptop ? onEnter : undefined}
                onKeyDown={(e) => { if (e.key === "Enter" && isLaptop && i === at) { e.preventDefault(); onEnter(); } }}
              >
                {tile(item)}
              </button>
            ))}
          </div>
        )}
      </div>

      <footer className="prg-foot" inert={held}>
        {items.length > 0 && <p className="prg-count" aria-hidden><b>{at + 1}</b> / {items.length}</p>}
        {foot}
      </footer>

      <section
        className="prg-side" aria-label={picked && labelOf(picked)} data-held={held || undefined}
        {...(held && { role: "dialog", "aria-modal": true, "data-os-dialog": "" })}
        onKeyDown={(e) => { if (held && e.key === "Escape") { e.stopPropagation(); close(); } }}
      >
        <button type="button" className="prg-back" ref={back} onClick={close}><ChevronLeft size={26} aria-hidden />Back</button>
        {picked && children}
      </section>
    </div>
  );
}

/** A thing you can do and the key that does it. Without a keyboard, a small drawing stands in for the key. */
export function Prompt({ label, keyText, icon, onClick, title }: { label: string; keyText?: string; icon: ReactNode; onClick: () => void; title?: string }) {
  return (
    <button type="button" className="prg-prompt" onClick={onClick} title={title} aria-keyshortcuts={keyText === "↵" ? "Enter" : keyText}>
      {label}
      <kbd aria-hidden data-key={keyText !== undefined || undefined}>{keyText !== undefined && <b>{keyText}</b>}{icon}</kbd>
    </button>
  );
}

/** One of a few, in slanted segments like the tabs. */
export function Choice<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: readonly { value: V; label: string }[]; onChange: (value: V) => void }) {
  return (
    <span className="prg-choice" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => o.value !== value && onChange(o.value)}><span>{o.label}</span></button>)}
    </span>
  );
}

/** The white tick on a tile that is done, the same one the school map uses. */
export function DoneMark() {
  return (
    <svg className="prg-mark" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10.2" fill="#fff" stroke="#07080d" strokeWidth="2.2" />
      <path d="M7.2 12.4 10.6 15.8 17 8.7" fill="none" stroke="#07080d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
