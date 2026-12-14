import crypto from "crypto";
import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import { inboundEmailDomain, isReservedInboxPrefix } from "@/lib/email/company-email";
import { companyFromDomain } from "@/lib/email/format-from";
import { recordInboundEmail } from "@/lib/email/email-service";
import { normalizeAddress, resendReceivingUrl } from "@/lib/email/inbound-parse";
import {
  extractAddresses,
  headerValue,
  matchThread,
  companyInboxCandidates,
  pickCompanyRecipient,
  pickGeneratedRecipient,
} from "@/lib/email/inbound-thread";

export type ResendReceivedEvent = {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    /** Adresse d’origine si le message a été transféré (ex. Cloudflare → Resend). */
    received_for?: string[];
    subject?: string;
    headers?: Record<string, unknown>;
  };
};

export type WebhookVerification =
  | { ok: true }
  | { ok: false; reason: "no_secret" | "missing_headers" | "bad_timestamp" | "stale_timestamp" | "signature_mismatch" };

function webhookSecrets(): string[] {
  const raw = process.env.RESEND_WEBHOOK_SECRET ?? "";
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function signatureMatches(secret: string, signedContent: string, svixSignature: string) {
  const secretPart = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(secretPart, "base64");
  } catch {
    return false;
  }
  if (!key.length) return false;
  const expected = Buffer.from(
    crypto.createHmac("sha256", key).update(signedContent).digest("base64")
  );
  for (const part of svixSignature.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const given = Buffer.from(sig);
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) {
      return true;
    }
  }
  return false;
}

/**
 * Vérifie la signature Svix d'un webhook Resend. RESEND_WEBHOOK_SECRET peut
 * contenir plusieurs secrets (rotation) séparés par une virgule ou un espace.
 */
export function verifyResendWebhookDetailed(
  payload: string,
  headers: {
    "svix-id"?: string | null;
    "svix-timestamp"?: string | null;
    "svix-signature"?: string | null;
  },
  nowSeconds: number = Math.floor(Date.now() / 1000)
): WebhookVerification {
  const secrets = webhookSecrets();
  if (!secrets.length) {
    // Fail-closed unless explicit local override.
    const allowed =
      process.env.ALLOW_INSECURE_WEBHOOKS === "true" &&
      process.env.NODE_ENV !== "production";
    return allowed ? { ok: true } : { ok: false, reason: "no_secret" };
  }

  const svixId = headers["svix-id"];
  const svixTimestamp = headers["svix-timestamp"];
  const svixSignature = headers["svix-signature"];
  if (!svixId || !svixTimestamp || !svixSignature) {
    return { ok: false, reason: "missing_headers" };
  }

  const ts = Number(svixTimestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(nowSeconds - ts) > 300) return { ok: false, reason: "stale_timestamp" };

  const signedContent = `${svixId}.${svixTimestamp}.${payload}`;
  for (const secret of secrets) {
    if (signatureMatches(secret, signedContent, svixSignature)) return { ok: true };
  }
  return { ok: false, reason: "signature_mismatch" };
}

export function verifyResendWebhook(
  payload: string,
  headers: {
    "svix-id"?: string | null;
    "svix-timestamp"?: string | null;
    "svix-signature"?: string | null;
  }
) {
  return verifyResendWebhookDetailed(payload, headers).ok;
}

