import { createHash, randomBytes } from "node:crypto";
import { hashOpaqueToken } from "@/lib/auth/token-hash";
import {
  isDailyLogPhotoId,
  isIsoDate,
  isJobId,
} from "@/lib/construction/daily-log-validation";
import { isPortalToken } from "@/lib/construction/client-portal-paths";

export const PORTAL_DOCUMENT_TYPES = ["estimate", "change_order"] as const;
export type PortalDocumentType = (typeof PORTAL_DOCUMENT_TYPES)[number];

export const CLIENT_ESTIMATE_STATUSES = ["sent", "accepted", "rejected", "expired"] as const;
export const SIGNABLE_ESTIMATE_STATUS = "sent";
export const SIGNED_ESTIMATE_STATUS = "accepted";

export const CLIENT_CHANGE_ORDER_STATUSES = [
  "submitted",
  "approved",
  "rejected",
  "invoiced",
] as const;
export const SIGNABLE_CHANGE_ORDER_STATUS = "submitted";
export const SIGNED_CHANGE_ORDER_STATUS = "approved";

export const CLIENT_INVOICE_STATUSES = ["sent", "partial", "paid"] as const;

const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const NAME_RE = /^[\p{L}][\p{L}\p{M} .'-]{1,119}$/u;
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}$/;
const ATTESTATION_RE =
  /^v1\|typed\|consent\|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MAX_PHOTOS = 80;
const MAX_LABEL = 80;
const MAX_EMAIL = 180;
const MAX_TEXT = 500;

export type PortalLinkStatus = "active" | "expired" | "revoked";

export type PublicJob = {
  number: string;
  name: string;
  clientName: string;
  address: string;
  city: string;
  province: string;
  status: string;
  progressPct: number;
  startDate: string;
  endDate: string | null;
  contractValue: string | null;
};

export type PublicLine = {
  description: string;
  qty: string;
  unit: string;
  total: string;
};

export type PortalMilestone = {
  label: string;
  detail: string;
  done: boolean;
};

type Ok<T> = { ok: true; value: T };
type Err = { ok: false; error: string };

export function cleanText(value: string, max: number): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
}

export function isRecordId(value: string): boolean {
  return RECORD_ID.test(value);
}

export function isPortalDocumentType(value: string): value is PortalDocumentType {
  return (PORTAL_DOCUMENT_TYPES as readonly string[]).includes(value);
}

/** 32-byte base64url token. Store only hashPortalToken(token). */
export function generatePortalToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPortalToken(token: string): string {
  return hashOpaqueToken(token);
}

/**
 * Same SHA-256 hex as hashPortalToken, via Web Crypto.
 * The public lookup runs on Workers, where `node:crypto` `createHash` is not
 * the dependency we want on the unauthenticated path.
 */
export async function hashPortalTokenWeb(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export function portalTokenHint(token: string): string {
  if (!isPortalToken(token)) return "";
  return `…${token.slice(-4)}`;
}

export function moneyCanonical(value: unknown): string | null {
  if (value == null) return null;
  let raw = "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    raw = value.toFixed(2);
  } else if (typeof value === "string") {
    raw = value.trim();
  } else if (
    typeof value === "object" &&
    "toFixed" in value &&
    typeof (value as { toFixed: unknown }).toFixed === "function"
  ) {
    raw = (value as { toFixed: (digits: number) => string }).toFixed(2);
  } else {
    return null;
  }
  if (!/^-?\d{1,12}\.\d{2}$/.test(raw)) {
    const asNum = Number(raw);
    if (!Number.isFinite(asNum)) return null;
    raw = asNum.toFixed(2);
  }
  return /^-?\d{1,12}\.\d{2}$/.test(raw) ? raw : null;
}

