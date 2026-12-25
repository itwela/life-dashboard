import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pack, unpack } from "../lib/pictureBundle";

const getToken = vi.fn();
const fetchQuery = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));
vi.mock("convex/nextjs", () => ({ fetchQuery }));
const { POST } = await import("../app/api/files/pictures/route");

const storage = vi.fn();
const post = (body: unknown) => POST(new Request("https://site.example/api/files/pictures", { method: "POST", body: JSON.stringify(body) }));
const file = (name: string, contentType = "image/webp") => ({ url: `https://storage.example/${name}`, name, contentType });
async function read(body: ReadableStream<Uint8Array>) {
  const got: Record<number, [string, string]> = {};
  const waiting: Promise<void>[] = [];
  await unpack(body, (at, picture) => { waiting.push(picture.text().then((text) => { got[at] = [picture.type, text]; })); });
  await Promise.all(waiting);
  return got;
}
/** The same bytes, handed over in pieces of this size. */
const inPieces = (bytes: Uint8Array, size: number) => new ReadableStream<Uint8Array>({
  start(out) {
    for (let i = 0; i < bytes.length; i += size) out.enqueue(bytes.slice(i, i + size));
    out.close();
  },
});

beforeEach(() => {
  getToken.mockResolvedValue("token");
  storage.mockImplementation(async (url: string) => new Response(`picture ${url.split("/").pop()}`));
  vi.stubGlobal("fetch", storage);
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

test("pictures come out whole however the answer is cut up", async () => {
  const text = (s: string) => new TextEncoder().encode(s);
  const parts = [pack(2, "image/jpeg", text("a long picture")), pack(0, "image/webp", text("")), pack(300, "image/png", text("b"))];
  const all = new Uint8Array(await new Blob(parts).arrayBuffer());
  for (const size of [1, 7, 9, 10, 1000]) {
    expect(await read(inPieces(all, size))).toEqual({ 2: ["image/jpeg", "a long picture"], 0: ["image/webp", ""], 300: ["image/png", "b"] });
  }
  await expect(read(inPieces(all.slice(0, -1), 5))).rejects.toThrow("cut short");
});

test("one request brings them all, and leaves out what isn't there or isn't a picture", async () => {
  fetchQuery.mockResolvedValue([file("a"), null, file("page", "text/html"), file("d", "image/jpeg"), file("gone"), file("down")]);
  storage.mockImplementation(async (url: string) => {
    if (url.endsWith("gone")) return new Response(null, { status: 404 });
    if (url.endsWith("down")) throw new Error("no answer");
    return new Response(`picture ${url.split("/").pop()}`);
  });
  const res = await post(["cover/a1", "cover/b2", "cover/c3", "shot-wide/d4", "shot-tall/e5", "cover/f6"]);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await read(res.body!)).toEqual({ 0: ["image/webp", "picture a"], 3: ["image/jpeg", "picture d"] });
  expect(fetchQuery).toHaveBeenCalledTimes(1);
  expect(fetchQuery.mock.calls[0][1].pictures[3]).toEqual({ kind: "shot-wide", id: "d4" });
  expect(fetchQuery.mock.calls[0][2]).toEqual({ token: "token" });
});

test("no sign-in, a refusal and a bad list get nothing", async () => {
  getToken.mockResolvedValueOnce(null);
  expect((await post(["cover/a1"])).status).toBe(404);
  for (const bad of ["cover/a1", { a: 1 }, ["record/a1"], ["finance/a1"], ["cover/../a1"], [null], Array(401).fill("cover/a1")]) expect((await post(bad)).status).toBe(400);
  expect(fetchQuery).not.toHaveBeenCalled();
  fetchQuery.mockRejectedValueOnce(new Error("locked"));
  expect((await post(["cover/a1"])).status).toBe(404);
  expect(storage).not.toHaveBeenCalled();
});
