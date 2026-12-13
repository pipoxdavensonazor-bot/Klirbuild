/** Préfixes de réponse / transfert (FR, EN, ES, DE…) à retirer pour relier un fil. */
const REPLY_PREFIX_RE = /^\s*(?:re|r[ée]p|réf|ref|tr|fw|fwd|wg|aw|sv|rv|antw)\s*(?:\[\d+\])?\s*:\s*/i;

/** « RE: TR: Soumission S-001 — Koba » → « Soumission S-001 — Koba ». */
export function normalizeThreadSubject(subject: string | null | undefined): string {
  let value = (subject ?? "").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 10 && REPLY_PREFIX_RE.test(value); i++) {
    value = value.replace(REPLY_PREFIX_RE, "").trim();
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