export function clampProgress(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function safeStatusCode(value: string): string {
  return /^[a-z_]{1,32}$/.test(value) ? value : "unknown";
}

export function portalLinkStatus(
  link: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date
): PortalLinkStatus {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export function isPortalLinkOpen(
  link: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date
): boolean {
  return portalLinkStatus(link, now) === "active";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseEmail(value: unknown): Ok<string | null> | Err {
  if (value == null || value === "") return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false, error: "Courriel invalide." };
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL || !EMAIL_RE.test(email) || email.includes("..")) {
    return { ok: false, error: "Courriel invalide." };
  }
  return { ok: true, value: email };
}

export function parseSignerName(value: unknown): Ok<string> | Err {
  if (typeof value !== "string") return { ok: false, error: "Le nom complet est requis." };
  const name = cleanText(value, 120);
  if (!NAME_RE.test(name)) {
    return { ok: false, error: "Indiquez le nom complet du signataire." };
  }
  return { ok: true, value: name };
}

/** Inclusive calendar date (UTC end of day) or an absolute ISO instant. */
export function parseExpiry(value: unknown): Ok<Date | null> | Err {
  if (value == null || value === "") return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false, error: "Date d'expiration invalide." };
  const dateOnly = DATE_ONLY_RE.exec(value);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isIsoDate(value)) return { ok: false, error: "Date d'expiration invalide." };
    const date = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    return { ok: true, value: date };
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || value.length > 40) {
    return { ok: false, error: "Date d'expiration invalide." };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Date d'expiration invalide." };
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) return { ok: false, error: "Date d'expiration invalide." };
  return { ok: true, value: date };
}

function parseBool(value: unknown, fallback: boolean): Ok<boolean> | Err {
  if (value == null) return { ok: true, value: fallback };
  if (typeof value !== "boolean") return { ok: false, error: "Option invalide." };
  return { ok: true, value };
}

export type PortalLinkCreate = {
  jobId: string;
  label: string;
  clientEmail: string | null;
  expiresAt: Date | null;
  showPhotos: boolean;
  showInvoices: boolean;
  allowSigning: boolean;
};

export function parsePortalLinkCreate(body: unknown): Ok<PortalLinkCreate> | Err {
  if (!isRecord(body)) return { ok: false, error: "Requête invalide." };
  if (typeof body.jobId !== "string" || !isJobId(body.jobId)) {
    return { ok: false, error: "Chantier requis." };
  }
  const label =
    typeof body.label === "string" ? cleanText(body.label, MAX_LABEL) : "Portail client";
  const email = parseEmail(body.clientEmail);
  if (!email.ok) return email;
  const expiry = parseExpiry(body.expiresAt);
  if (!expiry.ok) return expiry;
  const showPhotos = parseBool(body.showPhotos, true);
  if (!showPhotos.ok) return showPhotos;
  const showInvoices = parseBool(body.showInvoices, true);
  if (!showInvoices.ok) return showInvoices;
  const allowSigning = parseBool(body.allowSigning, true);
  if (!allowSigning.ok) return allowSigning;
  return {
    ok: true,
    value: {
      jobId: body.jobId,
      label: label || "Portail client",
      clientEmail: email.value,
      expiresAt: expiry.value,
      showPhotos: showPhotos.value,
      showInvoices: showInvoices.value,
      allowSigning: allowSigning.value,
    },
  };
}

export type PortalLinkPatch = {
  label?: string;
  clientEmail?: string | null;
  expiresAt?: Date | null;
  showPhotos?: boolean;
  showInvoices?: boolean;
  allowSigning?: boolean;
  photoIds?: string[];
  revoke?: boolean;
  regenerate?: boolean;
};

