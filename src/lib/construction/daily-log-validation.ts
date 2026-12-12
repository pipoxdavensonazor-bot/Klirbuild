import {
  MARKETING_UPLOAD_TYPES,
  normalizeUploadContentType,
  sniffContentType,
} from "@/lib/security/upload-security";

export const WEATHER_CONDITIONS = [
  "sunny",
  "cloudy",
  "rain",
  "snow",
  "wind",
  "extreme_cold",
  "extreme_heat",
] as const;

export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

export const DAILY_LOG_STATUSES = ["draft", "submitted"] as const;
export type DailyLogStatus = (typeof DAILY_LOG_STATUSES)[number];

export const PHOTO_TAGS = ["before", "progress", "after", "issue"] as const;
export type PhotoTag = (typeof PHOTO_TAGS)[number];

export const WEATHER_LABELS: Record<WeatherCondition, string> = {
  sunny: "Ensoleillé",
  cloudy: "Nuageux",
  rain: "Pluie",
  snow: "Neige",
  wind: "Vent",
  extreme_cold: "Froid extrême",
  extreme_heat: "Chaleur extrême",
};

export const DAILY_LOG_STATUS_LABELS: Record<DailyLogStatus, string> = {
  draft: "Brouillon",
  submitted: "Soumis",
};

export const PHOTO_TAG_LABELS: Record<PhotoTag, string> = {
  before: "Avant",
  progress: "Progression",
  after: "Après",
  issue: "Problème",
};

export const MAX_DAILY_LOG_PHOTO_BYTES = 5 * 1024 * 1024;

const JOB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const PHOTO_ID_RE = /^[a-z0-9]{8,32}$/;
const COMPANY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const PHOTO_SRC_PREFIX = "/api/construction/daily-logs/photos/";

export type NormalizedDailyLog = {
  jobId: string;
  logDate: string;
  weather: WeatherCondition;
  temperatureC: number | null;
  crewCount: number;
  workersPresent: string[];
  workCompleted: string;
  deliveries: string;
  delays: string;
  safetyNotes: string;
  status: DailyLogStatus;
};

export type DailyLogFilters = {
  jobId?: string | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
};

export type DailyLogWhere = {
  companyId: string;
  jobId?: string;
  status?: DailyLogStatus;
  logDate?: { gte?: string; lte?: string };
};

export type PhotoFilters = {
  jobId?: string | null;
  dailyLogId?: string | null;
  tag?: string | null;
};

export type PhotoWhere = {
  companyId: string;
  jobId?: string;
  dailyLogId?: string;
  tag?: PhotoTag;
};

export type ValidatedPhotoUpload = {
  tag: PhotoTag;
  caption: string;
  latitude: number | null;
  longitude: number | null;
  capturedAt: Date | null;
  contentType: string;
  extension: "jpg" | "png" | "webp" | "gif";
  sizeBytes: number;
};

type Ok<T> = { ok: true; value: T };
type Err = { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isJobId(value: string): boolean {
  return JOB_ID_RE.test(value);
}

export function isDailyLogPhotoId(value: string): boolean {
  return PHOTO_ID_RE.test(value);
}

export function isCompanyScopeId(value: string): boolean {
  return COMPANY_ID_RE.test(value);
}

function cleanText(value: string, max: number) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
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

export function isWeather(value: string): value is WeatherCondition {
  return (WEATHER_CONDITIONS as readonly string[]).includes(value);
}

export function isDailyLogStatus(value: string): value is DailyLogStatus {
  return (DAILY_LOG_STATUSES as readonly string[]).includes(value);
}

export function isPhotoTag(value: string): value is PhotoTag {
  return (PHOTO_TAGS as readonly string[]).includes(value);
}

function readWorkers(raw: unknown): string[] | Err {
  if (raw == null || raw === "") return [];
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\n,]/)
      : null;
  if (!list) return { ok: false, error: "Liste des travailleurs invalide." };
  if (list.length > 80) return { ok: false, error: "Trop de travailleurs (80 max)." };
  const names: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") {
      return { ok: false, error: "Nom de travailleur invalide." };
    }
    const name = cleanText(item, 80);
    if (name) names.push(name);
  }
  return names;
}

