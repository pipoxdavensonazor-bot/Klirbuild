import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { hasDatabase } from "@/lib/auth/auth-service";
import {
  changeOrderSnapshotSummary,
  cleanText,
  cleanUserAgent,
  CLIENT_CHANGE_ORDER_STATUSES,
  CLIENT_ESTIMATE_STATUSES,
  CLIENT_INVOICE_STATUSES,
  clampProgress,
  documentSnapshotHash,
  estimateSnapshotSummary,
  generatePortalToken,
  hashPortalToken,
  hashPortalTokenWeb,
  isEstimatePastValidity,
  isInetAddress,
  isPortalDocumentType,
  isPortalLinkOpen,
  isRecordId,
  moneyCanonical,
  parseSignRequest,
  portalLinkStatus,
  portalPhotoAccessWhere,
  publicEstimateLines,
  publicMilestones,
  safeAttestation,
  safeStatusCode,
  SIGNABLE_CHANGE_ORDER_STATUS,
  SIGNABLE_ESTIMATE_STATUS,
  SIGNED_CHANGE_ORDER_STATUS,
  SIGNED_ESTIMATE_STATUS,
  toPublicJob,
  typedConsentAttestation,
  type PortalDocumentType,
  type PortalLinkPatch,
  type PortalLinkStatus,
  type PublicJob,
  type PublicLine,
  type SignRequest,
} from "@/lib/construction/client-portal";
import { isPortalToken, portalPagePath } from "@/lib/construction/client-portal-paths";
import { readDailyLogPhoto } from "@/lib/construction/daily-log-service";
import {
  isCompanyScopeId,
  isDailyLogPhotoId,
  isIsoDate,
  isJobId,
  isPhotoTag,
} from "@/lib/construction/daily-log-validation";
import { prisma } from "@/lib/db";

export type PortalErrorCode =
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "FORBIDDEN"
  | "UNAVAILABLE"
  | "INTERNAL";

export type PortalError = { error: string; code: PortalErrorCode };

export type AdminSignature = {
  id: string;
  documentType: string;
  documentId: string;
  documentNumber: string;
  documentTitle: string;
  signerName: string;
  signerEmail: string;
  signatureText: string;
  attestation: string | null;
  documentSnapshotHash: string;
  ipAddress: string;
  userAgent: string;
  signedAt: string;
};

export type AdminPortalLink = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  label: string;
  clientEmail: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
  lastViewedAt: string | null;
  createdAt: string;
  tokenHint: string;
  status: PortalLinkStatus;
  photoIds: string[];
  signatures: AdminSignature[];
};

export type IssuedPortalLink = AdminPortalLink & {
  token: string;
  portalPath: string;
};

export type PublicEstimate = {
  id: string;
  number: string;
  title: string;
  status: string;
  subtotal: string;
  tps: string;
  tvq: string;
  total: string;
  validUntil: string;
  lines: PublicLine[];
  documentSnapshotHash: string;
  signed: boolean;
  canSign: boolean;
};

export type PublicChangeOrder = {
  id: string;
  number: string;
  title: string;
  reason: string;
  amount: string;
  status: string;
  submittedAt: string | null;
  approvedAt: string | null;
  documentSnapshotHash: string;
  signed: boolean;
  canSign: boolean;
};

export type PublicInvoice = {
  id: string;
  number: string;
  periodLabel: string;
  completionPct: number;
  amount: string;
  holdback: string;
  netDue: string;
  status: string;
  dueDate: string;
};

export type PublicSignature = {
  documentType: string;
  documentId: string;
  signerName: string;
  signerEmail: string;
  signedAt: string;
  documentSnapshotHash: string;
};

export type PublicPortal = {
  company: { name: string };
  job: PublicJob;
  milestones: ReturnType<typeof publicMilestones>;
  photos: { id: string; tag: string; caption: string; capturedAt: string | null }[] | null;
  estimates: PublicEstimate[];
  changeOrders: PublicChangeOrder[];
  invoices: PublicInvoice[] | null;
  signingAllowed: boolean;
  signatures: PublicSignature[];
};

export type SignatureReceipt = {
  documentType: PortalDocumentType;
  documentId: string;
  documentNumber: string;
  documentTitle: string;
  signerName: string;
  signerEmail: string;
  signedAt: string;
  documentSnapshotHash: string;
  status: string;
};

const LINK_NOT_FOUND = "Lien introuvable.";
const PHOTO_NOT_FOUND = "Photo introuvable.";
const DOC_NOT_FOUND = "Document introuvable.";
const ALREADY_SIGNED = "Ce document est déjà signé.";
const NOT_SIGNABLE = "Ce document ne peut plus être signé.";
const ESTIMATE_EXPIRED = "Cet estimé est expiré et ne peut plus être signé.";
const SNAPSHOT_MISMATCH =
  "Ce document a été modifié. Actualisez le portail avant de signer.";

