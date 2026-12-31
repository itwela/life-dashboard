import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { acceptUpload, releaseFile, type SaveResult } from "./lib/files";
import { standsInFor, formatDollars } from "./bankLogic";
import { asStatus, onBreak } from "./calendarLogic";
import { lockScreenQuery, ownerMutation, ownerQuery, requireOpen } from "./lib/owner";
import { checkCount, checkDay, checkLink, checkNumber, checkText, checkWeekdays, NOTES } from "./lib/validate";

// A storage link works for anyone, until the file is deleted. So lists return an
// address on this site that checks the sign-in every time (app/api/files) and only
// that route calls getFile for the real link. Pictures also come many at a time (getPictures).

// ─── Queries ───────────────────────────────────────────────────────────────

export const getAccounts = ownerQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("accounts").collect()).filter((a) => !a.removedAt),
});

export const getTransactions = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("transactions")
      .withIndex("by_date")
      .order("desc")
      .take(30);
  },
});

export const getFinanceFiles = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const files = await ctx.db
      .query("financeFiles")
      .withIndex("by_added")
      .order("desc")
      .collect();
    return files.map(({ storageId: _file, ...f }) => ({ ...f, url: `/api/files/finance/${f._id}` }));
  },
});

export const getCourses = ownerQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("courses").collect();
  },
});

export const getSchoolProgress = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const doc = await ctx.db.query("schoolProgress").first();
    return doc;
  },
});

export const getBooks = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const books = await ctx.db.query("books").collect();
    return books.map(({ coverFile, ...b }) => (coverFile ? { ...b, cover: `/api/files/cover/${b._id}?v=${coverFile.slice(-8)}` } : b));
  },
});

export const getWorkouts = ownerQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("workouts")
      .withIndex("by_date")
      .order("desc")
      .take(30);
  },
});

/** All of them, for the connected AIs. The page only shows the newest. */
export const getAllWorkouts = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("workouts").withIndex("by_date").order("desc").collect(),
});

export const getWorkoutSchedule = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const doc = await ctx.db.query("workoutSchedule").first();
    return doc?.scheduleDays ?? [0, 2, 4, 5]; // default Sun, Tue, Thu, Fri
  },
});

export const getWorkoutMissedDays = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db.query("workoutMissedDays").collect();
    return docs.map((d) => d.date);
  },
});

export const getContentPosts = ownerQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("contentPosts").collect();
  },
});

export const getProjects = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const projects = await ctx.db.query("projects").collect();
    return projects.map(({ shot, ...p }) => {
      if (!shot) return p;
      const url = (side: "wide" | "tall") => `/api/files/shot-${side}/${p._id}?v=${shot[side].slice(-8)}`;
      return { ...p, picture: { wide: url("wide"), tall: url("tall") } };
    });
  },
});

// ─── Internal (AI finance dump) ─────────────────────────────────────────────

type Account = { type?: string; investmentType?: string };

/**
 * Saves balances the assistant was told. It updates an account only on an exact match, or
 * on a name only one account has. If it could be the same account, it asks and saves nothing.
 */
