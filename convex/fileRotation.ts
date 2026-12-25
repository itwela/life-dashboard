import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { releaseFile } from "./lib/files";

// An action holds the whole file in memory. Anything bigger is reported, not touched.
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Storage links last until their file is deleted, and the old public queries handed
 * them to anyone. This saves each file again under a new id and deletes the original,
 * so links copied before the backend was locked stop working.
 *
 * `before` is the time the backend was locked (Date.now()). Files saved after it are
 * skipped, so running it again only picks up what is left.
 *
 *   npx convex run fileRotation:rotate '{"before":<ms>,"dryRun":true}'
 *   npx convex run fileRotation:rotate '{"before":<ms>,"dryRun":false}'
 *
 * Take a copy of the files first. `unattached` counts older files no row uses; they
 * are left alone.
 */
export const rotate = internalAction({
  args: { before: v.number(), dryRun: v.boolean() },
  handler: async (
    ctx,
    { before, dryRun },
  ): Promise<{ files: number; rotated: number; problems: { row: string; why: string }[]; unattached: number }> => {
    const { attached, unattached } = await ctx.runQuery(internal.fileRotation.inventory, { before });
    const problems: { row: string; why: string }[] = [];
    let rotated = 0;
    for (const { row, storageId, size, contentType } of attached) {
      if (size === null) {
        problems.push({ row, why: "the stored file is missing" });
        continue;
      }
      if (size > MAX_BYTES) {
        problems.push({ row, why: "too big to move here" });
        continue;
      }
      if (dryRun) continue;
      try {
        const blob = await ctx.storage.get(storageId);
        if (!blob) throw new Error("could not be read");
        const copy = await ctx.storage.store(new Blob([await blob.arrayBuffer()], { type: contentType ?? blob.type }));
        if (!(await ctx.runMutation(internal.fileRotation.swap, { row, from: storageId, to: copy }))) {
          throw new Error("changed while it was being moved");
        }
        rotated++;
      } catch (e) {
        problems.push({ row, why: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
      }
    }
    return { files: attached.length, rotated, problems, unattached };
  },
});

export const inventory = internalQuery({
  args: { before: v.number() },
  handler: async (ctx, { before }) => {
    const [docs, files, profiles, projects, books, stored] = await Promise.all([
      ctx.db.query("documents").collect(),
      ctx.db.query("financeFiles").collect(),
      ctx.db.query("profile").collect(),
      ctx.db.query("projects").collect(),
      ctx.db.query("books").collect(),
      ctx.db.system.query("_storage").collect(),
    ]);
    const meta = new Map(stored.map((s) => [s._id, s]));
    const all = [
      ...docs.map((d) => ({ row: d._id as string, storageId: d.storageId })),
      ...files.map((f) => ({ row: f._id as string, storageId: f.storageId })),
      ...profiles.flatMap((p) => (p.avatarStorageId ? [{ row: p._id as string, storageId: p.avatarStorageId }] : [])),
      ...projects.flatMap(({ _id, shot }) => (shot ? [shot.wide, shot.tall].map((storageId) => ({ row: _id as string, storageId })) : [])),
      ...books.flatMap((b) => (b.coverFile ? [{ row: b._id as string, storageId: b.coverFile }] : [])),
    ];
    const used = new Set<Id<"_storage">>(all.map((f) => f.storageId));
    return {
      attached: all.flatMap((f) => {
        const m = meta.get(f.storageId);
        return m && m._creationTime >= before ? [] : [{ ...f, size: m?.size ?? null, contentType: m?.contentType }];
      }),
      unattached: stored.filter((s) => s._creationTime < before && !used.has(s._id)).length,
    };
  },
});

/**
 * Point one row at the copy, then drop the original. Safe to repeat: a file that any
 * row uses is never deleted, whatever the arguments.
 */
export const swap = internalMutation({
  args: { row: v.string(), from: v.id("_storage"), to: v.id("_storage") },
  handler: async (ctx, { row, from, to }): Promise<boolean> => {
    if (from === to) return false;
    const doc = ctx.db.normalizeId("documents", row);
    const file = ctx.db.normalizeId("financeFiles", row);
    const profile = ctx.db.normalizeId("profile", row);
    const project = ctx.db.normalizeId("projects", row);
    const book = ctx.db.normalizeId("books", row);
    const shot = project ? (await ctx.db.get(project))?.shot : undefined;
    // A project has two files: this is about the one that is, or already was, moved.
    const side = shot && (shot.wide === from || shot.wide === to) ? "wide" : "tall";
    const current = doc
      ? (await ctx.db.get(doc))?.storageId
      : file
        ? (await ctx.db.get(file))?.storageId
        : profile
          ? (await ctx.db.get(profile))?.avatarStorageId
          : book
            ? (await ctx.db.get(book))?.coverFile
            : shot?.[side];
    const [before, after] = await Promise.all([ctx.db.system.get(from), ctx.db.system.get(to)]);
    if (current === to && after) {
      await releaseFile(ctx, from);
      return true;
    }
    if (!before || !after || before.sha256 !== after.sha256 || before.size !== after.size || current !== from) {
      await releaseFile(ctx, to);
      return false;
    }
    if (doc) await ctx.db.patch(doc, { storageId: to });
    else if (file) await ctx.db.patch(file, { storageId: to });
    else if (profile) await ctx.db.patch(profile, { avatarStorageId: to });
    else if (book) await ctx.db.patch(book, { coverFile: to });
    else if (project && shot) await ctx.db.patch(project, { shot: { ...shot, [side]: to } });
    await releaseFile(ctx, from);
    return true;
  },
});
