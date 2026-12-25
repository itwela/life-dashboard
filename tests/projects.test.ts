import { describe, expect, it } from "vitest";
import { step, turn } from "../app/dashboard/components/progress/logic";
import { ago, moved, ordered } from "../app/dashboard/components/projects/logic";
import { PICTURES, photo, picturesFor, shownFor } from "../app/dashboard/components/projects/pictures";

const project = (_id: string, name: string, description?: string) => ({ _id, name, description });
const subject = (name: string, description?: string) => picturesFor([project("a", name, description)]).get("a")!.id;

describe("moving round the grid with the arrow keys", () => {
  // Ten tiles in rows of four: 0-3, 4-7, 8-9.
  const go = (at: number, key: string) => step(at, key, 4, 10);

  it("goes tile by tile sideways, on to the next row at the end of one", () => {
    expect(go(1, "ArrowRight")).toBe(2);
    expect(go(3, "ArrowRight")).toBe(4);
    expect(go(4, "ArrowLeft")).toBe(3);
  });

  it("goes a row at a time up and down", () => {
    expect(go(1, "ArrowDown")).toBe(5);
    expect(go(5, "ArrowUp")).toBe(1);
  });

  it("stops at the edges", () => {
    expect(go(0, "ArrowLeft")).toBe(0);
    expect(go(9, "ArrowRight")).toBe(9);
    expect(go(2, "ArrowUp")).toBe(2);
    expect(go(9, "ArrowDown")).toBe(9);
    expect(go(8, "ArrowDown")).toBe(8);
  });

  it("lands on the last tile when the row below is short", () => {
    expect(go(7, "ArrowDown")).toBe(9);
  });

  it("jumps to either end", () => {
    expect(go(5, "Home")).toBe(0);
    expect(go(5, "End")).toBe(9);
  });

  it("stays put with nothing to move through", () => {
    expect(step(0, "ArrowRight", 4, 0)).toBe(0);
  });
});

describe("turning through the tabs", () => {
  const tabs = ["all", "active", "paused", "shipped"];
  it("goes both ways and round the ends", () => {
    expect(turn(tabs, "all", 1)).toBe("active");
    expect(turn(tabs, "all", -1)).toBe("shipped");
    expect(turn(tabs, "shipped", 1)).toBe("all");
  });
});

describe("the picture a project gets", () => {
  it("goes by what the project is about", () => {
    expect(subject("Beat Pack Vol. 1", "Instrumentals for artists")).toBe("music");
    expect(subject("Corner Room", "Listening sessions with good speakers")).toBe("listening");
    expect(subject("Plate", "Macro and nutrition tracker")).toBe("meal");
    expect(subject("Grandma's cards", "Handwritten recipes, typed up")).toBe("recipe");
    expect(subject("Next Role", "Job search app")).toBe("job");
    expect(subject("Panes", "Terminal workspace manager")).toBe("code");
    expect(subject("Helper", "Telegram bot")).toBe("robot");
    expect(subject("Acme Technologies", "Contract, twelve weeks")).toBe("company");
    expect(subject("Cousins", "Private family space")).toBe("family");
    expect(subject("Tape", "Trading journal")).toBe("trading");
    expect(subject("Base", "Personal life dashboard")).toBe("dash");
  });

  it("goes by the name before the description", () => {
    expect(subject("Recipe Box", "An app for the family")).toBe("recipe");
  });

  it("reads whole words, so 'fair' is not about AI and 'rapport' is not an app", () => {
    const plain = subject("Fair Rapport");
    expect(["robot", "phone"]).not.toContain(plain);
  });

  it("does not show the same picture twice while there is another that fits", () => {
    const four = ["One", "Two", "Three", "Four"].map((n) => project(n, `${n} beat pack`));
    const ids = [...picturesFor(four).values()].map((p) => p.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("keeps a project's picture when a newer project is added", () => {
    const old = [project("1", "Song kit"), project("2", "Notebook"), project("3", "Family tree")];
    const before = picturesFor(old), after = picturesFor([...old, project("4", "Another song kit")]);
    for (const { _id } of old) expect(after.get(_id)!.id).toBe(before.get(_id)!.id);
  });

  it("always finds one, however many projects there are", () => {
    const many = Array.from({ length: 60 }, (_, i) => project(String(i), `Thing ${i}`));
    expect(picturesFor(many).size).toBe(60);
    expect([...picturesFor(many).values()].every(Boolean)).toBe(true);
  });

  it("shows a project's own picture, uncredited, and leaves everyone else's stock photo alone", () => {
    const list = [project("1", "Song kit"), project("2", "Song shop"), project("3", "Family tree")];
    const own = { wide: "/w", tall: "/t" };
    const before = shownFor(list), after = shownFor([{ ...list[0], picture: own }, list[1], list[2]]);
    expect(after.get("1")).toEqual(own);
    for (const id of ["2", "3"]) expect(after.get(id)).toEqual(before.get(id));
    expect(before.get("1")!.stock!.by).not.toBe("");
  });

  it("names the photographer of every picture", () => {
    for (const p of PICTURES) {
      expect(p.by, p.id).not.toBe("");
      expect(p.page, p.id).toMatch(/^[\w-]{11}$/);
    }
    expect(new Set(PICTURES.map((p) => p.id)).size).toBe(PICTURES.length);
  });

  it("asks for a picture cut to the tile, at twice the size for sharp screens", () => {
    const url = new URL(photo(PICTURES[0], 400, 225));
    expect(url.hostname).toBe("images.unsplash.com");
    expect(url.searchParams.get("w")).toBe("800");
    expect(url.searchParams.get("h")).toBe("450");
    expect(url.searchParams.get("fit")).toBe("crop");
  });
});

describe("a project", () => {
  const p = { _id: "p1", name: "Song kit", description: "Loops", status: "active" as const, revenue: 40, notes: "Ask Sam" };

  it("keeps everything written about it when its status changes", () => {
    expect(moved(p, "shipped")).toEqual({ id: "p1", name: "Song kit", description: "Loops", status: "shipped", revenue: 40, notes: "Ask Sam" });
  });

  it("is listed with what is going now first, and what is done last", () => {
    const list = (["shipped", "paused", "active", "shipped", "active"] as const).map((status, i) => ({ status, i }));
    expect(ordered(list).map((x) => x.i)).toEqual([2, 4, 1, 0, 3]);
  });

  it("says how long ago it was added in plain words", () => {
    const now = new Date(2026, 11, 23, 9).getTime(), day = 86_400_000;
    expect(ago(now - 3_600_000, now)).toBe("Today");
    expect(ago(now - 20 * 3_600_000, now)).toBe("Yesterday");
    expect(ago(now - 5 * day, now)).toBe("5 days ago");
    expect(ago(now - 8 * day, now)).toBe("1 week ago");
    expect(ago(now - 60 * day, now)).toBe("2 months ago");
    expect(ago(now - 800 * day, now)).toBe("2 years ago");
  });
});
