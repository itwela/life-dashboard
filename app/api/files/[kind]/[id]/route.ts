import { auth } from "@clerk/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";

// Types a browser may show on this site, and the ending each download gets. Any type
// not marked inline downloads, so an uploaded page or script can never run here.
const TYPES: Record<string, { ext: string; inline: boolean }> = {
  "application/pdf": { ext: "pdf", inline: true },
  "image/png": { ext: "png", inline: true },
  "image/jpeg": { ext: "jpg", inline: true },
  "image/webp": { ext: "webp", inline: true },
  "image/gif": { ext: "gif", inline: true },
  "image/heic": { ext: "heic", inline: true },
  "image/heif": { ext: "heif", inline: true },
  "application/msword": { ext: "doc", inline: false },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", inline: false },
};

const PICTURES = new Set(["shot-wide", "shot-tall", "cover", "avatar", "biz-logo"]);

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

function downloadName(title: string, ext?: string): string {
  // By character, not by code unit: half an emoji cannot be encoded.
  const base = Array.from(title.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim()).slice(0, 120).join("").replace(/[\uD800-\uDFFF]/gu, "") || "file";
  const ending = base.toLowerCase().split(".").pop();
  const hasIt = ending === ext || (ext === "jpg" && ending === "jpeg");
  const name = ext && !hasIt ? `${base}.${ext}` : base;
  return encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Streams one of the owner's files. Convex checks the sign-in on every request. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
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

  // Passing the range through lets a browser jump around a large PDF.
  // One range only: several come back as a multipart body, and no viewer needs that.
  const asked = req.headers.get("Range");
  const [, from, to] = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(asked ?? "") ?? [];
  const range = from && (!to || Number(from) <= Number(to)) ? asked : null;
  const upstream = await fetch(file.url, { cache: "no-store", headers: range ? { Range: range } : {} });
  // Storage can answer a start past the end with an empty 206 and a nonsense range.
  const size = upstream.headers.get("Content-Range")?.split("/")[1];
  if (upstream.status === 416 || (range && size && Number(from) >= Number(size))) {
    return new Response(null, { status: 416, headers: { "Cache-Control": "no-store", ...(size && { "Content-Range": `bytes */${size}` }) } });
  }
  if (!upstream.ok || !upstream.body) return notFound();

  const type = (file.contentType ?? "").split(";")[0].trim().toLowerCase();
  const known = TYPES[type];
  const headers = new Headers({
    "Content-Type": known ? type : "application/octet-stream",
    "Content-Disposition": `${known?.inline ? "inline" : "attachment"}; filename*=UTF-8''${downloadName(file.name, known?.ext)}`,
    // Pictures that show on every visit. Their address carries a version that changes with the file, so the browser can keep them for good.
    "Cache-Control": PICTURES.has(kind) && new URL(req.url).searchParams.has("v") ? "private, max-age=31536000, immutable" : "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const name of ["Content-Length", "Content-Range", "Accept-Ranges"]) {
    const value = upstream.headers.get(name);
    // fetch has already unpacked a compressed body, so its length no longer matches.
    if (value && !(name === "Content-Length" && upstream.headers.has("Content-Encoding"))) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
