import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { acceptUpload, releaseFile, type SaveResult } from "./lib/files";
import { ownerAction } from "./lib/owner";

/** Saves a cover with its book. With `found`, only while the book still has none and is still that book. */
export const put = internalMutation({
  args: { id: v.id("books"), file: v.id("_storage"), found: v.optional(v.object({ title: v.string(), author: v.string() })) },
  handler: async (ctx, { id, file, found }): Promise<SaveResult> => {
    const upload = await acceptUpload(ctx, file, "shot");
    if (!upload.ok) return upload;
    const book = await ctx.db.get(id);
    if (!book || (found && (book.coverFile || book.cover !== undefined || book.title !== found.title || book.author !== found.author))) {
      await releaseFile(ctx, file);
      return { ok: false, error: "That cover isn't needed." };
    }
    await ctx.db.patch(id, { coverFile: file });
    if (book.coverFile) await releaseFile(ctx, book.coverFile);
    return { ok: true };
  },
});

/** Keeps the cover Open Library has for a new book, so no device has to wait for theirs again. */
export const keep = ownerAction({
  args: { id: v.id("books"), title: v.string(), author: v.string(), number: v.number() },
  handler: async (ctx, { id, title, author, number }): Promise<boolean> => {
    if (!Number.isInteger(number) || number <= 0) return false;
    const res = await fetch(`https://covers.openlibrary.org/b/id/${number}-L.jpg?default=false`);
    if (!res.ok) return false;
    const file = await ctx.storage.store(new Blob([await res.arrayBuffer()], { type: res.headers.get("Content-Type") ?? "" }));
    return (await ctx.runMutation(internal.covers.put, { id, file, found: { title, author } })).ok;
  },
});
