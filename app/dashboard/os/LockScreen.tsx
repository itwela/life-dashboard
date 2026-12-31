"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Delete } from "lucide-react";
import { PIN_LENGTH } from "@/convex/lockLogic";
import { clockText } from "./hooks";
import { Avatar } from "./ui";
import type { Person } from "./types";
import type { Lock } from "./useLock";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "Backspace"];

interface Props {
  person: Person;
  /** "loading" while the dashboard gets its data, "open" once there is nothing to show here. */
  state: "loading" | "choose" | "locked" | "change" | "open";
  lock: Lock;
  /** Changing the PIN is over, whether or not he went through with it. */
  done: () => void;
}

/** The laptop's sign-in screen. Until the PIN is in, the dashboard behind it isn't on the page at all. */
export default function LockScreen({ person, state, lock, done }: Props) {
  const asks = state === "locked" || state === "choose" || state === "change";
  // With the PIN just typed, loading keeps the full field instead of typing it out again.
  const [asked, setAsked] = useState(false);
  if (asks && !asked) setAsked(true);
  return (
    <div className="os-lock" data-state={state} inert={state === "open"}>
      <div className="os-lock-blur" />
      <div className="os-lock-body">
        <div className="os-lock-who">
          <Avatar {...person} size="clamp(72px, 12vh, 108px)" />
          {!asks && <><Field typed={PIN_LENGTH} typing={!asked} /><p role="status">Loading</p></>}
        </div>
        {asks && <Pin key={state} state={state} lock={lock} done={done} />}
      </div>
    </div>
  );
}

/** The password field: a star for each number that is in, a dot for each that isn't. */
function Field({ typed, typing }: { typed: number; typing?: boolean }) {
  return (
    <span className="os-lock-field" data-typing={typing || undefined} aria-hidden>
      {Array.from({ length: PIN_LENGTH }, (_, i) => <i key={i} data-in={i < typed || undefined} style={{ ["--i" as string]: i }} />)}
      <ChevronRight size={15} />
    </span>
  );
}

interface PinProps {
  state: "locked" | "choose" | "change";
  lock: Pick<Lock, "open" | "choose" | "waitUntil">;
  done: () => void;
  /** A way out without the PIN, for a page that has one. */
  cancel?: () => void;
}

/** Takes the PIN, on the keys or the keyboard. */
export function Pin({ state, lock, done, cancel = state === "change" ? done : undefined }: PinProps) {
  const [step, setStep] = useState<"now" | "new" | "again">(state === "choose" ? "new" : "now");
  const [said, setSaid] = useState("");
  const [missed, setMissed] = useState(false);
  const [typed, setTyped] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  // What has been typed is only ever here, never on the page.
  const pin = useRef("");
  const chosen = useRef("");
  const current = useRef<string>(undefined);

  const until = Math.max(waitUntil, lock.waitUntil);
  const [now, setNow] = useState(() => Date.now());
  const waiting = until > now;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => { setNow(Date.now()); setSaid(""); }, until - Date.now() + 500);
    return () => window.clearTimeout(timer);
  }, [until, waiting]);

  const type = (to: string) => { pin.current = to; setTyped(to.length); };

  async function enter(given: string) {
    if (step === "new") {
      chosen.current = given;
      setSaid("");
      setStep("again");
      return type("");
    }
    if (step === "again" && given !== chosen.current) {
      setSaid("Those didn't match. Choose again.");
      setStep("new");
      return type("");
    }
    setBusy(true);
    try {
      const tried = step === "now" ? await lock.open(given) : await lock.choose(given, current.current);
      if (tried.ok && step === "now" && state === "change") {
        current.current = given;
        setSaid("");
        setStep("new");
        type("");
      } else if (tried.ok) {
        done();
      } else {
        setNow(Date.now());
        setWaitUntil(tried.waitUntil ?? 0);
        setSaid(`Wrong PIN. ${tried.left === 1 ? "One try" : `${tried.left} tries`} left.`);
        setMissed(true);
        type("");
      }
    } catch {
      setSaid("That didn't go through. Try again.");
      type("");
    } finally {
      setBusy(false);
    }
  }

  function press(key: string) {
    if (busy || waiting || pin.current.length === PIN_LENGTH) return;
    if (key === "Backspace") return type(pin.current.slice(0, -1));
    type(pin.current + key);
    if (pin.current.length === PIN_LENGTH) void enter(pin.current);
  }

  // Typed on the keyboard, with no field to click into first and nothing for a browser to offer to save.
  const latest = useRef(press);
  useEffect(() => { latest.current = press; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && cancel) return cancel();
      if (!/^(\d|Backspace)$/.test(e.key)) return;
      e.preventDefault();
      latest.current(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel]);

  const ask = step === "again" ? "Type it again" : step === "new" ? (state === "choose" ? "Choose a PIN" : "Now your new PIN") : state === "change" ? "Your PIN now" : "Enter your PIN";
  const back = new Date(until);
  return (
    <>
      <div className="os-lock-who">
        <Field typed={typed} />
        <p role="status">{waiting ? `Too many wrong tries. Try again ${back.getDate() === new Date(now).getDate() ? "" : "tomorrow "}at ${clockText(back)}.` : said || ask}</p>
        {state === "choose" && step === "new" && !said && <small>{PIN_LENGTH} numbers. You&apos;ll need it on every device, and after an hour away.</small>}
        {(missed || waiting) && <small>Forgot it? Ask Claude on your computer to reset it.</small>}
      </div>
      <div className="os-keys">
        {KEYS.map((key) => key === "" ? <span key="none" /> : (
          <button type="button" key={key} disabled={waiting} onClick={() => press(key)} aria-label={key === "Backspace" ? "Delete the last number" : undefined}>
            {key === "Backspace" ? <Delete aria-hidden /> : key}
          </button>
        ))}
      </div>
      {cancel && <button type="button" className="os-lock-cancel" onClick={cancel}>Cancel</button>}
    </>
  );
}
