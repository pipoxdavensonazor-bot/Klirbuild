"use client";

import { useEffect } from "react";
import { ThemeProvider } from "next-themes";
import { AndroidBackButton } from "@/components/native/android-back-button";
import { LocaleProvider } from "@/lib/i18n/client";
import type { LocaleCode } from "@/lib/i18n/locales";

function markNativeShell() {
  if (typeof window === "undefined") return;
  const cap = (
    window as Window & {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        getPlatform?: () => string;
      };
    }
  ).Capacitor;
  const native = Boolean(cap?.isNativePlatform?.());
  const root = document.documentElement;
  root.classList.toggle("capacitor-native", native);
  root.classList.toggle("capacitor-android", native && cap?.getPlatform?.() === "android");
  root.classList.toggle("capacitor-ios", native && cap?.getPlatform?.() === "ios");
}

export function Providers({
  children,
  initialLocale,
}: {
  children: React.ReactNode;
  initialLocale?: LocaleCode;
}) {
  useEffect(() => {
    markNativeShell();
    // Capacitor may inject after first paint
    const t = window.setTimeout(markNativeShell, 50);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <LocaleProvider initialLocale={initialLocale}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
        <AndroidBackButton />
        {children}
      </ThemeProvider>
    </LocaleProvider>
  );
}
