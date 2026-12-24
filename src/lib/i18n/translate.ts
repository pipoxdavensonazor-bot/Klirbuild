import { DEFAULT_LOCALE, normalizeLocale, type LocaleCode } from "@/lib/i18n/locales";
import { dictionaries, fr, type MessageKey } from "@/lib/i18n/messages";

export type { MessageKey };
export type TranslateVars = Record<string, string | number>;

function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : match
  );
}

/**
 * Traduit une clé dans la langue demandée.
 * - langue invalide → français ;
 * - clé absente / vide dans la langue → texte français ;
 * - clé inconnue partout → chaîne vide (jamais la clé brute, jamais d'exception).
 */
export function translate(locale: unknown, key: MessageKey | string, vars?: TranslateVars): string {
  try {
    const code: LocaleCode = normalizeLocale(locale, DEFAULT_LOCALE);
    const table = dictionaries[code] as Record<string, string> | undefined;
    const reference = fr as Record<string, string>;
    const candidate = table?.[key];
    const value =
      typeof candidate === "string" && candidate.trim() !== ""
        ? candidate
        : typeof reference[key] === "string"
          ? reference[key]
          : "";
    return interpolate(value, vars);
  } catch {
    return "";
  }
}

export type Translator = (key: MessageKey, vars?: TranslateVars) => string;

export function createTranslator(locale: unknown): Translator {
  return (key, vars) => translate(locale, key, vars);
}

/** Libellé de rôle traduit ; repli sur le code lisible si le rôle est inconnu. */
export function translateRole(locale: unknown, role: string, fallback?: string): string {
  const label = translate(locale, `role.${role}`);
  return label || fallback || role.replaceAll("_", " ");
}
