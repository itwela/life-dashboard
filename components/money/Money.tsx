import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Eye as EyeOn, EyeOff } from "lucide-react";
import type { MoneyKind } from "@/convex/calendarLogic";
import "./money.css";

/** The bank's b, with a currency stroke cut through it. On a 100 by 114 box. */
const BANK = "M5 3.4C14 3.6 22 2 30 .7 39-.6 45.5 4 45 12 44.6 18 43 23 42.3 29.8 48 24 55.5 21 63.5 21 84 21 99 36.5 99 57 99 89 76 113.5 46 113.5H13.5C16.5 106 17.8 97 18.3 88.5 18.5 85.5 20.5 84.5 23 83.3 27.5 81 26.5 76.3 22 77 15 78.2 9 79.6 3.5 80.2-1.5 80.6-2.2 74.3 2 72.2 6 70.2 10 69 11.8 65.8 13.3 62.5 13.4 58.5 14 54.5 14.5 51 17 50 20.5 49.2 24.5 48.3 28.5 47.5 31 46 34.5 43.8 33 39.3 28.5 40 21.5 41 15 42.6 9.5 43.2 4.7 43.6 4.2 37.7 8 35.6 12 33.5 17 32.6 19 29.2 21.5 25 23.3 19 24.6 13.8 25.3 10.9 24 9.6 21 9.9 15.5 10.3 10 11 5.5 11 .7 11 .5 3.3 5 3.4ZM60 45C45 45 32 57 32 73 32 87 41 95.5 53 94 67 92 76 81 85.5 72.8 90 68.8 88 64.6 83.5 65.3 79 66 75 67.3 71 67.6 66 68 65.3 62.6 69 60.2 72 58.2 76 57 79.5 54.7 75 48.7 68.5 45 60 45Z";

export function BankMark({ transform }: { transform?: string }) {
  return <path d={BANK} fillRule="evenodd" transform={transform} />;
}

/** The wallet, and the slot under its flap. On a 124 by 92 box. */
const WALLET = "M18 0C6 0 0 6 0 18V74C0 86 6 92 18 92H102C116 92 124 85 124 72V69H92A17.5 17.5 0 0 1 92 34H124V30C124 22 119 18 110 18V12C115 12 117 9 117 6 117 2 114 0 109 0Z";
const SLOT = "M14 9H110V19H22C16 19 14 15 14 9Z";

/** The wallet in one colour, for the back of a card. */
export function WalletMark() {
  return <><path d={WALLET + SLOT} fillRule="evenodd" /><circle cx="96" cy="51.5" r="6.5" /></>;
}

function Wallet() {
  return (
    <>
      <path fill="#b7f5b3" d={WALLET} />
      <path fill="#6be06c" d="M7 12H110V18C119 18 121 22 121 27H92A24.5 24.5 0 0 0 92 76H118C116 82 111 85 102 85H18C10 85 7 82 7 74Z" />
      <path fill="#1d7a29" d={SLOT} />
      <circle fill="#b7f5b3" cx="96" cy="51.5" r="6.5" />
    </>
  );
}

/** Where money is: in his pocket, or in the bank. */
export type Purse = "cash" | "bank";
/** What comes in lands in the wallet. What he is charged comes out of the bank. */
const PURSE: Record<MoneyKind, Purse> = { income: "cash", charge: "bank" };

const TRACK = 14.85;

/**
 * The money symbol: a green wallet or the bank's violet b, on a dark disc.
 * `full` draws the ring round it, filled that far (0 to 1).
 */
export function MoneyDisc({ of, full }: { of: Purse | MoneyKind; full?: number }) {
  const purse = of === "income" || of === "charge" ? PURSE[of] : of;
  const ring = full !== undefined;
  return (
    <svg viewBox={ring ? "0 0 35.5 35.5" : "4 4 27.5 27.5"} className="money-disc" data-of={purse} aria-hidden>
      <circle cx="17.75" cy="17.75" r={ring ? 17.75 : 13.75} fill="#0a0c14" />
      {ring && <circle cx="17.75" cy="17.75" r={TRACK} className="money-track" />}
      {ring && full > 0 && <circle cx="17.75" cy="17.75" r={TRACK} className="money-arc" pathLength={1} strokeDasharray={`${full} 1`} />}
      <circle cx="17.75" cy="17.75" r="12.1" fill="#332f31" />
      {purse === "bank" ? <g fill="#cf9cff"><BankMark transform="translate(10.3 9.7) scale(.1355)" /></g> : <g transform="translate(11.1 12.9) scale(.1)"><Wallet /></g>}
    </svg>
  );
}

/** Whether amounts show, and the way to change that. `of` is the same for one card, box or row inside. */
export interface Eye { shown: boolean; toggle: () => void; of: (id: string) => Eye }

/** The eyes that turned what the ones above them say. The big one is "", a card's is "visa/", a row's in a box is "owe/visa/". */
type Pressed = readonly string[];

/** Pressing an eye takes everything under it along, so the big one always shows or hides the lot. */
function press(pressed: Pressed, eye: string): Pressed {
  const rest = pressed.filter((p) => !p.startsWith(eye));
  return pressed.includes(eye) ? rest : [...rest, eye];
}

export function eyeFor(pressed: Pressed, change: (how: (now: Pressed) => Pressed) => void, path = ""): Eye {
  return {
    shown: pressed.filter((p) => path.startsWith(p)).length % 2 === 1,
    toggle: () => change((now) => press(now, path)),
    of: (id) => eyeFor(pressed, change, `${path}${id}/`),
  };
}

/** The bank's amounts never show until he asks, and nothing remembers that he did. */
export const MoneyShown = createContext(eyeFor([], () => {}));

export function useMoneyEye(): Eye {
  const [pressed, change] = useState<Pressed>([]);
  return useMemo(() => eyeFor(pressed, change), [pressed]);
}

/** One card with an eye of its own, so it can show without the rest. */
export function OwnEye({ id, children }: { id: string; children: ReactNode }) {
  return <MoneyShown.Provider value={useContext(MoneyShown).of(id)}>{children}</MoneyShown.Provider>;
}

/** One of the bank's amounts: dots until he asks to see them. */
export function Amount({ children }: { children: ReactNode }) {
  if (useContext(MoneyShown).shown) return children;
  return <span className="money-dots"><span className="sr-only">hidden</span><i aria-hidden>••••</i></span>;
}

/** The eye that shows the amounts around it, or hides them again. */
export function MoneyEye({ of = "your money" }: { of?: string }) {
  const { shown, toggle } = useContext(MoneyShown);
  const does = `${shown ? "Hide" : "Show"} ${of}`;
  return <button type="button" className="money-eye" onClick={toggle} aria-label={does} title={does}>{shown ? <EyeOn /> : <EyeOff />}</button>;
}

/** An amount in the money lettering: white with a black edge. For 18px and up, where its thin cuts can be read. */
export function Cash({ children }: { children: ReactNode }) {
  return <b className="cash">{children}</b>;
}

export interface MoneyRow { of: Purse | MoneyKind; amount: ReactNode; full?: number; says: string }

/** Amounts stacked in the corner, each beside its symbol, the way the game keeps them on screen. */
export function MoneyHud({ rows }: { rows: MoneyRow[] }) {
  return (
    <span className="money-hud">
      {rows.map(({ of, amount, full, says }) => (
        <span key={of} title={says}><span className="sr-only">{says}</span><Cash>{amount}</Cash><MoneyDisc of={of} full={full} /></span>
      ))}
    </span>
  );
}
