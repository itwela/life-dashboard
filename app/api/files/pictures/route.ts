import { auth } from "@clerk/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { MAX_PICTURES, pack, TYPES } from "@/lib/pictureBundle";

const AT_ONCE = 40;
const refused = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Many of the owner's pictures in one answer, each sent as soon as storage hands it over.
 * One by one, every picture waits for its own trip through the sign-in, Convex and storage.
 */
export async function POST(req: Request) {
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return refused(404);

  const asked: unknown = await req.json().catch(() => null);
  if (!Array.isArray(asked) || asked.length > MAX_PICTURES) return refused(400);
  const files = asked.map((path) => /^(cover|shot-wide|shot-tall)\/([a-z0-9]{1,64})$/.exec(String(path)));
  if (!files.every((f) => f !== null)) return refused(400);

  let found;
  try {
    found = await fetchQuery(api.dashboard.getPictures, { pictures: files.map(([, kind, id]) => ({ kind: kind as "cover" | "shot-wide" | "shot-tall", id })) }, { token });
  } catch {
    return refused(404);
  }

  const queue = found.flatMap((file, at) => (file && TYPES.includes(file.contentType ?? "") ? [{ at, url: file.url, type: file.contentType! }] : []));
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      const next = async () => {
        for (let one = queue.shift(); one; one = queue.shift()) {
          // One that can't be had is left out, and the page asks for it by its own address.
          try {
            const res = await fetch(one.url, { cache: "no-store", signal: req.signal });
            if (res.ok) out.enqueue(pack(one.at, one.type, new Uint8Array(await res.arrayBuffer())));
          } catch {
            if (req.signal.aborted) return;
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, next));
      try { out.close(); } catch { /* The page has gone. */ }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
