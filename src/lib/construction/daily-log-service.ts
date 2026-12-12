import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import { getUpload, putUpload, uploadsEnabled } from "@/lib/storage/blobs";
import {
  assertSubmittedSummary,
  buildConstructionPhotoKey,
  dailyLogWhere,
  isCompanyScopeId,
  isConstructionDailyStorageKey,
  isDailyLogPhotoId,
  isDailyLogStatus,
  isPhotoTag,
  isWeather,
  photoWhere,
  validateDailyLogCreate,
  validateDailyLogUpdate,
  validatePhotoUpload,
  type DailyLogFilters,
  type DailyLogStatus,
  type NormalizedDailyLog,
  type PhotoFilters,
  type PhotoTag,
  type WeatherCondition,
} from "@/lib/construction/daily-log-validation";

export type DailyLogAuthor = {
  userId: string | null;
  name: string;
  email: string;
};

export type DailyLogPhotoDto = {
  id: string;
  jobId: string;
  dailyLogId: string | null;
  tag: PhotoTag;
  caption: string;
  contentType: string;
  sizeBytes: number;
  latitude: number | null;
  longitude: number | null;
  capturedAt: string | null;
  createdAt: string;
};

export type DailyLogDto = {
  id: string;
  jobId: string;
  jobNumber: string;
  jobName: string;
  logDate: string;
  authorName: string;
  authorEmail: string;
  weather: WeatherCondition;
  temperatureC: number | null;
  crewCount: number;
  workersPresent: string[];
  workCompleted: string;
  deliveries: string;
  delays: string;
  safetyNotes: string;
  status: DailyLogStatus;
  createdAt: string;
  updatedAt: string;
  photos: DailyLogPhotoDto[];
};

type ServiceError = { error: string };

const photoSelect = {
  id: true,
  companyId: true,
  jobId: true,
  dailyLogId: true,
  contentType: true,
  sizeBytes: true,
  tag: true,
  caption: true,
  latitude: true,
  longitude: true,
  capturedAt: true,
  createdAt: true,
} as const;

function displayName(email: string) {
  const local = email.split("@")[0] ?? "";
  const clean = local.replace(/[^\w .\-]/g, "").trim().slice(0, 80);
  return clean || "Contremaître";
}