export const upsertAccountsFromDump = internalMutation({
  args: {
    accounts: v.array(
      v.object({
        name: v.string(),
        type: v.optional(v.union(
          v.literal("checking"),
          v.literal("savings"),
          v.literal("investment"),
          v.literal("debt"),
          v.literal("other")
        )),
        balance: v.number(),
        investmentType: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, { accounts: toUpsert }) => {
    checkCount(toUpsert, "accounts", 50);
    for (const a of toUpsert) {
      checkText(a.name, "Account name");
      checkNumber(a.balance, "Balance");
    }
    const now = Date.now();
    // One line per account, with the old balance, so an overwrite is never silent.
    const changes: string[] = [];
    const rows = (await ctx.db.query("accounts").collect()).filter((a) => !a.removedAt);
    const connected = (await ctx.db.query("bankLink").first())?.accounts ?? [];
    const key = (name: string) => name.trim().toLowerCase();
    // One spelling for a kind, however it was saved: "401(k)", "401K" and "401k" are one.
    const kindOf = (a: Account) => {
      const kind = a.type === "investment" ? a.investmentType?.trim().toLowerCase().replace("401(k)", "401k") : undefined;
      return kind || undefined;
    };
    const label = (a: Account) => kindOf(a) ?? a.type ?? "no type";
    const same = (a: Account, b: Account) => a.type === b.type && kindOf(a) === kindOf(b);
    // How much is known: nothing, "other", an investment, an investment of "other" kind, all of it.
    const detail = (a: Account) =>
      !a.type ? 0 : a.type === "other" ? 1 : a.type !== "investment" ? 4 : !kindOf(a) ? 2 : kindOf(a) === "other" ? 3 : 4;
    const couldBeSame = (a: Account, b: Account) =>
      !same(a, b) && (Math.min(detail(a), detail(b)) < 2 || (a.type === b.type && Math.min(detail(a), detail(b)) < 4));

    // Every decision is made against the accounts as they were, so the order said in does not matter.
    // The same account said twice is one account, with every amount it was given.
    const groups: { said: (typeof toUpsert)[number]; amounts: number[] }[] = [];
    for (const said of toUpsert) {
      const group = groups.find((g) => key(g.said.name) === key(said.name) && same(g.said, said));
      if (group) group.amounts.push(said.balance);
      else groups.push({ said, amounts: [said.balance] });
    }
    for (const { said, amounts } of groups) {
      const { name, type, balance, investmentType } = said;
      const all = [...new Set(amounts)];
      const skip = (why: string) => changes.push(`I didn't save ${all.map(formatDollars).join(" or ")} for ${name.trim()}. ${why}`);
      if (all.length > 1) {
        skip("You gave both. Say which is right.");
        continue;
      }
      if (standsInFor(said, connected)) {
        skip("That one is connected, so its balance comes straight from the bank.");
        continue;
      }
      // A stated kind, even "other", is clear enough on its own.
      const clearer = detail(said) < 3 && toUpsert.find((x) => key(x.name) === key(name) && couldBeSame(x, said) && detail(x) > detail(said));
      if (clearer) {
        skip(`You also gave ${clearer.name.trim()} (${label(clearer)}). Say which account this one is.`);
        continue;
      }
      const named = rows.filter((r) => key(r.name) === key(name));
      // A bare name is enough when only one account has it. Otherwise the type has to match.
      const matches = type ? named.filter((r) => same(r, said)) : named;
      // Unless the kind was said (even "other"), another account it could also be means asking, even beside an exact match.
      const alsoCould = detail(said) < 3 && named.some((r) => !matches.includes(r) && couldBeSame(r, said));
      if (matches.length > 1 || alsoCould || (!matches.length && named.some((r) => couldBeSame(r, said)))) {
        skip(`You already have ${named[0].name} saved as ${named.map(label).join(", ")}. Say which one it is, or change it in Finances.`);
        continue;
      }
      const [existing] = matches;
      if ((existing ?? said).type === "debt" && balance < 0) {
        skip("A debt is what you owe, so it can't be below zero.");
        continue;
      }
      if (existing) {
        await ctx.db.patch(existing._id, { balance, updatedAt: now });
        changes.push(`Updated ${existing.name} (${label(existing)}): ${formatDollars(existing.balance)} to ${formatDollars(balance)}`);
      } else {
        const row = { name: name.trim(), type: type ?? ("other" as const), balance, ...(investmentType != null && { investmentType }) };
        await ctx.db.insert("accounts", { ...row, updatedAt: now });
        changes.push(`Added ${row.name} (${label(row)}): ${formatDollars(balance)}`);
      }
    }
    return changes;
  },
});

// ─── Mutations ─────────────────────────────────────────────────────────────

export const generateUploadUrl = ownerMutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

// ── Profile avatar (uploadable, circular crop transform) ──
export const getProfile = lockScreenQuery({
  args: {},
  handler: async (ctx) => {
    const p = await ctx.db.query("profile").first();
    if (!p) return null;
    const { avatarStorageId, ...rest } = p;
    // The tail of the id changes with the photo, so a new one is not served from cache.
    return { ...rest, avatarUrl: avatarStorageId ? `/api/files/avatar/${p._id}?v=${avatarStorageId.slice(-8)}` : null };
  },
});

/** For the file route only: where a file lives and what it really is. The lock screen shows his photo, and nothing else. */
/** Where one of his files is, and what it is called. */
async function findFile(ctx: QueryCtx, kind: string, id: string) {
  let storageId = null;
  let name = "file";
  if (kind === "record") {
    const key = ctx.db.normalizeId("documents", id);
    const row = key && (await ctx.db.get(key));
    if (row) [storageId, name] = [row.storageId, row.title];
  } else if (kind === "finance") {
    const key = ctx.db.normalizeId("financeFiles", id);
    const row = key && (await ctx.db.get(key));
    if (row) [storageId, name] = [row.storageId, row.name];
  } else if (kind === "avatar") {
    const key = ctx.db.normalizeId("profile", id);
    const row = key && (await ctx.db.get(key));
    if (row?.avatarStorageId) [storageId, name] = [row.avatarStorageId, "avatar"];
  } else if (kind === "shot-wide" || kind === "shot-tall") {
    const key = ctx.db.normalizeId("projects", id);
    const row = key && (await ctx.db.get(key));
    if (row?.shot) [storageId, name] = [kind === "shot-wide" ? row.shot.wide : row.shot.tall, row.name];
  } else if (kind === "cover") {
    const key = ctx.db.normalizeId("books", id);
    const row = key && (await ctx.db.get(key));
    if (row?.coverFile) [storageId, name] = [row.coverFile, row.title];
  } else if (kind === "biz-paper") {
    const key = ctx.db.normalizeId("bizPapers", id);
    const row = key && (await ctx.db.get(key));
    if (row?.file) [storageId, name] = [row.file, row.title];
  } else if (kind === "biz-logo") {
    const key = ctx.db.normalizeId("businesses", id);
    const row = key && (await ctx.db.get(key));
    if (row?.logo) [storageId, name] = [row.logo, row.name];
  }
  if (!storageId) return null;
  const [url, meta] = await Promise.all([ctx.storage.getUrl(storageId), ctx.db.system.get(storageId)]);
  return url ? { url, name, contentType: meta?.contentType ?? null } : null;
}

export const getFile = lockScreenQuery({
  args: { kind: v.string(), id: v.string() },
  handler: async (ctx, { kind, id }) => {
    if (kind !== "avatar") await requireOpen(ctx);
    return await findFile(ctx, kind, id);
  },
});

/** Many pictures at once, in the order asked for. Only pictures: papers go one at a time through getFile. */
export const getPictures = ownerQuery({
  args: { pictures: v.array(v.object({ kind: v.union(v.literal("cover"), v.literal("shot-wide"), v.literal("shot-tall")), id: v.string() })) },
  handler: async (ctx, { pictures }) => {
    if (pictures.length > 400) throw new ConvexError("Too many pictures.");
    return await Promise.all(pictures.map(({ kind, id }) => findFile(ctx, kind, id)));
  },
});

function checkCrop(a: { scale: number; tx: number; ty: number }) {
  checkNumber(a.scale, "Zoom", 0.1, 20);
  checkNumber(a.tx, "Position", -1000, 1000);
  checkNumber(a.ty, "Position", -1000, 1000);
}

export const setAvatar = ownerMutation({
  args: { avatarStorageId: v.id("_storage"), scale: v.number(), tx: v.number(), ty: v.number() },
  handler: async (ctx, { avatarStorageId, scale, tx, ty }): Promise<SaveResult> => {
    checkCrop({ scale, tx, ty });
    const file = await acceptUpload(ctx, avatarStorageId, "avatar");
    if (!file.ok) return file;
    const p = await ctx.db.query("profile").first();
    if (p) {
      await ctx.db.patch(p._id, { avatarStorageId, scale, tx, ty });
      if (p.avatarStorageId) await releaseFile(ctx, p.avatarStorageId);
    } else {
      await ctx.db.insert("profile", { avatarStorageId, scale, tx, ty });
    }
    return { ok: true };
  },
});

export const updateAvatarTransform = ownerMutation({
  args: { scale: v.number(), tx: v.number(), ty: v.number() },
  handler: async (ctx, { scale, tx, ty }) => {
    checkCrop({ scale, tx, ty });
    const p = await ctx.db.query("profile").first();
    if (p) await ctx.db.patch(p._id, { scale, tx, ty });
  },
});

// ── Records / documents (diploma, certs, IDs — personal record vault) ──
export const getDocuments = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db.query("documents").withIndex("by_added").order("desc").collect();
    return docs.map(({ storageId: _file, ...d }) => ({ ...d, url: `/api/files/record/${d._id}` }));
  },
});