class PortalFlowError extends Error {
  constructor(readonly result: PortalError) {
    super(result.code);
  }
}

function fail(error: string, code: PortalErrorCode): PortalError {
  return { error, code };
}

function unavailable(error = "Enregistrement impossible."): PortalError {
  return fail(error, "UNAVAILABLE");
}

/** Prisma error code only. Never read `message` — it can contain the database URL. */
function prismaCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^P\d{4}$/.test(code) ? code : null;
}

function errorName(error: unknown): string {
  if (error instanceof Error && error.name) return error.name.slice(0, 80);
  return "Error";
}

function logPortalFailure(scope: string, error: unknown) {
  const code = prismaCode(error);
  console.error(`client-portal ${scope} failed (${errorName(error)}${code ? ` ${code}` : ""})`);
}

function portalOutage(): PortalError {
  return unavailable("Portail temporairement indisponible.");
}

function databaseGuard(): PortalError | null {
  if (!hasDatabase()) return fail(DATABASE_REQUIRED_MESSAGE, "UNAVAILABLE");
  return null;
}

function requireCompany(companyId: string): PortalError | null {
  const db = databaseGuard();
  if (db) return db;
  if (!isCompanyScopeId(companyId)) return fail("Entreprise requise.", "VALIDATION");
  return null;
}

function iso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return value.toISOString();
}

function safeDateText(value: string | null | undefined): string | null {
  if (!value) return null;
  if (isIsoDate(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value) && value.length <= 40) {
    return value.slice(0, 24);
  }
  return null;
}

function requireMoney(value: unknown, label: string): string {
  const money = moneyCanonical(value);
  if (!money) throw new PortalFlowError(fail(`${label} illisible.`, "CONFLICT"));
  return money;
}

type SignatureRow = {
  id: string;
  companyId: string;
  jobId: string;
  documentType: string;
  documentId: string;
  signerName: string;
  signerEmail: string;
  signatureText: string;
  signatureData: string | null;
  documentSnapshotHash: string;
  ipAddress: string;
  userAgent: string;
  signedAt: Date;
};

const signatureSelect = {
  id: true,
  companyId: true,
  jobId: true,
  documentType: true,
  documentId: true,
  signerName: true,
  signerEmail: true,
  signatureText: true,
  signatureData: true,
  documentSnapshotHash: true,
  ipAddress: true,
  userAgent: true,
  signedAt: true,
} as const;

type LinkGraph = {
  id: string;
  companyId: string;
  jobId: string;
  tokenHint: string;
  label: string;
  clientEmail: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
  lastViewedAt: Date | null;
  createdAt: Date;
  job: { number: string; name: string; companyId: string } | null;
  photos: { photoId: string; companyId: string }[];
  signatures: SignatureRow[];
};

const linkGraphSelect = {
  id: true,
  companyId: true,
  jobId: true,
  tokenHint: true,
  label: true,
  clientEmail: true,
  expiresAt: true,
  revokedAt: true,
  showPhotos: true,
  showInvoices: true,
  allowSigning: true,
  lastViewedAt: true,
  createdAt: true,
  job: { select: { number: true, name: true, companyId: true } },
  photos: { select: { photoId: true, companyId: true }, take: 80 },
  signatures: {
    orderBy: { signedAt: "desc" as const },
    take: 100,
    select: signatureSelect,
  },
};

async function documentLabels(companyId: string, rows: LinkGraph[]) {
  const estimateIds = new Set<string>();
  const changeIds = new Set<string>();
  for (const row of rows) {
    for (const signature of row.signatures) {
      if (signature.companyId !== companyId || signature.jobId !== row.jobId) continue;
      if (signature.documentType === "estimate") estimateIds.add(signature.documentId);
      if (signature.documentType === "change_order") changeIds.add(signature.documentId);
    }
  }
  const estimates =
    estimateIds.size === 0
      ? []
      : await prisma.constructionEstimate.findMany({
          where: { companyId, id: { in: [...estimateIds] } },
          select: { id: true, number: true, title: true, companyId: true, jobId: true },
        });
  const changeOrders =
    changeIds.size === 0
      ? []
      : await prisma.constructionChangeOrder.findMany({
          where: { companyId, id: { in: [...changeIds] } },
          select: { id: true, number: true, title: true, companyId: true, jobId: true },
        });
  const labels = new Map<string, { number: string; title: string; jobId: string }>();
  for (const row of estimates) {
    if (row.companyId === companyId && row.jobId) {
      labels.set(`estimate:${row.id}`, {
        number: row.number,
        title: row.title,
        jobId: row.jobId,
      });
    }
  }
  for (const row of changeOrders) {
    if (row.companyId === companyId) {
      labels.set(`change_order:${row.id}`, {
        number: row.number,
        title: row.title,
        jobId: row.jobId,
      });
    }
  }
  return labels;
}

