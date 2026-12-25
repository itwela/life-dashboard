"use client";

import { useRef, useState, type ReactNode } from "react";
import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ExternalLink, Landmark, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { kindOf, lastDigits, liveName, standsInFor, type Kind, type LiveAccount } from "@/convex/bankLogic";
import { Amount, BankMark, MoneyEye } from "@/components/money/Money";
import AddModal, { FormField, FormInput, FormSelect } from "../AddModal";
import { asOf, balancesFrom, formatDollars, parseAmount, waitingText } from "./logic";

/** What is connected. Null when nothing is, undefined while it loads. */
export type Banks = FunctionReturnType<typeof api.banks.getBanks> | undefined;
/** Says that an account left the dashboard, with a way to put it back. */
export type TakenOff = (name: string, how: "hidden" | "taken off", putBack: () => void) => void;

const SIMPLEFIN = "https://beta-bridge.simplefin.org/simplefin/create";
const KINDS: Record<Kind, string> = { checking: "Checking", savings: "Savings", investment: "Investment", debt: "Debt", other: "Other" };
export const KIND_OPTIONS = Object.entries(KINDS).map(([value, label]) => ({ value, label }));

const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
function checkedText(banks: NonNullable<Banks>, now: number): string {
  if (!banks.checkedAt) return waitingText(banks, now) ?? "Connected, with no balances yet.";
  const day = asOf(banks.checkedAt, now);
  const checked = day === "Today" ? `checked at ${clock(banks.checkedAt)}` : `checked ${day === "Yesterday" ? "yesterday" : day}`;
  const from = balancesFrom(banks.accounts, now);
  return from ? `${from}. Last ${checked}.` : `Last ${checked}`;
}

/** A blank card at the end of the row, until a bank is connected. */
export function BlankCard({ onClick }: { onClick: () => void }) {
  return (
    <div className="bk-slot">
      <button type="button" className="bk-card bk-blank" onClick={onClick}>
        <svg viewBox="0 0 100 114" className="bk-mark" fill="currentColor" aria-hidden><BankMark /></svg>
        <span className="bk-word">connect a bank</span>
        <span className="bk-plus"><Plus aria-hidden /></span>
        <span className="bk-pill"><Landmark aria-hidden /><b>See your real balance</b></span>
      </button>
    </div>
  );
}

/** A red link that asks before it does anything. The keyboard goes to "Keep", and back to the link if he keeps it. */
export function AskFirst({ label, question, yes, onYes, children }: { label: string; question: string; yes: string; onYes: () => void; children?: ReactNode }) {
  const [step, setStep] = useState<"start" | "asking" | "kept">("start");
  if (step === "asking") {
    return (
      <div className="bk-ask">
        <p>{question}</p>
        <div>
          <button type="button" autoFocus className="os-btn" data-quiet onClick={() => setStep("kept")}>Keep</button>
          <button type="button" className="os-btn" data-danger onClick={onYes}>{yes}</button>
        </div>
      </div>
    );
  }
  return <div className="bk-ends">{children}<button type="button" data-bad autoFocus={step === "kept"} onClick={() => setStep("asking")}>{label}</button></div>;
}

interface DialogProps { banks: Banks; typed: Doc<"accounts">[]; now: number; close: () => void }