export function parsePortalLinkPatch(body: unknown): Ok<PortalLinkPatch> | Err {
  if (!isRecord(body)) return { ok: false, error: "Requête invalide." };
  const patch: PortalLinkPatch = {};
  if ("label" in body) {
    if (typeof body.label !== "string") return { ok: false, error: "Libellé invalide." };
    patch.label = cleanText(body.label, MAX_LABEL) || "Portail client";
  }
  if ("clientEmail" in body) {
    const email = parseEmail(body.clientEmail);
    if (!email.ok) return email;
    patch.clientEmail = email.value;
  }
  if ("expiresAt" in body) {
    const expiry = parseExpiry(body.expiresAt);
    if (!expiry.ok) return expiry;
    patch.expiresAt = expiry.value;
  }
  if ("showPhotos" in body) {
    const parsed = parseBool(body.showPhotos, true);
    if (!parsed.ok || body.showPhotos == null) return { ok: false, error: "Option invalide." };
    patch.showPhotos = parsed.value;
  }
  if ("showInvoices" in body) {
    const parsed = parseBool(body.showInvoices, true);
    if (!parsed.ok || body.showInvoices == null) return { ok: false, error: "Option invalide." };
    patch.showInvoices = parsed.value;
  }
  if ("allowSigning" in body) {
    const parsed = parseBool(body.allowSigning, true);
    if (!parsed.ok || body.allowSigning == null) return { ok: false, error: "Option invalide." };
    patch.allowSigning = parsed.value;
  }
  if ("photoIds" in body) {
    if (!Array.isArray(body.photoIds) || body.photoIds.length > MAX_PHOTOS) {
      return { ok: false, error: "Sélection de photos invalide." };
    }
    const ids: string[] = [];
    for (const id of body.photoIds) {
      if (typeof id !== "string" || !isDailyLogPhotoId(id) || ids.includes(id)) {
        return { ok: false, error: "Sélection de photos invalide." };
      }
      ids.push(id);
    }
    patch.photoIds = ids;
  }
  if ("revoke" in body) {
    if (body.revoke !== true) return { ok: false, error: "Révocation invalide." };
    patch.revoke = true;
  }
  if ("regenerate" in body) {
    if (body.regenerate !== true) return { ok: false, error: "Régénération invalide." };
    patch.regenerate = true;
  }
  if (patch.revoke && patch.regenerate) {
    return { ok: false, error: "Révoquer et régénérer sont deux actions distinctes." };
  }
  const keys = Object.keys(patch);
  if (keys.length === 0) return { ok: false, error: "Aucune modification." };
  return { ok: true, value: patch };
}

const SNAPSHOT_HASH_RE = /^[a-f0-9]{64}$/;

/** UTC calendar day (YYYY-MM-DD) used to compare `validUntil`. */
export function utcDateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** True when the estimate's validity date is strictly before the UTC day of `now`. */
export function isEstimatePastValidity(validUntil: string, now: Date): boolean {
  if (!isIsoDate(validUntil)) return false;
  return validUntil < utcDateStamp(now);
}

export type SignRequest = {
  documentType: PortalDocumentType;
  documentId: string;
  signerName: string;
  signerEmail: string;
  signatureText: string;
  expectedSnapshotHash: string;
};

export function parseSignRequest(body: unknown): Ok<SignRequest> | Err {
  if (!isRecord(body)) return { ok: false, error: "Requête invalide." };
  if (typeof body.documentType !== "string" || !isPortalDocumentType(body.documentType)) {
    return { ok: false, error: "Type de document invalide." };
  }
  if (typeof body.documentId !== "string" || !isRecordId(body.documentId)) {
    return { ok: false, error: "Document introuvable." };
  }
  if (body.consent !== true) {
    return { ok: false, error: "Le consentement explicite est requis." };
  }
  const name = parseSignerName(body.signerName);
  if (!name.ok) return name;
  const email = parseEmail(body.signerEmail);
  if (!email.ok || !email.value) return { ok: false, error: "Courriel du signataire requis." };
  const typed = parseSignerName(body.signatureText);
  if (!typed.ok) return { ok: false, error: "Saisissez votre nom comme signature." };
  if (typed.value !== name.value) {
    return { ok: false, error: "La signature tapée doit correspondre au nom complet." };
  }
  if (
    typeof body.expectedSnapshotHash !== "string" ||
    !SNAPSHOT_HASH_RE.test(body.expectedSnapshotHash)
  ) {
    return { ok: false, error: "Actualisez le portail avant de signer." };
  }
  return {
    ok: true,
    value: {
      documentType: body.documentType,
      documentId: body.documentId,
      signerName: name.value,
      signerEmail: email.value,
      signatureText: typed.value,
      expectedSnapshotHash: body.expectedSnapshotHash,
    },
  };
}

export function typedConsentAttestation(signedAt: Date): string | null {
  const value = `v1|typed|consent|${signedAt.toISOString()}`;
  return ATTESTATION_RE.test(value) ? value : null;
}

export function safeAttestation(value: string | null | undefined): string | null {
  if (!value || !ATTESTATION_RE.test(value)) return null;
  return value;
}

