import {
  MARKETING_UPLOAD_TYPES,
  normalizeUploadContentType,
  sniffContentType,
} from "@/lib/security/upload-security";

export const PUNCH_PRIORITIES = ["low", "medium", "high", "critical"] as const;
export type PunchPriority = (typeof PUNCH_PRIORITIES)[number];

export const PUNCH_STATUSES = ["open", "in_progress", "resolved", "verified"] as const;
export type PunchStatus = (typeof PUNCH_STATUSES)[number];

export const SAFETY_TYPES = ["inspection", "incident", "toolbox_talk"] as const;
export type SafetyType = (typeof SAFETY_TYPES)[number];

export const SAFETY_SEVERITIES = ["info", "minor", "major", "critical"] as const;
export type SafetySeverity = (typeof SAFETY_SEVERITIES)[number];

export const SAFETY_STATUSES = ["open", "closed"] as const;
export type SafetyStatus = (typeof SAFETY_STATUSES)[number];

export const PUNCH_PRIORITY_LABELS: Record<PunchPriority, string> = {
  low: "Basse",
  medium: "Moyenne",
  high: "Haute",
  critical: "Critique",
};

export const PUNCH_STATUS_LABELS: Record<PunchStatus, string> = {
  open: "Ouverte",
  in_progress: "En cours",
  resolved: "Résolue",
  verified: "Vérifiée",
};

export const PUNCH_ADVANCE_LABELS: Record<PunchStatus, string | null> = {
  open: "Démarrer",
  in_progress: "Marquer résolue",
  resolved: "Vérifier la réception",
  verified: null,
};

export const SAFETY_TYPE_LABELS: Record<SafetyType, string> = {
  inspection: "Inspection SST",
  incident: "Incident",
  toolbox_talk: "Causerie sécurité",
};

export const SAFETY_SEVERITY_LABELS: Record<SafetySeverity, string> = {
  info: "Information",
  minor: "Mineur",
  major: "Majeur",
  critical: "Critique",
};

export const SAFETY_STATUS_LABELS: Record<SafetyStatus, string> = {
  open: "Ouvert",
  closed: "Fermé",
};

export const MAX_PUNCH_PHOTO_BYTES = 5 * 1024 * 1024;

const ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const RECORD_ID_RE = /^[a-z0-9]{8,32}$/;
const COMPANY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const PHOTO_SRC_PREFIX = "/api/construction/punch-list/photos/";
const PHOTO_EXTENSION: Record<string, PunchPhotoUpload["extension"]> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export type SafetyChecklistItem = {
  label: string;
  done: boolean;
};

export type PunchPhotoUpload = {
  contentType: string;
  extension: "jpg" | "png" | "webp" | "gif";
  sizeBytes: number;
  fileName: string;
};

export type NormalizedPunchCreate = {
  jobId: string;
  subcontractorId: string | null;
  assignedUserId: string | null;
  title: string;
  description: string;
  location: string;
  priority: PunchPriority;
  dueDate: string | null;
};

export type PunchPatch = {
  jobId?: string;
  subcontractorId?: string | null;
  assignedUserId?: string | null;
  title?: string;
  description?: string;
  location?: string;
  priority?: PunchPriority;
  dueDate?: string | null;
  status?: PunchStatus;
  advance?: boolean;
};

export type NormalizedSafetyCreate = {
  jobId: string;
  type: SafetyType;
  recordDate: string;
  title: string;
  summary: string;
  severity: SafetySeverity | null;
  participantsCount: number | null;
  checklist: SafetyChecklistItem[];
  correctiveActions: string;
  status: SafetyStatus;
};

export type SafetyPatch = {
  jobId?: string;
  type?: SafetyType;
  recordDate?: string;
  title?: string;
  summary?: string;
  severity?: SafetySeverity | null;
  participantsCount?: number | null;
  checklist?: SafetyChecklistItem[];
  correctiveActions?: string;
  status?: SafetyStatus;
};

export type PunchFilters = {
  jobId?: string | null;
  status?: string | null;
  priority?: string | null;
  subcontractorId?: string | null;
};

export type PunchWhere = {
  companyId: string;
  jobId?: string;
  status?: PunchStatus;
  priority?: PunchPriority;
  subcontractorId?: string;
};

