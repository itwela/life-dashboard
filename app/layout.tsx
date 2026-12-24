import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Lexend } from "next/font/google";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import { Providers } from "./providers";

// Interface text, button prompts and labels, and the money lettering (numbers only, drawn for this).
const ui = Lexend({ variable: "--font-ui", subsets: ["latin"] });
const hud = Barlow_Condensed({ variable: "--font-hud", subsets: ["latin"], weight: ["600", "700"] });
const num = localFont({ src: "./money.woff2", variable: "--font-num", adjustFontFallback: false });

export const metadata: Metadata = {
  title: "Life Dashboard — The Process",
  description: "Track the process. Be the person. The results follow.",
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#14161d",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${ui.variable} ${hud.variable} ${num.variable} antialiased`}>
        <ClerkProvider>
          <Providers>{children}</Providers>
        </ClerkProvider>
      </body>
    </html>
  );
}
