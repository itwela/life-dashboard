import { useClerk } from "@clerk/nextjs";
import { useState } from "react";
import { forgetPictures } from "./dashboard/usePictures";

type Clerk = Pick<ReturnType<typeof useClerk>, "signOut" | "client">;

// Two presses, or a press in two places, are one sign-out.
let inFlight: Promise<void> | null = null;

/**
 * Signs out and leaves, or throws while the session is still there. Clerk's own
 * signOut waits forever offline, and reports success when it cannot reach its server.
 */
export function signOutForReal(getClerk: () => Clerk, go: (to: string) => void) {
  return (inFlight ??= attempt(getClerk, go).finally(() => { inFlight = null; }));
}

async function attempt(getClerk: () => Clerk, go: (to: string) => void) {
  if (navigator.onLine === false) throw new Error("offline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("timed out")), 10_000);
  });
  let over = false;
  const leave = () => {
    if (over) return;
    // No client at all means Clerk never loaded, so nothing was signed out.
    if (getClerk().client?.signedInSessions.length !== 0) throw new Error("still signed in");
    over = true;
    go("/sign-in");
  };
  try {
    await Promise.race([getClerk().signOut(leave), tooLong]);
    // Clerk skips the callback when the session was already gone.
    leave();
  } finally {
    over = true;
    clearTimeout(timer);
  }
}

export function useSignOut() {
  const clerk = useClerk();
  const [failed, setFailed] = useState(false);
  const leave = () => {
    setFailed(false);
    return signOutForReal(() => clerk, (to) => void forgetPictures().finally(() => window.location.assign(to))).catch(() => setFailed(true));
  };
  return { leave, failed };
}

export const SIGN_OUT_FAILED = "You're still signed in. Check your connection and try again.";