function readTemperature(raw: unknown): number | null | Err {
  if (raw == null || raw === "") return null;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(value) || value < -80 || value > 60) {
    return { ok: false, error: "Température invalide (−80 à 60 °C)." };
  }
  return Math.round(value * 10) / 10;
}

function readCrewCount(raw: unknown, fallback: number): number | Err {
  if (raw == null || raw === "") return fallback;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 0 || value > 500) {
    return { ok: false, error: "Effectif invalide (0 à 500)." };
  }
  return value;
}

function readOptionalText(raw: unknown, max: number, label: string): string | Err {
  if (raw == null) return "";
  if (typeof raw !== "string") return { ok: false, error: `${label} invalide.` };
  return cleanText(raw, max);
}

function failIfError<T>(value: T | Err): value is Err {
  return Boolean(value) && typeof value === "object" && "ok" in (value as Err) && (value as Err).ok === false;
}

function readLogFields(raw: Record<string, unknown>, mode: "create" | "update"): Ok<NormalizedDailyLog> | Err | Ok<Partial<NormalizedDailyLog>> {
  const jobIdRaw = raw.jobId;
  const dateRaw = raw.logDate;
  const weatherRaw = raw.weather;
  const statusRaw = raw.status;

  let jobId: string | undefined;
  if (jobIdRaw != null && jobIdRaw !== "") {
    if (typeof jobIdRaw !== "string" || !isJobId(jobIdRaw)) {
      return { ok: false, error: "Chantier invalide." };
    }
    jobId = jobIdRaw;
  } else if (mode === "create") {
    return { ok: false, error: "Chantier requis." };
  }

  let logDate: string | undefined;
  if (dateRaw != null && dateRaw !== "") {
    if (typeof dateRaw !== "string" || !isIsoDate(dateRaw)) {
      return { ok: false, error: "Date de journal invalide." };
    }
    logDate = dateRaw;
  } else if (mode === "create") {
    return { ok: false, error: "Date de journal requise." };
  }

  let weather: WeatherCondition | undefined;
  if (weatherRaw != null && weatherRaw !== "") {
    if (typeof weatherRaw !== "string" || !isWeather(weatherRaw)) {
      return { ok: false, error: "Condition météo invalide." };
    }
    weather = weatherRaw;
  } else if (mode === "create") {
    return { ok: false, error: "Condition météo requise." };
  }

  let status: DailyLogStatus | undefined;
  if (statusRaw != null && statusRaw !== "") {
    if (typeof statusRaw !== "string" || !isDailyLogStatus(statusRaw)) {
      return { ok: false, error: "Statut invalide." };
    }
    status = statusRaw;
  } else if (mode === "create") {
    status = "draft";
  }

  const workers = readWorkers(raw.workersPresent);
  if (failIfError(workers)) return workers;

  const temperatureC = readTemperature(raw.temperatureC);
  if (failIfError(temperatureC)) return temperatureC;

  const crewCount = readCrewCount(raw.crewCount, workers.length);
  if (failIfError(crewCount)) return crewCount;

  const workCompleted = readOptionalText(raw.workCompleted, 8000, "Résumé des travaux");
  if (failIfError(workCompleted)) return workCompleted;
  const deliveries = readOptionalText(raw.deliveries, 4000, "Livraisons");
  if (failIfError(deliveries)) return deliveries;
  const delays = readOptionalText(raw.delays, 4000, "Retards");
  if (failIfError(delays)) return delays;
  const safetyNotes = readOptionalText(raw.safetyNotes, 4000, "Notes de sécurité");
  if (failIfError(safetyNotes)) return safetyNotes;

  const nextStatus = status ?? "draft";
  if (mode === "create" && nextStatus === "submitted" && !workCompleted) {
    return { ok: false, error: "Le résumé des travaux est requis pour soumettre." };
  }

  const value: NormalizedDailyLog = {
    jobId: jobId ?? "",
    logDate: logDate ?? "",
    weather: weather ?? "cloudy",
    temperatureC,
    crewCount,
    workersPresent: workers,
    workCompleted,
    deliveries,
    delays,
    safetyNotes,
    status: nextStatus,
  };

  if (mode === "update") {
    const partial: Partial<NormalizedDailyLog> = {};
    if (jobId) partial.jobId = jobId;
    if (logDate) partial.logDate = logDate;
    if (weather) partial.weather = weather;
    if (raw.temperatureC !== undefined) partial.temperatureC = temperatureC;
    if (raw.crewCount !== undefined || raw.workersPresent !== undefined) {
      partial.crewCount = crewCount;
    }
    if (raw.workersPresent !== undefined) partial.workersPresent = workers;
    if (raw.workCompleted !== undefined) partial.workCompleted = workCompleted;
    if (raw.deliveries !== undefined) partial.deliveries = deliveries;
    if (raw.delays !== undefined) partial.delays = delays;
    if (raw.safetyNotes !== undefined) partial.safetyNotes = safetyNotes;
    if (status) partial.status = status;
    return { ok: true, value: partial };
  }

  return { ok: true, value };
}

