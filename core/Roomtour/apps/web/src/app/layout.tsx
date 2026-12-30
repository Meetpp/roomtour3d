import type { Metadata } from "next";
import { DM_Sans, Geist_Mono } from "next/font/google";
import { Notifications } from "@/components/notify";
import { AppShell } from "@/components/shell/app-shell";
import { ThemeProvider } from "@/components/theme-provider";
import { START_SCRIPT } from "@/i18n/language";
import { LanguageGate } from "@/i18n/language-gate";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LANDING, SITE_URL } from "@/lib/seo";
import "./globals.css";

// DM Sans is the closest open face to the Google Sans used in Flow.
const sans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const mono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Room Tour 3D",
  description: LANDING.description,
  // Next.js fills in the title and the description of each page. The picture is opengraph-image.jpg.
  openGraph: { siteName: "Room Tour 3D", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  // Hidden from search engines. A public page adds listed().
  robots: { index: false, follow: false },
  other: { google: "notranslate" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // A browser translation changes the text nodes that React owns. The next click then crashes
      // the page. The app has its own translations (F16): START_SCRIPT sets the language and the direction.
      translate="no"
      suppressHydrationWarning
      className={`${sans.variable} ${mono.variable} h-full`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: START_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <LanguageGate>
            <TooltipProvider>
              <AppShell>{children}</AppShell>
              <Notifications />
            </TooltipProvider>
          </LanguageGate>
        </ThemeProvider>
      </body>
    </html>
  );
}
