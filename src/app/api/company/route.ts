import { Prisma } from "@prisma/client/wasm";
import { hasDatabase, requireSession } from "@/lib/auth/auth-service";
import {
  forbiddenResponse,
  hasPermission,
  requirePermission,
} from "@/lib/auth/require-permission";
import { prisma } from "@/lib/db";
import { isMarketRegionId } from "@/lib/markets/regions";
import {
  ensureCompanyInboxEmail,
  inboundEmailDomain,
  normalizeCompanyInboxInput,
} from "@/lib/email/company-email";
import { NextResponse } from "next/server";

const INBOX_TAKEN_MESSAGE =
  "Cette adresse de boîte de réception est déjà utilisée par une autre entreprise.";

const companySelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  website: true,
  emailFrom: true,
  inboxEmail: true,
  emailSenderName: true,
  employerBn: true,
  logoUrl: true,
  brandingPrimary: true,
  brandingAccent: true,
  plan: true,
  subscriptionStatus: true,
  marketRegion: true,
  enabledModules: true,
} as const;

export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  if (!hasDatabase()) {
    return NextResponse.json({ error: "Base de données requise." }, { status: 503 });
  }

  await ensureCompanyInboxEmail(session.companyId);

  const company = await prisma.company.findUnique({
    where: { id: session.companyId },
    select: companySelect,
  });

  if (!company) {
    return NextResponse.json({ error: "Entreprise introuvable." }, { status: 404 });
  }

  return NextResponse.json({ company, inboxDomain: inboundEmailDomain() });
}

/**
 * Vérifie qu'aucune autre entreprise n'utilise déjà cette adresse — comme boîte
 * dédiée, mais aussi comme courriel principal ou d'envoi, car la réception
 * entrante (inbound-service) route aussi vers ces champs.
 */
async function inboxTakenByOtherCompany(inboxEmail: string, companyId: string) {
  const taken = await prisma.company.findFirst({
    where: {
      id: { not: companyId },
      OR: [
        { inboxEmail: { equals: inboxEmail, mode: "insensitive" } },
        { email: { equals: inboxEmail, mode: "insensitive" } },
        { emailFrom: { equals: inboxEmail, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  return Boolean(taken);
}

export async function PATCH(request: Request) {
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;
  const companyId = auth.companyId;

  if (!hasDatabase()) {
    return NextResponse.json({ error: "Base de données requise." }, { status: 503 });
  }

  const parsedBody: unknown = await request.json().catch(() => ({}));
  const body: Record<string, unknown> =
    parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
      ? (parsedBody as Record<string, unknown>)
      : {};
  const data: Record<string, unknown> = {};

  for (const key of [
    "name",
    "email",
    "phone",
    "website",
    "emailFrom",
    "emailSenderName",
    "employerBn",
    "logoUrl",
    "brandingPrimary",
    "brandingAccent",
    "marketRegion",
  ] as const) {
    if (typeof body[key] === "string") {
      data[key] = body[key].trim();
    }
  }

  // Marché de l'entreprise : uniquement l'un des 15 codes connus.
  if (typeof data.marketRegion === "string") {
    if (!isMarketRegionId(data.marketRegion)) {
      return NextResponse.json(
        { error: "Marché invalide. Choisissez l'un des 15 marchés proposés." },
        { status: 400 }
      );
    }
  } else if (body.marketRegion !== undefined && body.marketRegion !== null) {
    return NextResponse.json(
      { error: "Marché invalide. Choisissez l'un des 15 marchés proposés." },
      { status: 400 }
    );
  }

  if (Array.isArray(body.enabledModules)) {
    // Module toggles are more sensitive — require modules:manage as well.
    if (!hasPermission(auth, "modules:manage")) {
      return forbiddenResponse("Permission refusée pour les modules.");
    }
    data.enabledModules = body.enabledModules.filter(
      (m: unknown) => typeof m === "string" && m.trim()
    );
  }

  if (typeof data.email === "string") data.email = data.email.toLowerCase();
  if (typeof data.emailFrom === "string") data.emailFrom = data.emailFrom.toLowerCase();

  await ensureCompanyInboxEmail(companyId);

  // Boîte dédiée : modifiable par l'entreprise, uniquement pour sa propre
  // entreprise (companyId de session), jamais celle d'une autre.
  const rawInbox =
    typeof body.inboxEmail === "string"
      ? body.inboxEmail
      : typeof body.inboxLocalPart === "string"
        ? body.inboxLocalPart
        : null;

  if (rawInbox !== null && !rawInbox.trim()) {
    return NextResponse.json(
      { error: "Indiquez le préfixe de votre boîte de réception." },
      { status: 400 }
    );
  }

  if (rawInbox !== null) {
    const normalized = normalizeCompanyInboxInput(rawInbox);
    if (!normalized.ok) {
      return NextResponse.json({ error: normalized.error }, { status: 400 });
    }

    const current = await prisma.company.findUnique({
      where: { id: companyId },
      select: { inboxEmail: true },
    });
    const currentInbox = current?.inboxEmail?.trim().toLowerCase() ?? "";

    if (normalized.inboxEmail !== currentInbox) {
      if (await inboxTakenByOtherCompany(normalized.inboxEmail, companyId)) {
        return NextResponse.json({ error: INBOX_TAKEN_MESSAGE }, { status: 409 });
      }
      data.inboxEmail = normalized.inboxEmail;
    }
  }

  try {
    const company = await prisma.company.update({
      where: { id: companyId },
      data,
      select: companySelect,
    });

    return NextResponse.json({ company, inboxDomain: inboundEmailDomain() });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json({ error: INBOX_TAKEN_MESSAGE }, { status: 409 });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return NextResponse.json({ error: "Entreprise introuvable." }, { status: 404 });
    }
    throw error;
  }
}
