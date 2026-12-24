/**
 * Partage multi-plateformes d'un lien (portail client, live).
 * Module pur : normalisation stricte de l'URL + construction des liens de partage.
 */

export type ShareTargetId = "whatsapp" | "facebook" | "linkedin" | "x" | "email";

export type ShareTarget = {
  id: ShareTargetId;
  label: string;
  href: string;
  /** mailto: s'ouvre dans le même onglet ; les réseaux dans un nouvel onglet. */
  external: boolean;
};

const MAX_URL_LENGTH = 2048;
const MAX_TEXT_LENGTH = 500;

/**
 * Normalise une URL à partager : uniquement http(s), sans identifiants, sans
 * caractères de contrôle. Retourne null si l'URL n'est pas sûre.
 * `baseOrigin` (ex. window.location.origin) permet d'accepter un chemin relatif.
 */
export function normalizeShareUrl(
  raw: string | null | undefined,
  baseOrigin?: string | null
): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_URL_LENGTH) return null;
  // Pas de caractères de contrôle, d'espaces ni d'antislash (contournements d'URL).
  if (/[\u0000-\u0020\u007f\\]/.test(value)) return null;

  let base: URL | undefined;
  if (baseOrigin) {
    try {
      const parsedBase = new URL(baseOrigin);
      if (parsedBase.protocol === "https:" || parsedBase.protocol === "http:") {
        base = parsedBase;
      }
    } catch {
      base = undefined;
    }
  }

  let url: URL;
  try {
    if (value.startsWith("/") && !value.startsWith("//")) {
      if (!base) return null;
      url = new URL(value, base.origin);
      if (url.origin !== base.origin) return null;
    } else {
      url = new URL(value);
    }
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  const href = url.href;
  return href.length <= MAX_URL_LENGTH ? href : null;
}

function cleanText(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

/** Texte + URL, pour WhatsApp / X / e-mail. */
export function shareMessage(url: string, text?: string | null): string {
  const clean = cleanText(text);
  return clean ? `${clean} ${url}` : url;
}

export function buildShareTargets(
  url: string,
  options?: { text?: string | null; subject?: string | null }
): ShareTarget[] {
  const safeUrl = normalizeShareUrl(url);
  if (!safeUrl) return [];
  const message = shareMessage(safeUrl, options?.text);
  const subject = cleanText(options?.subject) || "Lien KlirBuild";
  const enc = encodeURIComponent;
  return [
    {
      id: "whatsapp",
      label: "WhatsApp",
      href: `https://wa.me/?text=${enc(message)}`,
      external: true,
    },
    {
      id: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${enc(safeUrl)}`,
      external: true,
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(safeUrl)}`,
      external: true,
    },
    {
      id: "x",
      label: "X",
      href: `https://x.com/intent/tweet?text=${enc(cleanText(options?.text))}&url=${enc(safeUrl)}`,
      external: true,
    },
    {
      id: "email",
      label: "Courriel",
      href: `mailto:?subject=${enc(subject)}&body=${enc(message)}`,
      external: false,
    },
  ];
}
