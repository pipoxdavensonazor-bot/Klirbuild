/**
 * Rejoue un courriel entrant reçu par Resend via le même chemin d'ingestion
 * que le webhook (/api/resend/webhook → handleResendInboundEvent).
 *
 * Usage (simulation par défaut, aucune écriture) :
 *   npx tsx scripts/replay-inbound-email.ts <email_id> [<email_id>...]
 * Écriture réelle :
 *   npx tsx scripts/replay-inbound-email.ts --apply <email_id>
 *
 * Variables requises :
 *   RESEND_ADMIN_API_KEY (ou RESEND_API_KEY) — lecture des courriels reçus
 *   DATABASE_URL — base Neon (obligatoire avec --apply)
 *
 * Idempotent : un courriel déjà enregistré (même providerId) est ignoré.
 * N'envoie aucun courriel.
 */
import { prisma } from "../src/lib/db";
import { handleResendInboundEvent } from "../src/lib/email/inbound-service";
import { isResendEmailId } from "../src/lib/email/inbound-parse";
import {
  companyInboxCandidates,
  extractAddresses,
  headerValue,
} from "../src/lib/email/inbound-thread";
import { inboundEmailDomain, isReservedInboxPrefix } from "../src/lib/email/company-email";
import { companyFromDomain } from "../src/lib/email/format-from";

type Received = {
  id: string;
  from?: string;
  to?: string[];
  cc?: string[];
  received_for?: string[];
  subject?: string;
  headers?: Record<string, unknown>;
  created_at?: string;
};

async function fetchReceived(id: string, apiKey: string): Promise<Received> {
  const res = await fetch(`https://api.resend.com/emails/receiving/${id}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw new Error(`Resend receiving ${id} : HTTP ${res.status}`);
  return (await res.json()) as Received;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const ids = args.filter((a) => a !== "--apply");
  if (!ids.length) {
    console.error("Indiquez au moins un identifiant de courriel reçu Resend.");
    process.exit(2);
  }
  const apiKey = process.env.RESEND_ADMIN_API_KEY?.trim() || process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.error("RESEND_ADMIN_API_KEY (ou RESEND_API_KEY) manquant.");
    process.exit(2);
  }
  if (!process.env.DATABASE_URL?.trim()) {
    console.error("DATABASE_URL manquant.");
    process.exit(2);
  }

  let failures = 0;
  for (const id of ids) {
    if (!isResendEmailId(id)) {
      console.error(`Identifiant invalide : ${id}`);
      failures++;
      continue;
    }
    const mail = await fetchReceived(id, apiKey);
    const recipients = extractAddresses([
      ...(mail.received_for ?? []),
      headerValue(mail.headers, "delivered-to"),
      headerValue(mail.headers, "x-original-to"),
      headerValue(mail.headers, "to"),
      ...(mail.to ?? []),
    ]);
    const candidates = companyInboxCandidates(
      recipients,
      inboundEmailDomain(),
      companyFromDomain(),
      isReservedInboxPrefix
    );
    const company = candidates.length
      ? await prisma.company.findFirst({
          where: {
            OR: candidates.map((c) => ({ inboxEmail: { equals: c, mode: "insensitive" as const } })),
          },
          select: { id: true, name: true, inboxEmail: true },
        })
      : null;
    const existing = await prisma.emailMessage.findFirst({
      where: { providerId: id, direction: "inbound" },
      select: { id: true },
    });

    console.log(
      JSON.stringify({
        id,
        createdAt: mail.created_at,
        subject: mail.subject,
        recipients,
        inboxCandidates: candidates,
        company: company ? { name: company.name, inboxEmail: company.inboxEmail } : null,
        alreadyStored: Boolean(existing),
        mode: apply ? "apply" : "dry-run",
      })
    );

    if (!apply || existing || !company) continue;

    const result = await handleResendInboundEvent({
      type: "email.received",
      created_at: mail.created_at,
      data: {
        email_id: id,
        from: mail.from,
        to: mail.to,
        received_for: mail.received_for,
        subject: mail.subject,
        headers: mail.headers,
      },
    });
    console.log(JSON.stringify({ id, result: "error" in result ? { error: result.error } : result.duplicate ? "duplicate" : "stored" }));
    if ("error" in result && result.error) failures++;
  }
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
