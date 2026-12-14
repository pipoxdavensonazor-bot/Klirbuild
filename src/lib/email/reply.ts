import { parseMailbox, isValidEmailAddress } from "@/lib/email/format-from";
import { extractAddresses, normalizeThreadSubject } from "@/lib/email/inbound-thread";

/** « Re: Objet » sans doubler « Re: » / « RE: » / « TR: » / « Fwd: ». */
export function replySubject(subject: string | null | undefined): string {
  const base = normalizeThreadSubject(subject);
  return base ? `Re: ${base}` : "Re: (sans objet)";
}

/**
 * Destinataire d'une réponse : l'adresse Reply-To de l'expéditeur si elle est
 * valide, sinon son adresse From. Jamais une adresse de la plateforme/entreprise
 * (évite les boucles) ni une adresse système (noreply, mailer-daemon…).
 */
export function replyRecipient(input: {
  fromEmail: string;
  replyTo?: string | string[] | null;
  ownAddresses?: Array<string | null | undefined>;
}): string | null {
  const own = new Set(
    extractAddresses(input.ownAddresses ?? []).map((a) => a.toLowerCase())
  );
  const replyToList = Array.isArray(input.replyTo) ? input.replyTo : [input.replyTo];
  const candidates = [
    ...extractAddresses(replyToList),
    ...extractAddresses([input.fromEmail]),
  ];
  for (const candidate of candidates) {
    if (!isValidEmailAddress(candidate)) continue;
    if (own.has(candidate)) continue;
    const local = candidate.split("@")[0] ?? "";
    if (["mailer-daemon", "postmaster", "noreply", "no-reply", "donotreply", "do-not-reply"].includes(local)) continue;
    return candidate;
  }
  return null;
}

const MAX_QUOTE_CHARS = 8000;

/** Corps texte d'une réponse : message + citation de l'original (préfixe « > »). */
export function quoteOriginalText(input: {
  fromEmail: string;
  date: Date | string;
  bodyText?: string | null;
}): string {
  const date = typeof input.date === "string" ? new Date(input.date) : input.date;
  const when = Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" });
  const original = (input.bodyText ?? "").replace(/\r\n?/g, "\n").trim().slice(0, MAX_QUOTE_CHARS);
  const quoted = original
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  const header = `Le ${when || "—"}, ${input.fromEmail} a écrit :`;
  return `\n\n${header}\n${quoted}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * HTML d'une réponse à partir du texte saisi : les lignes citées (« > ») sont
 * regroupées en blockquote, le reste en paragraphes. Tout est échappé.
 */
export function replyHtml(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").trim().split("\n");
  const out: string[] = [];
  let mode: "text" | "quote" | null = null;
  let buffer: string[] = [];
  const flush = () => {
    if (!buffer.length || !mode) return;
    const html = buffer.map((l) => escapeHtml(l)).join("<br/>");
    out.push(
      mode === "quote"
        ? `<blockquote style="margin:8px 0;padding-left:12px;border-left:3px solid #cbd5e1;color:#475569;">${html}</blockquote>`
        : `<p>${html}</p>`
    );
    buffer = [];
  };
  for (const line of lines) {
    const quoted = line.startsWith(">");
    const next = quoted ? "quote" : "text";
    if (next !== mode) {
      flush();
      mode = next;
    }
    buffer.push(quoted ? line.replace(/^>\s?/, "") : line);
  }
  flush();
  return out.join("");
}

const MESSAGE_ID_RE = /^<[^<>\s@]+@[^<>\s@]+>$/;

/** Normalise un Message-ID (ajoute les chevrons) ; null si invalide ou avec saut de ligne. */
export function normalizeMessageId(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/[\r\n]/.test(v)) return null;
  const withBrackets = v.startsWith("<") ? v : `<${v}>`;
  return MESSAGE_ID_RE.test(withBrackets) && withBrackets.length <= 998 ? withBrackets : null;
}

/** En-têtes de fil : In-Reply-To = Message-ID de l'original ; References = chaîne + original. */
export function buildThreadHeaders(
  messageId: string | null | undefined,
  references?: string | null
): Record<string, string> | undefined {
  const id = normalizeMessageId(messageId);
  if (!id) return undefined;
  const chain = (references ?? "")
    .split(/\s+/)
    .map((r) => normalizeMessageId(r))
    .filter((r): r is string => Boolean(r) && r !== id);
  const refs = [...chain.slice(-9), id];
  return { "In-Reply-To": id, References: refs.join(" ") };
}

export type ThreadMessage = {
  id: string;
  direction: string;
  fromEmail: string;
  toEmail: string;
  subject: string;
  createdAt: string;
};

/** Messages de la même conversation (même correspondant + objet normalisé), du plus ancien au plus récent. */
export function threadOf<T extends ThreadMessage>(emails: T[], original: ThreadMessage): T[] {
  const subject = normalizeThreadSubject(original.subject).toLowerCase();
  const counterpart = (original.direction === "inbound" ? original.fromEmail : original.toEmail)
    .trim()
    .toLowerCase();
  const peer = (m: ThreadMessage) =>
    (m.direction === "inbound" ? m.fromEmail : m.toEmail).trim().toLowerCase();
  return emails
    .filter(
      (m) =>
        m.id === original.id ||
        (normalizeThreadSubject(m.subject).toLowerCase() === subject && peerMatches(peer(m), counterpart))
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function peerMatches(a: string, b: string) {
  const pa = parseMailbox(a)?.email ?? a;
  const pb = parseMailbox(b)?.email ?? b;
  return pa === pb;
}