function mapAdminLink(
  row: LinkGraph,
  labels: Map<string, { number: string; title: string; jobId: string }>,
  now: Date
): AdminPortalLink | null {
  if (!row.job || row.job.companyId !== row.companyId) return null;
  const signatures: AdminSignature[] = [];
  for (const signature of row.signatures) {
    if (signature.companyId !== row.companyId || signature.jobId !== row.jobId) continue;
    if (!isPortalDocumentType(signature.documentType)) continue;
    const label = labels.get(`${signature.documentType}:${signature.documentId}`);
    if (label && label.jobId !== row.jobId) continue;
    const ip = isInetAddress(signature.ipAddress) ? signature.ipAddress : "unknown";
    signatures.push({
      id: signature.id,
      documentType: signature.documentType,
      documentId: signature.documentId,
      documentNumber: label ? cleanText(label.number, 40) : "",
      documentTitle: label ? cleanText(label.title, 180) : "",
      signerName: cleanText(signature.signerName, 120),
      signerEmail: cleanText(signature.signerEmail, 180),
      signatureText: cleanText(signature.signatureText, 120),
      attestation: safeAttestation(signature.signatureData),
      documentSnapshotHash: /^[a-f0-9]{64}$/.test(signature.documentSnapshotHash)
        ? signature.documentSnapshotHash
        : "",
      ipAddress: ip,
      userAgent: cleanUserAgent(signature.userAgent),
      signedAt: signature.signedAt.toISOString(),
    });
  }
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber: cleanText(row.job.number, 40),
    jobName: cleanText(row.job.name, 160),
    label: cleanText(row.label, 80),
    clientEmail: row.clientEmail ? cleanText(row.clientEmail, 180) : null,
    expiresAt: iso(row.expiresAt),
    revokedAt: iso(row.revokedAt),
    showPhotos: row.showPhotos,
    showInvoices: row.showInvoices,
    allowSigning: row.allowSigning,
    lastViewedAt: iso(row.lastViewedAt),
    createdAt: row.createdAt.toISOString(),
    tokenHint: cleanText(row.tokenHint, 8),
    status: portalLinkStatus(row, now),
    photoIds: row.photos
      .filter((photo) => photo.companyId === row.companyId && isDailyLogPhotoId(photo.photoId))
      .map((photo) => photo.photoId),
    signatures,
  };
}

async function presentLinks(companyId: string, rows: LinkGraph[], now: Date) {
  const labels = await documentLabels(companyId, rows);
  return rows
    .map((row) => mapAdminLink(row, labels, now))
    .filter((row): row is AdminPortalLink => row !== null);
}

async function adminLinkById(
  companyId: string,
  id: string,
  now: Date
): Promise<AdminPortalLink | PortalError> {
  const row = await prisma.constructionClientPortalLink.findFirst({
    where: { id, companyId },
    select: linkGraphSelect,
  });
  if (!row || row.companyId !== companyId) return fail(LINK_NOT_FOUND, "NOT_FOUND");
  const [link] = await presentLinks(companyId, [row], now);
  if (!link) return fail(LINK_NOT_FOUND, "NOT_FOUND");
  return link;
}

export async function listPortalLinks(
  companyId: string,
  jobId: string | null,
  now = new Date()
): Promise<{ links: AdminPortalLink[] } | PortalError> {
  const denied = requireCompany(companyId);
  if (denied) return denied;
  const where: { companyId: string; jobId?: string } = { companyId };
  if (jobId) {
    if (!isJobId(jobId)) return fail("Chantier invalide.", "VALIDATION");
    where.jobId = jobId;
  }
  const rows = await prisma.constructionClientPortalLink.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 50,
    select: linkGraphSelect,
  });
  const links = await presentLinks(
    companyId,
    rows.filter((row) => row.companyId === companyId),
    now
  );
  return { links };
}

export async function createPortalLink(
  companyId: string,
  actorEmail: string,
  input: {
    jobId: string;
    label: string;
    clientEmail: string | null;
    expiresAt: Date | null;
    showPhotos: boolean;
    showInvoices: boolean;
    allowSigning: boolean;
  },
  now = new Date()
): Promise<IssuedPortalLink | PortalError> {
  const denied = requireCompany(companyId);
  if (denied) return denied;
  if (!isJobId(input.jobId)) return fail("Chantier requis.", "VALIDATION");
  const job = await prisma.constructionJob.findFirst({
    where: { id: input.jobId, companyId },
    select: { id: true, companyId: true },
  });
  if (!job || job.companyId !== companyId) return fail("Chantier introuvable.", "NOT_FOUND");

  const email = cleanText(actorEmail, 320);
  const user = email
    ? await prisma.user.findFirst({
        where: { email, companyId },
        select: { id: true, companyId: true },
      })
    : null;
  const createdById = user && user.companyId === companyId ? user.id : null;
  const token = generatePortalToken();
  const portalPath = portalPagePath(token);
  if (!portalPath) return unavailable();

  try {
    const created = await prisma.constructionClientPortalLink.create({
      data: {
        companyId,
        jobId: job.id,
        tokenHash: hashPortalToken(token),
        tokenHint: `…${token.slice(-4)}`,
        label: input.label,
        clientEmail: input.clientEmail,
        expiresAt: input.expiresAt,
        showPhotos: input.showPhotos,
        showInvoices: input.showInvoices,
        allowSigning: input.allowSigning,
        createdById,
      },
      select: { id: true, companyId: true },
    });
    if (created.companyId !== companyId) return unavailable();
    const link = await adminLinkById(companyId, created.id, now);
    if ("error" in link) return link;
    return { ...link, token, portalPath };
  } catch (error) {
    if (prismaCode(error) === "P2002") {
      return unavailable("Réessayez de générer le lien.");
    }
    console.error("client-portal create failed");
    return unavailable();
  }
}

