import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { getDictionary } from "@/i18n/dictionaries";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { TrafficStreamProvider } from "@/components/TrafficStreamContext";

import { Suspense } from "react";
import NavigationProgress from "@/components/NavigationProgress";

// Cyrillic was missing: the panel is bilingual and the dashboard copy is mostly
// Russian, so half the interface fell back to a system face while the rest was
// Inter. `variable` hands the generated family to the token stack in globals.css
// instead of letting the loader own the whole font-family declaration.
const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Personal Dashboard",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const dictionary = await getDictionary();
  return (
    // Still forced to dark, on purpose: the screens inside this shell still carry
    // their own slate-950 classes, so following the system preference here would
    // render a light page frame around dark panels. The theme script and the
    // switch land together with the sweep that removes those classes.
    <html lang="en" className="dark">
      <body className={`${inter.variable} antialiased bg-background text-foreground min-h-screen selection:bg-primary/30`}>
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <LanguageProvider dictionary={dictionary}>
          <TrafficStreamProvider>
            {children}
          </TrafficStreamProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
