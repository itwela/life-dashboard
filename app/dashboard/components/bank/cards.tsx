import { useContext, type ReactNode } from "react";
import { CreditCard, Landmark, PiggyBank, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Amount, BankMark, MoneyEye, MoneyShown, OwnEye, WalletMark } from "@/components/money/Money";
import GoalArt from "./GoalArt";
import { asOf, cardAmount, cardName, coverAmounts, formatDollars, isInHand, savingsProgress, type Shown } from "./logic";
import "./bank.css";

type Kept = Exclude<Shown["type"], "debt">;

const KIND: Record<Kept, { label: string; Icon: LucideIcon }> = {
  checking: { label: "Checking", Icon: CreditCard },
  savings: { label: "Savings", Icon: PiggyBank },
  investment: { label: "Investment", Icon: TrendingUp },
  other: { label: "Account", Icon: Landmark },
};

const IN_HAND = { label: "On you", Icon: Wallet };

const INVESTMENT_LABEL: Record<string, string> = { brokerage: "Brokerage", "401k": "401(k)", ira: "IRA", crypto: "Crypto" };

/** The violet card: the mark bleeding off one side, the name small, then the money. Cash gets the wallet instead. */
export function BankCardFace({ name, inHand, children }: { name: string; inHand?: boolean; children: ReactNode }) {
  return (
    <>
      <svg viewBox={inHand ? "0 0 124 92" : "0 0 100 114"} className="bk-mark" fill="currentColor" aria-hidden>{inHand ? <WalletMark /> : <BankMark />}</svg>
      <span className="bk-word">{name}</span>
      {children}
    </>
  );
}

/** A card in its place, with its own eye in the corner. */
export function CardSlot({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return <OwnEye id={id}><div className="bk-slot">{children}<MoneyEye of={name} /></div></OwnEye>;
}

/** An account, with the day its balance is from. */
export function AccountCard({ account, now, onClick }: { account: Pick<Shown, "_id" | "name" | "balance" | "updatedAt" | "live"> & { type: Kept; investmentType?: string }; now: number; onClick: () => void }) {
  const inHand = isInHand(account);
  const { label, Icon } = inHand ? IN_HAND : KIND[account.type];
  return (
    <CardSlot id={account._id} name={account.name}>
      <button type="button" className="bk-card" data-cash={inHand || undefined} onClick={onClick} title={`Edit ${account.name}`}>
        <BankCardFace name={cardName(account).toLowerCase()} inHand={inHand}><span className="bk-amt"><Amount>{cardAmount(account.balance)}</Amount></span></BankCardFace>
        <span className="bk-pill"><Icon aria-hidden /><b>{(account.type === "investment" && INVESTMENT_LABEL[account.investmentType ?? ""]) || label}{!inHand && (account.type === "checking" || account.type === "savings") && <span> Account</span>}</b><em>{asOf(account.updatedAt, now)}</em></span>
      </button>
    </CardSlot>
  );
}

/** One savings goal: its character, what is saved, and how far there is to go. */
export function GoalCard({ goal, note, onClick }: { goal: { name: string; current: number; target?: number; notes?: string }; note?: boolean; onClick: () => void }) {
  const { shown } = useContext(MoneyShown);
  const pct = savingsProgress(goal.current, goal.target);
  const left = goal.target === undefined ? "No target set yet" : goal.current >= goal.target ? "You made it" : <><Amount>{formatDollars(goal.target - goal.current)}</Amount> to go</>;
  return (
    <button type="button" className="bk-goal" onClick={onClick}>
      <span className="bk-pic"><GoalArt name={goal.name} pct={pct} /></span>
      <span className="bk-saved"><Amount>{formatDollars(goal.current)}</Amount></span>
      {pct !== null && (
        <span className="bk-track" role="progressbar" aria-label={`${goal.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <i style={{ transform: `scaleX(${pct / 100})` }} /><b style={{ left: `${pct}%` }} />
        </span>
      )}
      <span className="bk-left">{left}</span>
      <span className="bk-pill"><PiggyBank aria-hidden /><b>{goal.name}</b></span>
      {note && goal.notes && <span className="bk-note">{shown ? goal.notes : coverAmounts(goal.notes)}</span>}
    </button>
  );
}
