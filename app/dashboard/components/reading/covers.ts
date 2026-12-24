import { plain, titleOf } from "./logic";

interface Text { title: string; author: string }
/** One answer from Open Library. */
interface Found { title: string; author_name?: string[]; cover_i?: number }

/** They ask for one question a second, and for books in groups instead of one by one. */
export const PAUSE = 1100;
const GROUP = 10;

export const bookKey = ({ title, author }: Text) => `${plain(titleOf(title).main)}|${plain(author)}`;

const lastName = (author: string) => plain(author).split(" ").filter((w) => !/^(jr|sr|ii|iii|phd|md)$/.test(w)).at(-1) ?? "";

export function groups<T>(books: T[]): T[][] {
  return Array.from({ length: Math.ceil(books.length / GROUP) }, (_, i) => books.slice(i * GROUP, (i + 1) * GROUP));
}

/** The question for one group of books. It holds their titles and the authors' last names, and nothing else. */
export function askFor(books: Text[]): string {
  const words = (text: string) => text.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();
  const q = books.map((b) => `(title:"${words(titleOf(b.title).main)}" AND author:"${lastName(b.author)}")`).join(" OR ");
  return `https://openlibrary.org/search.json?${new URLSearchParams({ q, fields: "title,author_name,cover_i", sort: "editions", limit: "100" })}`;
}

/** Each book's cover number, or 0 when there is none, which is remembered too. */
export function matchCovers(books: Text[], found: Found[]): Record<string, number> {
  return Object.fromEntries(books.map((book) => {
    const title = plain(titleOf(book.title).main), name = lastName(book.author);
    const near = found
      .filter((f) => f.cover_i && f.author_name?.some((a) => plain(a).split(" ").includes(name)))
      .map((f) => ({ cover: f.cover_i!, full: plain(f.title), main: plain(titleOf(f.title).main) }))
      .filter((f) => ` ${f.full} `.includes(` ${title} `));
    // Best first: the same title, one that starts with it, one that has it somewhere.
    const pick = near.find((f) => f.full === title || f.main === title) ?? near.find((f) => f.full.startsWith(title)) ?? near[0];
    return [bookKey(book), pick?.cover ?? 0];
  }));
}

export const coverUrl = (cover: number, size: "M" | "L" = "L") => `https://covers.openlibrary.org/b/id/${cover}-${size}.jpg`;