export type SafetyFilters = {
  jobId?: string | null;
  type?: string | null;
  status?: string | null;
};

export type SafetyWhere = {
  companyId: string;
  jobId?: string;
  type?: SafetyType;
  status?: SafetyStatus;
};

export type PunchSummary = {
  openCount: number;
  criticalCount: number;
  readyToVerifyCount: number;
};

export type SafetySummary = {
  openIncidents: number;
  inspectionsThisMonth: number;
};

type Ok<T> = { ok: true; value: T };
type Err = { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isCompanyScopeId(value: string): boolean {
  return COMPANY_ID_RE.test(value);
}

export function isEntityId(value: string): boolean {
  return ENTITY_ID_RE.test(value);
}

export function isPunchItemId(value: string): boolean {
  return RECORD_ID_RE.test(value);
}

export function isPunchPriority(value: string): value is PunchPriority {
  return (PUNCH_PRIORITIES as readonly string[]).includes(value);
}

export function isPunchStatus(value: string): value is PunchStatus {
  return (PUNCH_STATUSES as readonly string[]).includes(value);
}

export function isSafetyType(value: string): value is SafetyType {
  return (SAFETY_TYPES as readonly string[]).includes(value);
}

export function isSafetySeverity(value: string): value is SafetySeverity {
  return (SAFETY_SEVERITIES as readonly string[]).includes(value);
}

export function isSafetyStatus(value: string): value is SafetyStatus {
  return (SAFETY_STATUSES as readonly string[]).includes(value);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return false;
  if (year < 2000 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function cleanText(value: string, max: number) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

function readText(raw: unknown, max: number, label: string, required: boolean): string | Err {
  if (raw == null || raw === "") {
    if (required) return { ok: false, error: `${label} requis.` };
    return "";
  }
  if (typeof raw !== "string") return { ok: false, error: `${label} invalide.` };
  const clean = cleanText(raw, max);
  if (required && !clean) return { ok: false, error: `${label} requis.` };
  return clean;
}

function isErr(value: unknown): value is Err {
  return Boolean(value) && typeof value === "object" && "ok" in (value as Err) && (value as Err).ok === false;
}

function readOptionalEntity(raw: unknown, label: string): string | null | Err {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || !isEntityId(raw)) {
    return { ok: false, error: `${label} invalide.` };
  }
  return raw;
}

function readDueDate(raw: unknown): string | null | Err {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || !isIsoDate(raw)) {
    return { ok: false, error: "Date d'échéance invalide." };
  }
  return raw;
}

export function nextPunchStatus(status: PunchStatus): PunchStatus | null {
  const index = PUNCH_STATUSES.indexOf(status);
  if (index < 0 || index >= PUNCH_STATUSES.length - 1) return null;
  return PUNCH_STATUSES[index + 1] ?? null;
}

export function resolvePunchStatusChange(
  current: PunchStatus,
  change: { status?: PunchStatus; advance?: boolean }
): Ok<{ status: PunchStatus; moved: boolean }> | Err {
  if (change.advance && change.status) {
    return { ok: false, error: "Transition de statut invalide." };
  }
  if (change.advance) {
    const next = nextPunchStatus(current);
    if (!next) return { ok: false, error: "Cette déficience est déjà vérifiée." };
    return { ok: true, value: { status: next, moved: true } };
  }
  if (!change.status || change.status === current) {
    return { ok: true, value: { status: current, moved: false } };
  }
  if (nextPunchStatus(current) !== change.status) {
    return { ok: false, error: "Transition de statut invalide." };
  }
  return { ok: true, value: { status: change.status, moved: true } };
}

export function validatePunchCreate(raw: unknown): Ok<NormalizedPunchCreate> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  if ("status" in raw && raw.status != null && raw.status !== "" && raw.status !== "open") {
    return { ok: false, error: "Une déficience commence au statut ouverte." };
  }
  if (typeof raw.jobId !== "string" || !isEntityId(raw.jobId)) {
    return { ok: false, error: "Chantier invalide." };
  }
  const title = readText(raw.title, 180, "Titre", true);
  if (isErr(title)) return title;
  const description = readText(raw.description, 4000, "Description", false);
  if (isErr(description)) return description;
  const location = readText(raw.location, 160, "Localisation", false);
  if (isErr(location)) return location;
  const subcontractorId = readOptionalEntity(raw.subcontractorId, "Sous-traitant");
  if (isErr(subcontractorId)) return subcontractorId;
  const assignedUserId = readOptionalEntity(raw.assignedUserId, "Responsable");
  if (isErr(assignedUserId)) return assignedUserId;
  const dueDate = readDueDate(raw.dueDate);
  if (isErr(dueDate)) return dueDate;

  let priority: PunchPriority = "medium";
  if (raw.priority != null && raw.priority !== "") {
    if (typeof raw.priority !== "string" || !isPunchPriority(raw.priority)) {
      return { ok: false, error: "Priorité invalide." };
    }
    priority = raw.priority;
  }

  return {
    ok: true,
    value: {
      jobId: raw.jobId,
      subcontractorId,
      assignedUserId,
      title,
      description,
      location,
      priority,
      dueDate,
    },
  };
}

