import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import { PALETTE_SCRIPT, PaletteSwitcher } from "@/components/brand/palette";
import { ONBOARDING_SCRIPT } from "@/components/onboarding/script";
import "./globals.css";

const body = Plus_Jakarta_Sans({
  variable: "--font-body",
  subsets: ["latin"],
});

// Headings: a grotesque with a little character, which carries most of the friendliness.
const display = Bricolage_Grotesque({
  variable: "--font-display-face",
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
});

export const metadata: Metadata = {
  title: "Housewatch",
  description: "Every student rental near every Dutch university in one place, checked against your search.",
  // Opened from the home screen, it runs as an app (and can receive web push on iOS 16.4+).
  appleWebApp: { capable: true, title: "Housewatch", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#faf7f2",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The onboarding script may mark <html> before hydration (see components/onboarding).
    <html lang="en" className={`${body.variable} ${display.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ONBOARDING_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PALETTE_SCRIPT }} />
      </head>
      <body className="min-h-full">
        {children}
        <PaletteSwitcher />
      </body>
    </html>
  );
}
