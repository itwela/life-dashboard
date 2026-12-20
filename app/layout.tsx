import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Changa_One, Lexend } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import { Providers } from "./providers";

// Interface text, button prompts and labels, and money.
const ui = Lexend({ variable: "--font-ui", subsets: ["latin"] });
const hud = Barlow_Condensed({ variable: "--font-hud", subsets: ["latin"], weight: ["600", "700"] });
const num = Changa_One({ variable: "--font-num", subsets: ["latin"], weight: "400" });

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
