import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { ONBOARDING_SCRIPT } from "@/components/onboarding/script";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Housewatch",
  description: "Every student rental near every Dutch university in one place, checked against your search.",
  // Opened from the home screen, it runs as an app (and can receive web push on iOS 16.4+).
  appleWebApp: { capable: true, title: "Housewatch", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The onboarding script may mark <html> before hydration (see components/onboarding).
    <html lang="en" className={`${figtree.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ONBOARDING_SCRIPT }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