export const saveDocument = ownerMutation({
  args: {
    title: v.string(),
    category: v.optional(v.string()),
    storageId: v.id("_storage"),
    note: v.optional(v.string()),
    issuedDate: v.optional(v.string()),
  },
  handler: async (ctx, { title, category, storageId, note, issuedDate }): Promise<SaveResult> => {
    checkText(title, "Title");
    checkText(category, "Category");
    checkText(note, "Note", NOTES);
    checkDay(issuedDate, "Date received");
    const file = await acceptUpload(ctx, storageId, "record");
    if (!file.ok) return file;
    await ctx.db.insert("documents", {
      title, category, storageId, note, issuedDate, mimeType: file.mimeType, addedAt: Date.now(),
    });
    return { ok: true };
  },
});

export const updateDocument = ownerMutation({
  args: {
    id: v.id("documents"),
    title: v.optional(v.string()),
    category: v.optional(v.string()),
    issuedDate: v.optional(v.string()),
  },
  handler: async (ctx, { id, title, category, issuedDate }) => {
    checkText(title, "Title");
    checkText(category, "Category");
    checkDay(issuedDate, "Date received");
    await ctx.db.patch(id, {
      ...(title !== undefined && { title }),
      ...(category !== undefined && { category }),
      ...(issuedDate !== undefined && { issuedDate }),
    });
  },
});

export const deleteDocument = ownerMutation({
  args: { id: v.id("documents") },
  handler: async (ctx, { id }) => {
    const doc = await ctx.db.get(id);
    if (doc) {
      await ctx.db.delete(id);
      await releaseFile(ctx, doc.storageId);
    }
  },
});

