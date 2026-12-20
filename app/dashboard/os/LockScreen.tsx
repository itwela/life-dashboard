"use client";

import { useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import { Avatar } from "./ui";
import type { Person } from "./types";

/**
 * The laptop's sign-in screen, used while the dashboard loads and when it is locked.
 * Clerk has already checked who this is; this screen never stands in for that.
 */
export default function LockScreen({ person, state, onUnlock }: { person: Person; state: "loading" | "locked" | "open"; onUnlock: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // While it is up, the keyboard can only reach this screen, and Enter unlocks it.
  useEffect(() => {
    if (state === "open") return;
    const behind = [...(root.current?.parentElement?.children ?? [])].filter((el) => el !== root.current);
    behind.forEach((el) => el.setAttribute("inert", ""));
    if (state === "locked") button.current?.focus();
    return () => behind.forEach((el) => el.removeAttribute("inert"));
  }, [state]);

  return (
    <div className="os-lock" data-state={state} inert={state === "open"} ref={root}>
      <div className="os-lock-blur" />
      <button type="button" ref={button} className="os-lock-body" onClick={onUnlock} disabled={state !== "locked"} aria-label={state === "locked" ? "Unlock dashboard" : "Loading your dashboard"}>
        <Avatar {...person} size="clamp(72px, 12vh, 108px)" />
        <span className="os-lock-field">
          <i aria-hidden>{"************"}</i>
          <ChevronRight size={15} aria-hidden />
        </span>
        <em>{state === "locked" ? "Press to unlock" : "Loading"}</em>
      </button>
    </div>
  );
}