export function validatePunchUpdate(raw: unknown): Ok<PunchPatch> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  const patch: PunchPatch = {};

  if ("jobId" in raw && raw.jobId != null && raw.jobId !== "") {
    if (typeof raw.jobId !== "string" || !isEntityId(raw.jobId)) {
      return { ok: false, error: "Chantier invalide." };
    }
    patch.jobId = raw.jobId;
  }
  if ("title" in raw) {
    const title = readText(raw.title, 180, "Titre", true);
    if (isErr(title)) return title;
    patch.title = title;
  }
  if ("description" in raw) {
    const description = readText(raw.description, 4000, "Description", false);
    if (isErr(description)) return description;
    patch.description = description;
  }
  if ("location" in raw) {
    const location = readText(raw.location, 160, "Localisation", false);
    if (isErr(location)) return location;
    patch.location = location;
  }
  if ("subcontractorId" in raw) {
    const subcontractorId = readOptionalEntity(raw.subcontractorId, "Sous-traitant");
    if (isErr(subcontractorId)) return subcontractorId;
    patch.subcontractorId = subcontractorId;
  }
  if ("assignedUserId" in raw) {
    const assignedUserId = readOptionalEntity(raw.assignedUserId, "Responsable");
    if (isErr(assignedUserId)) return assignedUserId;
    patch.assignedUserId = assignedUserId;
  }
  if ("dueDate" in raw) {
    const dueDate = readDueDate(raw.dueDate);
    if (isErr(dueDate)) return dueDate;
    patch.dueDate = dueDate;
  }
  if ("priority" in raw && raw.priority != null && raw.priority !== "") {
    if (typeof raw.priority !== "string" || !isPunchPriority(raw.priority)) {
      return { ok: false, error: "Priorité invalide." };
    }
    patch.priority = raw.priority;
  }
  if ("status" in raw && raw.status != null && raw.status !== "") {
    if (typeof raw.status !== "string" || !isPunchStatus(raw.status)) {
      return { ok: false, error: "Statut invalide." };
    }
    patch.status = raw.status;
  }
  if (raw.advance === true) patch.advance = true;
  else if ("advance" in raw && raw.advance != null && raw.advance !== false) {
    return { ok: false, error: "Transition de statut invalide." };
  }

  return { ok: true, value: patch };
}

export function punchPatchIsEmpty(patch: PunchPatch): boolean {
  return (
    patch.jobId === undefined &&
    patch.subcontractorId === undefined &&
    patch.assignedUserId === undefined &&
    patch.title === undefined &&
    patch.description === undefined &&
    patch.location === undefined &&
    patch.priority === undefined &&
    patch.dueDate === undefined &&
    patch.status === undefined &&
    !patch.advance
  );
}