export async function updatePortalLink(
  companyId: string,
  linkId: string,
  patch: PortalLinkPatch,
  now = new Date()
): Promise<IssuedPortalLink | AdminPortalLink | PortalError> {
  const denied = requireCompany(companyId);
  if (denied) return denied;
  if (!isRecordId(linkId)) return fail(LINK_NOT_FOUND, "NOT_FOUND");

  let issuedToken: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.constructionClientPortalLink.findFirst({
        where: { id: linkId, companyId },
        select: { id: true, companyId: true, jobId: true },
      });
      if (!existing || existing.companyId !== companyId) {
        throw new PortalFlowError(fail(LINK_NOT_FOUND, "NOT_FOUND"));
      }
      if (patch.photoIds) {
        const found = await tx.constructionDailyLogPhoto.findMany({
          where: { companyId, jobId: existing.jobId, id: { in: patch.photoIds } },
          select: { id: true, companyId: true, jobId: true },
        });
        const allowed = new Set(
          found
            .filter((photo) => photo.companyId === companyId && photo.jobId === existing.jobId)
            .map((photo) => photo.id)
        );
        if (patch.photoIds.some((id) => !allowed.has(id))) {
          throw new PortalFlowError(
            fail("Certaines photos ne sont pas disponibles pour ce chantier.", "VALIDATION")
          );
        }
      }

      const data: {
        label?: string;
        clientEmail?: string | null;
        expiresAt?: Date | null;
        showPhotos?: boolean;
        showInvoices?: boolean;
        allowSigning?: boolean;
        revokedAt?: Date | null;
        tokenHash?: string;
        tokenHint?: string;
      } = {};
      if (patch.label != null) data.label = patch.label;
      if ("clientEmail" in patch) data.clientEmail = patch.clientEmail ?? null;
      if ("expiresAt" in patch) data.expiresAt = patch.expiresAt ?? null;
      if (patch.showPhotos != null) data.showPhotos = patch.showPhotos;
      if (patch.showInvoices != null) data.showInvoices = patch.showInvoices;
      if (patch.allowSigning != null) data.allowSigning = patch.allowSigning;
      if (patch.revoke) data.revokedAt = now;
      if (patch.regenerate) {
        const token = generatePortalToken();
        const path = portalPagePath(token);
        if (!path) throw new PortalFlowError(unavailable());
        issuedToken = token;
        data.tokenHash = hashPortalToken(token);
        data.tokenHint = `…${token.slice(-4)}`;
        data.revokedAt = null;
      }

      if (Object.keys(data).length > 0) {
        const updated = await tx.constructionClientPortalLink.updateMany({
          where: { id: existing.id, companyId },
          data,
        });
        if (updated.count !== 1) {
          throw new PortalFlowError(fail(LINK_NOT_FOUND, "NOT_FOUND"));
        }
      }

      if (patch.photoIds) {
        await tx.constructionClientPortalPhoto.deleteMany({
          where: { portalLinkId: existing.id, companyId },
        });
        if (patch.photoIds.length > 0) {
          await tx.constructionClientPortalPhoto.createMany({
            data: patch.photoIds.map((photoId) => ({
              companyId,
              portalLinkId: existing.id,
              photoId,
            })),
          });
        }
      }
    });
  } catch (error) {
    if (error instanceof PortalFlowError) return error.result;
    if (prismaCode(error) === "P2002") {
      return unavailable("Réessayez de générer le lien.");
    }
    console.error("client-portal update failed");
    return unavailable();
  }

  const link = await adminLinkById(companyId, linkId, now);
  if ("error" in link) return link;
  if (!issuedToken) return link;
  const portalPath = portalPagePath(issuedToken);
  if (!portalPath) return unavailable();
  return { ...link, token: issuedToken, portalPath };
}

type OpenLink = {
  id: string;
  companyId: string;
  jobId: string;
  tokenHash: string;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
  revokedAt: Date | null;
  expiresAt: Date | null;
};

