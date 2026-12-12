import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import { getUpload, putUpload, uploadsEnabled } from "@/lib/storage/blobs";
import {
  assertIncidentSummary,
  buildConstructionPunchPhotoKey,
  isCompanyScopeId,
  isConstructionPunchStorageKey,
  isEntityId,
  isPunchItemId,
  isPunchPriority,
  isPunchStatus,
  isSafetySeverity,
  isSafetyStatus,
  isSafetyType,
  parseChecklist,
  punchListWhere,
  punchPatchIsEmpty,
  punchSummaryWhere,
  resolvePunchStatusChange,
  safetyListWhere,
  safetyPatchIsEmpty,
  serializeChecklist,
  summarizePunchItems,
  summarizeSafetyRecords,
  validatePunchCreate,
  validatePunchPhoto,
  validatePunchUpdate,
  validateSafetyCreate,
  validateSafetyUpdate,
  type PunchFilters,
  type PunchPatch,
  type PunchPriority,
  type PunchStatus,
  type PunchSummary,
  type SafetyFilters,
  type SafetySeverity,
  type SafetyStatus,
  type SafetySummary,
  type SafetyType,
  type SafetyChecklistItem,
} from "@/lib/construction/punch-safety-validation";

export type PunchItemDto = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  subcontractorId: string | null;
  subcontractorName: string | null;
  assignedUserId: string | null;
  title: string;
  description: string;
  location: string;
  priority: PunchPriority;
  status: PunchStatus;
  dueDate: string | null;
  resolvedAt: string | null;
  verifiedAt: string | null;
  verifiedById: string | null;
  hasPhoto: boolean;
  photoFileName: string | null;
  photoMimeType: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SafetyRecordDto = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  type: SafetyType;
  recordDate: string;
  title: string;
  summary: string;
  severity: SafetySeverity | null;
  participantsCount: number | null;
  checklist: SafetyChecklistItem[];
  correctiveActions: string;
  status: SafetyStatus;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PunchActor = {
  userId: string | null;
  email: string;
};

type ServiceError = { error: string };

type PunchRow = {
  id: string;
  companyId: string;
  jobId: string;
  subcontractorId: string | null;
  assignedUserId: string | null;
  title: string;
  description: string;
  location: string;
  priority: string;
  status: string;
  dueDate: Date | null;
  resolvedAt: Date | null;
  verifiedAt: Date | null;
  verifiedById: string | null;
  photoKey: string | null;
  photoMimeType: string | null;
  photoFileName: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  job: { number: string; name: string; companyId: string };
  subcontractor: { companyName: string; companyId: string } | null;
};

type SafetyRow = {
  id: string;
  companyId: string;
  jobId: string;
  type: string;
  recordDate: Date;
  title: string;
  summary: string;
  severity: string | null;
  participantsCount: number | null;
  checklistJson: string | null;
  correctiveActions: string;
  status: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  job: { number: string; name: string; companyId: string };
};

const punchInclude = {
  job: { select: { number: true, name: true, companyId: true } },
  subcontractor: { select: { companyName: true, companyId: true } },
} as const;

const safetyInclude = {
  job: { select: { number: true, name: true, companyId: true } },
} as const;

export function punchSafetyStatus(error: string): number {
  if (
    error === DATABASE_REQUIRED_MESSAGE ||
    error.includes("Stockage fichiers indisponible")
  ) {
    return 503;
  }
  if (error.includes("déjà changé de statut")) return 409;
  if (error.includes("introuvable")) return 404;
  return 400;
}

function dateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function fromDateOnly(value: Date | null): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function mapPunch(companyId: string, row: PunchRow): PunchItemDto | null {
  if (row.companyId !== companyId || row.job.companyId !== companyId) return null;
  if (!isPunchStatus(row.status) || !isPunchPriority(row.priority)) return null;
  const photoOk = Boolean(row.photoKey && isConstructionPunchStorageKey(row.photoKey, companyId));
  const subOk = Boolean(row.subcontractor && row.subcontractor.companyId === companyId);
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber: row.job.number,
    jobName: row.job.name,
    subcontractorId: subOk ? row.subcontractorId : null,
    subcontractorName: subOk ? row.subcontractor?.companyName ?? null : null,
    assignedUserId: row.assignedUserId,
    title: row.title,
    description: row.description,
    location: row.location,
    priority: row.priority,
    status: row.status,
    dueDate: fromDateOnly(row.dueDate),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    verifiedById: row.verifiedById,
    hasPhoto: photoOk,
    photoFileName: photoOk ? row.photoFileName : null,
    photoMimeType: photoOk ? row.photoMimeType : null,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSafety(companyId: string, row: SafetyRow): SafetyRecordDto | null {
  if (row.companyId !== companyId || row.job.companyId !== companyId) return null;
  if (!isSafetyType(row.type) || !isSafetyStatus(row.status)) return null;
  const severity = row.severity && isSafetySeverity(row.severity) ? row.severity : null;
  if (row.severity && !severity) return null;
  const recordDate = fromDateOnly(row.recordDate);
  if (!recordDate) return null;
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber: row.job.number,
    jobName: row.job.name,
    type: row.type,
    recordDate,
    title: row.title,
    summary: row.summary,
    severity,
    participantsCount: row.participantsCount,
    checklist: parseChecklist(row.checklistJson),
    correctiveActions: row.correctiveActions,
    status: row.status,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findScopedJob(companyId: string, jobId: string) {
  if (!isEntityId(jobId)) return null;
  const job = await prisma.constructionJob.findFirst({
    where: { id: jobId, companyId },
    select: { id: true, companyId: true, name: true, number: true },
  });
  if (!job || job.companyId !== companyId) return null;
  return job;
}

async function findScopedSubcontractor(companyId: string, subcontractorId: string) {
  if (!isEntityId(subcontractorId)) return null;
  const row = await prisma.constructionSubcontractor.findFirst({
    where: { id: subcontractorId, companyId },
    select: { id: true, companyId: true },
  });
  if (!row || row.companyId !== companyId) return null;
  return row;
}

async function findScopedUser(companyId: string, userId: string) {
  if (!isEntityId(userId)) return null;
  const user = await prisma.user.findFirst({
    where: { id: userId, companyId },
    select: { id: true, companyId: true },
  });
  if (!user || user.companyId !== companyId) return null;
  return user;
}

async function creatorId(companyId: string, actor: PunchActor) {
  if (!actor.userId) return null;
  const user = await findScopedUser(companyId, actor.userId);
  return user?.id ?? null;
}

async function reloadPunch(companyId: string, id: string) {
  const row = await prisma.constructionPunchItem.findFirst({
    where: { id, companyId },
    include: punchInclude,
  });
  if (!row) return null;
  return mapPunch(companyId, row);
}

async function reloadSafety(companyId: string, id: string) {
  const row = await prisma.constructionSafetyRecord.findFirst({
    where: { id, companyId },
    include: safetyInclude,
  });
  if (!row) return null;
  return mapSafety(companyId, row);
}

export async function resolvePunchActor(companyId: string, email: string): Promise<PunchActor> {
  const safeEmail = email.trim().slice(0, 320);
  if (!hasDatabase() || !isCompanyScopeId(companyId)) {
    return { userId: null, email: safeEmail };
  }
  const user = await prisma.user.findFirst({
    where: { email: safeEmail, companyId },
    select: { id: true, companyId: true },
  });
  if (!user || user.companyId !== companyId) return { userId: null, email: safeEmail };
  return { userId: user.id, email: safeEmail };
}

export async function listPunchItems(
  companyId: string,
  filters: PunchFilters = {}
): Promise<{ items: PunchItemDto[]; summary: PunchSummary } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const scoped = punchListWhere(companyId, filters);
  if (!scoped.ok) return { error: scoped.error };
  const summaryWhere = punchSummaryWhere(companyId, filters.jobId);
  if (!summaryWhere.ok) return { error: summaryWhere.error };

  const [rows, summaryRows] = await Promise.all([
    prisma.constructionPunchItem.findMany({
      where: scoped.value,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: punchInclude,
    }),
    prisma.constructionPunchItem.findMany({
      where: summaryWhere.value,
      select: { companyId: true, status: true, priority: true },
    }),
  ]);

  return {
    items: rows
      .map((row) => mapPunch(companyId, row))
      .filter((item): item is PunchItemDto => item !== null),
    summary: summarizePunchItems(summaryRows, companyId),
  };
}

export async function getPunchItem(
  companyId: string,
  id: string
): Promise<{ item: PunchItemDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id)) return { error: "Déficience introuvable." };
  const item = await reloadPunch(companyId, id);
  if (!item) return { error: "Déficience introuvable." };
  return { item };
}

