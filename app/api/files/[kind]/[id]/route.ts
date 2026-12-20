import { auth } from "@clerk/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";

// Types a browser may show on this site. Everything else downloads, so an uploaded
// page or script can never run here.
const INLINE = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif"];

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/** Streams one of the owner's files. Convex checks the sign-in; the storage link stays on the server. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return notFound();

  let file;
  try {
    file = await fetchQuery(api.dashboard.getFile, { kind, id }, { token });
  } catch {
    return notFound();
  }
  if (!file) return notFound();

  const upstream = await fetch(file.url, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) return notFound();

  const type = (file.contentType ?? "").split(";")[0].trim().toLowerCase();
  const inline = INLINE.includes(type);
  const name = encodeURIComponent(file.name.slice(0, 120)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(upstream.body, {
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