function mapPhoto(
  companyId: string,
  row: {
    id: string;
    companyId: string;
    jobId: string;
    dailyLogId: string | null;
    contentType: string;
    sizeBytes: number;
    tag: string;
    caption: string;
    latitude: number | null;
    longitude: number | null;
    capturedAt: Date | null;
    createdAt: Date;
  }
): DailyLogPhotoDto | null {
  if (row.companyId !== companyId || !isPhotoTag(row.tag)) return null;
  return {
    id: row.id,
    jobId: row.jobId,
    dailyLogId: row.dailyLogId,
    tag: row.tag,
    caption: row.caption,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    latitude: row.latitude,
    longitude: row.longitude,
    capturedAt: row.capturedAt ? row.capturedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function logInclude(companyId: string) {
  return {
    job: { select: { number: true, name: true, companyId: true } },
    photos: {
      where: { companyId },
      orderBy: { createdAt: "desc" as const },
      select: photoSelect,
    },
  };
}

function mapLog(
  companyId: string,
  row: {
    id: string;
    companyId: string;
    jobId: string;
    logDate: string;
    authorName: string;
    authorEmail: string;
    weather: string;
    temperatureC: number | null;
    crewCount: number;
    workersPresent: string[];
    workCompleted: string;
    deliveries: string;
    delays: string;
    safetyNotes: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    job: { number: string; name: string; companyId: string };
    photos: Parameters<typeof mapPhoto>[1][];
  }
): DailyLogDto | null {
  if (row.companyId !== companyId || row.job.companyId !== companyId) return null;
  if (!isWeather(row.weather) || !isDailyLogStatus(row.status)) return null;
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber: row.job.number,
    jobName: row.job.name,
    logDate: row.logDate,
    authorName: row.authorName,
    authorEmail: row.authorEmail,
    weather: row.weather,
    temperatureC: row.temperatureC,
    crewCount: row.crewCount,
    workersPresent: row.workersPresent,
    workCompleted: row.workCompleted,
    deliveries: row.deliveries,
    delays: row.delays,
    safetyNotes: row.safetyNotes,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    photos: row.photos
      .map((photo) => mapPhoto(companyId, photo))
      .filter((photo): photo is DailyLogPhotoDto => photo !== null),
  };
}

async function findScopedJob(companyId: string, jobId: string) {
  const job = await prisma.constructionJob.findFirst({
    where: { id: jobId, companyId },
    select: { id: true, companyId: true, name: true, number: true },
  });
  if (!job || job.companyId !== companyId) return null;
  return job;
}

async function reloadLog(companyId: string, id: string) {
  const row = await prisma.constructionDailyLog.findFirst({
    where: { id, companyId },
    include: logInclude(companyId),
  });
  if (!row) return null;
  return mapLog(companyId, row);
}

export async function resolveDailyLogAuthor(
  companyId: string,
  email: string
): Promise<DailyLogAuthor> {
  const safeEmail = email.trim().slice(0, 320);
  if (!hasDatabase() || !isCompanyScopeId(companyId)) {
    return { userId: null, name: displayName(safeEmail), email: safeEmail };
  }
  const user = await prisma.user.findFirst({
    where: { email: safeEmail, companyId },
    select: { id: true, name: true, email: true },
  });
  if (!user || !user.email) {
    return { userId: null, name: displayName(safeEmail), email: safeEmail };
  }
  const name = (user.name || displayName(user.email)).replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return {
    userId: user.id,
    name: name.slice(0, 120) || displayName(user.email),
    email: user.email,
  };
}

export async function listDailyLogs(
  companyId: string,
  filters: DailyLogFilters = {}
): Promise<{ logs: DailyLogDto[] } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const scoped = dailyLogWhere(companyId, filters);
  if (!scoped.ok) return { error: scoped.error };
  const rows = await prisma.constructionDailyLog.findMany({
    where: scoped.value,
    orderBy: [{ logDate: "desc" }, { createdAt: "desc" }],
    include: logInclude(companyId),
  });
  return {
    logs: rows
      .map((row) => mapLog(companyId, row))
      .filter((log): log is DailyLogDto => log !== null),
  };
}

export async function createDailyLog(
  companyId: string,
  author: DailyLogAuthor,
  raw: unknown
): Promise<{ log: DailyLogDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isCompanyScopeId(companyId)) return { error: "Entreprise requise." };
  const parsed = validateDailyLogCreate(raw);
  if (!parsed.ok) return { error: parsed.error };

  const job = await findScopedJob(companyId, parsed.value.jobId);
  if (!job) return { error: "Chantier introuvable." };

  let authorUserId: string | null = null;
  if (author.userId && isCompanyScopeId(author.userId)) {
    const user = await prisma.user.findFirst({
      where: { id: author.userId, companyId },
      select: { id: true },
    });
    authorUserId = user?.id ?? null;
  }

  const created = await prisma.constructionDailyLog.create({
    data: {
      companyId,
      jobId: job.id,
      logDate: parsed.value.logDate,
      authorUserId,
      authorName: author.name.slice(0, 120) || "Contremaître",
      authorEmail: author.email.slice(0, 320),
      weather: parsed.value.weather,
      temperatureC: parsed.value.temperatureC,
      crewCount: parsed.value.crewCount,
      workersPresent: parsed.value.workersPresent,
      workCompleted: parsed.value.workCompleted,
      deliveries: parsed.value.deliveries,
      delays: parsed.value.delays,
      safetyNotes: parsed.value.safetyNotes,
      status: parsed.value.status,
    },
    include: logInclude(companyId),
  });
  const log = mapLog(companyId, created);
  if (!log) return { error: "Journal introuvable." };
  return { log };
}

