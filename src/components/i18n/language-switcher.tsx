"use client";

import { Languages } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import {
  SUPPORTED_LOCALES,
  localeLabels,
  localeShortLabels,
  type LocaleCode,
} from "@/lib/i18n/locales";
import { cn } from "@/lib/utils";

type Variant = "compact" | "select" | "buttons";
type Tone = "light" | "dark";

/**
 * Sélecteur de langue global (FR · EN · ES · HT).
 * - compact : boutons courts, pour les barres de navigation ;
 * - select : menu déroulant, pour /markets, /settings, /profile ;
 * - buttons : liste de boutons avec le nom complet de chaque langue.
 */
export function LanguageSwitcher({
  variant = "compact",
  tone = "light",
  className,
  onChange,
}: {
  variant?: Variant;
  tone?: Tone;
  className?: string;
  onChange?: (locale: LocaleCode) => void;
}) {
  const { locale, setLocale, t } = useI18n();

  function choose(next: LocaleCode) {
    if (next === locale) return;
    setLocale(next);
    try {
      // Garde ?lang= cohérent quand la page est ouverte avec ce paramètre (accueil, tarifs…).
      const url = new URL(window.location.href);
      if (url.searchParams.has("lang")) {
        url.searchParams.set("lang", next);
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch {
      /* ignore */
    }
    onChange?.(next);
  }

  if (variant === "select") {
    return (
      <label className={cn("inline-flex items-center gap-2 text-sm", className)}>
        <Languages className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">{t("language.choose")}</span>
        <select
          aria-label={t("language.choose")}
          className="h-9 rounded-md border border-border bg-background px-2 text-sm"
          value={locale}
          onChange={(e) => choose(e.target.value as LocaleCode)}
        >
          {SUPPORTED_LOCALES.map((code) => (
            <option key={code} value={code}>
              {localeLabels[code]}
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (variant === "buttons") {
    return (
      <div role="group" aria-label={t("language.choose")} className={cn("flex flex-wrap gap-2", className)}>
        {SUPPORTED_LOCALES.map((code) => {
          const active = code === locale;
          return (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={active}
              onClick={() => choose(code)}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm transition",
                active
                  ? "border-brand-500 bg-brand-500 text-white"
                  : "border-border bg-background hover:border-brand-300"
              )}
            >
              <span className="text-xs font-semibold uppercase">{localeShortLabels[code]}</span>
              <span>{localeLabels[code]}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const dark = tone === "dark";
  return (
    <div
      role="group"
      aria-label={t("language.choose")}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border p-0.5",
        dark ? "border-white/20" : "border-border bg-background",
        className
      )}
    >
      {SUPPORTED_LOCALES.map((code) => {
        const active = code === locale;
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            title={localeLabels[code]}
            onClick={() => choose(code)}
            className={cn(
              "rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider transition",
              active
                ? dark
                  ? "bg-[#D4AF37] text-[#0A1C31]"
                  : "bg-brand-500 text-white"
                : dark
                  ? "text-[#D4AF37] hover:bg-white/10"
                  : "text-muted-foreground hover:bg-slate-100 dark:hover:bg-slate-800"
            )}
          >
            {localeShortLabels[code]}
            <span className="sr-only"> — {localeLabels[code]}</span>
          </button>
        );
      })}
    </div>
  );
}