function readChecklist(raw: unknown): SafetyChecklistItem[] | Err {
  if (raw == null || raw === "") return [];
  if (typeof raw === "string") {
    if (raw.length > 8000) return { ok: false, error: "Liste de vérification trop longue." };
    try {
      return readChecklist(JSON.parse(raw) as unknown);
    } catch {
      return { ok: false, error: "Liste de vérification invalide." };
    }
  }
  if (!Array.isArray(raw)) return { ok: false, error: "Liste de vérification invalide." };
  if (raw.length > 40) return { ok: false, error: "Trop de points (40 max)." };
  const items: SafetyChecklistItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return { ok: false, error: "Point de vérification invalide." };
    if (typeof entry.label !== "string") {
      return { ok: false, error: "Libellé de vérification invalide." };
    }
    const label = cleanText(entry.label, 160);
    if (!label) return { ok: false, error: "Libellé de vérification requis." };
    if (entry.done != null && typeof entry.done !== "boolean") {
      return { ok: false, error: "Case de vérification invalide." };
    }
    items.push({ label, done: entry.done === true });
  }
  return items;
}

function readParticipants(raw: unknown): number | null | Err {
  if (raw == null || raw === "") return null;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 0 || value > 500) {
    return { ok: false, error: "Nombre de participants invalide (0 à 500)." };
  }
  return value;
}

function readSeverity(raw: unknown): SafetySeverity | null | Err {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || !isSafetySeverity(raw)) {
    return { ok: false, error: "Gravité invalide." };
  }
  return raw;
}

export function assertIncidentSummary(type: SafetyType, summary: string): string | null {
  if (type === "incident" && !summary.trim()) return "Le résumé de l'incident est requis.";
  return null;
}

export function serializeChecklist(items: SafetyChecklistItem[]): string | null {
  if (items.length === 0) return null;
  return JSON.stringify(items.map((item) => ({ label: item.label, done: item.done })));
}

export function parseChecklist(raw: string | null | undefined): SafetyChecklistItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: SafetyChecklistItem[] = [];
    for (const entry of parsed) {
      if (!isRecord(entry) || typeof entry.label !== "string") continue;
      const label = cleanText(entry.label, 160);
      if (!label) continue;
      items.push({ label, done: entry.done === true });
      if (items.length >= 40) break;
    }
    return items;
  } catch {
    return [];
  }
}

export function validateSafetyCreate(raw: unknown): Ok<NormalizedSafetyCreate> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  if (typeof raw.jobId !== "string" || !isEntityId(raw.jobId)) {
    return { ok: false, error: "Chantier invalide." };
  }
  if (typeof raw.type !== "string" || !isSafetyType(raw.type)) {
    return { ok: false, error: "Type de registre SST invalide." };
  }
  if (typeof raw.recordDate !== "string" || !isIsoDate(raw.recordDate)) {
    return { ok: false, error: "Date du registre invalide." };
  }
  const title = readText(raw.title, 180, "Titre", true);
  if (isErr(title)) return title;
  const summary = readText(raw.summary, 4000, "Résumé", false);
  if (isErr(summary)) return summary;
  const incident = assertIncidentSummary(raw.type, summary);
  if (incident) return { ok: false, error: incident };
  const severity = readSeverity(raw.severity);
  if (isErr(severity)) return severity;
  const participantsCount = readParticipants(raw.participantsCount);
  if (isErr(participantsCount)) return participantsCount;
  const checklist = readChecklist(raw.checklist ?? raw.checklistJson);
  if (isErr(checklist)) return checklist;
  const correctiveActions = readText(raw.correctiveActions, 4000, "Mesures correctives", false);
  if (isErr(correctiveActions)) return correctiveActions;

  let status: SafetyStatus = "open";
  if (raw.status != null && raw.status !== "") {
    if (typeof raw.status !== "string" || !isSafetyStatus(raw.status)) {
      return { ok: false, error: "Statut invalide." };
    }
    status = raw.status;
  }

  return {
    ok: true,
    value: {
      jobId: raw.jobId,
      type: raw.type,
      recordDate: raw.recordDate,
      title,
      summary,
      severity,
      participantsCount,
      checklist,
      correctiveActions,
      status,
    },
  };
}

