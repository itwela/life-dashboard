import { SignIn } from "@clerk/nextjs";
import { afterSignIn } from "../afterSignIn";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const to = afterSignIn((await searchParams).redirect_url);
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
      {/* The same blurred picture as the dashboard's own loading screen: the phone's below 1024px, the city from there up. */}
      <picture>
        <source media="(max-width: 1023px)" srcSet="/os/phone-night-soft.webp" />
        <img src="/os/wall-night-soft.webp" alt="" style={{ position: "absolute", top: -60, left: -60, width: "calc(100% + 120px)", height: "calc(100% + 120px)", maxWidth: "none", objectFit: "cover", filter: "blur(28px) brightness(0.7)" }} />
      </picture>
      <div style={{ position: "relative" }}>
        <SignIn fallbackRedirectUrl={to} forceRedirectUrl={to} />
      </div>
    </div>
  );
}