export const saveFinanceFile = ownerMutation({
  args: {
    name: v.string(),
    storageId: v.id("_storage"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { name, storageId, notes }): Promise<SaveResult> => {
    checkText(name, "Name");
    checkText(notes, "Notes", NOTES);
    const file = await acceptUpload(ctx, storageId, "record");
    if (!file.ok) return file;
    await ctx.db.insert("financeFiles", { name, storageId, addedAt: Date.now(), notes });
    return { ok: true };
  },
});

export const deleteFinanceFile = ownerMutation({
  args: { id: v.id("financeFiles") },
  handler: async (ctx, { id }) => {
    const doc = await ctx.db.get(id);
    if (doc) {
      await ctx.db.delete(id);
      await releaseFile(ctx, doc.storageId);
    }
  },
});

export const upsertAccount = ownerMutation({
  args: {
    id: v.optional(v.id("accounts")),
    name: v.string(),
    type: v.union(
      v.literal("checking"),
      v.literal("savings"),
      v.literal("investment"),
      v.literal("debt"),
      v.literal("other")
    ),
    // Left out on an edit that didn't touch it, so a rename sent late (say, from a tab that was
    // offline) can't put back a balance the assistant has changed since.
    balance: v.optional(v.number()),
    // The balance the edit started from. If it has changed since (the assistant, another
    // device), the edit is refused with the new balance instead of quietly replacing it.
    expectedBalance: v.optional(v.number()),
    investmentType: v.optional(v.string()),
  },
  handler: async (ctx, { id, name, type, balance, expectedBalance, investmentType }) => {
    checkText(name, "Account name");
    checkText(investmentType, "Investment type");
    if (balance !== undefined) checkNumber(balance, "Balance");
    const now = Date.now();
    const kind = investmentType != null ? { investmentType } : {};
    if (id) {
      const row = await ctx.db.get(id);
      if (!row || row.removedAt) throw new ConvexError({ gone: true });
      // A balance for an existing account must say what it replaces, so no page (an old one still
      // open, say) can quietly write over a newer balance.
      if (balance !== undefined && expectedBalance === undefined) throw new Error("Say which balance this replaces.");
      if (balance !== undefined && row.balance !== expectedBalance) {
        throw new ConvexError({ changed: true, balance: row.balance });
      }
      // An account that is no longer an investment keeps no investment kind.
      const kindNow = type === "investment" ? kind : { investmentType: undefined };
      await ctx.db.patch(id, { name, type, updatedAt: now, ...(balance !== undefined && { balance }), ...kindNow });
    } else {
      if (balance === undefined) throw new Error("A new account needs a balance.");
      return await ctx.db.insert("accounts", { name, type, balance, updatedAt: now, ...kind });
    }
  },
});

/** Takes an account off the dashboard, or puts it back. Nothing is deleted. */
export const setAccountRemoved = ownerMutation({
  args: { id: v.id("accounts"), removed: v.boolean() },
  handler: async (ctx, { id, removed }) => {
    if (await ctx.db.get(id)) await ctx.db.patch(id, { removedAt: removed ? Date.now() : undefined });
  },
});

export const addTransaction = ownerMutation({
  args: {
    label: v.string(),
    amount: v.number(),
    type: v.union(v.literal("income"), v.literal("expense")),
    category: v.string(),
  },
  handler: async (ctx, { label, amount, type, category }) => {
    checkText(label, "Label");
    checkText(category, "Category");
    checkNumber(amount, "Amount");
    await ctx.db.insert("transactions", {
      label,
      amount,
      type,
      category,
      date: Date.now(),
    });
  },
});

/** The day something was started or finished. It follows the status, unless it is given: undoing a change puts the old one back that way, and null means there was none. */
const dateArg = v.optional(v.union(v.null(), v.number()));
const dateOr = (given: number | null | undefined, otherwise: number | undefined) => (given === undefined ? otherwise : given ?? undefined);
const checkDates = (dates: Record<string, number | null | undefined>) => {
  for (const at of Object.values(dates)) checkNumber(at ?? undefined, "Date", 0, 8.64e15);
};

export const upsertCourse = ownerMutation({
  args: {
    id: v.optional(v.id("courses")),
    name: v.string(),
    creditUnits: v.number(),
    status: v.union(
      v.literal("not_started"),
      v.literal("in_progress"),
      v.literal("completed")
    ),
    notes: v.optional(v.string()),
    startDate: dateArg,
    completedDate: dateArg,
  },
  handler: async (ctx, { id, name, creditUnits, status, notes, ...dates }) => {
    checkText(name, "Course name");
    checkText(notes, "Notes", NOTES);
    checkDates(dates);
    checkNumber(creditUnits, "Credit units", 0, 1000);
    const now = Date.now();
    if (id) {
      const existing = await ctx.db.get(id);
      const completedDate =
        dateOr(dates.completedDate, status === "completed" && existing?.status !== "completed" ? now : existing?.completedDate);
      const startDate =
        dateOr(dates.startDate, status === "in_progress" && existing?.status === "not_started" ? now : existing?.startDate);
      await ctx.db.patch(id, { name, creditUnits, status, notes, completedDate, startDate });
      return id;
    } else {
      return await ctx.db.insert("courses", {
        name,
        creditUnits,
        status,
        notes,
        startDate: dateOr(dates.startDate, status === "in_progress" ? now : undefined),
        completedDate: dateOr(dates.completedDate, status === "completed" ? now : undefined),
      });
    }
  },
});

export const setSchoolProgress = ownerMutation({
  args: {
    totalCU: v.number(),
    earnedCU: v.number(),
    activeCount: v.number(),
    termsCompleted: v.number(),
    termsTotal: v.number(),
  },
  handler: async (ctx, { totalCU, earnedCU, activeCount, termsCompleted, termsTotal }) => {
    for (const n of [totalCU, earnedCU, activeCount, termsCompleted, termsTotal]) checkNumber(n, "Progress", 0, 10_000);
    const now = Date.now();
    const existing = await ctx.db.query("schoolProgress").first();
    const data = { totalCU, earnedCU, activeCount, termsCompleted, termsTotal, updatedAt: now };
    if (existing) {
      await ctx.db.patch(existing._id, data);
    } else {
      await ctx.db.insert("schoolProgress", data);
    }
  },
});

/** Where a cover can come from. Pictures are only ever loaded from these. */
const COVERS = /^https:\/\/(covers\.openlibrary\.org|is\d+-ssl\.mzstatic\.com)\/[^\s"'()\\]+$/;

/** Sets the covers picked for some books, from the terminal. "" keeps our own jacket. */
export const setCovers = internalMutation({
  args: { covers: v.array(v.object({ id: v.id("books"), cover: v.string() })) },
  handler: async (ctx, { covers }) => {
    for (const { id, cover } of covers) {
      if (cover && !COVERS.test(cover)) throw new Error(`Not a cover address: ${cover}`);
      await ctx.db.patch(id, { cover });
    }
    return covers.length;
  },
});

export const upsertBook = ownerMutation({
  args: {
    id: v.optional(v.id("books")),
    title: v.string(),
    author: v.string(),
    status: v.union(
      v.literal("want_to_read"),
      v.literal("reading"),
      v.literal("completed")
    ),
    notes: v.optional(v.string()),
    startDate: dateArg,
    completedDate: dateArg,
  },
  handler: async (ctx, { id, title, author, status, notes, ...dates }) => {
    checkText(title, "Title");
    checkText(author, "Author");
    checkText(notes, "Notes", NOTES);
    checkDates(dates);
    const now = Date.now();
    if (id) {
      const existing = await ctx.db.get(id);
      const completedDate =
        dateOr(dates.completedDate, status === "completed" && existing?.status !== "completed" ? now : existing?.completedDate);
      const startDate =
        dateOr(dates.startDate, status === "reading" && existing?.status === "want_to_read" ? now : existing?.startDate);
      // A picked cover belongs to the book it was picked for.
      const same = existing?.title === title && existing.author === author;
      await ctx.db.patch(id, { title, author, status, notes, completedDate, startDate, ...(!same && { cover: undefined, coverFile: undefined }) });
      if (!same && existing?.coverFile) await releaseFile(ctx, existing.coverFile);
      return id;
    } else {
      return await ctx.db.insert("books", {
        title,
        author,
        status,
        notes,
        startDate: dateOr(dates.startDate, status === "reading" ? now : undefined),
        completedDate: dateOr(dates.completedDate, status === "completed" ? now : undefined),
      });
    }
  },
});

// ─── Todos (dashboard is the source of truth) ───────────────────────────────

export const getTodos = ownerQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("todos").withIndex("by_order").collect();
  },
});