async function openLink(token: string, now: Date): Promise<OpenLink | PortalError> {
  if (!isPortalToken(token)) return fail(LINK_NOT_FOUND, "NOT_FOUND");
  const denied = databaseGuard();
  if (denied) return denied;
  try {
    const tokenHash = await hashPortalTokenWeb(token);
    const row = await prisma.constructionClientPortalLink.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        companyId: true,
        jobId: true,
        tokenHash: true,
        showPhotos: true,
        showInvoices: true,
        allowSigning: true,
        revokedAt: true,
        expiresAt: true,
      },
    });
    if (!row || !isCompanyScopeId(row.companyId) || !isJobId(row.jobId)) {
      return fail(LINK_NOT_FOUND, "NOT_FOUND");
    }
    if (!isPortalLinkOpen(row, now)) return fail(LINK_NOT_FOUND, "NOT_FOUND");
    return row;
  } catch (error) {
    // Workers turns an unhandled Prisma/driver rejection into HTTP 500 with an empty body.
    logPortalFailure("lookup", error);
    return portalOutage();
  }
}

async function loadPublicPortal(
  token: string,
  now = new Date()
): Promise<PublicPortal | PortalError> {
  const link = await openLink(token, now);
  if ("error" in link) return link;

  await prisma.constructionClientPortalLink.updateMany({
    where: {
      id: link.id,
      companyId: link.companyId,
      tokenHash: link.tokenHash,
      revokedAt: null,
    },
    data: { lastViewedAt: now },
  });

  const company = await prisma.company.findFirst({
    where: { id: link.companyId },
    select: { id: true, name: true },
  });
  const job = await prisma.constructionJob.findFirst({
    where: { id: link.jobId, companyId: link.companyId },
    select: {
      id: true,
      companyId: true,
      number: true,
      name: true,
      clientName: true,
      address: true,
      city: true,
      province: true,
      status: true,
      progressPct: true,
      startDate: true,
      endDate: true,
      contractValue: true,
    },
  });
  if (!company || company.id !== link.companyId || !job || job.companyId !== link.companyId) {
    return fail(LINK_NOT_FOUND, "NOT_FOUND");
  }

  const estimates = await prisma.constructionEstimate.findMany({
    where: {
      companyId: link.companyId,
      jobId: link.jobId,
      status: { in: [...CLIENT_ESTIMATE_STATUSES] },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      companyId: true,
      jobId: true,
      number: true,
      title: true,
      status: true,
      subtotal: true,
      tps: true,
      tvq: true,
      total: true,
      validUntil: true,
      linesJson: true,
    },
  });
  const changeOrders = await prisma.constructionChangeOrder.findMany({
    where: {
      companyId: link.companyId,
      jobId: link.jobId,
      status: { in: [...CLIENT_CHANGE_ORDER_STATUSES] },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      companyId: true,
      jobId: true,
      number: true,
      title: true,
      reason: true,
      amount: true,
      status: true,
      submittedAt: true,
      approvedAt: true,
    },
  });
  const signatures = await prisma.constructionClientSignature.findMany({
    where: { companyId: link.companyId, jobId: link.jobId },
    orderBy: { signedAt: "desc" },
    take: 100,
    select: {
      documentType: true,
      documentId: true,
      signerName: true,
      signerEmail: true,
      signedAt: true,
      documentSnapshotHash: true,
      companyId: true,
      jobId: true,
    },
  });

  const signedKeys = new Set(
    signatures
      .filter((row) => row.companyId === link.companyId && row.jobId === link.jobId)
      .filter((row) => isPortalDocumentType(row.documentType))
      .map((row) => `${row.documentType}:${row.documentId}`)
  );

  const publicJob = toPublicJob(job);
  const publicEstimates: PublicEstimate[] = [];
  for (const row of estimates) {
    if (row.companyId !== link.companyId || row.jobId !== link.jobId) continue;
    const subtotal = moneyCanonical(row.subtotal);
    const tps = moneyCanonical(row.tps);
    const tvq = moneyCanonical(row.tvq);
    const total = moneyCanonical(row.total);
    if (!subtotal || !tps || !tvq || !total) continue;
    const lines = publicEstimateLines(row.linesJson);
    const validUntil = isIsoDate(row.validUntil) ? row.validUntil : "";
    const expired = isEstimatePastValidity(validUntil, now);
    const signed = signedKeys.has(`estimate:${row.id}`);
    publicEstimates.push({
      id: row.id,
      number: cleanText(row.number, 40),
      title: cleanText(row.title, 180),
      status: safeStatusCode(row.status),
      subtotal,
      tps,
      tvq,
      total,
      validUntil,
      lines,
      documentSnapshotHash: documentSnapshotHash({
        documentType: "estimate",
        documentId: row.id,
        number: row.number,
        title: row.title,
        total,
        status: row.status,
        summary: estimateSnapshotSummary({ subtotal, tps, tvq, lines }),
      }),
      signed,
      canSign:
        link.allowSigning && !signed && !expired && row.status === SIGNABLE_ESTIMATE_STATUS,
    });
  }

  const publicChanges: PublicChangeOrder[] = [];
  for (const row of changeOrders) {
    if (row.companyId !== link.companyId || row.jobId !== link.jobId) continue;
    const amount = moneyCanonical(row.amount);
    if (!amount) continue;
    const signed = signedKeys.has(`change_order:${row.id}`);
    publicChanges.push({
      id: row.id,
      number: cleanText(row.number, 40),
      title: cleanText(row.title, 180),
      reason: cleanText(row.reason, 500),
      amount,
      status: safeStatusCode(row.status),
      submittedAt: safeDateText(row.submittedAt),
      approvedAt: safeDateText(row.approvedAt),
      documentSnapshotHash: documentSnapshotHash({
        documentType: "change_order",
        documentId: row.id,
        number: row.number,
        title: row.title,
        total: amount,
        status: row.status,
        summary: changeOrderSnapshotSummary(row.reason),
      }),
      signed,
      canSign: link.allowSigning && !signed && row.status === SIGNABLE_CHANGE_ORDER_STATUS,
    });
  }

  let photos: PublicPortal["photos"] = null;
  if (link.showPhotos) {
    const shares = await prisma.constructionClientPortalPhoto.findMany({
      where: { portalLinkId: link.id, companyId: link.companyId },
      take: 80,
      select: {
        photoId: true,
        companyId: true,
        photo: {
          select: {
            id: true,
            companyId: true,
            jobId: true,
            tag: true,
            caption: true,
            capturedAt: true,
          },
        },
      },
    });
    photos = [];
    for (const share of shares) {
      const photo = share.photo;
      if (share.companyId !== link.companyId) continue;
      if (!photo || photo.companyId !== link.companyId || photo.jobId !== link.jobId) continue;
      if (!isDailyLogPhotoId(photo.id) || !isPhotoTag(photo.tag)) continue;
      photos.push({
        id: photo.id,
        tag: photo.tag,
        caption: cleanText(photo.caption, 180),
        capturedAt: photo.capturedAt ? photo.capturedAt.toISOString() : null,
      });
    }
  }

  let invoices: PublicInvoice[] | null = null;
  if (link.showInvoices) {
    const rows = await prisma.constructionProgressInvoice.findMany({
      where: {
        companyId: link.companyId,
        jobId: link.jobId,
        status: { in: [...CLIENT_INVOICE_STATUSES] },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        companyId: true,
        jobId: true,
        number: true,
        periodLabel: true,
        completionPct: true,
        amount: true,
        holdback: true,
        netDue: true,
        status: true,
        dueDate: true,
      },
    });
    invoices = [];
    for (const row of rows) {
      if (row.companyId !== link.companyId || row.jobId !== link.jobId) continue;
      const amount = moneyCanonical(row.amount);
      const holdback = moneyCanonical(row.holdback);
      const netDue = moneyCanonical(row.netDue);
      if (!amount || !holdback || !netDue) continue;
      invoices.push({
        id: row.id,
        number: cleanText(row.number, 40),
        periodLabel: cleanText(row.periodLabel, 80),
        completionPct: clampProgress(row.completionPct),
        amount,
        holdback,
        netDue,
        status: safeStatusCode(row.status),
        dueDate: isIsoDate(row.dueDate) ? row.dueDate : "",
      });
    }
  }

  const publicSignatures: PublicSignature[] = signatures
    .filter((row) => row.companyId === link.companyId && row.jobId === link.jobId)
    .filter((row) => isPortalDocumentType(row.documentType))
    .filter((row) => /^[a-f0-9]{64}$/.test(row.documentSnapshotHash))
    .map((row) => ({
      documentType: row.documentType,
      documentId: row.documentId,
      signerName: cleanText(row.signerName, 120),
      signerEmail: cleanText(row.signerEmail, 180),
      signedAt: row.signedAt.toISOString(),
      documentSnapshotHash: row.documentSnapshotHash,
    }));

  return {
    company: { name: cleanText(company.name, 160) || "Entreprise" },
    job: publicJob,
    milestones: publicMilestones(publicJob),
    photos,
    estimates: publicEstimates,
    changeOrders: publicChanges,
    invoices,
    signingAllowed: link.allowSigning,
    signatures: publicSignatures,
  };
}

