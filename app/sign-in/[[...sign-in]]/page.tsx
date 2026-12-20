import { SignIn } from "@clerk/nextjs";

export default function Page() {
  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "#0b0d13",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* The same blurred skyline as the dashboard's own loading screen. */}
      <div aria-hidden style={{ position: "absolute", inset: -60, background: "url(/os/skyline-night.jpg) center / cover", filter: "blur(28px) brightness(0.7)" }} />
      <div style={{ position: "relative" }}>
        <SignIn fallbackRedirectUrl="/dashboard" forceRedirectUrl="/dashboard" />
      </div>
    </div>
  );
}