export function BanksDialog({ banks, typed, now, close }: DialogProps) {
  const connect = useAction(api.banks.connect);
  const checkNow = useAction(api.banks.checkNow);
  const changeAccount = useMutation(api.banks.changeAccount);
  const disconnect = useMutation(api.banks.disconnect);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"connect" | "check" | null>(null);
  const [error, setError] = useState("");
  const working = useRef(false);

  // One thing at a time: a code only works once, and checks are counted.
  async function run(what: "connect" | "check", work: () => Promise<{ ok: boolean; error?: string }>) {
    if (working.current) return;
    working.current = true;
    setBusy(what);
    setError("");
    try {
      const said = await work();
      if (!said.ok) setError(said.error ?? "");
      else if (what === "connect") setCode("");
    } catch {
      setError(what === "connect" ? "That didn't go through. Check your connection. If it still says this, make a new setup token." : "That didn't go through. Try again in a minute.");
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  const needsCode = !banks || !!banks.lost;
  const paste = () => {
    if (code.trim()) return void run("connect", () => connect({ code }));
    setError("Paste the setup token from SimpleFIN first.");
  };
  const put = typed.filter((t) => standsInFor(t, banks?.accounts ?? []));

  return (
    <AddModal title={banks ? "Your banks" : "Connect a bank"} open onClose={close} onSubmit={needsCode ? paste : undefined} submitLabel={busy === "connect" ? "Connecting…" : "Connect"} accentColor="">
      {!banks && <p>SimpleFIN reads your balances and sends them here. It can only look, so nobody can move money with it, and your bank logins stay with them.</p>}
      {banks && (
        <div className="bk-checked">
          <p role="status">{busy === "check" ? "Asking your banks. This can take a few minutes." : busy === "connect" ? "Reading your balances. The first time can take a few minutes." : checkedText(banks, now)}</p>
          {!needsCode && <button type="button" className="os-btn" data-quiet disabled={busy !== null} onClick={() => void run("check", () => checkNow({}))}>Check now</button>}
        </div>
      )}
      {banks && busy === null && banks.problems.map((p) => <p key={p} role="alert" className="bk-trouble">{p}</p>)}
      {banks && busy === null && banks.problems.length > 0 && !needsCode && <a className="os-btn bk-go" data-quiet href={SIMPLEFIN} target="_blank" rel="noopener noreferrer">Open SimpleFIN <ExternalLink size={15} aria-hidden /></a>}

      {needsCode && (
        <>
          <div className="bk-get">
            <a className="os-btn" data-quiet href={SIMPLEFIN} target="_blank" rel="noopener noreferrer">Open SimpleFIN <ExternalLink size={15} aria-hidden /></a>
            {!banks && <p>Add your banks there, make a setup token and copy it.</p>}
          </div>
          <FormField label="Paste it here">
            <input
              className="os-field" data-secret value={code} aria-label="The setup token from SimpleFIN"
              onChange={(e) => { setCode(e.target.value); setError(""); }}
              onKeyDown={(e) => e.key === "Enter" && paste()}
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            />
          </FormField>
          {busy === "connect" && !banks && <p role="status" className="bk-quiet">SimpleFIN can take up to a minute to answer.</p>}
        </>
      )}
      {error && <p role="alert" className="bk-trouble">{error}</p>}

      {banks && banks.accounts.length > 0 && (
        <ul className="bk-banks">
          {banks.accounts.map((a) => (
            <li key={a.key} data-off={a.off || undefined}>
              <span><strong>{liveName(a)}</strong><em>{KINDS[kindOf(a)]}{lastDigits(a) && ` ending in ${lastDigits(a)}`}, {a.off ? "hidden" : (a.byHand ? "typed " : "") + asOf(a.at, now).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}</em></span>
              <b><Amount>{formatDollars(kindOf(a) === "debt" ? Math.abs(a.balance) : a.balance)}</Amount></b>
              <button type="button" role="switch" className="bk-switch" aria-checked={!a.off} aria-label={`Show ${liveName(a)}`} onClick={() => void changeAccount({ key: a.key, off: !a.off })}><i /></button>
            </li>
          ))}
        </ul>
      )}
      {!!banks?.skipped?.length && <p className="bk-quiet">Left out, with no balance in dollars: {banks.skipped.join(", ")}.</p>}
      {put.length > 0 && <p className="bk-quiet">The {put.map((t) => t.name).join(" and ")} {put.length === 1 ? "card" : "cards"} you typed {put.length === 1 ? "is" : "are"} put away while this is connected.</p>}

      {banks && (
        <AskFirst label="Disconnect" question="Disconnect? The live balances go, and the cards you typed come back." yes="Disconnect" onYes={() => { void disconnect({}).then(close, () => setError("That didn't go through. Try again.")); }}>
          {!needsCode && <a href={SIMPLEFIN} target="_blank" rel="noopener noreferrer">Add another bank <ExternalLink size={14} aria-hidden /></a>}
        </AskFirst>
      )}
    </AddModal>
  );
}

/** The cash he carries. No bank can say how much, so he does. */
export function CashForm({ account, save, close }: { account?: Doc<"accounts">; save: (cash: { id?: Doc<"accounts">["_id"]; name: string; type: Doc<"accounts">["type"]; balance: number; expectedBalance?: number }) => Promise<unknown>; close: () => void }) {
  const [amount, setAmount] = useState(account ? String(account.balance) : "");
  const [error, setError] = useState("");
  const busy = useRef(false);

  async function submit() {
    const balance = Number(amount);
    if (!amount.trim() || !Number.isFinite(balance) || balance < 0) return setError("Enter it as a number, like 60 or 60.50.");
    if (busy.current) return;
    busy.current = true;
    try {
      await save({ id: account?._id, name: account?.name ?? "Cash", type: account?.type ?? "other", balance, expectedBalance: account?.balance });
      close();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <AddModal title="Your cash" open onClose={close} onSubmit={() => void submit()} submitLabel="Save" accentColor="">
      <FormField label="How much are you carrying? ($)"><FormInput value={amount} onChange={(v) => { setAmount(v); setError(""); }} onEnter={() => void submit()} type="number" placeholder="0.00" /></FormField>
      {error && <p role="alert" className="bk-trouble">{error}</p>}
    </AddModal>
  );
}

/** A connected account: the balance is the bank's, unless he types a newer one. The name and the type are his. */
export function LiveForm({ account, now, close, takenOff }: { account: LiveAccount; now: number; close: () => void; takenOff: TakenOff }) {
  const changeAccount = useMutation(api.banks.changeAccount);
  const [name, setName] = useState(liveName(account));
  const [kind, setKind] = useState<Kind>(kindOf(account));
  const [balance, setBalance] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const own = liveName({ ...account, label: undefined });

  async function save(change: { label?: string; as?: Kind; off?: boolean; balance?: number }) {
    if (busy.current) return;
    busy.current = true;
    try {
      await changeAccount({ key: account.key, ...change });
      close();
      if (change.off) takenOff(liveName(account), "hidden", () => void changeAccount({ key: account.key, off: false }));
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      busy.current = false;
    }
  }

  function submit() {
    const typed = parseAmount(balance);
    if (typed === "invalid") return setError("Enter the balance as a number, like 60 or 60.50.");
    void save({ label: name.trim() === own ? "" : name.trim(), ...(kind !== kindOf(account) && { as: kind }), ...(typed !== null && { balance: typed }) });
  }

  const day = asOf(account.at, now);
  const when = day === "Today" || day === "Yesterday" ? day.toLowerCase() : `as of ${day}`;
  return (
    <AddModal title={liveName(account)} open onClose={close} accentColor=""
      onSubmit={submit}>
      <p className="bk-real"><strong><Amount>{formatDollars(kindOf(account) === "debt" ? Math.abs(account.balance) : account.balance)}</Amount></strong> <MoneyEye of={liveName(account)} /> {account.byHand ? "typed by you" : `straight from ${account.bank}`}, {when}</p>
      <FormField label="New balance ($)"><FormInput value={balance} onChange={(v) => { setBalance(v); setError(""); }} onEnter={submit} type="number" placeholder="Only if the one above is old" /></FormField>
      <p className="bk-quiet">What you type stays until {account.bank} sends a newer balance.</p>
      <FormField label="Name"><FormInput value={name} onChange={setName} placeholder={own} /></FormField>
      <FormField label="Type"><FormSelect value={kind} onChange={(v) => setKind(v as Kind)} options={KIND_OPTIONS} /></FormField>
      {error && <p role="alert" className="bk-trouble">{error}</p>}
      <div className="bk-ends"><button type="button" data-bad onClick={() => void save({ off: true })}>Hide this account</button></div>
    </AddModal>
  );
}