export async function updateDailyLog(
  companyId: string,
  id: string,
  raw: unknown
): Promise<{ log: DailyLogDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isDailyLogPhotoId(id)) return { error: "Journal introuvable." };
  const existing = await prisma.constructionDailyLog.findFirst({
    where: { id, companyId },
    include: logInclude(companyId),
  });
  if (!existing || existing.companyId !== companyId) {
    return { error: "Journal introuvable." };
  }
  const current = mapLog(companyId, existing);
  if (!current) return { error: "Journal introuvable." };

  const parsed = validateDailyLogUpdate(raw);
  if (!parsed.ok) return { error: parsed.error };
  const partial = parsed.value;
  if (Object.keys(partial).length === 0) return { log: current };

  const merged: NormalizedDailyLog = {
    jobId: partial.jobId ?? current.jobId,
    logDate: partial.logDate ?? current.logDate,
    weather: partial.weather ?? current.weather,
    temperatureC:
      partial.temperatureC !== undefined ? partial.temperatureC : current.temperatureC,
    crewCount: partial.crewCount ?? current.crewCount,
    workersPresent: partial.workersPresent ?? current.workersPresent,
    workCompleted: partial.workCompleted ?? current.workCompleted,
    deliveries: partial.deliveries ?? current.deliveries,
    delays: partial.delays ?? current.delays,
    safetyNotes: partial.safetyNotes ?? current.safetyNotes,
    status: partial.status ?? current.status,
  };
  const submitted = assertSubmittedSummary(merged.workCompleted, merged.status);
  if (submitted) return { error: submitted.error };

  if (partial.jobId && partial.jobId !== current.jobId) {
    const job = await findScopedJob(companyId, partial.jobId);
    if (!job) return { error: "Chantier introuvable." };
  }

  const updated = await prisma.constructionDailyLog.updateMany({
    where: { id, companyId },
    data: {
      ...(partial.jobId ? { jobId: partial.jobId } : {}),
      ...(partial.logDate ? { logDate: partial.logDate } : {}),
      ...(partial.weather ? { weather: partial.weather } : {}),
      ...(partial.temperatureC !== undefined ? { temperatureC: partial.temperatureC } : {}),
      ...(partial.crewCount !== undefined ? { crewCount: partial.crewCount } : {}),
      ...(partial.workersPresent ? { workersPresent: partial.workersPresent } : {}),
      ...(partial.workCompleted !== undefined ? { workCompleted: partial.workCompleted } : {}),
      ...(partial.deliveries !== undefined ? { deliveries: partial.deliveries } : {}),
      ...(partial.delays !== undefined ? { delays: partial.delays } : {}),
      ...(partial.safetyNotes !== undefined ? { safetyNotes: partial.safetyNotes } : {}),
      ...(partial.status ? { status: partial.status } : {}),
    },
  });
  if (updated.count === 0) return { error: "Journal introuvable." };

  if (partial.jobId && partial.jobId !== current.jobId) {
    await prisma.constructionDailyLogPhoto.updateMany({
      where: { dailyLogId: id, companyId },
      data: { jobId: partial.jobId },
    });
  }

  const log = await reloadLog(companyId, id);
  if (!log) return { error: "Journal introuvable." };
  return { log };
}

export async function deleteDailyLog(
  companyId: string,
  id: string
): Promise<{ ok: true } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isDailyLogPhotoId(id)) return { error: "Journal introuvable." };
  const deleted = await prisma.constructionDailyLog.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return { error: "Journal introuvable." };
  return { ok: true };
}

export async function listDailyLogPhotos(
  companyId: string,
  filters: PhotoFilters = {}
): Promise<{ photos: DailyLogPhotoDto[] } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  const scoped = photoWhere(companyId, filters);
  if (!scoped.ok) return { error: scoped.error };
  const rows = await prisma.constructionDailyLogPhoto.findMany({
    where: scoped.value,
    orderBy: { createdAt: "desc" },
    select: photoSelect,
  });
  return {
    photos: rows
      .map((row) => mapPhoto(companyId, row))
      .filter((photo): photo is DailyLogPhotoDto => photo !== null),
  };
}

