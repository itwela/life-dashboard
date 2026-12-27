import type { NextConfig } from "next";

const headers = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  // The badge sits in the bottom left corner, right on top of the desktop's start button.
  devIndicators: false,
  poweredByHeader: false,
  // Nothing here uses next/image, so its resizing endpoint stays off.
  images: { unoptimized: true },
  headers: async () => [
    { source: "/:path*", headers },
    // Wallpapers, holiday photos, the Garage and Business. Kept for a month, then checked behind the scenes. A changed one needs a new name to show at once.
    { source: "/:folder(os|holidays|garage|business)/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=31536000" }] },
  ],
};

export default nextConfig;
