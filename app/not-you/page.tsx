import { SignOutButton } from "@clerk/nextjs";

// Where a signed-in account that isn't the owner's ends up.
export default function Page() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 16, padding: 24, background: "#0b0d13", color: "#fff", textAlign: "center" }}>
      <h1 style={{ margin: 0, fontSize: "1.25rem" }}>This account can&apos;t open this dashboard</h1>
      <SignOutButton redirectUrl="/sign-in">
        <button type="button" style={{ padding: "12px 20px", borderRadius: 12, border: "1px solid #ffffff40", color: "#fff", background: "none", cursor: "pointer" }}>Sign in with another account</button>
      </SignOutButton>
    </main>
  );
}
