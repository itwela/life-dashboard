"use client";

import { useClerk } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { ReactNode } from "react";

const screen = { minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 16, padding: 24, background: "#0b0d13", color: "#fff", textAlign: "center" } as const;

/**
 * Nothing on the dashboard asks for data until Convex has accepted the sign-in.
 * Clerk saying "signed in" comes a moment earlier, and a query sent then is refused.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { signOut } = useClerk();
  return (
    <>
      <AuthLoading><div style={screen} aria-busy="true" aria-label="Loading your dashboard" /></AuthLoading>
      <Unauthenticated>
        <main style={screen}>
          <h1 style={{ margin: 0, fontSize: "1.25rem" }}>Your sign-in needs refreshing</h1>
          <button type="button" onClick={() => void signOut({ redirectUrl: "/sign-in" })} style={{ padding: "12px 20px", borderRadius: 12, border: "1px solid #ffffff40", color: "#fff", background: "none", cursor: "pointer" }}>Sign in again</button>
        </main>
      </Unauthenticated>
      <Authenticated>{children}</Authenticated>
    </>
  );
}
