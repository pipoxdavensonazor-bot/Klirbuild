import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import "./globals.css";
import { LOCALE_COOKIE, normalizeLocale } from "@/lib/i18n/locales";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const OG_IMAGE = {
  url: "https://klirline.app/og-image.png",
  width: 1200,
  height: 630,
  alt: "KlirBuild — le système d'exploitation des chantiers, par Klirline Inc.",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://klirline.app"),
  title: "KlirBuild — by Klirline Inc.",
  description: "KlirBuild construction OS développé par Klirline Inc.",
  openGraph: {
    siteName: "KlirBuild",
    locale: "fr_CA",
    type: "website",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    images: [OG_IMAGE],
  },
  manifest: "/manifest.webmanifest",
  applicationName: "KlirBuild",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "KlirBuild",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: "/klirbuild-app-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0A1C31" },
    { media: "(prefers-color-scheme: dark)", color: "#0A1C31" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Langue choisie (cookie klirbuild_locale) ; français par défaut pour le SEO.
  const store = await cookies();
  const locale = normalizeLocale(store.get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans`}>
        <Providers initialLocale={locale}>{children}</Providers>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
