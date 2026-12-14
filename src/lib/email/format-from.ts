/**
 * Construction robuste des en-têtes courriel (From / Reply-To) pour Resend.
 *
 * Resend exige `email@example.com` ou `Nom <email@example.com>`. Toute autre
 * forme (ex. `Entreprise <KlirBuild <billing@klirline.ca>>` quand EMAIL_FROM
 * contient déjà un nom d'affichage) est rejetée avec
 * « Invalid \`from\` field ».
 */

/** Expéditeur plateforme par défaut (domaine vérifié dans Resend). */
export const DEFAULT_PLATFORM_FROM_EMAIL = "billing@klirline.ca";
export const DEFAULT_DISPLAY_NAME = "Votre entreprise";
const MAX_DISPLAY_NAME_LENGTH = 80;

const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

/** Vrai si la chaîne est une adresse courriel simple (sans nom d'affichage). */
export function isValidEmailAddress(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim();
  if (v.length > 254 || v.includes("..") || v.startsWith(".")) return false;
  const local = v.split("@")[0] ?? "";
  if (local.endsWith(".")) return false;
  return EMAIL_RE.test(v);
}

function stripWrappingQuotes(value: string): string {
  let v = value.trim();
  while (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

/**
 * Extrait l'adresse (et le nom éventuel) d'une valeur de type
 * `a@b.ca`, `Nom <a@b.ca>`, `"Nom" <a@b.ca>` ou `<a@b.ca>`.
 * Retourne null si aucune adresse valide n'est trouvée.
 */
export function parseMailbox(
  raw: string | null | undefined
): { name?: string; email: string } | null {
  if (!raw) return null;
  const value = stripWrappingQuotes(raw.replace(/[\r\n\t]+/g, " "));
  if (!value || /^(undefined|null)$/i.test(value)) return null;

  if (isValidEmailAddress(value)) return { email: value };

  const open = value.lastIndexOf("<");
  const close = value.lastIndexOf(">");
  if (open !== -1 && close > open) {
    const email = stripWrappingQuotes(value.slice(open + 1, close));
    if (!isValidEmailAddress(email)) return null;
    const name = sanitizeDisplayName(value.slice(0, open));
    return name ? { name, email } : { email };
  }
  return null;
}

/**
 * Nettoie un nom d'affichage : retire les caractères de contrôle et `<>"\\`,
 * réduit les espaces, tronque. Retourne "" si rien d'utilisable.
 */
export function sanitizeDisplayName(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>"\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .trim();
}

const ATEXT_WORDS_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~ -]+$/;

/**
 * Formate un nom d'affichage pour un en-tête : tel quel s'il ne contient que
 * des caractères atext, sinon entre guillemets (RFC 5322 quoted-string) —
 * ex. `Dupont, Fils & Cie`, `Kréyol Inc.`, `O'Brien (Québec)`.
 */
export function formatDisplayName(name: string): string {
  const clean = sanitizeDisplayName(name);
  if (!clean) return "";
  if (ATEXT_WORDS_RE.test(clean)) return clean;
  return `"${clean}"`;
}

/** Adresse expéditeur plateforme (email seul) à partir de l'environnement. */
export function resolvePlatformFromEmail(
  env: Record<string, string | null | undefined> = process.env
): string {
  return (
    parseMailbox(env.EMAIL_FROM)?.email ??
    parseMailbox(env.COMPANY_INBOX_EMAIL)?.email ??
    DEFAULT_PLATFORM_FROM_EMAIL
  );
}

/** Nom d'affichage éventuellement contenu dans EMAIL_FROM (« KlirBuild <…> »). */
export function resolvePlatformFromName(
  env: Record<string, string | null | undefined> = process.env
): string | undefined {
  return parseMailbox(env.EMAIL_FROM)?.name;
}

/**
 * Construit un en-tête From valide : `Nom <email>` (ou `email` seul si le nom
 * est vide). `fromEmail` peut déjà contenir un nom d'affichage (« KlirBuild
 * <billing@…> ») : seule l'adresse est conservée. Si l'adresse est invalide,
 * retombe sur `fallbackEmail` puis sur l'expéditeur plateforme par défaut.
 */
export function buildFromHeader(
  displayName: string | null | undefined,
  fromEmail: string | null | undefined,
  fallbackEmail: string = DEFAULT_PLATFORM_FROM_EMAIL
): string {
  const parsed =
    parseMailbox(fromEmail) ??
    parseMailbox(fallbackEmail) ??
    { email: DEFAULT_PLATFORM_FROM_EMAIL };
  const name = formatDisplayName(displayName ?? "") || formatDisplayName(parsed.name ?? "");
  return name ? `${name} <${parsed.email}>` : parsed.email;
}

const INBOX_PREFIX_RE = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;

/**
 * Valide un préfixe de boîte (minuscules, [a-z0-9._-]) et retourne
 * `prefix@domaine`, ou null si invalide/vide.
 */
export function buildInboxAddress(
  prefix: string | null | undefined,
  domain: string
): string | null {
  const local = (prefix ?? "").trim().toLowerCase();
  if (!local || local.length > 64 || local.includes("..") || !INBOX_PREFIX_RE.test(local)) {
    return null;
  }
  const address = `${local}@${domain.trim().toLowerCase()}`;
  return isValidEmailAddress(address) ? address : null;
}

/** Première adresse valide parmi les candidats (pour Reply-To), sinon `fallback`. */
export function firstValidEmail(
  candidates: Array<string | null | undefined>,
  fallback: string
): string {
  for (const candidate of candidates) {
    const parsed = parseMailbox(candidate);
    if (parsed) return parsed.email;
  }
  return fallback;
}

/**
 * Domaine d'envoi des adresses d'entreprise. Par défaut « klirline.ca »
 * (domaine racine déjà vérifié dans Resend) : From = prefixe@klirline.ca.
 * « off » / « none » / « false » désactive (repli sur EMAIL_FROM).
 */
export const DEFAULT_COMPANY_FROM_DOMAIN = "klirline.ca";

export function companyFromDomain(
  env: Record<string, string | null | undefined> = process.env
): string | null {
  const configured = env.COMPANY_FROM_DOMAIN?.trim().toLowerCase().replace(/^@/, "");
  if (configured && ["off", "none", "false", "0", "disabled"].includes(configured)) {
    return null;
  }
  const raw = configured || DEFAULT_COMPANY_FROM_DOMAIN;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)) {
    return DEFAULT_COMPANY_FROM_DOMAIN;
  }
  return raw;
}

