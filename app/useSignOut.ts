import { useClerk } from "@clerk/nextjs";
import { useState } from "react";

type Clerk = Pick<ReturnType<typeof useClerk>, "signOut" | "client">;

/**
 * Signs out and leaves, or throws while the session is still there. Clerk's own
 * signOut waits forever offline, and reports success when it cannot reach its server.
 */
export async function signOutForReal(getClerk: () => Clerk, go: (to: string) => void) {
  if (navigator.onLine === false) throw new Error("offline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("timed out")), 10_000);
  });
  const leave = () => {
    if (getClerk().client?.signedInSessions.length) throw new Error("still signed in");
    go("/sign-in");
  };
  try {
    await Promise.race([getClerk().signOut(leave), tooLong]);
    // Clerk skips the callback when the session was already gone.
    leave();
  } finally {
    clearTimeout(timer);
  }
}

export function useSignOut() {
  const clerk = useClerk();
  const [failed, setFailed] = useState(false);
  const leave = () => {
    setFailed(false);
    return signOutForReal(() => clerk, (to) => window.location.assign(to)).catch(() => setFailed(true));
  };
  return { leave, failed };
}

export const SIGN_OUT_FAILED = "You're still signed in. Check your connection and try again.";
