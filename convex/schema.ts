import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const accountKind = v.union(
  v.literal("checking"),
  v.literal("savings"),
  v.literal("investment"),
  v.literal("debt"),
  v.literal("other")
);

const bizRow = {
  biz: v.id("businesses"),
  order: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
  removedAt: v.optional(v.number()),
};

/** An account a bank told us about. See `LiveAccount` in bankLogic.ts. */
export const liveAccount = v.object({
  key: v.string(),
  bank: v.string(),
  name: v.string(),
  balance: v.number(),
  at: v.number(),
  type: accountKind,
  as: v.optional(accountKind),
  label: v.optional(v.string()),
  off: v.optional(v.boolean()),
  byHand: v.optional(v.boolean()),
});

/** Something the assistant saved, and what it takes to put it back. See lib/agent/session.ts. */
export const savedThing = v.object({
  app: v.string(), // the app it is in, as the page names it
  text: v.string(), // "Added Buy clay, due Sat May 25"
  kind: v.string(), // which of KINDS in lib/agent/things.ts
  ids: v.array(v.string()),
  how: v.union(v.literal("added"), v.literal("changed"), v.literal("removed")),
  was: v.optional(v.string()), // JSON: each of them the way it was before
  oldIds: v.optional(v.array(v.string())), // put back: the ids these had before they were taken off
  undone: v.optional(v.boolean()),
});

