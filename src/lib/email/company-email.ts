import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import {
  buildFromHeader,
  firstValidEmail,
  resolvePlatformFromEmail,
} from "@/lib/email/format-from";

export type CompanyEmailContext = {
  companyId: string;
  companyName: string;
  senderName: string;
  /** Adresse affichée dans la boîte courriel et les journaux */
  logicalFrom: string;
  /** Adresse Resend vérifiée (domaine plateforme) */
  platformFrom: string;
  /** En-tête From complet pour Resend */
  displayFrom: string;
  replyTo: string;
  inboxEmail: string;
};

export function inboundEmailDomain() {
  return (
    process.env.INBOUND_EMAIL_DOMAIN?.trim().toLowerCase() || "inbox.klirline.ca"
  );
}

/** Adresse expéditeur plateforme (email seul, jamais « Nom <…> » ni vide). */
function platformFromAddress() {
  return resolvePlatformFromEmail();
}

/** @see buildFromHeader — conservé pour compatibilité. */
export function buildDisplayFrom(senderName: string, fromEmail: string) {
  return buildFromHeader(senderName || "Votre entreprise", fromEmail);
}

/** Slug ASCII pour local-part (ex. « Kréyol Inc. » → « kreyol-inc »). */
export function slugifyCompanyName(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "entreprise";
}

/** Préfixes réservés (adresses système / RFC 2142) — jamais attribuables à une entreprise. */
export const RESERVED_INBOX_LOCAL_PARTS: ReadonlySet<string> = new Set([
  "postmaster",
  "abuse",
  "hostmaster",
  "mailer-daemon",
  "noreply",
  "no-reply",
  "security",
  "webmaster",
  "admin",
  "administrator",
  "root",
  "support",
  "billing",
  "klirline",
  "klirbuild",
]);

const INBOX_LOCAL_PART_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

export type CompanyInboxInputResult =
  | { ok: true; inboxEmail: string; localPart: string }
  | { ok: false; error: string };

/**
 * Valide et normalise une adresse de boîte choisie par une entreprise.
 * Accepte le préfixe seul (« adm-klirbuild ») ou l'adresse complète sur le
 * domaine de réception plateforme (« adm-klirbuild@inbox.klirline.ca »).
 */
export function normalizeCompanyInboxInput(
  raw: string
): CompanyInboxInputResult {
  const domain = inboundEmailDomain();
  const value = raw.trim().toLowerCase();

  if (!value) {
    return {
      ok: false,
      error: "Indiquez le préfixe de votre boîte de réception.",
    };
  }

  let localPart = value;
  const at = value.indexOf("@");
  if (at !== -1) {
    if (value.indexOf("@", at + 1) !== -1) {
      return { ok: false, error: "Adresse de boîte de réception invalide." };
    }
    localPart = value.slice(0, at);
    const givenDomain = value.slice(at + 1);
    if (givenDomain !== domain) {
      return {
        ok: false,
        error: `L'adresse doit utiliser le domaine @${domain}.`,
      };
    }
  }

  if (
    localPart.length < 2 ||
    localPart.length > 48 ||
    !INBOX_LOCAL_PART_RE.test(localPart) ||
    localPart.includes("--")
  ) {
    return {
      ok: false,
      error:
        "Le préfixe doit contenir 2 à 48 caractères : lettres (a-z), chiffres et tirets simples, sans tiret au début ou à la fin.",
    };
  }

  if (RESERVED_INBOX_LOCAL_PARTS.has(localPart)) {
    return {
      ok: false,
      error:
        "Ce préfixe est réservé par la plateforme. Choisissez-en un autre.",
    };
  }

  return { ok: true, inboxEmail: `${localPart}@${domain}`, localPart };
}

export function isPlatformInboxEmail(email: string | null | undefined) {
  if (!email?.trim()) return false;
  const normalized = email.trim().toLowerCase();
  const domain = inboundEmailDomain();
  return normalized.endsWith(`@${domain}`);
}

/** Attribue une adresse unique sur le domaine de réception plateforme. */
export async function allocateCompanyInboxEmail(companyName: string) {
  const domain = inboundEmailDomain();
  const base = slugifyCompanyName(companyName);
  const candidates = [base, ...Array.from({ length: 50 }, (_, i) => `${base}-${i + 2}`)];

  for (const local of candidates) {
    const inboxEmail = `${local}@${domain}`;
    if (!hasDatabase()) return inboxEmail;

    const taken = await prisma.company.findFirst({
      where: { inboxEmail: { equals: inboxEmail, mode: "insensitive" } },
      select: { id: true },
    });
    if (!taken) return inboxEmail;
  }

  return `${base}-${Date.now().toString(36)}@${domain}`;
}

/**
 * Garantit une adresse dédiée plateforme. Ne remplace pas une adresse déjà
 * sur le domaine inbound.
 */
export async function ensureCompanyInboxEmail(companyId: string) {
  if (!hasDatabase()) return null;

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, inboxEmail: true },
  });
  if (!company) return null;

  if (isPlatformInboxEmail(company.inboxEmail)) {
    return company.inboxEmail!.trim().toLowerCase();
  }

  const inboxEmail = await allocateCompanyInboxEmail(company.name);
  const updated = await prisma.company.update({
    where: { id: companyId },
    data: { inboxEmail },
    select: { inboxEmail: true },
  });
  return updated.inboxEmail;
}

/** Dérive les champs courriel à la création (inboxEmail à allouer via allocate). */
export function deriveCompanyEmailFields(input: {
  companyName: string;
  adminEmail: string;
  inboxEmail: string;
}) {
  const email = input.adminEmail.trim().toLowerCase();
  return {
    email,
    emailFrom: email,
    inboxEmail: input.inboxEmail.trim().toLowerCase(),
    emailSenderName: input.companyName.trim(),
  };
}

async function loadCompanyRecord(companyId: string) {
  if (hasDatabase()) {
    const row = await prisma.company.findUnique({
      where: { id: companyId },
      select: {
        id: true,
        name: true,
        email: true,
        emailFrom: true,
        inboxEmail: true,
        emailSenderName: true,
      },
    });
    if (row) return row;
  }

  return {
    id: companyId,
    name: "Votre entreprise",
    email: null as string | null,
    emailFrom: null as string | null,
    inboxEmail: null as string | null,
    emailSenderName: null as string | null,
  };
}

export async function getCompanyEmailContext(
  companyId: string
): Promise<CompanyEmailContext> {
  const company = await loadCompanyRecord(companyId);
  const platformFrom = platformFromAddress();
  const senderName = company.emailSenderName?.trim() || company.name;
  const logicalFrom =
    company.emailFrom?.trim() ||
    company.email?.trim() ||
    company.inboxEmail?.trim() ||
    platformFrom;
  const replyTo = firstValidEmail(
    [company.inboxEmail, company.emailFrom, company.email, logicalFrom],
    platformFrom
  );
  const inboxEmail = company.inboxEmail?.trim() || company.email?.trim() || replyTo;

  return {
    companyId,
    companyName: company.name,
    senderName,
    logicalFrom,
    platformFrom,
    displayFrom: buildDisplayFrom(senderName, platformFrom),
    replyTo,
    inboxEmail,
  };
}
