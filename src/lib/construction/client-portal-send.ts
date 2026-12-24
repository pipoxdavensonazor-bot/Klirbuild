import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hasDatabase } from "@/lib/auth/auth-service";
import { escapeHtml } from "@/lib/email/reply";
import { getCompanyEmailContext } from "@/lib/email/company-email";
import { logEmail, sendEmail } from "@/lib/email/email-service";
import {
  cleanText,
  generatePortalToken,
  hashPortalToken,
  isRecordId,
  portalLinkStatus,
} from "@/lib/construction/client-portal";
import { isPortalToken, portalPagePath } from "@/lib/construction/client-portal-paths";
import type { PortalError } from "@/lib/construction/client-portal-service";

export const PORTAL_SEND_MAX_MESSAGE = 2000;

const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}$/;

export const portalSendSchema = z
  .object({
    to: z
      .string()
      .trim()
      .max(180)
      .refine((v) => EMAIL_RE.test(v) && !v.includes(".."), "Adresse courriel invalide."),
    message: z.string().max(PORTAL_SEND_MAX_MESSAGE).optional().nullable(),
    token: z.string().max(64).optional().nullable(),
    regenerateIfNeeded: z.boolean().optional(),
  })
  .strict();

export type PortalSendInput = z.infer<typeof portalSendSchema>;

export function parsePortalSendRequest(
  body: unknown
): { ok: true; value: PortalSendInput } | { ok: false; error: string } {
  const parsed = portalSendSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path?.[0];
    if (field === "to") return { ok: false, error: "Adresse courriel du destinataire invalide." };
    if (field === "message") {
      return { ok: false, error: `Message trop long (${PORTAL_SEND_MAX_MESSAGE} caractères max).` };
    }
    return { ok: false, error: "Demande invalide." };
  }
  const token = parsed.data.token?.trim() || null;
  if (token && !isPortalToken(token)) return { ok: false, error: "Jeton de lien invalide." };
  return { ok: true, value: { ...parsed.data, token } };
}

/** Compare le SHA-256 du jeton fourni au hash stocké, en temps constant. */
export function portalTokenMatchesHash(token: string, storedHash: string): boolean {
  if (!isPortalToken(token) || !/^[a-f0-9]{64}$/.test(storedHash)) return false;
  const computed = Buffer.from(hashPortalToken(token), "hex");
  const stored = Buffer.from(storedHash, "hex");
  if (computed.length !== stored.length) return false;
  return timingSafeEqual(computed, stored);
}

export type PortalSendResult =
  | {
      ok: true;
      delivered: boolean;
      simulated: boolean;
      mailto?: string;
      to: string;
      regenerated: boolean;
      token?: string;
      portalPath?: string;
      link?: unknown;
    }
  | (PortalError & {
      needsRegeneration?: boolean;
      regenerated?: boolean;
      token?: string;
      portalPath?: string;
    });

export function portalAppOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // repli
    }
  }
  return "https://klirline.app";
}

export function buildPortalEmail(input: {
  companyName: string;
  jobName: string;
  jobNumber: string;
  portalUrl: string;
  message?: string | null;
  expiresAt: Date | null;
}) {
  const company = cleanText(input.companyName, 120) || "Votre entrepreneur";
  const job = [cleanText(input.jobNumber, 40), cleanText(input.jobName, 160)]
    .filter(Boolean)
    .join(" · ");
  const message = (input.message ?? "").replace(/\r\n/g, "\n").trim();
  const expiry = input.expiresAt
    ? new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(
        input.expiresAt
      )
    : null;

  const subject = `Votre portail client${job ? ` — ${job}` : ""}`.slice(0, 200);

  const messageHtml = message
    ? `<p style="white-space:pre-line">${escapeHtml(message).replace(/\n/g, "<br/>")}</p>`
    : `<p>Bonjour,</p><p>${escapeHtml(company)} vous partage l'accès à votre portail client${
        job ? ` pour le chantier ${escapeHtml(job)}` : ""
      } : avancement, photos et documents à consulter ou signer.</p>`;

  const html = `<div style="font-family:Arial,sans-serif;color:#0f172a;line-height:1.5">
${messageHtml}
<p><a href="${escapeHtml(input.portalUrl)}" style="display:inline-block;background:#1A365D;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">Ouvrir mon portail client</a></p>
<p style="font-size:12px;color:#475569">Ou copiez ce lien : ${escapeHtml(input.portalUrl)}</p>
${expiry ? `<p style="font-size:12px;color:#475569">Ce lien expire le ${escapeHtml(expiry)}.</p>` : ""}
<p style="color:#64748b;font-size:12px;margin-top:24px">— ${escapeHtml(company)}</p>
</div>`;

  const text = [
    message || `Bonjour,\n\n${company} vous partage l'accès à votre portail client${job ? ` pour le chantier ${job}` : ""}.`,
    "",
    `Ouvrir le portail : ${input.portalUrl}`,
    expiry ? `Ce lien expire le ${expiry}.` : "",
    "",
    `— ${company}`,
  ]
    .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");

  return { subject, html, text };
}

