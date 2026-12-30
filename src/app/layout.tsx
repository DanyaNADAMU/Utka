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
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Theme before first paint. Setting the class after CSS loads flashes the
            wrong background on exactly the slow links this panel is used over.
            Order: park cookie, local storage, system preference. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)park_theme=(light|dark)/);var t=(m&&m[1])||localStorage.getItem("park_theme");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}var r=document.documentElement;r.classList.toggle("dark",t==="dark");r.style.colorScheme=t}catch(e){}})()`,
          }}
        />
      </head>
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