export async function createPunchItem(
  companyId: string,
  actor: PunchActor,
  raw: unknown
): Promise<{ item: PunchItemDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isCompanyScopeId(companyId)) return { error: "Entreprise requise." };
  const parsed = validatePunchCreate(raw);
  if (!parsed.ok) return { error: parsed.error };

  const job = await findScopedJob(companyId, parsed.value.jobId);
  if (!job) return { error: "Chantier introuvable." };
  if (parsed.value.subcontractorId) {
    const sub = await findScopedSubcontractor(companyId, parsed.value.subcontractorId);
    if (!sub) return { error: "Sous-traitant introuvable." };
  }
  if (parsed.value.assignedUserId) {
    const assignee = await findScopedUser(companyId, parsed.value.assignedUserId);
    if (!assignee) return { error: "Responsable introuvable." };
  }

  const created = await prisma.constructionPunchItem.create({
    data: {
      companyId,
      jobId: job.id,
      subcontractorId: parsed.value.subcontractorId,
      assignedUserId: parsed.value.assignedUserId,
      title: parsed.value.title,
      description: parsed.value.description,
      location: parsed.value.location,
      priority: parsed.value.priority,
      status: "open",
      dueDate: parsed.value.dueDate ? dateOnly(parsed.value.dueDate) : null,
      createdById: await creatorId(companyId, actor),
    },
    include: punchInclude,
  });
  const item = mapPunch(companyId, created);
  if (!item) return { error: "Déficience introuvable." };
  return { item };
}

export async function updatePunchItem(
  companyId: string,
  id: string,
  raw: unknown,
  actor: PunchActor,
  now = new Date()
): Promise<{ item: PunchItemDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id) || !isCompanyScopeId(companyId)) {
    return { error: "Déficience introuvable." };
  }
  const existing = await prisma.constructionPunchItem.findFirst({
    where: { id, companyId },
    include: punchInclude,
  });
  if (!existing || existing.companyId !== companyId) {
    return { error: "Déficience introuvable." };
  }
  const current = mapPunch(companyId, existing);
  if (!current) return { error: "Déficience introuvable." };

  const parsed = validatePunchUpdate(raw);
  if (!parsed.ok) return { error: parsed.error };
  if (punchPatchIsEmpty(parsed.value)) return { item: current };

  const patch: PunchPatch = parsed.value;
  if (patch.jobId && patch.jobId !== current.jobId) {
    const job = await findScopedJob(companyId, patch.jobId);
    if (!job) return { error: "Chantier introuvable." };
  }
  if (patch.subcontractorId) {
    const sub = await findScopedSubcontractor(companyId, patch.subcontractorId);
    if (!sub) return { error: "Sous-traitant introuvable." };
  }
  if (patch.assignedUserId) {
    const assignee = await findScopedUser(companyId, patch.assignedUserId);
    if (!assignee) return { error: "Responsable introuvable." };
  }

  const transition = resolvePunchStatusChange(current.status, {
    status: patch.status,
    advance: patch.advance,
  });
  if (!transition.ok) return { error: transition.error };

  let verifiedById: string | null | undefined;
  if (transition.value.moved && transition.value.status === "verified") {
    verifiedById = await creatorId(companyId, actor);
  }

  const data: {
    jobId?: string;
    subcontractorId?: string | null;
    assignedUserId?: string | null;
    title?: string;
    description?: string;
    location?: string;
    priority?: PunchPriority;
    dueDate?: Date | null;
    status?: PunchStatus;
    resolvedAt?: Date;
    verifiedAt?: Date;
    verifiedById?: string | null;
  } = {};
  if (patch.jobId) data.jobId = patch.jobId;
  if (patch.subcontractorId !== undefined) data.subcontractorId = patch.subcontractorId;
  if (patch.assignedUserId !== undefined) data.assignedUserId = patch.assignedUserId;
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.location !== undefined) data.location = patch.location;
  if (patch.priority) data.priority = patch.priority;
  if (patch.dueDate !== undefined) data.dueDate = patch.dueDate ? dateOnly(patch.dueDate) : null;
  if (transition.value.moved) {
    data.status = transition.value.status;
    if (
      (transition.value.status === "resolved" || transition.value.status === "verified") &&
      !existing.resolvedAt
    ) {
      data.resolvedAt = now;
    }
    if (transition.value.status === "verified") {
      data.verifiedAt = now;
      data.verifiedById = verifiedById ?? null;
    }
  }

  const updated = await prisma.constructionPunchItem.updateMany({
    where: transition.value.moved ? { id, companyId, status: current.status } : { id, companyId },
    data,
  });
  if (updated.count === 0) {
    return {
      error: transition.value.moved
        ? "Cette déficience a déjà changé de statut."
        : "Déficience introuvable.",
    };
  }
  const item = await reloadPunch(companyId, id);
  if (!item) return { error: "Déficience introuvable." };
  return { item };
}