export async function sendPortalLinkEmail(
  companyId: string,
  linkId: string,
  input: PortalSendInput,
  now = new Date()
): Promise<PortalSendResult> {
  if (!hasDatabase()) return { error: "Base de données indisponible.", code: "UNAVAILABLE" };
  if (!isRecordId(linkId)) return { error: "Lien introuvable.", code: "NOT_FOUND" };

  const row = await prisma.constructionClientPortalLink.findFirst({
    where: { id: linkId, companyId },
    select: {
      id: true,
      companyId: true,
      tokenHash: true,
      revokedAt: true,
      expiresAt: true,
      job: { select: { name: true, number: true } },
      company: { select: { name: true } },
    },
  });
  if (!row || row.companyId !== companyId) return { error: "Lien introuvable.", code: "NOT_FOUND" };

  const status = portalLinkStatus(row, now);
  if (status === "revoked") {
    return { error: "Ce lien est révoqué. Régénérez-le avant de l'envoyer.", code: "CONFLICT" };
  }
  if (status === "expired") {
    return { error: "Ce lien est expiré. Prolongez sa date d'expiration avant de l'envoyer.", code: "CONFLICT" };
  }

  let token: string | null = null;
  let regenerated = false;
  const provided = input.token?.trim() || null;

  if (provided) {
    if (!portalTokenMatchesHash(provided, row.tokenHash)) {
      return {
        error:
          "Ce lien n'est plus valide (il a été régénéré). Rechargez la page ou régénérez le lien.",
        code: "CONFLICT",
      };
    }
    token = provided;
  } else if (input.regenerateIfNeeded === true) {
    const fresh = generatePortalToken();
    if (!portalPagePath(fresh)) return { error: "Service momentanément indisponible.", code: "UNAVAILABLE" };
    const updated = await prisma.constructionClientPortalLink.updateMany({
      where: { id: row.id, companyId, tokenHash: row.tokenHash },
      data: { tokenHash: hashPortalToken(fresh), tokenHint: `…${fresh.slice(-4)}` },
    });
    if (updated.count !== 1) {
      return { error: "Le lien a été modifié entre-temps. Rechargez la page.", code: "CONFLICT" };
    }
    token = fresh;
    regenerated = true;
  } else {
    return {
      error:
        "L'adresse complète du lien n'est plus disponible. Confirmez la régénération pour envoyer un nouveau lien.",
      code: "CONFLICT",
      needsRegeneration: true,
    };
  }

  const path = portalPagePath(token);
  if (!path) return { error: "Service momentanément indisponible.", code: "UNAVAILABLE" };
  const portalUrl = `${portalAppOrigin()}${path}`;

  const content = buildPortalEmail({
    companyName: row.company?.name ?? "",
    jobName: row.job?.name ?? "",
    jobNumber: row.job?.number ?? "",
    portalUrl,
    message: input.message,
    expiresAt: row.expiresAt,
  });

  const sent = await sendEmail({
    companyId,
    to: input.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
  });
  if ("error" in sent && sent.error) {
    return {
      error: regenerated
        ? `Envoi échoué : ${sent.error} Le lien a été régénéré : copiez le nouveau lien.`
        : `Envoi échoué : ${sent.error}`,
      code: "UNAVAILABLE",
      ...(regenerated ? { regenerated, token, portalPath: path } : {}),
    };
  }

  const ctx = await getCompanyEmailContext(companyId);
  await logEmail({
    companyId,
    direction: "outbound",
    fromEmail: ctx.logicalFrom,
    toEmail: input.to,
    subject: content.subject,
    bodyText: content.text,
    bodyHtml: content.html,
    providerId: "providerId" in sent ? sent.providerId : undefined,
  }).catch(() => undefined);

  return {
    ok: true,
    delivered: "delivered" in sent ? Boolean(sent.delivered) : false,
    simulated: "simulated" in sent ? Boolean(sent.simulated) : false,
    mailto: "mailto" in sent ? sent.mailto : undefined,
    to: input.to,
    regenerated,
    ...(regenerated ? { token, portalPath: path } : {}),
  };
}