export function isInetAddress(value: string): boolean {
  if (value.length < 2 || value.length > 45) return false;
  if (value.includes(".")) {
    const parts = value.split(".");
    if (parts.length !== 4) return false;
    return parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) return false;
      if (part.length > 1 && part.startsWith("0")) return false;
      const n = Number(part);
      return n >= 0 && n <= 255;
    });
  }
  if (!/^[0-9A-Fa-f:]+$/.test(value)) return false;
  if (value.includes(":::")) return false;
  const colons = value.split(":").length - 1;
  return colons >= 2 && colons <= 7;
}

export function requestClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim() ?? "";
  if (isInetAddress(first)) return first;
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  if (isInetAddress(real)) return real;
  return "unknown";
}

export function cleanUserAgent(value: string | null): string {
  const clean = cleanText(value ?? "", 200);
  return clean || "unknown";
}

export function toPublicJob(row: {
  number: string;
  name: string;
  clientName: string;
  address: string;
  city: string;
  province: string;
  status: string;
  progressPct: unknown;
  startDate: string;
  endDate?: string | null;
  contractValue?: unknown;
  budgetCost?: unknown;
  actualCost?: unknown;
  holdbackPct?: unknown;
}): PublicJob {
  return {
    number: cleanText(row.number, 40),
    name: cleanText(row.name, 160),
    clientName: cleanText(row.clientName, 160),
    address: cleanText(row.address, 180),
    city: cleanText(row.city, 80),
    province: cleanText(row.province, 8),
    status: safeStatusCode(row.status),
    progressPct: clampProgress(row.progressPct),
    startDate: isIsoDate(row.startDate) ? row.startDate : "",
    endDate: row.endDate && isIsoDate(row.endDate) ? row.endDate : null,
    contractValue: moneyCanonical(row.contractValue),
  };
}

export function publicMilestones(job: PublicJob): PortalMilestone[] {
  const started =
    job.progressPct > 0 ||
    job.status === "in_progress" ||
    job.status === "completed" ||
    job.status === "warranty" ||
    job.status === "on_hold" ||
    job.status === "sold";
  const underway =
    job.progressPct >= 50 || job.status === "completed" || job.status === "warranty";
  const delivered = job.status === "completed" || job.status === "warranty";
  return [
    { label: "Démarrage", detail: job.startDate || "À confirmer", done: started },
    { label: "Travaux", detail: `${job.progressPct} %`, done: underway },
    { label: "Livraison", detail: job.endDate || "À confirmer", done: delivered },
  ];
}

export function publicEstimateLines(value: unknown): PublicLine[] {
  if (!Array.isArray(value)) return [];
  const lines: PublicLine[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    const total = moneyCanonical(row.total);
    const qty = moneyCanonical(row.qty) ?? (Number.isFinite(Number(row.qty)) ? Number(row.qty).toFixed(2) : null);
    if (!total || !qty) continue;
    lines.push({
      description: cleanText(typeof row.description === "string" ? row.description : "", 180),
      qty,
      unit: cleanText(typeof row.unit === "string" ? row.unit : "", 16),
      total,
    });
    if (lines.length >= 40) break;
  }
  return lines;
}

export function estimateSnapshotSummary(input: {
  subtotal: string;
  tps: string;
  tvq: string;
  lines: PublicLine[];
}): string {
  const lines = input.lines.map((line) => `${line.description}=${line.total}`).join(";");
  return `subtotal=${input.subtotal};tps=${input.tps};tvq=${input.tvq};lines=${lines}`;
}

export function changeOrderSnapshotSummary(reason: string): string {
  return `reason=${cleanText(reason, MAX_TEXT)}`;
}

export function documentSnapshotHash(input: {
  documentType: PortalDocumentType;
  documentId: string;
  number: string;
  title: string;
  total: string;
  status: string;
  summary: string;
}): string {
  const payload = [
    input.documentType,
    input.documentId,
    cleanText(input.number, 40),
    cleanText(input.title, 180),
    input.total,
    input.status,
    input.summary,
  ].join("\n");
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export type PortalPhotoAccessLink = {
  id: string;
  companyId: string;
  jobId: string;
};

/** Join-row lookup. A photo id alone is never enough. */
export function portalPhotoAccessWhere(link: PortalPhotoAccessLink, photoId: string) {
  return {
    portalLinkId: link.id,
    photoId,
    companyId: link.companyId,
    photo: { companyId: link.companyId, jobId: link.jobId },
  };
}
