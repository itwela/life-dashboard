"use client";

import { useState, useRef, type ReactNode } from "react";
import { ConvexError } from "convex/values";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import { kindOf, type LiveAccount } from "@/convex/bankLogic";
import type { SaveResult } from "@/convex/lib/files";
import { uploadFile } from "@/app/dashboard/uploadFile";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";
import { Amount, MoneyEye, MoneyHud, OwnEye } from "@/components/money/Money";
import { AskFirst, BanksDialog, BlankCard, KIND_OPTIONS, LiveForm, type Banks, type TakenOff } from "./bank/Banks";
import { AccountCard } from "./bank/cards";
import { addUp, asOf, bankTrouble, isInHand, splitEmpty, waitingText, type Shown } from "./bank/logic";
import "./bank/bank.css";

const INVESTMENT_TYPES = [
  { value: "brokerage", label: "Brokerage" },
  { value: "401k", label: "401(k)" },
  { value: "ira", label: "IRA" },
  { value: "crypto", label: "Crypto" },
  { value: "other", label: "Other" },
] as const;

interface FinanceFileWithUrl extends Omit<Doc<"financeFiles">, "storageId"> {
  url: string | null;
}

interface Props {
  /** Everything to show: connected accounts, then the ones he typed. */
  accounts: Shown[];
  /** Only the ones he typed, even when a connected bank has taken over from one. */
  typed: Doc<"accounts">[];
  banks: Banks;
  now: number;
  setAccountRemoved: (args: { id: Id<"accounts">; removed: boolean }) => Promise<unknown>;
  takenOff: TakenOff;
  financeFiles: FinanceFileWithUrl[];
  upsertAccount: (args: {
    id?: Id<"accounts">;
    name: string;
    type: "checking" | "savings" | "investment" | "debt" | "other";
    balance?: number;
    investmentType?: string;
    expectedBalance?: number;
  }) => Promise<unknown>;
  generateUploadUrl: () => Promise<string>;
  saveFinanceFile: (args: { name: string; storageId: Id<"_storage">; notes?: string }) => Promise<SaveResult>;
  deleteFinanceFile: (args: { id: Id<"financeFiles"> }) => Promise<unknown>;
  goals: ReactNode;
  money: ReactNode;
}

/** The eye a connected account's card is under. What he owes is a row in a box, so its eye is inside the box's. */
function LiveEye({ account, children }: { account: LiveAccount; children: ReactNode }) {
  const own = <OwnEye id={account.key}>{children}</OwnEye>;
  return kindOf(account) === "debt" ? <OwnEye id="owe">{own}</OwnEye> : own;
}

const fmt = (n: number) =>
  <Amount>{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)}</Amount>;

