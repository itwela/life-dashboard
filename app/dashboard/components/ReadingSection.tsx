"use client";

import { useMemo, useRef, useState } from "react";
import { BookOpen, Bookmark, Check, Pencil, Plus, RotateCw, Search, X } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import AddModal, { FormField, FormInput, FormSelect, FormTextarea } from "./AddModal";
import Progress, { DoneMark, Prompt } from "./progress/Progress";
import HeldBook from "./reading/HeldBook";
import Jacket from "./reading/Jacket";
import { find, moved, ordered, titleOf, type Book, type Status } from "./reading/logic";
import { useCovers } from "./reading/useCovers";
import "./reading/reading.css";

interface Props {
  books: Book[];
  upsertBook: (args: { id?: Id<"books">; title: string; author: string; status: Status; notes?: string }) => Promise<unknown>;
}

const SHELVES = [{ value: "reading", label: "Reading" }, { value: "want_to_read", label: "Up next" }, { value: "completed", label: "Finished" }] as const;
const EMPTY = { title: "", author: "", status: "want_to_read" as Status, notes: "" };
const FAILED = "That didn't save. Try again.";
/** The next thing to do with a book, and where that puts it. */
const NEXT: Record<Status, { label: string; to: Status }> = {
  want_to_read: { label: "Start reading", to: "reading" },
  reading: { label: "Finished it", to: "completed" },
  completed: { label: "Read again", to: "reading" },
};