export const toggleTodo = ownerMutation({
  args: { id: v.id("todos"), done: v.boolean() },
  handler: async (ctx, { id, done }) => {
    await ctx.db.patch(id, { done, completedAt: done ? Date.now() : undefined });
  },
});

export const addTodo = internalMutation({
  args: { text: v.string(), category: v.string() },
  handler: async (ctx, { text, category }) => {
    checkText(text, "To-do", NOTES);
    checkText(category, "Category");
    const all = await ctx.db.query("todos").withIndex("by_order").collect();
    const maxOrder = all.reduce((m, t) => Math.max(m, t.order), -1);
    await ctx.db.insert("todos", { text, category, done: false, order: maxOrder + 1 });
  },
});

/**
 * Update a single todo. Omitted fields are left unchanged.
 * CLI: npm run -s dash -- dashboard:updateTodo '{"id":"<todos id>","text":"New text","category":"Work","done":false}'
 */
export const updateTodo = ownerMutation({
  args: {
    id: v.id("todos"),
    text: v.optional(v.string()),
    category: v.optional(v.string()),
    done: v.optional(v.boolean()),
    completedAt: dateArg,
  },
  handler: async (ctx, { id, text, category, done, completedAt }) => {
    checkText(text, "To-do", NOTES);
    checkText(category, "Category");
    checkDates({ completedAt });
    const patch: { text?: string; category?: string; done?: boolean; completedAt?: number } = {};
    if (text !== undefined) {
      const trimmed = text.trim();
      if (!trimmed) throw new Error("Todo text cannot be empty");
      patch.text = trimmed;
    }
    if (category !== undefined) {
      const trimmed = category.trim();
      if (!trimmed) throw new Error("Category cannot be empty");
      patch.category = trimmed;
    }
    if (done !== undefined) {
      patch.done = done;
      patch.completedAt = done ? dateOr(completedAt, Date.now()) : undefined;
    }
    if (Object.keys(patch).length === 0) return;
    await ctx.db.patch(id, patch);
  },
});