export async function deletePunchItem(
  companyId: string,
  id: string
): Promise<{ ok: true } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id)) return { error: "Déficience introuvable." };
  const deleted = await prisma.constructionPunchItem.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return { error: "Déficience introuvable." };
  return { ok: true };
}

export async function attachPunchPhoto(
  companyId: string,
  id: string,
  input: { bytes: Uint8Array; fileName?: unknown }
): Promise<{ item: PunchItemDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isCompanyScopeId(companyId) || !isPunchItemId(id)) {
    return { error: "Photo introuvable." };
  }
  if (!uploadsEnabled()) {
    return { error: "Stockage fichiers indisponible (Workers KV non configuré)." };
  }
  const validated = validatePunchPhoto(input);
  if (!validated.ok) return { error: validated.error };

  const existing = await prisma.constructionPunchItem.findFirst({
    where: { id, companyId },
    select: { id: true, companyId: true },
  });
  if (!existing || existing.companyId !== companyId) return { error: "Photo introuvable." };

  const key = buildConstructionPunchPhotoKey(companyId, validated.value.extension);
  if (!key || !isConstructionPunchStorageKey(key, companyId)) {
    return { error: "Envoi de la photo impossible." };
  }
  const copy = new Uint8Array(input.bytes.byteLength);
  copy.set(input.bytes);
  try {
    await putUpload(key, copy.buffer, validated.value.contentType);
  } catch {
    return { error: "Envoi de la photo impossible." };
  }

  const updated = await prisma.constructionPunchItem.updateMany({
    where: { id, companyId },
    data: {
      photoKey: key,
      photoMimeType: validated.value.contentType,
      photoFileName: validated.value.fileName,
    },
  });
  if (updated.count === 0) return { error: "Photo introuvable." };
  const item = await reloadPunch(companyId, id);
  if (!item || !item.hasPhoto) return { error: "Photo introuvable." };
  return { item };
}

export async function readPunchPhoto(
  companyId: string,
  id: string
): Promise<{ data: ArrayBuffer; storageKey: string; contentType: string } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id) || !isCompanyScopeId(companyId)) {
    return { error: "Photo introuvable." };
  }
  const row = await prisma.constructionPunchItem.findFirst({
    where: { id, companyId },
    select: { photoKey: true, photoMimeType: true, companyId: true },
  });
  if (!row || row.companyId !== companyId || !row.photoKey) {
    return { error: "Photo introuvable." };
  }
  if (!isConstructionPunchStorageKey(row.photoKey, companyId)) {
    return { error: "Photo introuvable." };
  }
  const data = await getUpload(row.photoKey);
  if (!data) return { error: "Photo introuvable." };
  return {
    data,
    storageKey: row.photoKey,
    contentType: row.photoMimeType ?? "application/octet-stream",
  };
}

export async function listSafetyRecords(
  companyId: string,
  filters: SafetyFilters = {},
  now = new Date()
): Promise<{ records: SafetyRecordDto[]; summary: SafetySummary } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const scoped = safetyListWhere(companyId, filters);
  if (!scoped.ok) return { error: scoped.error };
  const summaryWhere = safetyListWhere(companyId, { jobId: filters.jobId });
  if (!summaryWhere.ok) return { error: summaryWhere.error };

  const [rows, summaryRows] = await Promise.all([
    prisma.constructionSafetyRecord.findMany({
      where: scoped.value,
      orderBy: [{ recordDate: "desc" }, { createdAt: "desc" }],
      include: safetyInclude,
    }),
    prisma.constructionSafetyRecord.findMany({
      where: summaryWhere.value,
      select: { companyId: true, type: true, status: true, recordDate: true },
    }),
  ]);

  return {
    records: rows
      .map((row) => mapSafety(companyId, row))
      .filter((record): record is SafetyRecordDto => record !== null),
    summary: summarizeSafetyRecords(
      summaryRows.map((row) => ({
        companyId: row.companyId,
        type: row.type,
        status: row.status,
        recordDate: fromDateOnly(row.recordDate) ?? "",
      })),
      companyId,
      now
    ),
  };
}

