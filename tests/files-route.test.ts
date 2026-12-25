import { afterEach, beforeEach, expect, test, vi } from "vitest";

const getToken = vi.fn();
const fetchQuery = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ getToken }) }));
vi.mock("convex/nextjs", () => ({ fetchQuery }));
const { GET } = await import("../app/api/files/[kind]/[id]/route");

const upstream = vi.fn();
const get = (headers: Record<string, string> = {}, kind = "record", version = "") =>
  GET(new Request(`https://site.example/api/files/${kind}/1${version}`, { headers }), { params: Promise.resolve({ kind, id: "1" }) });
const file = (name: string, contentType: string | null) => fetchQuery.mockResolvedValue({ url: "https://storage.example/secret", name, contentType });

beforeEach(() => {
  getToken.mockResolvedValue("token");
  file("Diploma", "application/pdf");
  upstream.mockImplementation(async () => new Response("bytes", { headers: { "Content-Length": "5", "Content-Type": "text/html" } }));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

test("no sign-in, a refusal from Convex, and a missing file all look the same", async () => {
  getToken.mockResolvedValueOnce(null);
  expect((await get()).status).toBe(404);
  expect(fetchQuery).not.toHaveBeenCalled();
  fetchQuery.mockRejectedValueOnce(new Error("Not authorized"));
  expect((await get()).status).toBe(404);
  fetchQuery.mockResolvedValueOnce(null);
  expect((await get()).status).toBe(404);
  expect(upstream).not.toHaveBeenCalled();
});

test("passes the sign-in on, and never the storage address", async () => {
  const res = await get();
  expect(fetchQuery.mock.calls[0][2]).toEqual({ token: "token" });
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  expect(JSON.stringify([...res.headers])).not.toContain("storage.example");
  expect(res.headers.get("Content-Type")).toBe("application/pdf");
});

test("the browser may keep a picture for good, but only at an address with a version, and nobody in between may", async () => {
  const kept = async (kind: string, version?: string) => (await get({}, kind, version)).headers.get("Cache-Control");
  for (const kind of ["shot-wide", "shot-tall", "cover", "avatar"]) {
    expect(await kept(kind, "?v=abc")).toBe("private, max-age=31536000, immutable");
    expect(await kept(kind)).toBe("private, no-store");
  }
  for (const kind of ["record", "finance"]) expect(await kept(kind, "?v=abc")).toBe("private, no-store");
});

test("only known types open in the page", async () => {
  for (const type of ["text/html", "image/svg+xml", null]) {
    file("page", type);
    const res = await get();
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment/);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  }
});

test.each([
  ["Resume", "application/msword", "Resume.doc"],
  ["photo.jpeg", "image/jpeg", "photo.jpeg"],
  ["photo", "image/jpeg", "photo.jpg"],
  ["a/b\\c\r\nd.pdf", "application/pdf", "a b c  d.pdf"],
  [`${"a".repeat(119)}😀tail`, "application/pdf", `${"a".repeat(119)}😀.pdf`],
])("names %j sensibly", async (title, type, expected) => {
  file(title, type);
  const header = (await get()).headers.get("Content-Disposition")!;
  expect(decodeURIComponent(header.split("UTF-8''")[1])).toBe(expected);
});

test("a part of a file comes back as that part", async () => {
  upstream.mockResolvedValueOnce(new Response("yte", { status: 206, headers: { "Content-Range": "bytes 1-3/5", "Content-Length": "3", "Accept-Ranges": "bytes" } }));
  const res = await get({ Range: "bytes=1-3" });
  expect([res.status, await res.text()]).toEqual([206, "yte"]);
  expect(["Content-Range", "Content-Length", "Accept-Ranges"].map((h) => res.headers.get(h))).toEqual(["bytes 1-3/5", "3", "bytes"]);
});

test("one range goes through, several do not, and an impossible one says so", async () => {
  await get({ Range: "bytes=0-9" });
  expect(upstream.mock.calls[0][1].headers).toEqual({ Range: "bytes=0-9" });
  for (const Range of ["bytes=0-9,20-29", "bytes=-50", "lines=1-2", "bytes=4-2", "bytes=9007199254740993-9007199254740992"]) {
    await get({ Range });
    expect(upstream.mock.lastCall![1].headers).toEqual({});
  }
  upstream.mockResolvedValueOnce(new Response(null, { status: 416, headers: { "Content-Range": "bytes */5" } }));
  const res = await get({ Range: "bytes=99-" });
  expect([res.status, res.headers.get("Content-Range")]).toEqual([416, "bytes */5"]);
  // What Convex storage really sends for that.
  upstream.mockResolvedValueOnce(new Response("", { status: 206, headers: { "Content-Range": "bytes 99-4/5" } }));
  const odd = await get({ Range: "bytes=99-" });
  expect([odd.status, odd.headers.get("Content-Range")]).toEqual([416, "bytes */5"]);
});
