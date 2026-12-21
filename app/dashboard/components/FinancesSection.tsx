"use client";

import { AppPanel } from "@/app/dashboard/os/ui";
import { useState, useRef } from "react";
import { ConvexError } from "convex/values";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import type { SaveResult } from "@/convex/lib/files";
import { uploadFile } from "@/app/dashboard/uploadFile";
import AddModal, { FormField, FormInput, FormSelect } from "./AddModal";

const ACCENT = "#1ba25c";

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
  accounts: Doc<"accounts">[];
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
  isDark?: boolean;
}

const typeColor: Record<string, string> = {
  checking: "var(--os-info)",
  savings: "var(--os-good)",
  investment: "var(--os-warn)",
  debt: "var(--os-bad)",
  other: "var(--os-alt)",
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export default function FinancesSection({
  accounts,
  financeFiles,
  upsertAccount,
  generateUploadUrl,
  saveFinanceFile,
  deleteFinanceFile,
  isDark = true,
}: Props) {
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

  const textMain  = "text-[var(--os-ink)]";
  const text90    = "text-[var(--os-ink)]";
  const text50    = "text-[var(--os-ink-2)]";
  const text40    = "text-[var(--os-ink-2)]";
  const text35    = "text-[var(--os-ink-2)]";
  const text25    = "text-[var(--os-ink-2)]";
  const inputCls  = "bg-[var(--os-card)] border border-[var(--os-line)] text-[var(--os-ink)] placeholder-[var(--os-ink-2)]";
  const btnCls    = "bg-[var(--os-card)] border border-[var(--os-line)] hover:bg-[var(--os-card-2)]";
  const softFill  = "var(--os-card)";
  const softBorder = "1px solid var(--os-line)";
  const hoverOpenLink = "hover:bg-[var(--os-line)]";
  const deleteHover = isDark ? "hover:text-[var(--os-bad)] hover:bg-white/5" : "hover:text-[var(--os-bad)] hover:bg-black/5";

  const cash = accounts
    .filter((a) => a.type === "checking" || a.type === "savings")
    .reduce((s, a) => s + a.balance, 0);
  const investments = accounts.filter((a) => a.type === "investment").reduce((s, a) => s + a.balance, 0);
  const debt = accounts.filter((a) => a.type === "debt").reduce((s, a) => s + a.balance, 0);
  const other = accounts.filter((a) => a.type === "other").reduce((s, a) => s + a.balance, 0);
  const netWorth = cash + investments + other - debt;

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
    <AppPanel
      note={"Net worth, accounts and files"}
      actions={<button type="button" onClick={openAddAccount} className="os-btn">Add account</button>}
    >
      {accNotice && (
        <p role="alert" className="text-sm mb-3" style={{ color: "var(--os-bad)" }}>
          {accNotice}{" "}
          <button type="button" className="underline" onClick={() => setAccNotice("")}>Dismiss</button>
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:flex-1 md:min-h-0">
        <div className="flex flex-col gap-3 min-h-0">
          <div
            className="rounded-xl p-4 text-center shrink-0"
            style={{
              background: "var(--os-card)",
              border: "1px solid var(--os-line)",
            }}
          >
            <p className={`text-xs ${text40} uppercase tracking-widest mb-1`}>Total Net Worth</p>
            <p
              className="text-4xl font-semibold tracking-tight"
              style={{
                color: netWorth >= 0 ? ACCENT : "var(--os-bad)",
              }}
            >
              {fmt(netWorth)}
            </p>
            <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-2 text-xs">
              {[
                { label: "Cash", value: fmt(cash), color: "var(--os-info)" },
                { label: "Investments", value: fmt(investments), color: "var(--os-warn)" },
                { label: "Debt", value: debt > 0 ? `-${fmt(debt)}` : fmt(0), color: "var(--os-bad)" },
                ...(other !== 0 ? [{ label: "Other", value: fmt(other), color: "var(--os-alt)" }] : []),
              ].map((part) => (
                <span key={part.label} className={`whitespace-nowrap ${text50}`}>{part.label} <span style={{ color: part.color }}>{part.value}</span></span>
              ))}
            </div>
          </div>

          <div className="flex flex-col min-h-0 flex-1">
            <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>Accounts</p>
            {accounts.length === 0 ? (
              <p className={`text-sm ${text25} text-center py-4`}>No accounts yet.</p>
            ) : (
              <div className="md:flex-1 md:min-h-0 md:overflow-y-auto grid grid-cols-2 gap-2 content-start pr-1">
                {accounts.map((a) => (
                  <div
                    key={a._id}
                    className="rounded-xl p-3 cursor-pointer transition-colors"
                    style={{
                      background: `rgba(${
                        a.type === "checking"
                          ? "96,165,250"
                          : a.type === "savings"
                            ? "74,222,128"
                            : a.type === "investment"
                              ? "245,158,11"
                              : a.type === "debt"
                                ? "248,113,113"
                                : "167,139,250"
                      },0.08)`,
                      border: `1px solid color-mix(in srgb, ${typeColor[a.type]} 19%, transparent)`,
                    }}
                    onClick={() => openEditAccount(a)}
                  >
                    <p className={`text-xs ${text40} capitalize mb-0.5`}>
                      {a.type === "investment" && "investmentType" in a && a.investmentType
                        ? a.investmentType
                        : a.type}
                    </p>
                    <p className={`text-xs font-semibold ${textMain} truncate`}>{a.name}</p>
                    <p className="text-sm font-bold mt-0.5" style={{ color: typeColor[a.type] }}>
                      {a.type === "debt" ? `-${fmt(a.balance)}` : fmt(a.balance)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col min-h-0">
          <p className={`text-xs ${text40} uppercase tracking-wider mb-2 shrink-0`}>Files (e.g. credit report)</p>
          <p className={`text-xs ${text35} mb-2`}>Save with date so you know when you can get a new free one.</p>
          <div className="shrink-0 flex flex-wrap gap-2 mb-2">
            <input
              type="text"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="Name (e.g. Credit Report)"
              className={`rounded-lg px-2 py-1.5 text-xs flex-1 min-w-[120px] ${inputCls}`}
            />
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif"
              onChange={handleFileSelect}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={fileUploading}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${textMain} ${btnCls} disabled:opacity-50`}
            >
              {fileUploading ? "Uploading…" : "+ Add file"}
            </button>
            {fileError && <p role="alert" className="basis-full text-xs" style={{ color: "var(--os-bad)" }}>{fileError}</p>}
          </div>
          {financeFiles.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <p className={`text-sm ${text25} text-center`}>No files yet. Add a credit report or other doc.</p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto space-y-1.5 pr-1">
              {financeFiles.map((f) => (
                <div
                  key={f._id}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-2"
                  style={{ background: softFill, border: softBorder }}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${text90} truncate`}>{f.name}</p>
                    <p className={`text-xs ${text40}`}>
                      {new Date(f.addedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {f.url && (
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`px-2 py-1 rounded text-xs font-medium text-[var(--os-info)] ${hoverOpenLink}`}
                      >
                        Open
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (pendingDeleteId === f._id) {
                          deleteFinanceFile({ id: f._id });
                          setPendingDeleteId(null);
                        } else {
                          setPendingDeleteId(f._id);
                        }
                      }}
                      onBlur={() => setTimeout(() => setPendingDeleteId(null), 200)}
                      className={`px-2 py-1 rounded text-xs transition-colors duration-200 min-w-[52px] ${
                        pendingDeleteId !== f._id ? deleteHover : ""
                      }`}
                      style={
                        pendingDeleteId === f._id
                          ? {
                              background: "rgba(248,113,113,0.25)",
                              border: "1px solid rgba(248,113,113,0.5)",
                              color: "var(--os-bad)",
                            }
                          : { color: "var(--os-ink-2)" }
                      }
                    >
                      {pendingDeleteId === f._id ? "Sure?" : "Delete"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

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
        accentColor={ACCENT}
        isDark={isDark}
      >
        <FormField label="Account Name" isDark={isDark}>
          <FormInput value={accName} onChange={(v) => { setAccName(v); changed(); }} placeholder="e.g. Chase Checking" isDark={isDark} />
        </FormField>
        <FormField label="Type" isDark={isDark}>
          <FormSelect
            value={accType}
            onChange={(v) => { setAccType(v as typeof accType); changed(); }}
            options={[
              { value: "checking", label: "Checking" },
              { value: "savings", label: "Savings" },
              { value: "investment", label: "Investment" },
              { value: "debt", label: "Debt" },
              { value: "other", label: "Other" },
            ]}
            isDark={isDark}
          />
        </FormField>
        {accType === "investment" && (
          <FormField label="Investment type" isDark={isDark}>
            <FormSelect
              value={accInvestmentType}
              onChange={(v) => { setAccInvestmentType(v); changed(); }}
              options={[...(accInvestmentType === "" ? [{ value: "", label: "Not set" }] : []), ...INVESTMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))]}
              isDark={isDark}
            />
          </FormField>
        )}
        <FormField label="Balance ($)" isDark={isDark}>
          <FormInput value={accBalance} onChange={(v) => { setAccBalance(v); setBalanceTouched(true); changed(); }} type="number" placeholder="0.00" isDark={isDark} />
        </FormField>
        {accError && <p role="alert" className="text-sm" style={{ color: "var(--os-bad)" }}>{accError}</p>}
      </AddModal>
    </AppPanel>
  );
}