export async function getPublicPortal(
  token: string,
  now = new Date()
): Promise<PublicPortal | PortalError> {
  try {
    return await loadPublicPortal(token, now);
  } catch (error) {
    logPortalFailure("read", error);
    return portalOutage();
  }
}

async function loadPublicPortalPhoto(
  token: string,
  photoId: string,
  now = new Date()
): Promise<{ data: ArrayBuffer; storageKey: string } | PortalError> {
  const link = await openLink(token, now);
  if ("error" in link) return link;
  if (!link.showPhotos || !isDailyLogPhotoId(photoId)) return fail(PHOTO_NOT_FOUND, "NOT_FOUND");
  const share = await prisma.constructionClientPortalPhoto.findFirst({
    where: portalPhotoAccessWhere(link, photoId),
    select: { id: true, companyId: true, photoId: true },
  });
  if (!share || share.companyId !== link.companyId || share.photoId !== photoId) {
    return fail(PHOTO_NOT_FOUND, "NOT_FOUND");
  }
  const photo = await readDailyLogPhoto(link.companyId, photoId);
  if ("error" in photo) {
    if (photo.error === DATABASE_REQUIRED_MESSAGE) return fail(photo.error, "UNAVAILABLE");
    return fail(PHOTO_NOT_FOUND, "NOT_FOUND");
  }
  return { data: photo.data, storageKey: photo.storageKey };
}