async function resolveCompanyIdForRecipients(recipients: string[]) {
  const addresses = extractAddresses(recipients);
  if (!addresses.length) return null;

  // 1. Adresse générée (prefixe@inbox.klirline.ca), ou adresse du From
  //    (prefixe@klirline.ca) ramenée à prefixe@inbox.klirline.ca — prioritaire.
  const inboxCandidates = companyInboxCandidates(
    addresses,
    inboundEmailDomain(),
    companyFromDomain(),
    isReservedInboxPrefix
  );
  for (const addr of inboxCandidates) {
    const hit = await prisma.company.findFirst({
      where: { inboxEmail: { equals: addr, mode: "insensitive" } },
      select: { id: true },
    });
    if (hit) return hit.id;
  }

  // 2. Repli : adresse publique / d'envoi déclarée par l'entreprise.
  for (const addr of addresses) {
    const hit = await prisma.company.findFirst({
      where: {
        OR: [
          { email: { equals: addr, mode: "insensitive" } },
          { emailFrom: { equals: addr, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });
    if (hit) return hit.id;
  }
  return null;
}

/** Relie une réponse au courriel sortant d'origine (client, soumission, facture). */
async function resolveThreadContext(companyId: string, fromEmail: string, subject: string) {
  const from = normalizeAddress(fromEmail);
  if (!from) return null;
  const candidates = await prisma.emailMessage.findMany({
    where: {
      companyId,
      direction: "outbound",
      toEmail: { equals: from, mode: "insensitive" },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { toEmail: true, subject: true, clientId: true, quoteId: true, invoiceId: true },
  });
  return matchThread(candidates, from, subject);
}

async function resolveClientId(companyId: string, fromEmail: string) {
  const normalized = normalizeAddress(fromEmail);
  const client = await prisma.client.findFirst({
    where: {
      companyId,
      deletedAt: null,
      email: { equals: normalized, mode: "insensitive" },
    },
    select: { id: true },
  });
  return client?.id;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resend webhook arrives before body is always ready — retry briefly. */
export type ReceivedEmailContent = {
  text?: string;
  html?: string;
  /** Destinataires d'origine du transfert (clause « for » des en-têtes Received). */
  receivedFor?: string[];
  headers?: Record<string, unknown>;
  to?: string[];
};

export async function fetchReceivedEmailContent(emailId: string): Promise<ReceivedEmailContent> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return {};

  const url = resendReceivingUrl(emailId);
  if (!url) return {};
  if (url.protocol !== "https:" || url.hostname !== "api.resend.com") return {};

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          text?: string | null;
          html?: string | null;
          received_for?: string[] | null;
          headers?: Record<string, unknown> | null;
          to?: string[] | null;
        };
        const text = data.text?.trim() || undefined;
        const html = data.html?.trim() || undefined;
        const extra = {
          receivedFor: Array.isArray(data.received_for) ? data.received_for : undefined,
          headers: data.headers ?? undefined,
          to: Array.isArray(data.to) ? data.to : undefined,
        };
        if (text || html || extra.receivedFor?.length || extra.headers) {
          return { text, html, ...extra };
        }
      } else if (res.status === 404 || res.status === 409 || res.status >= 500) {
        /* content may not be ready yet — retry */
      } else {
        console.warn(
          "[inbound] Resend receiving request HTTP error",
          res.status
        );
        return {};
      }
    } catch (error) {
      console.warn("[inbound] Resend receiving request failed", error);
    }
    if (attempt < maxAttempts) await sleep(250 * attempt);
  }
  return {};
}

/** Backfill body for inbound rows saved before content was available. */
export async function hydrateInboundEmailBodies(
  emails: Array<{
    id: string;
    direction: string;
    providerId?: string | null;
    bodyText?: string | null;
    bodyHtml?: string | null;
  }>
) {
  const needs = emails.filter(
    (e) =>
      e.direction === "inbound" &&
      e.providerId &&
      !e.bodyText?.trim() &&
      !e.bodyHtml?.trim()
  );
  if (!needs.length) return emails;

  await Promise.all(
    needs.slice(0, 10).map(async (e) => {
      const content = await fetchReceivedEmailContent(e.providerId!);
      if (!content.text && !content.html) return;
      await prisma.emailMessage.update({
        where: { id: e.id },
        data: {
          bodyText: content.text ?? null,
          bodyHtml: content.html ?? null,
        },
      });
      e.bodyText = content.text ?? e.bodyText;
      e.bodyHtml = content.html ?? e.bodyHtml;
    })
  );

  return emails;
}

export async function handleResendInboundEvent(event: ResendReceivedEvent) {
  if (!hasDatabase()) {
    return { error: "DATABASE_URL requis pour enregistrer les courriels entrants." as const };
  }
  if (event.type !== "email.received" || !event.data) {
    return { ok: true as const, skipped: true as const };
  }

  const emailId = event.data.email_id;
  const from = event.data.from ?? "unknown@unknown";
  const toList = event.data.to ?? [];
  const receivedFor = event.data.received_for ?? [];
  const subject = event.data.subject?.trim() || "(sans objet)";

  // Prefer original recipient (forwarded) then envelope To — enables free
  // branding: *@inbox.klirline.ca → Cloudflare → *@estabronae.resend.app
  const eventHeaders = event.data.headers;
  const headerRecipients = [
    headerValue(eventHeaders, "delivered-to"),
    headerValue(eventHeaders, "x-original-to"),
    headerValue(eventHeaders, "to"),
  ].filter((v): v is string => Boolean(v));
  const routeCandidates = [...receivedFor, ...headerRecipients, ...toList];
  if (!routeCandidates.length) {
    return { error: "Destinataire manquant dans l'événement Resend." as const };
  }

  // Le contenu Resend contient received_for / en-têtes d'origine (le webhook
  // ne les fournit pas toujours) : on l'utilise aussi pour le routage.
  const emailIdForContent = emailId;
  const content = emailIdForContent ? await fetchReceivedEmailContent(emailIdForContent) : {};
  const contentHeaderRecipients = [
    headerValue(content.headers, "delivered-to"),
    headerValue(content.headers, "x-original-to"),
    headerValue(content.headers, "to"),
  ].filter((v): v is string => Boolean(v));
  const allCandidates = [
    ...routeCandidates,
    ...(content.receivedFor ?? []),
    ...contentHeaderRecipients,
    ...(content.to ?? []),
  ];

  const companyId = await resolveCompanyIdForRecipients(allCandidates);
  if (!companyId) {
    return { error: "Aucune entreprise ne correspond à cette adresse de réception." as const };
  }

  // Resend peut rejouer un webhook : ne pas créer de doublon.
  if (emailId) {
    const existing = await prisma.emailMessage.findFirst({
      where: { companyId, providerId: emailId, direction: "inbound" },
      select: { id: true },
    });
    if (existing) return { ok: true as const, duplicate: true as const, companyId };
  }

  const thread = await resolveThreadContext(companyId, from, subject).catch(() => null);
  const clientId = (await resolveClientId(companyId, from)) ?? thread?.clientId ?? undefined;
  const inboundDomain = inboundEmailDomain();
  const contentHeaders = content.headers;
  const displayTo =
    // Adresse d'origine (prefixe@inbox.klirline.ca ou prefixe@klirline.ca) plutôt que le relais Resend.
    pickCompanyRecipient(
      [
        receivedFor,
        content.receivedFor,
        headerRecipients,
        headerValue(contentHeaders, "delivered-to"),
        headerValue(contentHeaders, "x-original-to"),
        headerValue(contentHeaders, "to"),
        content.to,
        toList,
      ],
      inboundDomain,
      companyFromDomain(),
      isReservedInboxPrefix
    ) ||
    receivedFor.map(normalizeAddress).find(Boolean) ||
    toList.map(normalizeAddress).find(Boolean) ||
    routeCandidates[0];

  const record = await recordInboundEmail({
    companyId,
    from,
    to: displayTo,
    subject,
    bodyText: content.text,
    bodyHtml: content.html,
    clientId,
    quoteId: thread?.quoteId ?? undefined,
    invoiceId: thread?.invoiceId ?? undefined,
    providerId: emailId,
  });

  if ("error" in record && record.error) {
    return { error: record.error };
  }

  const { createNotification } = await import(
    "@/lib/notifications/notification-service"
  );
  await createNotification({
    companyId,
    title: "Nouveau courriel reçu",
    body: subject,
    href: "/inbox",
  });

  return { ok: true as const, email: record, companyId, clientId };
}
