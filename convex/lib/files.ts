import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

const MB = 1024 * 1024;
const IMAGES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif"];
const DOCUMENTS = [
  ...IMAGES,
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const RULES = {
  avatar: { types: IMAGES, max: 10 * MB, hint: "Use a PNG, JPEG, WebP, GIF or HEIC photo under 10 MB." },
  shot: { types: ["image/jpeg", "image/png", "image/webp"], max: 2 * MB, hint: "Use a PNG, JPEG or WebP picture under 2 MB." },
  record: { types: DOCUMENTS, max: 25 * MB, hint: "Use a PDF, photo or Word file under 25 MB." },
};

export type SaveResult = { ok: true } | { ok: false; error: string };

async function inUse(ctx: QueryCtx, storageId: Id<"_storage">): Promise<boolean> {
  const [doc, file, profile, project, book, paper, business] = await Promise.all([
    ctx.db.query("documents").filter((q) => q.eq(q.field("storageId"), storageId)).first(),
    ctx.db.query("financeFiles").filter((q) => q.eq(q.field("storageId"), storageId)).first(),
    ctx.db.query("profile").filter((q) => q.eq(q.field("avatarStorageId"), storageId)).first(),
    ctx.db.query("projects").filter((q) => q.or(q.eq(q.field("shot.wide"), storageId), q.eq(q.field("shot.tall"), storageId))).first(),
    ctx.db.query("books").filter((q) => q.eq(q.field("coverFile"), storageId)).first(),
    ctx.db.query("bizPapers").filter((q) => q.eq(q.field("file"), storageId)).first(),
    ctx.db.query("businesses").filter((q) => q.eq(q.field("logo"), storageId)).first(),
  ]);
  return !!(doc || file || profile || project || book || paper || business);
}

/**
 * Check an upload before it is attached to a row. Size and type come from storage,
 * not from what the caller says. A refused file is deleted, so this returns an error
 * instead of throwing: a throw would undo the delete.
 */
export async function acceptUpload(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  kind: keyof typeof RULES,
): Promise<{ ok: true; mimeType: string } | { ok: false; error: string }> {
  const rule = RULES[kind];
  const meta = await ctx.db.system.get(storageId);
  if (!meta) return { ok: false, error: "That upload did not arrive. Try again." };
  // Someone else's row owns this file: refuse it, and leave the file alone.
  if (await inUse(ctx, storageId)) return { ok: false, error: "That file is already saved." };
  const mimeType = (meta.contentType ?? "").split(";")[0].trim().toLowerCase();
  if (!rule.types.includes(mimeType) || meta.size > rule.max) {
    await ctx.storage.delete(storageId);
    return { ok: false, error: rule.hint };
  }
  return { ok: true, mimeType };
}

/** Delete a file once no row points at it. Call after the row is gone or repointed. */
export async function releaseFile(ctx: MutationCtx, storageId: Id<"_storage">): Promise<void> {
  if (await inUse(ctx, storageId)) return;
  if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
}
