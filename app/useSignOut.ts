import { useClerk } from "@clerk/nextjs";
import { useState } from "react";

/** Leaves only once Clerk confirms, so a failed sign-out never looks like it worked. */
export function useSignOut() {
  const { signOut } = useClerk();
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    setFailed(false);
    try {
      await signOut({ redirectUrl: "/sign-in" });
      // Clerk does not redirect when the session was already gone.
      window.location.assign("/sign-in");
    } catch {
      setFailed(true);
    }
  };
  return { leave, failed };
}
export const SIGN_OUT_FAILED = "You're still signed in. Check your connection and try again.";
