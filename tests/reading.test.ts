import { describe, expect, it } from "vitest";
import { askFor, bookKey, coverUrl, groups, matchCovers } from "../app/dashboard/components/reading/covers";
import { find, moved, ordered, titleOf } from "../app/dashboard/components/reading/logic";
import { INKS, jacketOf } from "../app/dashboard/components/reading/jackets";

const book = (title: string, author = "Ann Author", status: "want_to_read" | "reading" | "completed" = "want_to_read", more = {}) =>
  ({ _id: title, title, author, status, ...more });

describe("a book's title", () => {
  it("splits the name from the long line after it", () => {
    expect(titleOf("Deep Water: A Diver's Memoir")).toEqual({ main: "Deep Water", sub: "A Diver's Memoir" });
    expect(titleOf("Walden")).toEqual({ main: "Walden", sub: "" });
  });
  it("only splits once", () => {
    expect(titleOf("One: Two: Three")).toEqual({ main: "One", sub: "Two: Three" });
  });
});

describe("the shelf", () => {
  const books = [book("A", "Zed"), book("B", "Yan", "completed"), book("C", "Xu", "reading"), book("D", "Wu")];

  it("puts what is open first, then what is next, then what is finished", () => {
    expect(ordered(books).map((b) => b.title)).toEqual(["C", "A", "D", "B"]);
  });

  it("finds books by title or author, whatever the case or accents", () => {
    const list = [book("Moby-Dick", "Herman Melville"), book("Les Misérables", "Victor Hugo")];
    expect(find(list, "melVILLE").map((b) => b.title)).toEqual(["Moby-Dick"]);
    expect(find(list, "miserables").map((b) => b.title)).toEqual(["Les Misérables"]);
    expect(find(list, "moby dick").map((b) => b.title)).toEqual(["Moby-Dick"]);
    expect(find(list, "  ")).toHaveLength(2);
    expect(find(list, "nothing")).toHaveLength(0);
  });

  it("keeps the title, author and notes when a book is moved", () => {
    const b = book("Walden", "Henry David Thoreau", "want_to_read", { notes: "Pond" });
    expect(moved(b, "reading")).toEqual({ id: "Walden", title: "Walden", author: "Henry David Thoreau", status: "reading", notes: "Pond" });
  });
});

describe("our own jackets", () => {
  const titles = ["Walden", "Moby-Dick", "The Art of War", "Emma", "Ulysses", "Dracula", "Middlemarch", "Candide", "The Trial", "Persuasion", "Hamlet", "Beowulf"];

  it("gives a book the same jacket every time", () => {
    expect(jacketOf(book("Walden"))).toEqual(jacketOf(book("Walden")));
  });
  it("does not make them all look alike", () => {
    const looks = titles.map((t) => JSON.stringify([jacketOf(book(t)).look, jacketOf(book(t)).ink]));
    expect(new Set(looks).size).toBeGreaterThan(8);
  });
  it("sets long titles smaller", () => {
    expect(jacketOf(book("Emma")).size).toBeGreaterThan(jacketOf(book("The Life and Strange Surprising Adventures of Robinson Crusoe")).size);
  });
  it("never lets one long word run off the jacket", () => {
    // Condensed capitals are under 0.47em wide each; the words have 84% of the width.
    for (const t of ["Autobiography of a Yogi", "Reminiscences", "Internationalization"]) {
      const longest = Math.max(...t.split(" ").map((w) => w.length));
      expect(longest * 0.47 * jacketOf(book(t)).size).toBeLessThanOrEqual(84);
    }
  });
  it("can be read: words stand out from every jacket colour", () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const { base, text } of INKS) {
      const [a, b] = [lum(base), lum(text)].sort((x, y) => y - x);
      expect((a + 0.05) / (b + 0.05), `${text} on ${base}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("looking up real covers", () => {
  const melville = book("Moby Dick: Or, the Whale", "Herman Melville");
  const austen = book("Emma", "Jane Austen Jr.");

  it("asks about a group of books in one go, by title and last name only", () => {
    const url = new URL(askFor([melville, austen]));
    expect(url.origin).toBe("https://openlibrary.org");
    expect(url.searchParams.get("q")).toBe('(title:"moby dick" AND author:"melville") OR (title:"emma" AND author:"austen")');
    expect(url.searchParams.get("fields")).toBe("title,author_name,cover_i");
  });

  it("keeps the groups small enough for one question each", () => {
    const many = Array.from({ length: 23 }, (_, i) => book(`Book ${i}`));
    expect(groups(many).map((g) => g.length)).toEqual([10, 10, 3]);
  });

  it("leaves out anything that could break the question", () => {
    expect(new URL(askFor([book('He said "go" (again)', 'O"Brien')])).searchParams.get("q")).toBe('(title:"he said go again" AND author:"brien")');
  });

  it("takes the cover whose title and author both match", () => {
    const docs = [
      { title: "Moby Dick study guide", author_name: ["Somebody Else"], cover_i: 1 },
      { title: "Moby Dick", author_name: ["Herman Melville"] },
      { title: "Moby Dick; or, the Whale", author_name: ["Herman Melville"], cover_i: 2 },
      { title: "Emma", author_name: ["Jane Austen"], cover_i: 3 },
    ];
    expect(matchCovers([melville, austen], docs)).toEqual({ [bookKey(melville)]: 2, [bookKey(austen)]: 3 });
  });

  it("prefers the exact title over a longer one", () => {
    const docs = [
      { title: "Emma and other stories", author_name: ["Jane Austen"], cover_i: 8 },
      { title: "Emma", author_name: ["Jane Austen"], cover_i: 9 },
    ];
    expect(matchCovers([austen], docs)).toEqual({ [bookKey(austen)]: 9 });
  });

  it("has no address for a book with no cover", () => {
    expect(coverUrl(0)).toBe("");
    expect(coverUrl(12)).toBe("https://covers.openlibrary.org/b/id/12-L.jpg");
  });

  it("remembers when there is none, so it is not asked for again", () => {
    expect(matchCovers([melville], [])).toEqual({ [bookKey(melville)]: 0 });
  });

  it("knows a book by its title and author, however they are typed", () => {
    expect(bookKey(book("MOBY  Dick", "herman melville"))).toBe(bookKey(book("Moby Dick", "Herman Melville")));
    expect(bookKey(book("Compassion", "A. One"))).not.toBe(bookKey(book("Compassion", "B. Two")));
  });
});
