"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSessionStore } from "@/lib/workforce/session";
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  localeCookieString,
  normalizeLocale,
  parseLocale,
  readLocaleFromCookieString,
  type LocaleCode,
} from "@/lib/i18n/locales";
import { createTranslator, type Translator } from "@/lib/i18n/translate";

type LocaleContextValue = {
  locale: LocaleCode;
  setLocale: (locale: LocaleCode) => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

/** Événement interne pour propager un changement de langue aux providers montés. */
const LOCALE_EVENT = "klirbuild:locale";

function safeLocalStorageGet(): LocaleCode | null {
  try {
    return parseLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Écrit cookie + localStorage + <html lang>. */
export function persistLocale(locale: LocaleCode): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = localeCookieString(locale);
  } catch {
    /* ignore */
  }
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = locale;
}

/** Préférence enregistrée : cookie d'abord (source serveur), puis localStorage. */
export function readStoredLocale(): LocaleCode | null {
  if (typeof document === "undefined") return null;
  return readLocaleFromCookieString(document.cookie) ?? safeLocalStorageGet();
}

function syncSessionLocale(locale: LocaleCode) {
  try {
    if (useSessionStore.getState().locale !== locale) useSessionStore.setState({ locale });
  } catch {
    /* store indisponible */
  }
}

/** Change la langue partout (providers, cookie, localStorage, <html lang>, store session). */
export function changeLocale(next: unknown): LocaleCode {
  const locale = normalizeLocale(next);
  persistLocale(locale);
  syncSessionLocale(locale);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<LocaleCode>(LOCALE_EVENT, { detail: locale }));
  }
  return locale;
}

/**
 * Provider de langue. La valeur initiale vient du serveur (cookie lu dans le layout racine),
 * donc le premier rendu client est identique au rendu serveur. Après montage, on applique
 * ?lang= puis la préférence enregistrée (cookie / localStorage).
 */
export function LocaleProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: {
  initialLocale?: LocaleCode;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<LocaleCode>(normalizeLocale(initialLocale));

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(changeLocale(next));
  }, []);

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<LocaleCode>).detail;
      setLocaleState(normalizeLocale(detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      const next = parseLocale(event.newValue);
      if (next) {
        setLocaleState(next);
        document.documentElement.lang = next;
        syncSessionLocale(next);
      }
    };
    window.addEventListener(LOCALE_EVENT, onChange);
    window.addEventListener("storage", onStorage);

    let fromQuery: LocaleCode | null = null;
    try {
      fromQuery = parseLocale(new URLSearchParams(window.location.search).get("lang"));
    } catch {
      fromQuery = null;
    }
    const stored = readStoredLocale();
    const chosen = fromQuery ?? stored ?? normalizeLocale(initialLocale);
    setLocaleState(chosen);
    if (fromQuery) persistLocale(fromQuery);
    else document.documentElement.lang = chosen;
    syncSessionLocale(chosen);

    // Le store session (persisté) peut réhydrater plus tard : on garde la langue choisie.
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = useSessionStore.subscribe((state) => {
        if (state.locale !== chosen && !readStoredLocale()) return;
        const current = readStoredLocale() ?? chosen;
        if (state.locale !== current) useSessionStore.setState({ locale: current });
      });
    } catch {
      /* ignore */
    }

    return () => {
      window.removeEventListener(LOCALE_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
      unsubscribe?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/**
 * Hook i18n typé. `t(key, vars?)` retombe toujours sur le français si une traduction manque.
 * Hors provider, renvoie le français (aucun crash).
 */
export function useI18n(): {
  locale: LocaleCode;
  setLocale: (locale: LocaleCode) => void;
  t: Translator;
} {
  const ctx = useContext(LocaleContext);
  const locale = ctx?.locale ?? DEFAULT_LOCALE;
  const fallbackSet = useCallback((next: LocaleCode) => {
    changeLocale(next);
  }, []);
  const t = useMemo(() => createTranslator(locale), [locale]);
  return { locale, setLocale: ctx?.setLocale ?? fallbackSet, t };
}

/** Raccourci pratique retournant directement le traducteur typé `t`. */
export function useTranslations(): Translator {
  return useI18n().t;
}