/**
 * Delete a single todo. The rest of the list is left alone.
 * CLI: npm run -s dash -- dashboard:deleteTodo '{"id":"<todos id>"}'
 */
export const deleteTodo = ownerMutation({
  args: { id: v.id("todos") },
  handler: async (ctx, { id }) => {
    const existing = await ctx.db.get(id);
    if (existing) await ctx.db.delete(id);
  },
});

// Persist a new ordering: order = index in the provided id list
export const reorderTodos = ownerMutation({
  args: { ids: v.array(v.id("todos")) },
  handler: async (ctx, { ids }) => {
    checkCount(ids, "to-dos", 2000);
    for (let i = 0; i < ids.length; i++) {
      await ctx.db.patch(ids[i], { order: i });
    }
  },
});

export const logWorkout = ownerMutation({
  args: {
    exerciseType: v.string(),
    duration: v.number(),
    notes: v.optional(v.string()),
    date: v.optional(v.number()),
  },
  handler: async (ctx, { exerciseType, duration, notes, date }) => {
    checkText(exerciseType, "Workout");
    checkText(notes, "Notes", NOTES);
    checkNumber(duration, "Duration", 0, 10_000);
    checkNumber(date, "Date", 0, 8.64e15);
    const ts = date ?? Date.now();
    return await ctx.db.insert("workouts", {
      date: ts,
      exerciseType,
      duration,
      notes,
    });
  },
});

/**
 * Puts one saved workout right. Anything left out stays as it is, and empty notes clear them.
 * CLI: npx convex run dashboard:updateWorkout '{"id":"<workouts id>","date":1767200400000}'
 */
export const updateWorkout = internalMutation({
  args: {
    id: v.id("workouts"),
    exerciseType: v.optional(v.string()),
    duration: v.optional(v.number()),
    notes: v.optional(v.string()),
    date: v.optional(v.number()),
  },
  handler: async (ctx, { id, exerciseType, duration, notes, date }) => {
    checkText(exerciseType, "Workout");
    checkText(notes, "Notes", NOTES);
    checkNumber(duration, "Duration", 0, 10_000);
    checkNumber(date, "Date", 0, 8.64e15);
    if (exerciseType !== undefined && !exerciseType.trim()) throw new Error("A workout needs a name");
    if (!(await ctx.db.get(id))) throw new Error("That workout is gone");
    await ctx.db.patch(id, {
      ...(exerciseType !== undefined && { exerciseType: exerciseType.trim() }),
      ...(duration !== undefined && { duration }),
      ...(notes !== undefined && { notes: notes.trim() || undefined }),
      ...(date !== undefined && { date }),
    });
  },
});

export const setWorkoutSchedule = internalMutation({
  args: {
    scheduleDays: v.array(v.number()),
  },
  handler: async (ctx, { scheduleDays }) => {
    checkWeekdays(scheduleDays);
    const existing = await ctx.db.query("workoutSchedule").first();
    const data = { scheduleDays, updatedAt: Date.now() };
    if (existing) {
      await ctx.db.patch(existing._id, data);
    } else {
      await ctx.db.insert("workoutSchedule", data);
    }
  },
});

export const addMissedDay = ownerMutation({
  args: { date: v.number() },
  handler: async (ctx, { date }) => {
    checkNumber(date, "Date", 0, 8.64e15);
    const existing = await ctx.db
      .query("workoutMissedDays")
      .withIndex("by_date", (q) => q.eq("date", date))
      .first();
    if (!existing) await ctx.db.insert("workoutMissedDays", { date });
  },
});

export const removeMissedDay = ownerMutation({
  args: { date: v.number() },
  handler: async (ctx, { date }) => {
    const doc = await ctx.db
      .query("workoutMissedDays")
      .withIndex("by_date", (q) => q.eq("date", date))
      .first();
    if (doc) await ctx.db.delete(doc._id);
  },
});