export default function FinancesSection({
  accounts,
  typed,
  banks,
  now,
  setAccountRemoved,
  takenOff,
  financeFiles,
  upsertAccount,
  generateUploadUrl,
  saveFinanceFile,
  deleteFinanceFile,
  goals,
  money,
}: Props) {
  const [banksOpen, setBanksOpen] = useState(false);
  const [liveKey, setLiveKey] = useState<string | null>(null);
  const [accountModal, setAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Doc<"accounts"> | null>(null);
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<"checking" | "savings" | "investment" | "debt" | "other">("checking");
  const [accBalance, setAccBalance] = useState("");
  // Whether the balance was typed in since the form opened: an untouched one isn't sent.
  const [balanceTouched, setBalanceTouched] = useState(false);
  const [accError, setAccError] = useState("");
  // Each opening of the form is its own session: a save only closes or changes the form it came from.
  const accSession = useRef(0);
  const accRevision = useRef(0);
  const savingFor = useRef<number | null>(null);
  const [savingSession, setSavingSession] = useState<number | null>(null);
  const [accNotice, setAccNotice] = useState("");
  const changed = () => accRevision.current++;
  const [accInvestmentType, setAccInvestmentType] = useState<string>("brokerage");
  const [fileUploading, setFileUploading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [newFileName, setNewFileName] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<Id<"financeFiles"> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sums = addUp(accounts);
  const debts = accounts.filter((a) => a.type === "debt").sort((a, b) => b.balance - a.balance);
  const live = banks?.accounts.find((a) => a.key === liveKey);
  const trouble = bankTrouble(banks, now);
  const { cards, empty } = splitEmpty(accounts);
  const waiting = waitingText(banks, now) ?? (banks && !cards.length ? "No accounts yet." : null);

  function openAddAccount() {
    accSession.current++;
    setEditingAccount(null);
    setAccName("");
    setAccType("checking");
    setAccBalance("");
    setBalanceTouched(false);
    setAccError("");
    setAccInvestmentType("brokerage");
    setAccountModal(true);
  }
  const openAccount = (a: Shown) => (a.live ? setLiveKey(a.live.key) : openEditAccount(a));
  function openEditAccount(a: Doc<"accounts">) {
    accSession.current++;
    setEditingAccount(a);
    setAccName(a.name);
    setAccType(a.type);
    setAccBalance(String(a.balance));
    setBalanceTouched(false);
    setAccError("");
    // An investment saved with no kind stays that way until one is picked.
    setAccInvestmentType("investmentType" in a && a.investmentType ? a.investmentType : a.type === "investment" ? "" : "brokerage");
    setAccountModal(true);
  }

  async function takeOff(a: Doc<"accounts">) {
    try {
      await setAccountRemoved({ id: a._id, removed: true });
    } catch {
      setAccError("That didn't go through. Try again.");
      return;
    }
    accSession.current++;
    setAccountModal(false);
    takenOff(a.name, "taken off", () => void setAccountRemoved({ id: a._id, removed: false }));
  }

  async function handleAccountSubmit() {
    const session = accSession.current;
    if (!accName.trim() || savingFor.current === session) return;
    // A balance left as it was opened isn't sent: the assistant may have changed it while this
    // was open, and saving a new name shouldn't undo that, even if this tab was offline.
    const send = !editingAccount || balanceTouched;
    // A blank or unreadable balance ("1e" reads as blank) is asked again, never saved as 0.
    const balance = Number(accBalance);
    if (send && (accBalance.trim() === "" || !Number.isFinite(balance))) {
      setAccError("Enter the balance as a number, like 1500.25.");
      return;
    }
    const revision = accRevision.current;
    const editing = editingAccount;
    savingFor.current = session;
    setSavingSession(session);
    setAccError("");
    const here = () => accSession.current === session;
    try {
      const added = await upsertAccount({
        id: editing?._id,
        name: accName.trim(),
        type: accType,
        ...(send && { balance, ...(editing && { expectedBalance: editing.balance }) }),
        investmentType: accType === "investment" && accInvestmentType ? accInvestmentType : undefined,
      });
      // Only the form this save came from is closed, and only if nothing was changed meanwhile.
      if (!here()) return;
      if (accRevision.current === revision) setAccountModal(false);
      else {
        // The form stays open with newer changes. A new account is now saved, so the next Save
        // edits it instead of adding a second one.
        if (!editing && typeof added === "string") {
          setEditingAccount({ _id: added as Id<"accounts">, _creationTime: 0, name: accName.trim(), type: accType, balance, updatedAt: 0 } as Doc<"accounts">);
        } else if (editing && send) setEditingAccount({ ...editing, balance });
        setAccError("Saved what you had. Your newer changes are still here: press Save again to keep them.");
      }
    } catch (e) {
      const changed = e instanceof ConvexError && (e.data as { changed?: boolean }).changed;
      const now = changed ? (e.data as { balance: number }).balance : undefined;
      if (!here()) {
        const who = accName.trim().length > 60 ? `${accName.trim().slice(0, 60)}…` : accName.trim();
        setAccNotice(changed ? `${who} wasn't saved: its balance changed to $${now} first.` : `${who} didn't save.`);
        return;
      }
      if (changed && editing) {
        // The next Save means "yes, use mine".
        setEditingAccount({ ...editing, balance: now as number });
        setAccError(`This balance changed to $${now} since you opened it. Press Save again to use yours instead.`);
      } else if (e instanceof ConvexError && (e.data as { gone?: boolean }).gone) setAccError("That account is gone, so there's nothing to save it to.");
      else setAccError("That didn't save. Check the name and the balance (up to a trillion), then try again. If this page has been open a long time, reload it first.");
    } finally {
      if (savingFor.current === session) savingFor.current = null;
      setSavingSession((s) => (s === session ? null : s));
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || fileUploading) return;
    setFileUploading(true);
    setFileError("");
    try {
      const storageId = await uploadFile(file, generateUploadUrl);
      const saved = await saveFinanceFile({
        name: newFileName.trim() || file.name,
        storageId,
        notes: undefined,
      });
      if (!saved.ok) { setFileError(saved.error); return; }
      setNewFileName("");
    } catch {
      setFileError("That upload didn't go through. Try again.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
      setFileUploading(false);
    }
  }

  return (
    <div className="bk">
      <header className="bk-top">
        <div>
          <span>Net worth <MoneyEye /></span>
          <strong>{fmt(sums.worth)}</strong>
        </div>
        <dl>
          {([["Debt", sums.owed], ["Invested", sums.invested], ["Other", sums.other]] as const).map(([label, value]) => value !== 0 && (
            <div key={label}><dt>{label}</dt><dd>{fmt(value)}</dd></div>
          ))}
        </dl>
        <MoneyHud rows={[
          { of: "bank", amount: fmt(sums.bank), says: "In the bank" },
          ...(accounts.some((a) => a.type !== "debt" && isInHand(a)) ? [{ of: "cash" as const, amount: fmt(sums.inHand), says: "Cash" }] : []),
        ]} />
        <div className="bk-acts">
          {banks && <button type="button" onClick={() => setBanksOpen(true)} className="os-btn" data-quiet>Your banks</button>}
          <button type="button" onClick={openAddAccount} className="os-btn">Add account</button>
        </div>
      </header>
      {accNotice && (
        <p role="alert" className="text-sm" style={{ color: "var(--os-bad)" }}>
          {accNotice}{" "}
          <button type="button" className="underline" onClick={() => setAccNotice("")}>Dismiss</button>
        </p>
      )}
      {trouble && <p role="status" className="bk-trouble">{trouble} <button type="button" onClick={() => setBanksOpen(true)}>Take a look</button></p>}
      <div className="bk-grid">
        <section className="bk-accounts" aria-label="Accounts">
          <div className="bk-cards">
            {cards.map((a) => <AccountCard key={a._id} account={a} now={now} onClick={() => openAccount(a)} />)}
            {banks === null && <BlankCard onClick={() => setBanksOpen(true)} />}
          </div>
          {waiting && <p className="bk-none" role="status">{waiting}</p>}
          {empty.length > 0 && (
            <div className="bk-empty">
              <span>Empty</span>
              {empty.map((a) => <button key={a._id} type="button" onClick={() => openAccount(a)} title={`Edit ${a.name}`}>{a.name}</button>)}
            </div>
          )}
        </section>

        {goals}

        {debts.length > 0 && (
          <OwnEye id="owe">
            <section className="bk-box bk-owe">
              <header className="bk-head"><h2>What you owe <MoneyEye of="what you owe" /></h2><b>{fmt(sums.owed)}</b></header>
              <ul>
                {debts.map((a) => (
                  <li key={a._id}>
                    <OwnEye id={a._id}>
                      <button type="button" onClick={() => openAccount(a)} title={`Edit ${a.name}`}>
                        <span>{a.name}</span><b>{fmt(a.balance)}</b>
                        <i style={{ transform: `scaleX(${debts[0].balance > 0 ? Math.max(0, a.balance) / debts[0].balance : 0})` }} />
                      </button>
                      <MoneyEye of={a.name} />
                    </OwnEye>
                  </li>
                ))}
              </ul>
            </section>
          </OwnEye>
        )}

        <div className="bk-rail">
          <OwnEye id="flow">{money}</OwnEye>
          <section className="bk-box bk-files">
            <header className="bk-head"><h2>Files</h2></header>
            <p>Credit reports and other papers. The date tells you when you can get a new free one.</p>
            <div className="bk-upload">
              <input
                type="text"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="Name, like Credit Report"
                aria-label="File name"
                className="os-field"
              />
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif"
                onChange={handleFileSelect}
              />
              <button type="button" className="os-btn" data-quiet onClick={() => fileInputRef.current?.click()} disabled={fileUploading}>
                {fileUploading ? "Uploading…" : "Add file"}
              </button>
            </div>
            {fileError && <p role="alert" style={{ color: "var(--os-bad)" }}>{fileError}</p>}
            {financeFiles.length > 0 && (
              <ul>
                {financeFiles.map((f) => (
                  <li key={f._id}>
                    <span><strong>{f.name}</strong><em>{new Date(f.addedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</em></span>
                    {f.url && <a href={f.url} target="_blank" rel="noopener noreferrer">Open</a>}
                    <button
                      type="button"
                      data-sure={pendingDeleteId === f._id || undefined}
                      onClick={() => {
                        if (pendingDeleteId === f._id) {
                          deleteFinanceFile({ id: f._id });
                          setPendingDeleteId(null);
                        } else {
                          setPendingDeleteId(f._id);
                        }
                      }}
                      onBlur={() => setTimeout(() => setPendingDeleteId(null), 200)}
                    >
                      {pendingDeleteId === f._id ? "Sure?" : "Delete"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {banksOpen && <BanksDialog banks={banks} typed={typed} now={now} close={() => setBanksOpen(false)} />}
      {live && (
        // Under the same eye as its card, so an amount he is looking at stays when he opens it.
        <LiveEye account={live}><LiveForm key={live.key} account={live} now={now} close={() => setLiveKey(null)} takenOff={takenOff} /></LiveEye>
      )}
      <AddModal
        title={editingAccount ? "Edit Account" : "Add Account"}
        open={accountModal}
        onClose={() => {
          // A save still running for this form now reports on the page, not in a closed form.
          accSession.current++;
          setAccountModal(false);
        }}
        onSubmit={handleAccountSubmit}
        submitLabel={savingSession === accSession.current ? "Saving…" : "Save"}
        accentColor=""
      >
        <FormField label="Account Name">
          <FormInput value={accName} onChange={(v) => { setAccName(v); changed(); }} placeholder="e.g. Chase Checking" />
        </FormField>
        <FormField label="Type">
          <FormSelect
            value={accType}
            onChange={(v) => { setAccType(v as typeof accType); changed(); }}
            options={KIND_OPTIONS}
          />
        </FormField>
        {accType === "investment" && (
          <FormField label="Investment type">
            <FormSelect
              value={accInvestmentType}
              onChange={(v) => { setAccInvestmentType(v); changed(); }}
              options={[...(accInvestmentType === "" ? [{ value: "", label: "Not set" }] : []), ...INVESTMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))]}
             
            />
          </FormField>
        )}
        <FormField label="Balance ($)">
          <FormInput value={accBalance} onChange={(v) => { setAccBalance(v); setBalanceTouched(true); changed(); }} type="number" placeholder="0.00" />
        </FormField>
        {!!editingAccount?.updatedAt && <p className="bk-quiet">You last changed this {asOf(editingAccount.updatedAt, now).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}.</p>}
        {accError && <p role="alert" className="text-sm" style={{ color: "var(--os-bad)" }}>{accError}</p>}
        {editingAccount && <AskFirst key={editingAccount._id} label="Take this account off" question={`Take ${editingAccount.name} off your dashboard? It leaves your totals too.`} yes="Take it off" onYes={() => void takeOff(editingAccount)} />}
      </AddModal>
    </div>
  );
}