export function validateSafetyUpdate(raw: unknown): Ok<SafetyPatch> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  const patch: SafetyPatch = {};
  if ("jobId" in raw && raw.jobId != null && raw.jobId !== "") {
    if (typeof raw.jobId !== "string" || !isEntityId(raw.jobId)) {
      return { ok: false, error: "Chantier invalide." };
    }
    patch.jobId = raw.jobId;
  }
  if ("type" in raw && raw.type != null && raw.type !== "") {
    if (typeof raw.type !== "string" || !isSafetyType(raw.type)) {
      return { ok: false, error: "Type de registre SST invalide." };
    }
    patch.type = raw.type;
  }
  if ("recordDate" in raw && raw.recordDate != null && raw.recordDate !== "") {
    if (typeof raw.recordDate !== "string" || !isIsoDate(raw.recordDate)) {
      return { ok: false, error: "Date du registre invalide." };
    }
    patch.recordDate = raw.recordDate;
  }
  if ("title" in raw) {
    const title = readText(raw.title, 180, "Titre", true);
    if (isErr(title)) return title;
    patch.title = title;
  }
  if ("summary" in raw) {
    const summary = readText(raw.summary, 4000, "Résumé", false);
    if (isErr(summary)) return summary;
    patch.summary = summary;
  }
  if ("severity" in raw) {
    const severity = readSeverity(raw.severity);
    if (isErr(severity)) return severity;
    patch.severity = severity;
  }
  if ("participantsCount" in raw) {
    const participantsCount = readParticipants(raw.participantsCount);
    if (isErr(participantsCount)) return participantsCount;
    patch.participantsCount = participantsCount;
  }
  if ("checklist" in raw || "checklistJson" in raw) {
    const checklist = readChecklist("checklist" in raw ? raw.checklist : raw.checklistJson);
    if (isErr(checklist)) return checklist;
    patch.checklist = checklist;
  }
  if ("correctiveActions" in raw) {
    const correctiveActions = readText(raw.correctiveActions, 4000, "Mesures correctives", false);
    if (isErr(correctiveActions)) return correctiveActions;
    patch.correctiveActions = correctiveActions;
  }
  if ("status" in raw && raw.status != null && raw.status !== "") {
    if (typeof raw.status !== "string" || !isSafetyStatus(raw.status)) {
      return { ok: false, error: "Statut invalide." };
    }
    patch.status = raw.status;
  }
  return { ok: true, value: patch };
}

export function safetyPatchIsEmpty(patch: SafetyPatch): boolean {
  return Object.keys(patch).length === 0;
}

export function punchListWhere(companyId: string, filters: PunchFilters = {}): Ok<PunchWhere> | Err {
  if (!isCompanyScopeId(companyId)) return { ok: false, error: "Entreprise requise." };
  const where: PunchWhere = { companyId };
  if (filters.jobId) {
    if (!isEntityId(filters.jobId)) return { ok: false, error: "Chantier invalide." };
    where.jobId = filters.jobId;
  }
  if (filters.status) {
    if (!isPunchStatus(filters.status)) return { ok: false, error: "Statut invalide." };
    where.status = filters.status;
  }
  if (filters.priority) {
    if (!isPunchPriority(filters.priority)) return { ok: false, error: "Priorité invalide." };
    where.priority = filters.priority;
  }
  if (filters.subcontractorId) {
    if (!isEntityId(filters.subcontractorId)) return { ok: false, error: "Sous-traitant invalide." };
    where.subcontractorId = filters.subcontractorId;
  }
  return { ok: true, value: where };
}

export function punchSummaryWhere(
  companyId: string,
  jobId?: string | null
): Ok<Pick<PunchWhere, "companyId" | "jobId">> | Err {
  return punchListWhere(companyId, { jobId });
}

export function safetyListWhere(companyId: string, filters: SafetyFilters = {}): Ok<SafetyWhere> | Err {
  if (!isCompanyScopeId(companyId)) return { ok: false, error: "Entreprise requise." };
  const where: SafetyWhere = { companyId };
  if (filters.jobId) {
    if (!isEntityId(filters.jobId)) return { ok: false, error: "Chantier invalide." };
    where.jobId = filters.jobId;
  }
  if (filters.type) {
    if (!isSafetyType(filters.type)) return { ok: false, error: "Type de registre SST invalide." };
    where.type = filters.type;
  }
  if (filters.status) {
    if (!isSafetyStatus(filters.status)) return { ok: false, error: "Statut invalide." };
    where.status = filters.status;
  }
  return { ok: true, value: where };
}