export async function readPublicPortalPhoto(
  token: string,
  photoId: string,
  now = new Date()
): Promise<{ data: ArrayBuffer; storageKey: string } | PortalError> {
  try {
    return await loadPublicPortalPhoto(token, photoId, now);
  } catch (error) {
    logPortalFailure("photo", error);
    return portalOutage();
  }
}

export async function signPortalDocument(
  token: string,
  request: SignRequest,
  meta: { ipAddress: string; userAgent: string },
  now = new Date()
): Promise<SignatureReceipt | PortalError> {
  const parsed = parseSignRequest({ ...request, consent: true });
  if (!parsed.ok) return fail(parsed.error, "VALIDATION");
  const link = await openLink(token, now);
  if ("error" in link) return link;
  if (!link.allowSigning) {
    return fail("La signature en ligne n'est pas activée pour ce lien.", "FORBIDDEN");
  }
  const ipAddress = isInetAddress(meta.ipAddress) ? meta.ipAddress : "unknown";
  const userAgent = cleanUserAgent(meta.userAgent);
  const attestation = typedConsentAttestation(now);
  if (!attestation) return unavailable();

  try {
    return await prisma.$transaction(async (tx) => {
      const fresh = await tx.constructionClientPortalLink.findFirst({
        where: { id: link.id, companyId: link.companyId, tokenHash: link.tokenHash },
        select: {
          id: true,
          companyId: true,
          jobId: true,
          allowSigning: true,
          revokedAt: true,
          expiresAt: true,
        },
      });
      if (!fresh || fresh.companyId !== link.companyId || !isPortalLinkOpen(fresh, now)) {
        throw new PortalFlowError(fail(LINK_NOT_FOUND, "NOT_FOUND"));
      }
      if (!fresh.allowSigning) {
        throw new PortalFlowError(
          fail("La signature en ligne n'est pas activée pour ce lien.", "FORBIDDEN")
        );
      }

      const existing = await tx.constructionClientSignature.findFirst({
        where: {
          companyId: fresh.companyId,
          documentType: parsed.value.documentType,
          documentId: parsed.value.documentId,
        },
        select: { id: true },
      });
      if (existing) throw new PortalFlowError(fail(ALREADY_SIGNED, "CONFLICT"));

      if (parsed.value.documentType === "estimate") {
        const estimate = await tx.constructionEstimate.findFirst({
          where: {
            id: parsed.value.documentId,
            companyId: fresh.companyId,
            jobId: fresh.jobId,
          },
          select: {
            id: true,
            companyId: true,
            jobId: true,
            number: true,
            title: true,
            status: true,
            subtotal: true,
            tps: true,
            tvq: true,
            total: true,
            linesJson: true,
            validUntil: true,
          },
        });
        if (
          !estimate ||
          estimate.companyId !== fresh.companyId ||
          estimate.jobId !== fresh.jobId
        ) {
          throw new PortalFlowError(fail(DOC_NOT_FOUND, "NOT_FOUND"));
        }
        if (estimate.status !== SIGNABLE_ESTIMATE_STATUS) {
          throw new PortalFlowError(fail(NOT_SIGNABLE, "CONFLICT"));
        }
        if (isEstimatePastValidity(estimate.validUntil, now)) {
          throw new PortalFlowError(fail(ESTIMATE_EXPIRED, "CONFLICT"));
        }
        const subtotal = requireMoney(estimate.subtotal, "Sous-total");
        const tps = requireMoney(estimate.tps, "TPS");
        const tvq = requireMoney(estimate.tvq, "TVQ");
        const total = requireMoney(estimate.total, "Total");
        const lines = publicEstimateLines(estimate.linesJson);
        const hash = documentSnapshotHash({
          documentType: "estimate",
          documentId: estimate.id,
          number: estimate.number,
          title: estimate.title,
          total,
          status: estimate.status,
          summary: estimateSnapshotSummary({ subtotal, tps, tvq, lines }),
        });
        if (hash !== parsed.value.expectedSnapshotHash) {
          throw new PortalFlowError(fail(SNAPSHOT_MISMATCH, "CONFLICT"));
        }
        const updated = await tx.constructionEstimate.updateMany({
          where: {
            id: estimate.id,
            companyId: fresh.companyId,
            jobId: fresh.jobId,
            status: SIGNABLE_ESTIMATE_STATUS,
          },
          data: { status: SIGNED_ESTIMATE_STATUS },
        });
        if (updated.count !== 1) throw new PortalFlowError(fail(ALREADY_SIGNED, "CONFLICT"));
        const signature = await tx.constructionClientSignature.create({
          data: {
            companyId: fresh.companyId,
            jobId: fresh.jobId,
            portalLinkId: fresh.id,
            documentType: "estimate",
            documentId: estimate.id,
            signerName: parsed.value.signerName,
            signerEmail: parsed.value.signerEmail,
            signatureText: parsed.value.signatureText,
            signatureData: attestation,
            documentSnapshotHash: hash,
            ipAddress,
            userAgent,
            signedAt: now,
          },
          select: { documentSnapshotHash: true, signedAt: true },
        });
        return {
          documentType: "estimate" as const,
          documentId: estimate.id,
          documentNumber: cleanText(estimate.number, 40),
          documentTitle: cleanText(estimate.title, 180),
          signerName: parsed.value.signerName,
          signerEmail: parsed.value.signerEmail,
          signedAt: signature.signedAt.toISOString(),
          documentSnapshotHash: signature.documentSnapshotHash,
          status: SIGNED_ESTIMATE_STATUS,
        };
      }

      const changeOrder = await tx.constructionChangeOrder.findFirst({
        where: {
          id: parsed.value.documentId,
          companyId: fresh.companyId,
          jobId: fresh.jobId,
        },
        select: {
          id: true,
          companyId: true,
          jobId: true,
          number: true,
          title: true,
          reason: true,
          amount: true,
          status: true,
        },
      });
      if (
        !changeOrder ||
        changeOrder.companyId !== fresh.companyId ||
        changeOrder.jobId !== fresh.jobId
      ) {
        throw new PortalFlowError(fail(DOC_NOT_FOUND, "NOT_FOUND"));
      }
      if (changeOrder.status !== SIGNABLE_CHANGE_ORDER_STATUS) {
        throw new PortalFlowError(fail(NOT_SIGNABLE, "CONFLICT"));
      }
      const amount = requireMoney(changeOrder.amount, "Montant");
      const hash = documentSnapshotHash({
        documentType: "change_order",
        documentId: changeOrder.id,
        number: changeOrder.number,
        title: changeOrder.title,
        total: amount,
        status: changeOrder.status,
        summary: changeOrderSnapshotSummary(changeOrder.reason),
      });
      if (hash !== parsed.value.expectedSnapshotHash) {
        throw new PortalFlowError(fail(SNAPSHOT_MISMATCH, "CONFLICT"));
      }
      const updated = await tx.constructionChangeOrder.updateMany({
        where: {
          id: changeOrder.id,
          companyId: fresh.companyId,
          jobId: fresh.jobId,
          status: SIGNABLE_CHANGE_ORDER_STATUS,
        },
        data: {
          status: SIGNED_CHANGE_ORDER_STATUS,
          approvedAt: now.toISOString().slice(0, 10),
        },
      });
      if (updated.count !== 1) throw new PortalFlowError(fail(ALREADY_SIGNED, "CONFLICT"));
      const signature = await tx.constructionClientSignature.create({
        data: {
          companyId: fresh.companyId,
          jobId: fresh.jobId,
          portalLinkId: fresh.id,
          documentType: "change_order",
          documentId: changeOrder.id,
          signerName: parsed.value.signerName,
          signerEmail: parsed.value.signerEmail,
          signatureText: parsed.value.signatureText,
          signatureData: attestation,
          documentSnapshotHash: hash,
          ipAddress,
          userAgent,
          signedAt: now,
        },
        select: { documentSnapshotHash: true, signedAt: true },
      });
      return {
        documentType: "change_order" as const,
        documentId: changeOrder.id,
        documentNumber: cleanText(changeOrder.number, 40),
        documentTitle: cleanText(changeOrder.title, 180),
        signerName: parsed.value.signerName,
        signerEmail: parsed.value.signerEmail,
        signedAt: signature.signedAt.toISOString(),
        documentSnapshotHash: signature.documentSnapshotHash,
        status: SIGNED_CHANGE_ORDER_STATUS,
      };
    });
  } catch (error) {
    if (error instanceof PortalFlowError) return error.result;
    if (prismaCode(error) === "P2002") {
      return fail(ALREADY_SIGNED, "CONFLICT");
    }
    console.error("client-portal sign failed");
    return unavailable();
  }
}