export async function getSafetyRecord(
  companyId: string,
  id: string
): Promise<{ record: SafetyRecordDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id)) return { error: "Registre SST introuvable." };
  const record = await reloadSafety(companyId, id);
  if (!record) return { error: "Registre SST introuvable." };
  return { record };
}

export async function createSafetyRecord(
  companyId: string,
  actor: PunchActor,
  raw: unknown
): Promise<{ record: SafetyRecordDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isCompanyScopeId(companyId)) return { error: "Entreprise requise." };
  const parsed = validateSafetyCreate(raw);
  if (!parsed.ok) return { error: parsed.error };
  const job = await findScopedJob(companyId, parsed.value.jobId);
  if (!job) return { error: "Chantier introuvable." };

  const created = await prisma.constructionSafetyRecord.create({
    data: {
      companyId,
      jobId: job.id,
      type: parsed.value.type,
      recordDate: dateOnly(parsed.value.recordDate),
      title: parsed.value.title,
      summary: parsed.value.summary,
      severity: parsed.value.severity,
      participantsCount: parsed.value.participantsCount,
      checklistJson: serializeChecklist(parsed.value.checklist),
      correctiveActions: parsed.value.correctiveActions,
      status: parsed.value.status,
      createdById: await creatorId(companyId, actor),
    },
    include: safetyInclude,
  });
  const record = mapSafety(companyId, created);
  if (!record) return { error: "Registre SST introuvable." };
  return { record };
}

export async function updateSafetyRecord(
  companyId: string,
  id: string,
  raw: unknown
): Promise<{ record: SafetyRecordDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id) || !isCompanyScopeId(companyId)) {
    return { error: "Registre SST introuvable." };
  }
  const existing = await prisma.constructionSafetyRecord.findFirst({
    where: { id, companyId },
    include: safetyInclude,
  });
  if (!existing || existing.companyId !== companyId) {
    return { error: "Registre SST introuvable." };
  }
  const current = mapSafety(companyId, existing);
  if (!current) return { error: "Registre SST introuvable." };
  const parsed = validateSafetyUpdate(raw);
  if (!parsed.ok) return { error: parsed.error };
  if (safetyPatchIsEmpty(parsed.value)) return { record: current };

  const patch = parsed.value;
  const mergedType = patch.type ?? current.type;
  const mergedSummary = patch.summary ?? current.summary;
  const incident = assertIncidentSummary(mergedType, mergedSummary);
  if (incident) return { error: incident };
  if (patch.jobId && patch.jobId !== current.jobId) {
    const job = await findScopedJob(companyId, patch.jobId);
    if (!job) return { error: "Chantier introuvable." };
  }

  const updated = await prisma.constructionSafetyRecord.updateMany({
    where: { id, companyId },
    data: {
      ...(patch.jobId ? { jobId: patch.jobId } : {}),
      ...(patch.type ? { type: patch.type } : {}),
      ...(patch.recordDate ? { recordDate: dateOnly(patch.recordDate) } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(patch.severity !== undefined ? { severity: patch.severity } : {}),
      ...(patch.participantsCount !== undefined
        ? { participantsCount: patch.participantsCount }
        : {}),
      ...(patch.checklist !== undefined
        ? { checklistJson: serializeChecklist(patch.checklist) }
        : {}),
      ...(patch.correctiveActions !== undefined
        ? { correctiveActions: patch.correctiveActions }
        : {}),
      ...(patch.status ? { status: patch.status } : {}),
    },
  });
  if (updated.count === 0) return { error: "Registre SST introuvable." };
  const record = await reloadSafety(companyId, id);
  if (!record) return { error: "Registre SST introuvable." };
  return { record };
}

export async function deleteSafetyRecord(
  companyId: string,
  id: string
): Promise<{ ok: true } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isPunchItemId(id)) return { error: "Registre SST introuvable." };
  const deleted = await prisma.constructionSafetyRecord.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return { error: "Registre SST introuvable." };
  return { ok: true };
}