export function summarizePunchItems(
  rows: { companyId?: string; status: string; priority: string }[],
  companyId: string
): PunchSummary {
  let openCount = 0;
  let criticalCount = 0;
  let readyToVerifyCount = 0;
  for (const row of rows) {
    if (row.companyId && row.companyId !== companyId) continue;
    if (!isPunchStatus(row.status) || !isPunchPriority(row.priority)) continue;
    if (row.status === "open" || row.status === "in_progress") openCount += 1;
    if (row.priority === "critical" && row.status !== "verified") criticalCount += 1;
    if (row.status === "resolved") readyToVerifyCount += 1;
  }
  return { openCount, criticalCount, readyToVerifyCount };
}

export function quebecMonthKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month)) return "";
  return `${year}-${month}`;
}

export function summarizeSafetyRecords(
  rows: { companyId?: string; type: string; status: string; recordDate: string }[],
  companyId: string,
  now = new Date()
): SafetySummary {
  const month = quebecMonthKey(now);
  let openIncidents = 0;
  let inspectionsThisMonth = 0;
  for (const row of rows) {
    if (row.companyId && row.companyId !== companyId) continue;
    if (!isSafetyType(row.type) || !isSafetyStatus(row.status)) continue;
    if (!isIsoDate(row.recordDate)) continue;
    if (row.type === "incident" && row.status === "open") openIncidents += 1;
    if (month && row.type === "inspection" && row.recordDate.startsWith(`${month}-`)) {
      inspectionsThisMonth += 1;
    }
  }
  return { openIncidents, inspectionsThisMonth };
}

export function isConstructionPunchStorageKey(key: string, companyId: string): boolean {
  if (!isCompanyScopeId(companyId)) return false;
  const prefix = `construction-punch/${companyId}/`;
  if (!key.startsWith(prefix)) return false;
  if (key.includes("..") || key.includes("\\") || key.includes("\0") || key.includes("://")) {
    return false;
  }
  const rest = key.slice(prefix.length);
  if (rest.includes("/")) return false;
  return /^[a-z0-9]+\.(jpg|png|webp|gif)$/.test(rest);
}

export function buildConstructionPunchPhotoKey(
  companyId: string,
  extension: PunchPhotoUpload["extension"],
  nowMs = Date.now()
) {
  if (!isCompanyScopeId(companyId)) return null;
  const suffix = `${nowMs.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const key = `construction-punch/${companyId}/${suffix}.${extension}`;
  return isConstructionPunchStorageKey(key, companyId) ? key : null;
}

export function sanitizePhotoFileName(raw: unknown, extension: PunchPhotoUpload["extension"]): string {
  const fallback = `photo.${extension}`;
  if (typeof raw !== "string") return fallback;
  const base = raw.split(/[/\\]/).pop() ?? "";
  const clean = cleanText(base, 80).replace(/[^\w.\- ()]/g, "");
  if (!clean || clean === "." || clean === "..") return fallback;
  return clean;
}

export function punchPhotoBytesAllowed(bytes: ArrayBuffer | Uint8Array): boolean {
  const sniffed = sniffContentType(bytes);
  return Boolean(sniffed && MARKETING_UPLOAD_TYPES.has(sniffed));
}

export function validatePunchPhoto(input: {
  bytes: Uint8Array;
  fileName?: unknown;
}): Ok<PunchPhotoUpload> | Err {
  if (input.bytes.byteLength <= 0) return { ok: false, error: "Fichier vide." };
  if (input.bytes.byteLength > MAX_PUNCH_PHOTO_BYTES) {
    return { ok: false, error: "Taille max 5 Mo." };
  }
  if (!punchPhotoBytesAllowed(input.bytes)) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  }
  const sniffed = sniffContentType(input.bytes);
  if (!sniffed) return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  const extension = PHOTO_EXTENSION[sniffed];
  if (!extension) return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  const normalized = normalizeUploadContentType({
    declaredType: sniffed,
    key: `photo.${extension}`,
    bytes: input.bytes,
    allowed: MARKETING_UPLOAD_TYPES,
  });
  if (!normalized.ok || !MARKETING_UPLOAD_TYPES.has(normalized.contentType)) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  }
  return {
    ok: true,
    value: {
      contentType: normalized.contentType,
      extension,
      sizeBytes: input.bytes.byteLength,
      fileName: sanitizePhotoFileName(input.fileName, extension),
    },
  };
}

/**
 * Same-origin photo URL built only from an allowlisted punch item id.
 * The path is relative (`/…`) and never a protocol or `//` host.
 */
export function punchPhotoSrc(id: string): string | null {
  if (!isPunchItemId(id)) return null;
  const path = `${PHOTO_SRC_PREFIX}${id}`;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path.includes("\\") || path.includes(":") || path.includes("?") || path.includes("#")) {
    return null;
  }
  if (!path.startsWith(PHOTO_SRC_PREFIX)) return null;
  try {
    const url = new URL(path, "https://klirline.invalid");
    if (url.origin !== "https://klirline.invalid") return null;
    if (url.search || url.hash || url.pathname !== path) return null;
    return url.pathname;
  } catch {
    return null;
  }
}