export async function attachDailyLogPhoto(
  companyId: string,
  input: {
    jobId: string;
    dailyLogId?: string | null;
    declaredType?: string | null;
    bytes: Uint8Array;
    tag: unknown;
    caption?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    capturedAt?: unknown;
  }
): Promise<{ photo: DailyLogPhotoDto } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isCompanyScopeId(companyId)) return { error: "Entreprise requise." };
  if (!uploadsEnabled()) {
    return { error: "Stockage fichiers indisponible (Workers KV non configuré)." };
  }

  const validated = validatePhotoUpload({
    declaredType: input.declaredType,
    bytes: input.bytes,
    tag: input.tag,
    caption: input.caption,
    latitude: input.latitude,
    longitude: input.longitude,
    capturedAt: input.capturedAt,
  });
  if (!validated.ok) return { error: validated.error };

  const job = await findScopedJob(companyId, input.jobId);
  if (!job) return { error: "Chantier introuvable." };

  const dailyLogId = input.dailyLogId?.trim() || null;
  if (dailyLogId) {
    if (!isDailyLogPhotoId(dailyLogId)) return { error: "Journal invalide." };
    const log = await prisma.constructionDailyLog.findFirst({
      where: { id: dailyLogId, companyId },
      select: { id: true, jobId: true, companyId: true },
    });
    if (!log || log.companyId !== companyId) return { error: "Journal introuvable." };
    if (log.jobId !== job.id) {
      return { error: "La photo doit appartenir au même chantier que le journal." };
    }
  }

  const key = buildConstructionPhotoKey(companyId, validated.value.extension);
  if (!key || !isConstructionDailyStorageKey(key, companyId)) {
    return { error: "Envoi de la photo impossible." };
  }

  const copy = new Uint8Array(input.bytes.byteLength);
  copy.set(input.bytes);
  try {
    await putUpload(key, copy.buffer, validated.value.contentType);
  } catch {
    return { error: "Envoi de la photo impossible." };
  }

  const created = await prisma.constructionDailyLogPhoto.create({
    data: {
      companyId,
      jobId: job.id,
      dailyLogId,
      storageKey: key,
      contentType: validated.value.contentType,
      sizeBytes: validated.value.sizeBytes,
      tag: validated.value.tag,
      caption: validated.value.caption,
      latitude: validated.value.latitude,
      longitude: validated.value.longitude,
      capturedAt: validated.value.capturedAt,
    },
    select: photoSelect,
  });
  const photo = mapPhoto(companyId, created);
  if (!photo) return { error: "Photo introuvable." };
  return { photo };
}

export async function deleteDailyLogPhoto(
  companyId: string,
  id: string
): Promise<{ ok: true } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isDailyLogPhotoId(id)) return { error: "Photo introuvable." };
  const deleted = await prisma.constructionDailyLogPhoto.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return { error: "Photo introuvable." };
  return { ok: true };
}

export async function readDailyLogPhoto(
  companyId: string,
  id: string
): Promise<{ data: ArrayBuffer; storageKey: string; contentType: string } | ServiceError> {
  if (!hasDatabase()) return { error: DATABASE_REQUIRED_MESSAGE };
  if (!isDailyLogPhotoId(id) || !isCompanyScopeId(companyId)) {
    return { error: "Photo introuvable." };
  }
  const row = await prisma.constructionDailyLogPhoto.findFirst({
    where: { id, companyId },
    select: { storageKey: true, contentType: true, companyId: true },
  });
  if (!row || row.companyId !== companyId) return { error: "Photo introuvable." };
  if (!isConstructionDailyStorageKey(row.storageKey, companyId)) {
    return { error: "Photo introuvable." };
  }
  const data = await getUpload(row.storageKey);
  if (!data) return { error: "Photo introuvable." };
  return { data, storageKey: row.storageKey, contentType: row.contentType };
}