export const addContentPost = ownerMutation({
  args: {
    title: v.string(),
    platform: v.string(),
    type: v.union(
      v.literal("beat"),
      v.literal("video"),
      v.literal("article"),
      v.literal("other")
    ),
    status: v.union(
      v.literal("idea"),
      v.literal("in_progress"),
      v.literal("published")
    ),
  },
  handler: async (ctx, { title, platform, type, status }) => {
    checkText(title, "Title");
    checkText(platform, "Platform");
    await ctx.db.insert("contentPosts", {
      title,
      platform,
      type,
      status,
      publishedDate: status === "published" ? Date.now() : undefined,
    });
  },
});

export const updateContentPost = ownerMutation({
  args: {
    id: v.id("contentPosts"),
    status: v.union(
      v.literal("idea"),
      v.literal("in_progress"),
      v.literal("published")
    ),
    publishedDate: v.optional(v.number()),
    title: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { id, status, publishedDate, title, notes }) => {
    checkText(title, "Title");
    checkText(notes, "Notes", NOTES);
    checkNumber(publishedDate, "Date", 0, 8.64e15);
    await ctx.db.patch(id, {
      status,
      publishedDate: status === "published" ? (publishedDate ?? Date.now()) : undefined,
      ...(title !== undefined && { title }),
      ...(notes !== undefined && { notes }),
    });
  },
});

export const upsertProject = ownerMutation({
  args: {
    id: v.optional(v.id("projects")),
    name: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("shipped")
    ),
    revenue: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { id, name, description, status, revenue, notes }) => {
    checkText(name, "Project name");
    checkText(description, "Description", NOTES);
    checkText(notes, "Notes", NOTES);
    checkNumber(revenue, "Revenue");
    if (id) {
      await ctx.db.patch(id, { name, description, status, notes, ...(revenue !== undefined && { revenue }) });
      return id;
    } else {
      return await ctx.db.insert("projects", { name, description, status, revenue: revenue ?? 0, notes });
    }
  },
});

/**
 * Delete a single project. Use this to remove a duplicate row.
 * Ids come from `npm run -s dash -- dashboard:getProjects`.
 * CLI: npm run -s dash -- dashboard:deleteProject '{"id":"<projects id>"}'
 */
export const deleteProject = ownerMutation({
  args: { id: v.id("projects") },
  handler: async (ctx, { id }) => {
    const existing = await ctx.db.get(id);
    if (!existing) return;
    await ctx.db.delete(id);
    if (existing.shot) for (const file of [existing.shot.wide, existing.shot.tall]) await releaseFile(ctx, file);
  },
});

/** Gives a project its own picture, from the terminal. Upload both cuts first; the ones it had are deleted. */
export const setProjectShot = internalMutation({
  args: { id: v.id("projects"), wide: v.id("_storage"), tall: v.id("_storage") },
  handler: async (ctx, { id, wide, tall }): Promise<SaveResult> => {
    const project = await ctx.db.get(id);
    if (!project) return { ok: false, error: "No such project." };
    for (const file of [wide, tall]) {
      const upload = await acceptUpload(ctx, file, "shot");
      if (!upload.ok) return upload;
    }
    await ctx.db.patch(id, { shot: { wide, tall } });
    if (project.shot) for (const old of [project.shot.wide, project.shot.tall]) await releaseFile(ctx, old);
    return { ok: true };
  },
});

// ─── Calendar (vault-derived + manual events) ────────────────────────────────

// A span's last day is never stored before its start. Empty means single-day.
// Clamping (rather than swapping) matches the drag bug: the start moved forward
// and the old end was left behind, so the event now lives on the new start day.
function normalizeEventEnd(date: string, endDate: string | undefined): string | undefined {
  if (!endDate) return undefined;
  return endDate < date ? date : endDate;
}

export const getCalendarEvents = ownerQuery({
  args: {},
  handler: async (ctx) => {
    const [events, series] = await Promise.all([
      ctx.db.query("calendarEvents").withIndex("by_date").collect(),
      ctx.db.query("recurringEvents").collect(),
    ]);
    return events.filter((e) => !onBreak(e, series));
  },
});

const moneyArg = v.object({
  kind: v.union(v.literal("income"), v.literal("charge"), v.literal("none")),
  amount: v.optional(v.number()),
});

const statusArg = v.union(
  v.literal("todo"), v.literal("in_progress"), v.literal("done"),
  v.literal("didnt_hit"), v.literal("skipped"), v.literal("cancelled"),
);

export const addCalendarEvent = ownerMutation({
  args: { date: v.string(), endDate: v.optional(v.string()), title: v.string(), note: v.optional(v.string()), link: v.optional(v.string()), money: v.optional(moneyArg) },
  handler: async (ctx, { date, endDate, title, note, link, money }) => {
    if (!date) throw new Error("An event needs a date");
    checkDay(date, "Date");
    checkDay(endDate, "End date");
    checkText(title, "Title", NOTES);
    checkText(note, "Note", NOTES);
    checkLink(link);
    checkNumber(money?.amount, "Amount", 0);
    await ctx.db.insert("calendarEvents", {
      date,
      endDate: normalizeEventEnd(date, endDate || undefined),
      title,
      note,
      link,
      money,
      source: "manual",
    });
  },
});