export function punchPhotoAlt(caption: string, fallback: string) {
  const clean = cleanText(caption, 180);
  return clean || fallback;
}

export function punchListJobHref(jobId: string): string {
  if (!isEntityId(jobId)) return "/construction/punch-list";
  return `/construction/punch-list?jobId=${jobId}`;
}

export type PunchReportItem = {
  title: string;
  location: string;
  priority: PunchPriority;
  status: PunchStatus;
  dueDate: string | null;
  subcontractorName: string | null;
  description: string;
};

export function buildPunchReceptionReport(input: {
  jobLabel: string;
  generatedOn: string;
  items: PunchReportItem[];
}): string {
  const lines = [
    "Rapport de réception — liste de déficiences",
    input.jobLabel,
    `Date : ${input.generatedOn}`,
    `Déficiences : ${input.items.length}`,
    "",
  ];
  if (input.items.length === 0) {
    lines.push("Aucune déficience pour cette sélection.");
  } else {
    input.items.forEach((item, index) => {
      const where = item.location ? ` · ${item.location}` : "";
      const due = item.dueDate ? ` · échéance ${item.dueDate}` : "";
      const sub = item.subcontractorName ? ` · ${item.subcontractorName}` : "";
      lines.push(
        `${index + 1}. ${item.title}${where}`,
        `   ${PUNCH_PRIORITY_LABELS[item.priority]} · ${PUNCH_STATUS_LABELS[item.status]}${due}${sub}`
      );
      if (item.description) lines.push(`   ${item.description}`);
      lines.push("");
    });
  }
  return lines.join("\n").trimEnd();
}

export type SafetyReportItem = {
  type: SafetyType;
  recordDate: string;
  title: string;
  summary: string;
  severity: SafetySeverity | null;
  participantsCount: number | null;
  checklist: SafetyChecklistItem[];
  correctiveActions: string;
  status: SafetyStatus;
};

export function buildSafetyReport(input: {
  jobLabel: string;
  generatedOn: string;
  records: SafetyReportItem[];
}): string {
  const lines = [
    "Rapport SST / CNESST",
    input.jobLabel,
    `Date : ${input.generatedOn}`,
    `Registres : ${input.records.length}`,
    "",
  ];
  if (input.records.length === 0) {
    lines.push("Aucun registre pour cette sélection.");
  } else {
    for (const record of input.records) {
      const severity = record.severity ? ` · ${SAFETY_SEVERITY_LABELS[record.severity]}` : "";
      const people =
        record.participantsCount == null ? "" : ` · ${record.participantsCount} participant(s)`;
      lines.push(
        `${record.recordDate} · ${SAFETY_TYPE_LABELS[record.type]} · ${SAFETY_STATUS_LABELS[record.status]}${severity}${people}`,
        record.title,
        record.summary || "—"
      );
      if (record.checklist.length) {
        lines.push("Liste de vérification");
        for (const item of record.checklist) {
          lines.push(`- [${item.done ? "x" : " "}] ${item.label}`);
        }
      }
      if (record.correctiveActions) {
        lines.push("Mesures correctives", record.correctiveActions);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd();
}
