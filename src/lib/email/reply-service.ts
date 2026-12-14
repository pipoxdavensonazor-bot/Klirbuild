import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import { getCompanyEmailContext } from "@/lib/email/company-email";
import { logEmail, sendEmail } from "@/lib/email/email-service";
import { resendReceivingUrl } from "@/lib/email/inbound-parse";
import { headerValue } from "@/lib/email/inbound-thread";
import {
  buildThreadHeaders,
  quoteOriginalText,
  replyHtml,
  replyRecipient,
  replySubject,
} from "@/lib/email/reply";

export const MAX_REPLY_LENGTH = 20_000;

type OriginalRow = {
  id: string;
  companyId: string;
  fromEmail: string;
  toEmail: string;
  subject: string;
  bodyText: string | null;
  bodyHtml: string | null;
  clientId: string | null;
  quoteId: string | null;
  invoiceId: string | null;
  providerId: string | null;
  createdAt: Date;
};

/** Courriel reçu de CETTE entreprise (jamais d'une autre) ou null. */
async function loadInboundOriginal(companyId: string, emailId: string): Promise<OriginalRow | null> {
  return prisma.emailMessage.findFirst({
    where: { id: emailId, companyId, direction: "inbound" },
    select: {
      id: true,
      companyId: true,
      fromEmail: true,
      toEmail: true,
      subject: true,
      bodyText: true,
      bodyHtml: true,
      clientId: true,
      quoteId: true,
      invoiceId: true,
      providerId: true,
      createdAt: true,
    },
  });
}

export type ReceivedMeta = {
  messageId?: string;
  replyTo?: string[];
  references?: string;
};

/**
 * Message-ID / Reply-To / References de l'original, lus chez Resend (courriel
 * reçu) — non stockés en base : aucune migration requise. Échec silencieux.
 */
export async function fetchReceivedMeta(providerId: string | null | undefined): Promise<ReceivedMeta> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey || !providerId) return {};
  const url = resendReceivingUrl(providerId);
  if (!url) return {};
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) return {};
    const data = (await res.json().catch(() => ({}))) as {
      message_id?: string | null;
      reply_to?: string[] | string | null;
      headers?: Record<string, unknown> | null;
    };
    const replyTo = Array.isArray(data.reply_to)
      ? data.reply_to
      : data.reply_to
        ? [data.reply_to]
        : [];
    const headerReplyTo = headerValue(data.headers, "reply-to");
    return {
      messageId: data.message_id ?? headerValue(data.headers, "message-id") ?? undefined,
      replyTo: replyTo.length ? replyTo : headerReplyTo ? [headerReplyTo] : [],
      references: headerValue(data.headers, "references") ?? undefined,
    };
  } catch {
    return {};
  }
}

/** Valeurs préremplies du composeur « Répondre ». */
export async function prepareReply(companyId: string, emailId: string) {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const original = await loadInboundOriginal(companyId, emailId);
  if (!original) return { error: "Message introuvable." as const, notFound: true as const };

  const [ctx, meta] = await Promise.all([
    getCompanyEmailContext(companyId),
    fetchReceivedMeta(original.providerId),
  ]);
  const to = replyRecipient({
    fromEmail: original.fromEmail,
    replyTo: meta.replyTo,
    ownAddresses: [ctx.inboxEmail, ctx.replyTo, ctx.senderEmail, ctx.platformFrom],
  });
  if (!to) return { error: "Aucune adresse de réponse valide pour ce message." as const };

  return {
    to,
    subject: replySubject(original.subject),
    body: quoteOriginalText({
      fromEmail: original.fromEmail,
      date: original.createdAt,
      bodyText: original.bodyText,
    }),
    from: ctx.displayFrom,
    replyTo: ctx.replyTo,
  };
}

export async function replyToEmail(input: {
  companyId: string;
  emailId: string;
  body: string;
  subject?: string;
}) {
  const message = input.body.trim();
  if (!message) return { error: "Message requis." as const };
  if (message.length > MAX_REPLY_LENGTH) return { error: "Message trop long." as const };
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };

  const original = await loadInboundOriginal(input.companyId, input.emailId);
  if (!original) return { error: "Message introuvable." as const, notFound: true as const };

  const [ctx, meta] = await Promise.all([
    getCompanyEmailContext(input.companyId),
    fetchReceivedMeta(original.providerId),
  ]);
  const to = replyRecipient({
    fromEmail: original.fromEmail,
    replyTo: meta.replyTo,
    ownAddresses: [ctx.inboxEmail, ctx.replyTo, ctx.senderEmail, ctx.platformFrom],
  });
  if (!to) return { error: "Aucune adresse de réponse valide pour ce message." as const };

  const subject = replySubject(input.subject?.trim() ? input.subject : original.subject);
  // Le texte saisi contient déjà la citation de l'original (préremplie, modifiable).
  const html = replyHtml(message);
  const text = message;

  const sent = await sendEmail({
    companyId: input.companyId,
    to,
    subject,
    html,
    text,
    headers: buildThreadHeaders(meta.messageId, meta.references),
  });
  if ("error" in sent && sent.error) return { error: sent.error };

  const logged = await logEmail({
    companyId: input.companyId,
    direction: "outbound",
    fromEmail: ctx.logicalFrom,
    toEmail: to,
    subject,
    bodyText: message,
    bodyHtml: html,
    clientId: original.clientId ?? undefined,
    quoteId: original.quoteId ?? undefined,
    invoiceId: original.invoiceId ?? undefined,
    providerId: "providerId" in sent ? sent.providerId : undefined,
  });
  if ("error" in logged) return { error: logged.error };

  return {
    ok: true as const,
    to,
    subject,
    delivered: "delivered" in sent ? sent.delivered : false,
    simulated: "simulated" in sent ? sent.simulated : false,
    threaded: Boolean(meta.messageId),
    email: logged,
  };
}