export function validateDailyLogCreate(raw: unknown): Ok<NormalizedDailyLog> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Journal invalide." };
  const parsed = readLogFields(raw, "create");
  if (!parsed.ok) return parsed;
  return parsed as Ok<NormalizedDailyLog>;
}

export function validateDailyLogUpdate(raw: unknown): Ok<Partial<NormalizedDailyLog>> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Journal invalide." };
  return readLogFields(raw, "update") as Ok<Partial<NormalizedDailyLog>> | Err;
}

export function assertSubmittedSummary(workCompleted: string, status: DailyLogStatus): Err | null {
  if (status === "submitted" && !workCompleted.trim()) {
    return { ok: false, error: "Le résumé des travaux est requis pour soumettre." };
  }
  return null;
}

function blankToUndefined(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : undefined;
}

export function dailyLogWhere(companyId: string, filters: DailyLogFilters): Ok<DailyLogWhere> | Err {
  if (!isCompanyScopeId(companyId)) {
    return { ok: false, error: "Entreprise requise." };
  }
  const where: DailyLogWhere = { companyId };
  const jobId = blankToUndefined(filters.jobId);
  if (jobId) {
    if (!isJobId(jobId)) return { ok: false, error: "Chantier invalide." };
    where.jobId = jobId;
  }
  const status = blankToUndefined(filters.status);
  if (status) {
    if (!isDailyLogStatus(status)) return { ok: false, error: "Statut invalide." };
    where.status = status;
  }
  const from = blankToUndefined(filters.from);
  const to = blankToUndefined(filters.to);
  if (from && !isIsoDate(from)) return { ok: false, error: "Date de début invalide." };
  if (to && !isIsoDate(to)) return { ok: false, error: "Date de fin invalide." };
  if (from && to && from > to) {
    return { ok: false, error: "La date de début dépasse la date de fin." };
  }
  if (from || to) {
    where.logDate = {};
    if (from) where.logDate.gte = from;
    if (to) where.logDate.lte = to;
  }
  return { ok: true, value: where };
}

