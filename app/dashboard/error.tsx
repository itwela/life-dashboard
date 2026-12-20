"use client";

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 16, padding: 24, background: "#0b0d13", color: "#fff", textAlign: "center" }}>
      <h1 style={{ margin: 0, fontSize: "1.25rem" }}>The dashboard couldn&apos;t load</h1>
      <button type="button" onClick={reset} style={{ padding: "12px 20px", borderRadius: 12, border: "1px solid #ffffff40", color: "#fff", background: "none", cursor: "pointer" }}>Try again</button>
    </main>
  );
}