export default defineSchema({
  accounts: defineTable({
    name: v.string(),
    type: accountKind,
    balance: v.number(),
    updatedAt: v.number(),
    investmentType: v.optional(v.string()), // e.g. brokerage, 401k, ira, crypto, other
    removedAt: v.optional(v.number()), // taken off the dashboard; the row stays so it can come back
  }),

  // ── Connected banks ── one row: the link to SimpleFIN and what it last sent. `access` reads
  // his balances, so nothing a browser can call may return it (convex/banks.ts).
  bankLink: defineTable({
    access: v.string(),
    connectedAt: v.number(),
    checks: v.array(v.number()), // when it was asked in the last day
    checkedAt: v.optional(v.number()), // the last time it answered
    problems: v.array(v.string()), // what to tell him about the last check
    lost: v.optional(v.boolean()), // SimpleFIN turned the link off, so it needs a new token
    accounts: v.array(liveAccount),
    skipped: v.optional(v.array(v.string())), // what it sent without a balance in dollars
  }),

  financeFiles: defineTable({
    name: v.string(),
    storageId: v.id("_storage"),
    addedAt: v.number(),
    notes: v.optional(v.string()),
  }).index("by_added", ["addedAt"]),

  // Single-row profile: uploaded avatar + circular crop transform (zoom + pan).
  profile: defineTable({
    avatarStorageId: v.optional(v.id("_storage")),
    scale: v.optional(v.number()),
    tx: v.optional(v.number()),
    ty: v.optional(v.number()),
  }),

  // Personal records vault — diploma, certificates, IDs, anything worth keeping on file.
  documents: defineTable({
    title: v.string(),
    category: v.optional(v.string()),
    storageId: v.id("_storage"),
    mimeType: v.optional(v.string()),
    note: v.optional(v.string()),
    addedAt: v.number(),
    issuedDate: v.optional(v.string()), // when it was earned/received (YYYY-MM-DD)
  }).index("by_added", ["addedAt"]),

  transactions: defineTable({
    label: v.string(),
    amount: v.number(),
    type: v.union(v.literal("income"), v.literal("expense")),
    category: v.string(),
    date: v.number(),
  }).index("by_date", ["date"]),

  courses: defineTable({
    name: v.string(),
    creditUnits: v.number(),
    status: v.union(
      v.literal("not_started"),
      v.literal("in_progress"),
      v.literal("completed")
    ),
    startDate: v.optional(v.number()),
    completedDate: v.optional(v.number()),
    notes: v.optional(v.string()),
  }),

  schoolProgress: defineTable({
    totalCU: v.number(),
    earnedCU: v.number(),
    activeCount: v.number(),
    termsCompleted: v.number(),
    termsTotal: v.number(),
    updatedAt: v.number(),
  }),

  books: defineTable({
    title: v.string(),
    author: v.string(),
    status: v.union(
      v.literal("want_to_read"),
      v.literal("reading"),
      v.literal("completed")
    ),
    startDate: v.optional(v.number()),
    completedDate: v.optional(v.number()),
    notes: v.optional(v.string()),
    cover: v.optional(v.string()), // a picture picked for it; "" keeps our own jacket; nothing: the page looks one up
    coverFile: v.optional(v.id("_storage")), // our own small copy of that picture, shown instead of its address
  }),

  workouts: defineTable({
    date: v.number(),
    exerciseType: v.string(),
    duration: v.number(),
    notes: v.optional(v.string()),
  }).index("by_date", ["date"]),

  // Your planned workout days (0=Sun, 1=Mon, ... 6=Sat). Default: Sun, Tue, Thu, Fri
  workoutSchedule: defineTable({
    scheduleDays: v.array(v.number()),
    updatedAt: v.number(),
  }),

  // Days you marked as missed (start-of-day timestamp)
  workoutMissedDays: defineTable({
    date: v.number(),
  }).index("by_date", ["date"]),

  contentPosts: defineTable({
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
    publishedDate: v.optional(v.number()),
    notes: v.optional(v.string()),
  }),

  projects: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("shipped")
    ),
    revenue: v.number(),
    notes: v.optional(v.string()),
    // Its own picture, cut for a laptop tile and for a phone card. None: a stock photo.
    shot: v.optional(v.object({ wide: v.id("_storage"), tall: v.id("_storage") })),
  }),

  todos: defineTable({
    text: v.string(),
    category: v.string(), // vault section, e.g. "Today", "Work", "Creative"
    done: v.boolean(),
    order: v.number(),    // preserves vault ordering
    // ── To-Do member fields (all optional so existing rows/inserts stay valid) ──
    priority: v.optional(v.union(v.literal("low"), v.literal("medium"), v.literal("high"))),
    dueDate: v.optional(v.string()), // "YYYY-MM-DD" — due day. Absent = someday/no date.
    notes: v.optional(v.string()),
    completedAt: v.optional(v.number()), // epoch ms, stamped when marked done
  }).index("by_order", ["order"])
    .index("by_due", ["dueDate"]),

  // Month calendar events. Everything is written from the UI/agent as "manual".
  // "vault" is LEGACY: it came from the retired scripts/sync-calendar.mjs Obsidian
  // import, which no longer exists, so no new vault rows are ever produced. The
  // literal is kept only so the old rows still validate — do not write it again.
  calendarEvents: defineTable({
    date: v.string(), // "YYYY-MM-DD" — start day
    endDate: v.optional(v.string()), // "YYYY-MM-DD" — last day; writers clamp this so it is never before `date`. When set and > date, the event draws as a spanning bar
    title: v.string(),
    source: v.union(v.literal("vault"), v.literal("manual")),
    note: v.optional(v.string()), // full detail (time, who, confirmation #, etc.)
    link: v.optional(v.string()), // associated URL (Zoom, portal, scholarship page…)
    done: v.optional(v.boolean()), // completed — stays on the calendar, struck through
    status: v.optional(v.union(v.literal("todo"), v.literal("in_progress"), v.literal("done"))), // 3-state; falls back to `done`
    // Started but not finished, never started, or called off. Read it through `eventStatus`.
    outcome: v.optional(v.union(v.literal("didnt_hit"), v.literal("skipped"), v.literal("cancelled"))),
    // Money set on this one item. Most items get theirs from `moneyRules` instead.
    money: v.optional(v.object({
      kind: v.union(v.literal("income"), v.literal("charge"), v.literal("none")),
      amount: v.optional(v.number()), // dollars; absent = not known yet
    })),
    // ── Schedule member fields ──
    startTime: v.optional(v.string()), // "HH:MM" 24h. Absent = all-day / untimed event.
    endTime: v.optional(v.string()),   // "HH:MM" 24h. Clamped >= startTime by writers.
    location: v.optional(v.string()),
    category: v.optional(v.string()),  // "Class" | "Work" | "Personal" | "Health" | anything
  }).index("by_date", ["date"]),

  // ── Schedule member: recurring weekly routines (gym at 07:00, class Tue/Thu 18:00…) ──
  routines: defineTable({
    title: v.string(),
    days: v.array(v.number()), // ISO-ish: 0=Sun … 6=Sat (matches workoutSchedule convention)
    startTime: v.optional(v.string()), // "HH:MM"
    endTime: v.optional(v.string()),
    category: v.optional(v.string()),
    location: v.optional(v.string()),
    active: v.boolean(),
    createdAt: v.number(),
  }).index("by_active", ["active"]),

  // ── Recurring weekly series (a show that drops every Sunday, a standing call) ──
  // The rule is the durable record; `materializeRecurring` expands it into real
  // calendarEvents rows so it shows up in the month calendar and the Schedule
  // member's agenda. Instances are keyed by (title, date) and skipped if present,
  // which makes re-running materialization safe.
  recurringEvents: defineTable({
    title: v.string(),
    note: v.optional(v.string()),
    link: v.optional(v.string()),
    category: v.optional(v.string()), // "Entertainment", "Work"…
    recurDays: v.array(v.number()), // 0=Sun … 6=Sat
    startDate: v.string(), // "YYYY-MM-DD" — series anchor; never generates before this
    active: v.boolean(),
    // Weeks it is off the air. Its episodes in them stay stored and are left off the calendar.
    breaks: v.optional(v.array(v.object({ from: v.string(), to: v.optional(v.string()) }))),
    createdAt: v.number(),
  }).index("by_active", ["active"])
    .index("by_title", ["title"]),

  // ── Jobs and bills ── an item with `match` in its title is a shift at that job, or
  // that bill. Amounts live here and never in the code: the repository is public.
  moneyRules: defineTable({
    kind: v.union(v.literal("income"), v.literal("charge")),
    name: v.string(),
    match: v.string(),
    amount: v.optional(v.number()), // dollars per hour or per item; absent = not known yet
    per: v.union(v.literal("hour"), v.literal("item")),
    from: v.optional(v.string()), // "YYYY-MM-DD" this amount starts, for a raise or a new price
    createdAt: v.number(),
  }),

  checkIns: defineTable({
    date: v.string(), // "YYYY-MM-DD"
    timeOfDay: v.union(v.literal("morning"), v.literal("afternoon"), v.literal("night")),
    emotions: v.array(v.string()), // ordered 1–3, index 0 = loudest
    dayTypes: v.optional(v.array(v.string())), // e.g. Study/Music/Build day (legacy field)
    journal: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    createdAt: v.number(),
    // ── Check-In member fields ──
    energy: v.optional(v.number()), // 1–5 self-reported energy
    focus: v.optional(v.number()),  // 1–5 self-reported focus
  }).index("by_date", ["date"]),

  // ── Check-In member: when you *want* to be nudged, and how hard ──
  checkInRoutine: defineTable({
    morningTime: v.string(),   // "HH:MM" local
    afternoonTime: v.string(),
    nightTime: v.string(),
    nudgesEnabled: v.boolean(),
    updatedAt: v.number(),
  }),

  // Mirror of JobKompass job leads, synced via POST /jobLeads/sync.
  // `archived` / `archivedAt` are local-only. The sync upsert never sets or clears them,
  // so a resync cannot un-archive a lead. Archived rows stay in the table.
  jobLeads: defineTable({
    sourceLeadId: v.string(), // the jobLeads _id from jobkompass-v3, used as the upsert key
    company: v.string(),
    role: v.string(),
    sourceType: v.union(v.literal("personal_outreach"), v.literal("digest_listing")),
    status: v.string(),
    isFollowUp: v.optional(v.boolean()),
    emailReceivedAt: v.optional(v.number()), // when the email arrived in Gmail
    accountEmail: v.optional(v.string()), // which connected inbox received it
    updatedAt: v.number(),
    archived: v.optional(v.boolean()),
    archivedAt: v.optional(v.number()),
  }).index("by_source_lead", ["sourceLeadId"]),

  // Personal savings targets. `target` is optional so a goal can exist before the
  // amount is decided. `current` is stored as a number (writers default it to 0).
  // `order` is the dashboard sequence; `by_order` is how the card reads them.
  savingsGoals: defineTable({
    name: v.string(),
    target: v.optional(v.number()),
    current: v.number(),
    notes: v.optional(v.string()),
    order: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_order", ["order"]),

  // ── The Garage ── his cars, what was done to them, the odometer, and when each part is due
  // (convex/garage.ts). `removedAt` takes a row off the page; nothing is ever deleted.
  cars: defineTable({
    name: v.string(), // what he calls it
    year: v.optional(v.number()),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    trim: v.optional(v.string()),
    paint: v.optional(v.string()), // "#rrggbb"; absent = not picked yet
    paintName: v.optional(v.string()),
    tireSize: v.optional(v.string()), // as it says on the tire, like 205/55R16
    body: v.optional(v.string()), // which 3D model, from garage/bodies.ts; absent = the stand-in
    vin: v.optional(v.string()), // private: getGarage only sends its last six
    notes: v.optional(v.string()),
    order: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    removedAt: v.optional(v.number()),
  }),

  carWork: defineTable({
    car: v.id("cars"),
    title: v.string(),
    date: v.string(), // "YYYY-MM-DD"
    parts: v.array(v.string()), // ids from PARTS in garageLogic.ts
    miles: v.optional(v.number()), // absent = nobody wrote it down
    about: v.optional(v.boolean()), // the mileage is an estimate
    cost: v.optional(v.number()), // dollars; absent = not known
    shop: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    removedAt: v.optional(v.number()),
  }).index("by_car", ["car"]),

  carMiles: defineTable({
    car: v.id("cars"),
    date: v.string(),
    miles: v.number(),
    upTo: v.optional(v.number()), // somewhere between `miles` and this
    about: v.optional(v.boolean()), // an estimate, not read off the dash
    createdAt: v.number(),
    updatedAt: v.number(),
    removedAt: v.optional(v.number()),
  }).index("by_car", ["car"]),

  // When a part is due: every so often, at one mileage, or because a shop said so.
  carPlans: defineTable({
    car: v.id("cars"),
    part: v.string(),
    everyMiles: v.optional(v.number()),
    everyMonths: v.optional(v.number()),
    atMiles: v.optional(v.number()),
    setOn: v.optional(v.string()), // the day `atMiles` was written down
    flaggedOn: v.optional(v.string()), // the day a shop said it needs doing
    costLow: v.optional(v.number()), // what doing it should cost, about: from
    costHigh: v.optional(v.number()), // and to
    note: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_car", ["car", "part"]),

  // ── Business ── his businesses, and for each one the people it deals with, its papers and facts,
  // what to do next, and the phones it flips (convex/biz.ts). `removedAt` takes a row off the page;
  // nothing is ever deleted.
  businesses: defineTable({
    name: v.string(),
    kind: v.union(v.literal("work"), v.literal("flip")), // clients who pay him, or phones bought to sell on
    homePlace: v.optional(v.string()), // where routes on the map start
    homeLng: v.optional(v.number()),
    homeLat: v.optional(v.number()),
    logo: v.optional(v.id("_storage")),
    order: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    removedAt: v.optional(v.number()),
  }),

  // A client, or someone who buys phones.
  bizPeople: defineTable({
    ...bizRow,
    name: v.string(),
    code: v.string(), // the letters on the pin
    place: v.optional(v.string()), // with `lng` and `lat`, or none of the three
    lng: v.optional(v.number()),
    lat: v.optional(v.number()),
    pays: v.optional(v.boolean()), // a client who pays now
    hint: v.optional(v.string()), // the few words beside the name in the list
    what: v.optional(v.string()), // "Buys phones by mail"
    about: v.optional(v.string()),
    link: v.optional(v.string()),
    lines: v.optional(v.array(v.object({ label: v.string(), value: v.string(), tone: v.optional(v.union(v.literal("good"), v.literal("wait"))) }))),
    prices: v.optional(v.array(v.object({ item: v.string(), excellent: v.optional(v.number()), good: v.optional(v.number()), fair: v.optional(v.number()), broken: v.optional(v.number()) }))),
    pricedOn: v.optional(v.string()), // the day the list was read
    priceNote: v.optional(v.string()), // "unlocked"
  }).index("by_biz", ["biz"]),

  bizPapers: defineTable({
    ...bizRow,
    title: v.string(),
    state: v.union(v.literal("have"), v.literal("fix"), v.literal("need")),
    hint: v.optional(v.string()),
    note: v.optional(v.string()), // what is wrong with it, or what it is for
    file: v.optional(v.id("_storage")),
    mimeType: v.optional(v.string()),
  }).index("by_biz", ["biz"]),

  bizFacts: defineTable({
    ...bizRow,
    label: v.string(),
    value: v.optional(v.string()),
    secret: v.optional(v.boolean()), // getAll never sends the value of one of these
  }).index("by_biz", ["biz"]),

  bizMoves: defineTable({
    ...bizRow,
    title: v.string(),
    note: v.optional(v.string()),
    doneAt: v.optional(v.number()),
  }).index("by_biz", ["biz"]),

  bizPhones: defineTable({
    ...bizRow,
    model: v.string(), // named like an item on a price list
    grade: v.string(), // one of GRADES in bizLogic.ts
    storage: v.optional(v.string()),
    paid: v.optional(v.number()), // dollars; absent = not written down
    boughtOn: v.optional(v.string()),
    soldFor: v.optional(v.number()),
    soldOn: v.optional(v.string()), // absent = still has it
    soldTo: v.optional(v.string()),
    notes: v.optional(v.string()),
  }).index("by_biz", ["biz"]),

  // ── The PIN on the whole dashboard (convex/lock.ts) ── one row once he has chosen it, and
  // never the PIN itself. No PIN, no lock.
  lock: defineTable({ salt: v.string(), hash: v.string() }),
  // A row for every browser sign-in that has got past the lock, and one with an empty `sid` that
  // counts the wrong tries of all the others.
  signIns: defineTable({
    sid: v.string(), // Clerk's session id
    openUntil: v.number(), // 0 when locked
    misses: v.number(), // wrong tries in a row
    waitUntil: v.number(), // no more tries before this
  }).index("by_sid", ["sid"]),

  // ── Connected AIs ── what one says about itself on its own site, the ones he let in
  // (convex/connections.ts), and what they
  // changed (convex/changes.ts). A key itself is never kept, only its SHA-256.
  mcpClients: defineTable({
    clientId: v.string(),
    name: v.string(), // what it calls itself
    redirects: v.array(v.string()), // the only addresses he may be sent back to
  }).index("by_client", ["clientId"]),

  mcpConnections: defineTable({
    clientId: v.string(),
    name: v.string(),
    host: v.optional(v.string()), // absent = an app on his own computer
    until: v.number(), // then it takes his PIN again
    usedAt: v.optional(v.number()), // absent = it hasn't come back for its keys
  }),

  mcpTokens: defineTable({
    connection: v.id("mcpConnections"),
    kind: v.union(v.literal("code"), v.literal("access"), v.literal("refresh")),
    hash: v.string(),
    until: v.number(),
    usedAt: v.optional(v.number()),
    challenge: v.optional(v.string()), // a code only: what the AI has to prove,
    redirectUri: v.optional(v.string()), // and where it was sent
  }).index("by_hash", ["hash"]).index("by_connection", ["connection"]),

  changes: defineTable({
    ...savedThing.fields,
    n: v.number(), // its number, which is how any AI can undo it
    by: v.string(), // the AI that made it
  }).index("by_n", ["n"]),

  // ── Say Less ── the chat that was in the dashboard before AIs could connect to it. Nothing
  // writes here any more. What was said is kept.
  sayLess: defineTable({
    said: v.string(),
    photos: v.number(), // how many came with it; the photos themselves are never kept
    key: v.optional(v.string()), // made by the page that sent it, so it can tell this one is its own
    doing: v.optional(v.string()), // what it is busy with, until it answers
    at: v.optional(v.number()), // when it was last at work on it
    did: v.array(savedThing),
    reply: v.optional(v.string()), // absent until it has answered
    asked: v.optional(v.boolean()), // it asked before taking a lot off, so his next message can say yes
    cost: v.optional(v.number()), // dollars
    last: v.optional(v.boolean()), // he started a new chat after this one
  }).index("by_key", ["key"]),

  // One row: how many AI calls were made this minute and today (convex/aiUsage.ts).
  aiUsage: defineTable({
    minuteStart: v.number(),
    minuteCount: v.number(),
    dayStart: v.number(),
    dayCount: v.number(),
  }),
});
