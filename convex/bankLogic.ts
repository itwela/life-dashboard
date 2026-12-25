/** Plain functions for connected banks, shared by the backend and the page. No secrets here. */

export type Kind = "checking" | "savings" | "investment" | "debt" | "other";

export interface LiveAccount {
  key: string;
  bank: string;
  name: string;
  /** Dollars, as the bank writes it: what is owed is usually below zero. */
  balance: number;
  /** When the bank last had it at that. */
  at: number;
  /** Worked out from its name. Read it through `kindOf`. */
  type: Kind;
  /** What he said it is, what he calls it, and whether he wants it off the dashboard. */
  as?: Kind;
  label?: string;
  off?: boolean;
  /** He typed this balance, at `at`. It stays until the bank has a newer one. */
  byHand?: boolean;
}

export interface BankReply {
  accounts: LiveAccount[];
  problems: string[];
  /** Names of what came without a balance in dollars, like coins or miles. They can't be added up. */
  skipped: string[];
}

/** An https address at SimpleFIN itself. Nothing is ever sent anywhere else. */
export function atSimplefin(address: string, base?: string): URL | null {
  let url: URL;
  try {
    url = new URL(address, base);
  } catch {
    return null;
  }
  const ours = url.hostname === "simplefin.org" || url.hostname.endsWith(".simplefin.org");
  return url.protocol === "https:" && ours && !url.port ? url : null;
}

/** The address inside the code SimpleFIN gives him, or null when it isn't one. */
export function claimAddress(code: string): string | null {
  let inside: string;
  try {
    inside = atob(code.replace(/\s+/g, ""));
  } catch {
    return null;
  }
  const url = atSimplefin(inside);
  return url && !url.username && !url.password && url.pathname.includes("/claim/") ? url.href : null;
}

