import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { releaseFile } from "./lib/files";

/**
 * Storage links last until their file is deleted, and the old public queries handed
 * them to anyone. This saves each file again under a new id and deletes the original,
 * so links copied before the backend was locked stop working.
 *
 *   npx convex run fileRotation:rotate '{"dryRun":true}'
 *   npx convex run fileRotation:rotate '{"dryRun":false}'
 *
 * Take a copy of the files first.
 */
export const rotate = internalAction({
  args: { dryRun: v.boolean() },
  handler: async (ctx, { dryRun }): Promise<{ files: number; rotated: number; failed: string[]; unattached: number }> => {
    const { attached, unattached } = await ctx.runQuery(internal.fileRotation.inventory, {});
    const failed: string[] = [];
    let rotated = 0;
    for (const file of dryRun ? [] : attached) {
      const blob = await ctx.storage.get(file.storageId);
      if (!blob) {
        failed.push(file.row);
        continue;
      }
      const copy = await ctx.storage.store(new Blob([await blob.arrayBuffer()], { type: file.contentType ?? blob.type }));
      if (await ctx.runMutation(internal.fileRotation.swap, { row: file.row, from: file.storageId, to: copy })) rotated++;
      else failed.push(file.row);
    }
    return { files: attached.length, rotated, failed, unattached };
  },
});

export const inventory = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [docs, files, profiles, stored] = await Promise.all([
      ctx.db.query("documents").collect(),
      ctx.db.query("financeFiles").collect(),
      ctx.db.query("profile").collect(),
      ctx.db.system.query("_storage").collect(),
    ]);
    const meta = new Map(stored.map((s) => [s._id, s]));
    const attached = [
      ...docs.map((d) => ({ row: d._id as string, storageId: d.storageId })),
      ...files.map((f) => ({ row: f._id as string, storageId: f.storageId })),
      ...profiles.flatMap((p) => (p.avatarStorageId ? [{ row: p._id as string, storageId: p.avatarStorageId }] : [])),
    ].map((f) => ({ ...f, contentType: meta.get(f.storageId)?.contentType }));
    const used = new Set<Id<"_storage">>(attached.map((f) => f.storageId));
    return { attached, unattached: stored.filter((s) => !used.has(s._id)).length };
  },
});

/** Point one row at the copy, then drop the original. Only if the copy is identical and the row hasn't moved on. */
export const swap = internalMutation({
  args: { row: v.string(), from: v.id("_storage"), to: v.id("_storage") },
  handler: async (ctx, { row, from, to }): Promise<boolean> => {
    const [before, after] = await Promise.all([ctx.db.system.get(from), ctx.db.system.get(to)]);
    const doc = ctx.db.normalizeId("documents", row);
    const file = ctx.db.normalizeId("financeFiles", row);
    const profile = ctx.db.normalizeId("profile", row);
    const current = doc
      ? (await ctx.db.get(doc))?.storageId
      : file
        ? (await ctx.db.get(file))?.storageId
        : profile
          ? (await ctx.db.get(profile))?.avatarStorageId
          : undefined;
    if (!before || !after || before.sha256 !== after.sha256 || before.size !== after.size || current !== from) {
      if (after) await ctx.storage.delete(to);
      return false;
    }
    if (doc) await ctx.db.patch(doc, { storageId: to });
    else if (file) await ctx.db.patch(file, { storageId: to });
    else if (profile) await ctx.db.patch(profile, { avatarStorageId: to });
    await releaseFile(ctx, from);
    return true;
  },
});