export function photoWhere(companyId: string, filters: PhotoFilters): Ok<PhotoWhere> | Err {
  if (!isCompanyScopeId(companyId)) {
    return { ok: false, error: "Entreprise requise." };
  }
  const where: PhotoWhere = { companyId };
  const jobId = blankToUndefined(filters.jobId);
  if (jobId) {
    if (!isJobId(jobId)) return { ok: false, error: "Chantier invalide." };
    where.jobId = jobId;
  }
  const dailyLogId = blankToUndefined(filters.dailyLogId);
  if (dailyLogId) {
    if (!isDailyLogPhotoId(dailyLogId)) return { ok: false, error: "Journal invalide." };
    where.dailyLogId = dailyLogId;
  }
  const tag = blankToUndefined(filters.tag);
  if (tag) {
    if (!isPhotoTag(tag)) return { ok: false, error: "Étiquette photo invalide." };
    where.tag = tag;
  }
  return { ok: true, value: where };
}

const PHOTO_EXTENSION: Record<string, ValidatedPhotoUpload["extension"]> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function validateGps(
  latitude: unknown,
  longitude: unknown
): Ok<{ latitude: number | null; longitude: number | null }> | Err {
  const empty = (value: unknown) => value == null || value === "";
  if (empty(latitude) && empty(longitude)) {
    return { ok: true, value: { latitude: null, longitude: null } };
  }
  if (empty(latitude) || empty(longitude)) {
    return { ok: false, error: "Latitude et longitude doivent être fournies ensemble." };
  }
  const lat = typeof latitude === "number" ? latitude : typeof latitude === "string" ? Number(latitude) : NaN;
  const lng = typeof longitude === "number" ? longitude : typeof longitude === "string" ? Number(longitude) : NaN;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: "Latitude invalide." };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: "Longitude invalide." };
  }
  return {
    ok: true,
    value: {
      latitude: Math.round(lat * 1e6) / 1e6,
      longitude: Math.round(lng * 1e6) / 1e6,
    },
  };
}

export function validateCapturedAt(raw: unknown, nowMs = Date.now()): Date | null | Err {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { ok: false, error: "Horodatage invalide." };
    return validateCapturedAt(raw.toISOString(), nowMs);
  }
  if (typeof raw !== "string") return { ok: false, error: "Horodatage invalide." };
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return { ok: false, error: "Horodatage invalide." };
  if (parsed < Date.parse("1990-01-01T00:00:00.000Z")) {
    return { ok: false, error: "Horodatage invalide." };
  }
  if (parsed > nowMs + 48 * 60 * 60 * 1000) {
    return { ok: false, error: "Horodatage dans le futur." };
  }
  return new Date(parsed);
}

export function isConstructionDailyStorageKey(key: string, companyId: string): boolean {
  if (!isCompanyScopeId(companyId)) return false;
  const prefix = `construction-daily/${companyId}/`;
  if (!key.startsWith(prefix)) return false;
  if (key.includes("..") || key.includes("\\") || key.includes("\0") || key.includes("://")) {
    return false;
  }
  const rest = key.slice(prefix.length);
  return /^[a-z0-9]+\.(jpg|png|webp|gif)$/.test(rest);
}

