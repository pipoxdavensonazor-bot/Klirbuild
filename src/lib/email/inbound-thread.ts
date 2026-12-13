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
