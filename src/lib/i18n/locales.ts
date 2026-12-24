/**
 * Langues d'interface KlirBuild : français, anglais, espagnol, créole haïtien.
 * N'importe quel utilisateur, sur n'importe quel marché, peut choisir librement l'une des 4 langues.
 */
export const SUPPORTED_LOCALES = ["fr", "en", "es", "ht"] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: LocaleCode = "fr";

/** Cookie lisible côté serveur (layout racine) et côté client. */
export const LOCALE_COOKIE = "klirbuild_locale";
/** Clé localStorage miroir du cookie. */
export const LOCALE_STORAGE_KEY = "klirbuild_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const localeLabels: Record<LocaleCode, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  ht: "Kreyòl ayisyen",
};

export const localeShortLabels: Record<LocaleCode, string> = {
  fr: "FR",
  en: "EN",
  es: "ES",
  ht: "HT",
};

export function isLocaleCode(value: unknown): value is LocaleCode {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Normalise une valeur brute (cookie, ?lang=, Accept-Language partiel) vers une langue supportée.
 * Accepte la casse et les variantes régionales (« ES », « es-DO », « ht_HT », « fr-CA »).
 * Toute valeur invalide retombe sur `fallback` (français par défaut).
 */
export function normalizeLocale(value: unknown, fallback: LocaleCode = DEFAULT_LOCALE): LocaleCode {
  if (typeof value !== "string") return fallback;
  const raw = value.trim().toLowerCase();
  if (!raw) return fallback;
  const base = raw.split(/[-_]/)[0];
  return isLocaleCode(base) ? base : fallback;
}

/** Comme normalizeLocale, mais renvoie null si la valeur est absente ou invalide. */
export function parseLocale(value: unknown): LocaleCode | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  return isLocaleCode(base) ? base : null;
}

/** Lit la langue dans une chaîne `document.cookie`. */
export function readLocaleFromCookieString(cookie: string | null | undefined): LocaleCode | null {
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === LOCALE_COOKIE) {
      try {
        return parseLocale(decodeURIComponent(rest.join("=")));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function localeCookieString(locale: LocaleCode): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
}