/** Where to ask for balances, and the sign-in that goes with it. */
export function accessParts(access: string): { address: string; auth: string } | null {
  const url = atSimplefin(access.trim());
  if (!url?.username || !url.password) return null;
  return {
    address: url.origin + url.pathname.replace(/\/+$/, ""),
    auth: `Basic ${btoa(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`)}`,
  };
}

/** SimpleFIN sends no account type, so the name has to say it. */
export function guessKind(name: string, balance: number): Kind {
  if (/\b(savings?|vaults?|reserve|money market|cds?)\b/i.test(name)) return "savings";
  if (/\b(checking|spending|debit|cash management)\b/i.test(name)) return "checking";
  if (/\b(credit|cards?|visa|mastercard|amex|loans?|mortgage|quicksilver|venture|savor|platinum|freedom|sapphire)\b/i.test(name)) return "debt";
  if (/\b(invest\w*|brokerage|ira|roth|401\(?k\)?|crypto|stocks?|etfs?|retirement)\b/i.test(name)) return "investment";
  return balance < 0 ? "debt" : "checking";
}

const wordsOf = (name: string) => name.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export const kindOf = (a: LiveAccount): Kind => a.as ?? a.type;

/** The account number some banks put after the name: "(1234)", "- 0567", "...8901", "x2345". */
const DIGITS_AFTER = /(\s*\(\W*\d{3,6}\)|\s*([-–…*•]|\.\.)[.*•]*\s*\d{3,6}|\s+x(x+\s*)?\d{3,6})+$/i;
const bareName = (name: string) => name.replace(DIGITS_AFTER, "") || name;

/** What to call it: his name for it, or the bank's, with the bank said once and no account number. */
export function liveName(a: LiveAccount): string {
  if (a.label) return a.label;
  const name = bareName(a.name);
  const named = name.toLowerCase().includes(a.bank.toLowerCase()) || wordsOf(name)[0] === wordsOf(a.bank)[0];
  return named ? name : `${a.bank} ${name}`;
}

/** The end of the account number, when the bank gave one, to tell two alike apart. */
export const lastDigits = ({ name }: LiveAccount) => (bareName(name) === name ? undefined : name.match(/(\d+)\D*$/)?.[1]);

type Loose = Record<string, unknown>;
const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is Loose => !!v && typeof v === "object") : []);
/** Someone else's words, made safe to keep: one line, no control characters, not endless. */
const words = (value: unknown, max = 100) => (typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, max) : "");

/** SimpleFIN's answer as accounts and things to tell him. Null when it isn't an answer. */
export function readReply(body: unknown, now: number): BankReply | null {
  if (!body || typeof body !== "object" || !Array.isArray((body as Loose).accounts)) return null;
  const { accounts: sent, connections, errlist, errors } = body as Loose;
  const banks = new Map(list(connections).map((c) => [c.conn_id, words(c.org_name) || words(c.name)]));

  const accounts = new Map<string, LiveAccount>();
  const skipped = new Set<string>();
  for (const a of list(sent)) {
    if (typeof a.id !== "string") continue;
    const org = (a.org ?? {}) as Loose; // how version 1 names the bank
    const raw = typeof a.balance === "string" ? a.balance.trim() : "";
    const balance = Math.round(Number(raw) * 100) / 100;
    const at = Number(a["balance-date"]) * 1000;
    const bank = banks.get(a.conn_id) || words(org.name) || words(org.domain) || "Bank";
    const name = words(a.name) || "Account";
    const key = `${a.conn_id ?? org.id ?? org.domain ?? ""}/${a.id}`;
    const account = { key, bank, name, balance, at: at > 0 && at < now ? at : now, type: guessKind(name, balance) };
    const unit = words(a.currency); // "USD", another code, or an address for things like miles
    if (raw && Number.isFinite(balance) && Math.abs(balance) <= 1e12 && (!unit || unit === "USD")) accounts.set(key, account);
    else skipped.add(liveName(account) + (/^[A-Z]{3,5}$/.test(unit) && unit !== "USD" ? ` (${unit})` : ""));
  }

  const problems = Array.isArray(errlist)
    ? list(errlist).filter((e) => e.code !== "gen.api").map((e) => (e.code === "con.auth" ? `${banks.get(e.conn_id) || "One of your banks"} needs you to sign in again.` : words(e.msg, 200)))
    : Array.isArray(errors) ? errors.map((e) => words(e, 200)) : [];
  return { accounts: [...accounts.values()], problems: [...new Set(problems.filter(Boolean))].slice(0, 5), skipped: [...skipped].slice(0, 20) };
}

/**
 * The new balances with his names and choices kept, in the order he is used to. An account
 * the answer left out is dropped only when the answer was a clean one with accounts in it.
 */
export function keepChoices(before: LiveAccount[], { accounts, problems }: Omit<BankReply, "skipped">): LiveAccount[] {
  const found = new Map(accounts.map((a) => [a.key, a]));
  const unsure = problems.length > 0 || accounts.length === 0;
  const known = before.flatMap(({ as, label, off, ...old }) => {
    const sent = found.get(old.key) ?? (unsure ? old : undefined);
    const a = sent && old.byHand && sent.at <= old.at ? { ...sent, balance: old.balance, at: old.at, byHand: true } : sent;
    found.delete(old.key);
    return a ? [{ ...a, ...(as && { as }), ...(label && { label }), ...(off && { off }) }] : [];
  });
  return [...known, ...found.values()];
}

/** Notes in his pocket rather than money in a bank. "Cash App" is a bank. */
export function isInHand({ name }: { name: string }): boolean {
  return /^((my|pocket) )?(cash|wallet)( on (me|hand)| in hand)?$/i.test(name.trim());
}

/**
 * The connected account that a card he typed was standing in for, if there is one: the same
 * side of the ledger, and either that account's name or the start of its bank's name.
 */
export function standsInFor(typed: { name: string; type?: Kind }, live: LiveAccount[]): LiveAccount | undefined {
  const said = wordsOf(typed.name);
  if (!said.length || isInHand(typed)) return undefined;
  const same = (name: string) => wordsOf(name).join(" ") === said.join(" ");
  return live.find((a) => {
    if (a.off || (typed.type && (typed.type === "debt") !== (kindOf(a) === "debt"))) return false;
    const bank = wordsOf(a.bank);
    return said.every((word, i) => bank[i] === word) || same(a.name) || same(liveName(a));
  });
}

export type Kept = { name: string; type: Kind; balance: number };

/**
 * Every account to show. A connected bank comes first and takes over from the card he typed
 * for it. What is owed counts up from zero, however the bank writes it.
 */
export function withLive<T extends Kept>(typed: readonly T[], live: readonly LiveAccount[]) {
  const shown = live.filter((a) => !a.off);
  return [
    ...shown.map((a) => {
      const type = kindOf(a);
      return { _id: a.key, name: liveName(a), type, balance: type === "debt" ? Math.abs(a.balance) : a.balance, updatedAt: a.at, live: a };
    }),
    ...typed.filter((t) => !standsInFor(t, shown)).map((t): T & { live?: undefined } => t),
  ];
}

/** What he has, by where it is, what he owes, and what that leaves. */
export function addUp(accounts: readonly Kept[]) {
  const sums = { bank: 0, inHand: 0, invested: 0, other: 0, owed: 0 };
  for (const a of accounts) {
    if (a.type === "debt") sums.owed += a.balance;
    else if (isInHand(a)) sums.inHand += a.balance;
    else if (a.type === "investment") sums.invested += a.balance;
    else if (a.type === "other") sums.other += a.balance;
    else sums.bank += a.balance;
  }
  return { ...sums, worth: sums.bank + sums.inHand + sums.invested + sums.other - sums.owed };
}

export function formatDollars(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger" }).format(amount);
}
