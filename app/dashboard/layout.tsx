"use client";

import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { ReactNode, useEffect, useState } from "react";
import { SIGN_OUT_FAILED, useSignOut } from "../useSignOut";

const screen = { minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 16, padding: 24, background: "#0b0d13", color: "#fff", textAlign: "center" } as const;
const button = { padding: "12px 20px", borderRadius: 12, border: "1px solid #ffffff40", color: "#fff", background: "none", cursor: "pointer" } as const;
const title = { margin: 0, fontSize: "1.25rem" } as const;

function Connecting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 8_000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <main style={screen} aria-busy="true" aria-label="Loading your dashboard">
      {slow && (
        <>
          <h1 style={title}>Still connecting</h1>
          <button type="button" style={button} onClick={() => window.location.reload()}>Try again</button>
        </>
      )}
    </main>
  );
}

/**
 * Nothing on the dashboard asks for data until Convex has accepted the sign-in.
 * Clerk saying "signed in" comes a moment earlier, and a query sent then is refused.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { leave, failed } = useSignOut();
  return (
    <>
      <AuthLoading><Connecting /></AuthLoading>
      <Unauthenticated>
        <main style={screen}>
          <h1 style={title}>Your sign-in needs refreshing</h1>
          <button type="button" style={button} onClick={() => window.location.reload()}>Try again</button>
          <button type="button" style={button} onClick={() => void leave()}>Sign in again</button>
          {failed && <p role="alert" style={{ margin: 0 }}>{SIGN_OUT_FAILED}</p>}
        </main>
      </Unauthenticated>
      <Authenticated>{children}</Authenticated>
    </>
  );
}