const day = (ts: number) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function ReadingSection({ books, upsertBook }: Props) {
  const [tab, setTab] = useState<Status | "all">("all");
  const [at, setAt] = useState<string | null>(null);
  const [side, setSide] = useState(0);
  const [query, setQuery] = useState("");
  /** The book being changed, or "new". null: closed. */
  const [editing, setEditing] = useState<Book | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const covers = useCovers(books);
  const held = useRef<HTMLDivElement>(null);

  const all = useMemo(() => find(ordered(books), query), [books, query]);
  const on = (status: Status) => all.filter((b) => b.status === status);
  const items = tab === "all" ? all : on(tab);
  const picked = items.find((b) => b._id === at) ?? items[0];
  const finished = books.filter((b) => b.status === "completed").length;

  const pick = (b: Book) => { setAt(b._id); setSide(0); setError(null); };
  function openEdit(b: Book | "new") {
    setForm(b === "new" ? EMPTY : { title: b.title, author: b.author, status: b.status, notes: b.notes ?? "" });
    setError(null);
    setEditing(b);
  }
  async function save() {
    if (!form.title.trim()) { setError("Give the book a title."); return; }
    try {
      await upsertBook({ id: editing && editing !== "new" ? editing._id : undefined, title: form.title.trim(), author: form.author.trim(), status: form.status, notes: form.notes.trim() || undefined });
      setEditing(null);
    } catch {
      setError(FAILED);
    }
  }
  async function shelve(b: Book, status: Status) {
    // Stay with this book, wherever it goes.
    pick(b);
    try {
      await upsertBook(moved(b, status));
      if (tab !== "all") setTab(status);
    } catch {
      setError(FAILED);
    }
  }

  const next = () => { if (picked) void shelve(picked, NEXT[picked.status].to); };
  const later = () => { if (picked?.status === "reading") void shelve(picked, "want_to_read"); };
  // On a small phone the book can be scrolled away above its own Flip button.
  const flip = () => { setSide((s) => s + 1); held.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };

  return (
    <>
      <Progress
        shape="book" name="Books"
        tabs={[{ id: "all", label: "All", count: all.length }, ...SHELVES.map((s) => ({ id: s.value, label: s.label, count: on(s.value).length }))]}
        tab={tab} onTab={(id) => { setTab(id as Status | "all"); setSide(0); }}
        items={items} picked={picked} onPick={pick}
        labelOf={(b) => `${b.title} by ${b.author}, ${SHELVES.find((s) => s.value === b.status)!.label.toLowerCase()}`}
        tile={(b) => (
          <>
            <Jacket title={b.title} author={b.author} cover={covers.coverOf(b)} />
            {b.status === "completed" && <DoneMark />}
            {b.status === "reading" && <span className="prg-ribbon" />}
          </>
        )}
        onEnter={next}
        keys={{ f: flip, l: later, n: () => openEdit("new") }}
        tools={
          <>
            <label className="prg-find">
              <Search size={16} aria-hidden />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a book" aria-label="Find a book or author" />
              {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear"><X size={16} /></button>}
            </label>
            <Prompt label="Add book" keyText="N" icon={<Plus />} onClick={() => openEdit("new")} />
          </>
        }
        foot={
          <p className="prg-credit" role="status">
            {!covers.on ? <><button type="button" onClick={covers.start}>Get the real covers</button> from Open Library. It sees titles and authors, nothing else.</>
              : covers.failed ? <>Open Library didn&apos;t answer. <button type="button" onClick={covers.start}>Try again</button></>
              : covers.left > 0 ? `Getting covers, ${covers.left} to go`
              : <>Covers from <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer">Open Library</a></>}
          </p>
        }
        empty={query && books.length > 0
          ? <>No {tab === "all" ? "book" : `book here`} matches “{query.trim()}”.{tab !== "all" && all.length > 0 && <button type="button" onClick={() => setTab("all")}>See {all.length} on other shelves</button>}</>
          : tab === "completed" ? "Nothing finished yet. The first one goes here." : tab === "reading" ? "Nothing open right now. Pick one from Up next." : "No books here yet."}
      >
        {picked && (
          <div className="prg-about" key={picked._id}>
            <HeldBook ref={held} book={picked} cover={covers.coverOf(picked)} side={side} onSide={setSide} />
            <h2>{titleOf(picked.title).main}</h2>
            <hr />
            <div className="prg-words">
              <p><strong>{picked.author}</strong></p>
              {titleOf(picked.title).sub && <p>{titleOf(picked.title).sub}</p>}
            </div>
            {error && !editing && <p role="alert" className="prg-error">{error}</p>}
            <dl className="prg-facts">
              {picked.status === "reading" && picked.startDate && <div><dt>Started</dt><dd>{day(picked.startDate)}</dd></div>}
              {picked.status === "completed" && picked.completedDate && <div><dt>Finished</dt><dd>{day(picked.completedDate)}</dd></div>}
              <div><dt>Books finished</dt><dd>{finished}<span> / {books.length}</span></dd></div>
            </dl>
            <div className="prg-prompts">
              <Prompt label="Edit" icon={<Pencil />} onClick={() => openEdit(picked)} />
              <Prompt label="Flip" keyText="F" icon={<RotateCw />} onClick={flip} title="Turn it over for your notes" />
              {picked.status === "reading" && <Prompt label="Later" keyText="L" icon={<Bookmark />} onClick={later} title="Put it back in Up next" />}
              <Prompt label={NEXT[picked.status].label} keyText="↵" icon={picked.status === "reading" ? <Check /> : <BookOpen />} onClick={next} />
            </div>
          </div>
        )}
      </Progress>

      <AddModal title={editing === "new" ? "Add a book" : "Edit book"} open={editing !== null} onClose={() => setEditing(null)} onSubmit={() => void save()} accentColor="">
        <FormField label="Title"><FormInput value={form.title} onChange={(title) => setForm({ ...form, title })} placeholder="e.g. The Richest Man in Babylon" /></FormField>
        <FormField label="Author"><FormInput value={form.author} onChange={(author) => setForm({ ...form, author })} placeholder="e.g. George S. Clason" /></FormField>
        <FormField label="Shelf"><FormSelect value={form.status} onChange={(v) => setForm({ ...form, status: v as Status })} options={[...SHELVES]} /></FormField>
        <FormField label="Notes (optional)"><FormTextarea value={form.notes} onChange={(notes) => setForm({ ...form, notes })} placeholder="What stuck with you. It goes on the back." rows={4} /></FormField>
        {error && <p role="alert" className="prg-error">{error}</p>}
      </AddModal>
    </>
  );
}
