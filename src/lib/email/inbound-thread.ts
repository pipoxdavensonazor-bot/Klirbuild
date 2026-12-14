/** Préfixes de réponse / transfert (FR, EN, ES, DE…) à retirer pour relier un fil. */
const REPLY_PREFIXES: ReadonlySet<string> = new Set([
  "re", "rep", "rép", "ref", "réf", "tr", "fw", "fwd", "wg", "aw", "sv", "rv", "antw",
]);

/** Retire un préfixe « RE: », « Re[2]: », « Réf : »… sans expression régulière (pas de ReDoS). */
function stripOnePrefix(value: string): string | null {
  const colon = value.indexOf(":");
  if (colon <= 0 || colon > 12) return null;
  let head = value.slice(0, colon).trim().toLowerCase();
  const bracket = head.indexOf("[");
  if (bracket !== -1) {
    if (!head.endsWith("]")) return null;
    const digits = head.slice(bracket + 1, -1);
    if (!digits || [...digits].some((ch) => ch < "0" || ch > "9")) return null;
    head = head.slice(0, bracket).trim();
  }
  if (!REPLY_PREFIXES.has(head)) return null;
  return value.slice(colon + 1).trim();
}

/** « RE: TR: Soumission S-001 — Koba » → « Soumission S-001 — Koba ». */
export function normalizeThreadSubject(subject: string | null | undefined): string {
  let value = (subject ?? "").slice(0, 500).split(/\s+/).filter(Boolean).join(" ");
  for (let i = 0; i < 10; i++) {
    const next = stripOnePrefix(value);
    if (next === null) break;
    value = next;
  }
  return value;
}

export type ThreadCandidate = {
  toEmail: string;
  subject: string;
  clientId?: string | null;
  quoteId?: string | null;
  invoiceId?: string | null;
};

/**
 * Trouve le courriel sortant d'origine (même correspondant, même objet
 * normalisé) parmi des candidats triés du plus récent au plus ancien.
 */
export function matchThread(
  candidates: ThreadCandidate[],
  fromEmail: string,
  subject: string
): ThreadCandidate | null {
  const from = fromEmail.trim().toLowerCase();
  const normalized = normalizeThreadSubject(subject).toLowerCase();
  if (!from) return null;
  const sameSender = candidates.filter((c) => c.toEmail.trim().toLowerCase() === from);
  if (normalized) {
    const hit = sameSender.find(
      (c) => normalizeThreadSubject(c.subject).toLowerCase() === normalized
    );
    if (hit) return hit;
  }
  return null;
}

/** Extrait les adresses d'une liste « A <a@x>, b@y » ou d'un tableau. */
export function extractAddresses(values: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const raw of values) {
    if (!raw) continue;
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const start = trimmed.lastIndexOf("<");
      const end = trimmed.lastIndexOf(">");
      const addr = (start !== -1 && end > start ? trimmed.slice(start + 1, end) : trimmed)
        .trim()
        .toLowerCase();
      if (addr.includes("@") && !out.includes(addr)) out.push(addr);
    }
  }
  return out;
}

/**
 * Choisit l'adresse générée d'origine (prefixe@<domaine de réception>) parmi
 * les destinataires et en-têtes disponibles, dans l'ordre de priorité fourni.
 * Retourne null si aucune adresse du domaine de réception n'est trouvée.
 */
export function pickGeneratedRecipient(
  sources: Array<string | string[] | null | undefined>,
  inboundDomain: string
): string | null {
  const domain = inboundDomain.trim().toLowerCase();
  for (const source of sources) {
    const values = Array.isArray(source) ? source : [source];
    const hit = extractAddresses(values).find((a) => a.endsWith(`@${domain}`));
    if (hit) return hit;
  }
  return null;
}

/** Lit un en-tête (insensible à la casse) dans un objet d'en-têtes Resend. */
export function headerValue(
  headers: Record<string, unknown> | null | undefined,
  name: string
): string | null {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!key) return null;
  const value = headers[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((v) => typeof v === "string").join(", ");
  return null;
}

/**
 * Adresses de boîte candidates pour des destinataires reçus :
 * - `prefixe@<domaine de réception>` tel quel ;
 * - `prefixe@<domaine d'envoi>` (ex. klirline.ca, adresse affichée dans le From)
 *   → `prefixe@<domaine de réception>`, sauf préfixe réservé.
 * Retourne les adresses générées correspondantes, sans doublon, par priorité.
 */
export function companyInboxCandidates(
  addresses: string[],
  inboundDomain: string,
  fromDomain: string | null,
  isReserved: (prefix: string) => boolean
): string[] {
  const inbound = inboundDomain.trim().toLowerCase();
  const from = fromDomain?.trim().toLowerCase() || null;
  const out: string[] = [];
  const add = (a: string) => {
    if (!out.includes(a)) out.push(a);
  };
  for (const raw of addresses) {
    const addr = raw.trim().toLowerCase();
    const at = addr.lastIndexOf("@");
    if (at <= 0) continue;
    const local = addr.slice(0, at);
    const host = addr.slice(at + 1);
    if (host === inbound) add(`${local}@${inbound}`);
  }
  if (from && from !== inbound) {
    for (const raw of addresses) {
      const addr = raw.trim().toLowerCase();
      const at = addr.lastIndexOf("@");
      if (at <= 0) continue;
      const local = addr.slice(0, at);
      const host = addr.slice(at + 1);
      if (host === from && !isReserved(local)) add(`${local}@${inbound}`);
    }
  }
  return out;
}

/**
 * Destinataire d'origine à enregistrer : adresse sur le domaine de réception,
 * sinon adresse d'entreprise sur le domaine d'envoi (préfixe non réservé).
 */
export function pickCompanyRecipient(
  sources: Array<string | string[] | null | undefined>,
  inboundDomain: string,
  fromDomain: string | null,
  isReserved: (prefix: string) => boolean
): string | null {
  const direct = pickGeneratedRecipient(sources, inboundDomain);
  if (direct) return direct;
  const from = fromDomain?.trim().toLowerCase() || null;
  if (!from || from === inboundDomain.trim().toLowerCase()) return null;
  for (const source of sources) {
    const values = Array.isArray(source) ? source : [source];
    const hit = extractAddresses(values).find((a) => {
      const at = a.lastIndexOf("@");
      return at > 0 && a.slice(at + 1) === from && !isReserved(a.slice(0, at));
    });
    if (hit) return hit;
  }
  return null;
}
