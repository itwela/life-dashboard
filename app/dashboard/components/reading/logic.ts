import type { Doc, Id } from "@/convex/_generated/dataModel";

export type Book = Doc<"books">;
export type Status = Book["status"];
type Text = Pick<Book, "title" | "author">;

/** Lower case, without accents or punctuation, so two ways of typing a thing compare equal. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** "Deep Water: A Diver's Memoir" is the book Deep Water, with a line under it. */
export function titleOf(title: string): { main: string; sub: string } {
  const at = title.indexOf(":");
  return at < 1 ? { main: title.trim(), sub: "" } : { main: title.slice(0, at).trim(), sub: title.slice(at + 1).trim() };
}

const ORDER: Record<Status, number> = { reading: 0, want_to_read: 1, completed: 2 };

/** What is open, then what is next, then what is done. */
export const ordered = <T extends { status: Status }>(books: T[]): T[] => [...books].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

export function find<T extends Text>(books: T[], query: string): T[] {
  const q = plain(query);
  return q ? books.filter((b) => plain(`${b.title} ${b.author}`).includes(q)) : books;
}

/** What to save when a book changes shelf. Saving replaces the whole book, so everything written about it goes along. */
export const moved = (book: Text & { _id: string; notes?: string }, status: Status) =>
  ({ id: book._id as Id<"books">, title: book.title, author: book.author, status, notes: book.notes });