/** Préfixe d'une adresse générée `prefixe@<domaine de réception>`, sinon null. */
export function inboxPrefixOf(
  inboxEmail: string | null | undefined,
  inboundDomain: string
): string | null {
  const parsed = parseMailbox(inboxEmail);
  if (!parsed) return null;
  const at = parsed.email.lastIndexOf("@");
  if (at <= 0) return null;
  const local = parsed.email.slice(0, at).toLowerCase();
  const host = parsed.email.slice(at + 1).toLowerCase();
  if (host !== inboundDomain.trim().toLowerCase()) return null;
  return buildInboxAddress(local, host) ? local : null;
}

/**
 * Adresse d'expédition d'une entreprise : `prefixe@COMPANY_FROM_DOMAIN`
 * (par défaut prefixe@klirline.ca) si le préfixe généré est valide et non
 * réservé ; sinon null (repli sur l'expéditeur plateforme).
 */
export function resolveCompanySenderEmail(
  inboxEmail: string | null | undefined,
  env: Record<string, string | null | undefined> = process.env,
  isReserved: (prefix: string) => boolean = () => false
): string | null {
  const domain = companyFromDomain(env);
  if (!domain) return null;
  const inbound =
    env.INBOUND_EMAIL_DOMAIN?.trim().toLowerCase() || "inbox.klirline.ca";
  const prefix = inboxPrefixOf(inboxEmail, inbound);
  if (!prefix || isReserved(prefix)) return null;
  return buildInboxAddress(prefix, domain);
}