export function buildConstructionPhotoKey(companyId: string, extension: ValidatedPhotoUpload["extension"], nowMs = Date.now()) {
  if (!isCompanyScopeId(companyId)) return null;
  const suffix = `${nowMs.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const key = `construction-daily/${companyId}/${suffix}.${extension}`;
  return isConstructionDailyStorageKey(key, companyId) ? key : null;
}

/**
 * Same-origin photo URL built only from an allowlisted id.
 * The returned path is a relative URL (`/…`), never a protocol or `//` host.
 */
export function constructionPhotoSrc(id: string): string | null {
  if (!isDailyLogPhotoId(id)) return null;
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

export function photoAlt(caption: string, fallback: string) {
  const clean = cleanText(caption, 180);
  return clean || fallback;
}

export function validatePhotoUpload(input: {
  declaredType?: string | null;
  bytes: Uint8Array;
  tag: unknown;
  caption?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  capturedAt?: unknown;
  nowMs?: number;
}): Ok<ValidatedPhotoUpload> | Err {
  if (input.bytes.byteLength <= 0) {
    return { ok: false, error: "Fichier vide." };
  }
  if (input.bytes.byteLength > MAX_DAILY_LOG_PHOTO_BYTES) {
    return { ok: false, error: "Taille max 5 Mo." };
  }
  if (typeof input.tag !== "string" || !isPhotoTag(input.tag)) {
    return { ok: false, error: "Étiquette photo invalide." };
  }
  const caption =
    input.caption == null
      ? ""
      : typeof input.caption === "string"
        ? cleanText(input.caption, 500)
        : null;
  if (caption == null) return { ok: false, error: "Légende invalide." };

  const gps = validateGps(input.latitude, input.longitude);
  if (!gps.ok) return gps;
  const capturedAt = validateCapturedAt(input.capturedAt, input.nowMs);
  if (failIfError(capturedAt)) return capturedAt;

  const sniffed = sniffContentType(input.bytes);
  if (!sniffed || !MARKETING_UPLOAD_TYPES.has(sniffed)) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  }
  const normalized = normalizeUploadContentType({
    declaredType: sniffed,
    key: `photo.${PHOTO_EXTENSION[sniffed] ?? "bin"}`,
    bytes: input.bytes,
    allowed: MARKETING_UPLOAD_TYPES,
  });
  if (!normalized.ok) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  }
  const extension = PHOTO_EXTENSION[normalized.contentType];
  if (!extension) {
    return { ok: false, error: "Format accepté : JPEG, PNG, WebP ou GIF." };
  }

  return {
    ok: true,
    value: {
      tag: input.tag,
      caption,
      latitude: gps.value.latitude,
      longitude: gps.value.longitude,
      capturedAt,
      contentType: normalized.contentType,
      extension,
      sizeBytes: input.bytes.byteLength,
    },
  };
}

export type DailyLogReportInput = {
  jobNumber: string;
  jobName: string;
  logDate: string;
  authorName: string;
  weather: WeatherCondition;
  temperatureC: number | null;
  crewCount: number;
  workersPresent: string[];
  workCompleted: string;
  deliveries: string;
  delays: string;
  safetyNotes: string;
  status: DailyLogStatus;
  photos: { tag: PhotoTag; caption: string; capturedAt: string | null }[];
};

export function buildDailyLogReportText(log: DailyLogReportInput): string {
  const temp =
    log.temperatureC == null ? "non précisée" : `${log.temperatureC.toFixed(1)} °C`;
  const workers = log.workersPresent.length ? log.workersPresent.join(", ") : "—";
  const lines = [
    "Rapport journalier de chantier",
    `${log.jobNumber} · ${log.jobName}`,
    `Date : ${log.logDate}`,
    `Statut : ${DAILY_LOG_STATUS_LABELS[log.status]}`,
    `Rédigé par : ${log.authorName}`,
    `Météo : ${WEATHER_LABELS[log.weather]} (${temp})`,
    `Effectif : ${log.crewCount}`,
    `Travailleurs présents : ${workers}`,
    "",
    "Travaux réalisés",
    log.workCompleted || "—",
    "",
    "Livraisons reçues",
    log.deliveries || "—",
    "",
    "Retards / blocages",
    log.delays || "—",
    "",
    "Notes de sécurité",
    log.safetyNotes || "—",
    "",
    "Photos",
  ];
  if (log.photos.length === 0) {
    lines.push("—");
  } else {
    for (const photo of log.photos) {
      const when = photo.capturedAt ? ` · ${photo.capturedAt}` : "";
      const caption = photo.caption ? ` — ${photo.caption}` : "";
      lines.push(`- ${PHOTO_TAG_LABELS[photo.tag]}${when}${caption}`);
    }
  }
  return lines.join("\n");
}

export function dailyLogsJobHref(jobId: string): string {
  if (!isJobId(jobId)) return "/construction/daily-logs";
  return `/construction/daily-logs?jobId=${jobId}`;
}