// Bulk insert (recurring events / habits, and the assistant) — one call instead of N, all of them or none.
export const addCalendarEventsBulk = internalMutation({
  args: {
    events: v.array(v.object({
      date: v.string(),
      endDate: v.optional(v.string()),
      title: v.string(),
      note: v.optional(v.string()),
      link: v.optional(v.string()),
      money: v.optional(moneyArg),
      status: v.optional(statusArg),
    })),
  },
  handler: async (ctx, { events }) => {
    checkCount(events, "events", 500);
    for (const e of events) {
      if (!e.date) throw new Error("An event needs a date");
      checkDay(e.date, "Date");
      checkDay(e.endDate, "End date");
      checkText(e.title, "Title", NOTES);
      checkText(e.note, "Note", NOTES);
      checkLink(e.link);
      checkNumber(e.money?.amount, "Amount", 0);
    }
    const ids = [];
    for (const { status, endDate, ...e } of events) {
      ids.push(await ctx.db.insert("calendarEvents", { ...e, endDate: normalizeEventEnd(e.date, endDate || undefined), source: "manual", ...(status && asStatus(status)) }));
    }
    return { inserted: events.length, ids };
  },
});

export const deleteCalendarEvent = ownerMutation({
  args: { id: v.id("calendarEvents") },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});

// Mark an event done/undone. It stays on the calendar (struck through) either way.
export const setCalendarEventDone = internalMutation({
  args: { id: v.id("calendarEvents"), done: v.boolean() },
  handler: async (ctx, { id, done }) => {
    await ctx.db.patch(id, { done, status: done ? "done" : "todo", outcome: undefined });
  },
});

export const setCalendarEventStatus = ownerMutation({
  args: { id: v.id("calendarEvents"), status: statusArg },
  handler: async (ctx, { id, status }) => {
    await ctx.db.patch(id, asStatus(status));
  },
});

// Edit an event: change its day (drag-drop reschedule) and/or its text. A vault-derived
// event that gets edited becomes "manual" so the next sync doesn't wipe the change.
export const updateCalendarEvent = ownerMutation({
  args: {
    id: v.id("calendarEvents"),
    date: v.optional(v.string()),
    endDate: v.optional(v.string()),
    title: v.optional(v.string()),
    note: v.optional(v.string()),
    link: v.optional(v.string()),
    // null takes the money off again, back to whatever the jobs and bills say.
    money: v.optional(v.union(v.null(), moneyArg)),
  },
  handler: async (ctx, { id, date, endDate, title, note, link, money }) => {
    if (date === "") throw new Error("An event needs a date");
    checkDay(date, "Date");
    checkDay(endDate, "End date");
    checkText(title, "Title", NOTES);
    checkText(note, "Note", NOTES);
    checkLink(link);
    checkNumber(money?.amount, "Amount", 0);
    const existing = await ctx.db.get(id);
    if (!existing) return;
    const nextDate = date !== undefined ? date : existing.date;
    // Empty string clears the multi-day span back to a single-day event.
    const requestedEnd = endDate !== undefined ? endDate || undefined : existing.endDate;
    const nextEnd = normalizeEventEnd(nextDate, requestedEnd);
    const patch: Record<string, unknown> = { source: "manual" };
    if (date !== undefined) patch.date = date;
    // Write the end when the caller set it, or when the new start would leave
    // a stored endDate behind (drag of a same-day / already-inverted event).
    if (endDate !== undefined || nextEnd !== existing.endDate) patch.endDate = nextEnd;
    if (title !== undefined) patch.title = title;
    if (note !== undefined) patch.note = note;
    if (link !== undefined) patch.link = link;
    if (money !== undefined) patch.money = money ?? undefined;
    await ctx.db.patch(id, patch);
  },
});

/**
 * Clamp stored spans whose endDate is before date (end becomes the start day).
 * Nothing is deleted. `dryRun` counts only.
 *
 * Kept for data integrity on the legacy "vault" rows and any hand-added events;
 * it only reads/writes the clamp, so it stays useful regardless of how the row
 * was created.
 *
 * CLI: npx convex run dashboard:repairCalendarSpans '{"dryRun":true}'
 *      npx convex run dashboard:repairCalendarSpans '{}'
 */
export const repairCalendarSpans = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }) => {
    const events = await ctx.db.query("calendarEvents").collect();
    const inverted = events.filter((e) => !!e.endDate && e.endDate < e.date);
    if (!dryRun) {
      for (const e of inverted) await ctx.db.patch(e._id, { endDate: e.date });
    }
    return { matched: inverted.length, repaired: dryRun ? 0 : inverted.length, dryRun: !!dryRun };
  },
});
