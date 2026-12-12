export const SCHEDULE_STATUSES = [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;

export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  scheduled: "Planifié",
  in_progress: "En cours",
  completed: "Terminé",
  cancelled: "Annulé",
};

const ACTIVE_STATUSES = new Set<ScheduleStatus>(["scheduled", "in_progress"]);

const TRANSITIONS: Record<ScheduleStatus, readonly ScheduleStatus[]> = {
  scheduled: ["in_progress", "completed", "cancelled"],
  in_progress: ["scheduled", "completed", "cancelled"],
  completed: ["scheduled", "in_progress"],
  cancelled: ["scheduled"],
};

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SPAN_DAYS = 366;

export type ScheduleSlot = {
  id: string;
  jobId: string;
  jobLabel: string;
  employeeId: string | null;
  employeeName: string | null;
  subcontractorId: string | null;
  subcontractorName: string | null;
  title: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  status: ScheduleStatus;
};

export type ScheduleAssignmentDto = ScheduleSlot & {
  jobNumber: string;
  jobName: string;
  roleOrTrade: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type ScheduleConflict = {
  resourceType: "employee" | "subcontractor";
  resourceId: string;
  resourceName: string;
  leftId: string;
  rightId: string;
  leftJobId: string;
  rightJobId: string;
  leftJobLabel: string;
  rightJobLabel: string;
  leftTitle: string;
  rightTitle: string;
  overlapStart: string;
  overlapEnd: string;
};

export type ScheduleInput = {
  jobId: string;
  employeeId: string | null;
  subcontractorId: string | null;
  title: string;
  roleOrTrade: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  status: ScheduleStatus;
  notes: string;
};

export type SchedulePatch = {
  jobId?: string;
  employeeId?: string | null;
  subcontractorId?: string | null;
  title?: string;
  roleOrTrade?: string | null;
  startDate?: string;
  endDate?: string;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  status?: ScheduleStatus;
  notes?: string;
};

export type ScheduleFilters = {
  from?: string | null;
  to?: string | null;
  jobId?: string | null;
  employeeId?: string | null;
  subcontractorId?: string | null;
  status?: string | null;
};

export type ScheduleWhere = {
  companyId: string;
  jobId?: string;
  employeeId?: string;
  subcontractorId?: string;
  status?: ScheduleStatus;
  AND?: Array<{ endDate: { gte: string } } | { startDate: { lte: string } }>;
};

type Ok<T> = { ok: true; value: T; confirmConflicts: boolean };
type Err = { ok: false; error: string };

const MONTHS_FR = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

const WEEKDAYS_SHORT_FR = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

export function isScheduleId(value: string): boolean {
  return ID_RE.test(value);
}

export function isScheduleStatus(value: string): value is ScheduleStatus {
  return (SCHEDULE_STATUSES as readonly string[]).includes(value);
}

export function isActiveScheduleStatus(status: string): status is "scheduled" | "in_progress" {
  return status === "scheduled" || status === "in_progress";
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

export function isScheduleTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function allowedStatusTargets(from: ScheduleStatus): ScheduleStatus[] {
  return [from, ...TRANSITIONS[from]];
}

export function transitionError(from: ScheduleStatus, to: ScheduleStatus): string | null {
  if (from === to) return null;
  if (!TRANSITIONS[from].includes(to)) return "Transition de statut invalide.";
  return null;
}

export function scheduleJobHref(jobId: string): string {
  if (!isScheduleId(jobId)) return "/construction/schedule";
  return `/construction/schedule?jobId=${jobId}`;
}

export function isoToday(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function startOfIsoWeek(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  const weekday = date.getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  return addIsoDays(iso, delta);
}

export function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addIsoDays(weekStart, index));
}

export function formatIsoFr(iso: string): string {
  if (!isIsoDate(iso)) return "";
  const [, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS_FR[(month ?? 1) - 1]}`;
}

export function formatWeekLabel(weekStart: string): string {
  const days = weekDays(weekStart);
  const start = days[0] ?? weekStart;
  const end = days[6] ?? weekStart;
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (startYear === endYear) return `${formatIsoFr(start)} – ${formatIsoFr(end)} ${endYear}`;
  return `${formatIsoFr(start)} ${startYear} – ${formatIsoFr(end)} ${endYear}`;
}

export function weekdayShortFr(iso: string): string {
  if (!isIsoDate(iso)) return "";
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1)).getUTCDay();
  return WEEKDAYS_SHORT_FR[weekday] ?? "";
}

export function assignmentIntersectsRange(
  startDate: string,
  endDate: string,
  from?: string | null,
  to?: string | null
): boolean {
  if (from && endDate < from) return false;
  if (to && startDate > to) return false;
  return true;
}

export function inclusiveDayCount(startDate: string, endDate: string): number {
  const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
  const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
  const start = Date.UTC(startYear, (startMonth ?? 1) - 1, startDay ?? 1);
  const end = Date.UTC(endYear, (endMonth ?? 1) - 1, endDay ?? 1);
  return Math.round((end - start) / 86_400_000) + 1;
}

function cleanLine(value: string, max: number) {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanNotes(value: string, max: number) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(body: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function toMinutes(value: string): number | null {
  if (!TIME_RE.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function readConfirm(body: Record<string, unknown>) {
  return body.confirmConflicts === true;
}

function readOptionalId(
  body: Record<string, unknown>,
  key: string,
  label: string
): { ok: true; present: boolean; value: string | null } | Err {
  if (!hasOwn(body, key)) return { ok: true, present: false, value: null };
  const raw = body[key];
  if (raw == null || raw === "") return { ok: true, present: true, value: null };
  if (typeof raw !== "string" || !isScheduleId(raw)) {
    return { ok: false, error: `${label} invalide.` };
  }
  return { ok: true, present: true, value: raw };
}

function normalizeWindow(input: ScheduleInput): { ok: true; value: ScheduleInput } | Err {
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate)) {
    return { ok: false, error: "Dates invalides." };
  }
  if (input.endDate < input.startDate) {
    return { ok: false, error: "La date de fin précède la date de début." };
  }
  if (inclusiveDayCount(input.startDate, input.endDate) > MAX_SPAN_DAYS) {
    return { ok: false, error: "La période ne peut pas dépasser 366 jours." };
  }
  if (!input.employeeId && !input.subcontractorId) {
    return { ok: false, error: "Choisissez un employé ou un sous-traitant." };
  }
  if (input.allDay) {
    return { ok: true, value: { ...input, startTime: null, endTime: null } };
  }
  if (!input.startTime || !input.endTime || !isScheduleTime(input.startTime) || !isScheduleTime(input.endTime)) {
    return { ok: false, error: "Heures de début et de fin requises." };
  }
  const start = toMinutes(input.startTime);
  const end = toMinutes(input.endTime);
  if (start == null || end == null || end <= start) {
    return { ok: false, error: "L'heure de fin doit être après l'heure de début." };
  }
  return { ok: true, value: input };
}

export function parseScheduleCreate(raw: unknown): Ok<ScheduleInput> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  if (typeof raw.jobId !== "string" || !isScheduleId(raw.jobId)) {
    return { ok: false, error: "Chantier invalide." };
  }
  if (typeof raw.title !== "string" || !cleanLine(raw.title, 140)) {
    return { ok: false, error: "Titre requis." };
  }
  const employee = readOptionalId(raw, "employeeId", "Employé");
  if (!employee.ok) return employee;
  const subcontractor = readOptionalId(raw, "subcontractorId", "Sous-traitant");
  if (!subcontractor.ok) return subcontractor;
  const startDate = typeof raw.startDate === "string" ? raw.startDate : "";
  const endDate = typeof raw.endDate === "string" ? raw.endDate : "";
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    return { ok: false, error: "Dates invalides." };
  }
  if (raw.allDay != null && typeof raw.allDay !== "boolean") {
    return { ok: false, error: "Journée entière invalide." };
  }
  const status = raw.status == null ? "scheduled" : raw.status;
  if (typeof status !== "string" || !isScheduleStatus(status)) {
    return { ok: false, error: "Statut invalide." };
  }
  const role =
    raw.roleOrTrade == null || raw.roleOrTrade === ""
      ? null
      : typeof raw.roleOrTrade === "string"
        ? cleanLine(raw.roleOrTrade, 80) || null
        : null;
  if (raw.roleOrTrade != null && raw.roleOrTrade !== "" && typeof raw.roleOrTrade !== "string") {
    return { ok: false, error: "Métier ou rôle invalide." };
  }
  if (raw.notes != null && typeof raw.notes !== "string") {
    return { ok: false, error: "Notes invalides." };
  }
  const startTime = typeof raw.startTime === "string" ? raw.startTime : null;
  const endTime = typeof raw.endTime === "string" ? raw.endTime : null;
  if ((startTime && !isScheduleTime(startTime)) || (endTime && !isScheduleTime(endTime))) {
    return { ok: false, error: "Heure invalide." };
  }
  const normalized = normalizeWindow({
    jobId: raw.jobId,
    employeeId: employee.value,
    subcontractorId: subcontractor.value,
    title: cleanLine(raw.title, 140),
    roleOrTrade: role,
    startDate,
    endDate,
    startTime,
    endTime,
    allDay: raw.allDay !== false,
    status,
    notes: typeof raw.notes === "string" ? cleanNotes(raw.notes, 2000) : "",
  });
  if (!normalized.ok) return normalized;
  return { ok: true, value: normalized.value, confirmConflicts: readConfirm(raw) };
}

export function parseSchedulePatch(raw: unknown): Ok<SchedulePatch> | Err {
  if (!isRecord(raw)) return { ok: false, error: "Requête invalide." };
  const patch: SchedulePatch = {};
  if (hasOwn(raw, "jobId")) {
    if (typeof raw.jobId !== "string" || !isScheduleId(raw.jobId)) {
      return { ok: false, error: "Chantier invalide." };
    }
    patch.jobId = raw.jobId;
  }
  if (hasOwn(raw, "title")) {
    if (typeof raw.title !== "string" || !cleanLine(raw.title, 140)) {
      return { ok: false, error: "Titre requis." };
    }
    patch.title = cleanLine(raw.title, 140);
  }
  const employee = readOptionalId(raw, "employeeId", "Employé");
  if (!employee.ok) return employee;
  if (employee.present) patch.employeeId = employee.value;
  const subcontractor = readOptionalId(raw, "subcontractorId", "Sous-traitant");
  if (!subcontractor.ok) return subcontractor;
  if (subcontractor.present) patch.subcontractorId = subcontractor.value;
  if (hasOwn(raw, "roleOrTrade")) {
    if (raw.roleOrTrade == null || raw.roleOrTrade === "") patch.roleOrTrade = null;
    else if (typeof raw.roleOrTrade !== "string") {
      return { ok: false, error: "Métier ou rôle invalide." };
    } else patch.roleOrTrade = cleanLine(raw.roleOrTrade, 80) || null;
  }
  if (hasOwn(raw, "startDate")) {
    if (typeof raw.startDate !== "string" || !isIsoDate(raw.startDate)) {
      return { ok: false, error: "Dates invalides." };
    }
    patch.startDate = raw.startDate;
  }
  if (hasOwn(raw, "endDate")) {
    if (typeof raw.endDate !== "string" || !isIsoDate(raw.endDate)) {
      return { ok: false, error: "Dates invalides." };
    }
    patch.endDate = raw.endDate;
  }
  if (hasOwn(raw, "allDay")) {
    if (typeof raw.allDay !== "boolean") return { ok: false, error: "Journée entière invalide." };
    patch.allDay = raw.allDay;
  }
  if (hasOwn(raw, "startTime")) {
    if (raw.startTime == null || raw.startTime === "") patch.startTime = null;
    else if (typeof raw.startTime !== "string" || !isScheduleTime(raw.startTime)) {
      return { ok: false, error: "Heure invalide." };
    } else patch.startTime = raw.startTime;
  }
  if (hasOwn(raw, "endTime")) {
    if (raw.endTime == null || raw.endTime === "") patch.endTime = null;
    else if (typeof raw.endTime !== "string" || !isScheduleTime(raw.endTime)) {
      return { ok: false, error: "Heure invalide." };
    } else patch.endTime = raw.endTime;
  }
  if (hasOwn(raw, "status")) {
    if (typeof raw.status !== "string" || !isScheduleStatus(raw.status)) {
      return { ok: false, error: "Statut invalide." };
    }
    patch.status = raw.status;
  }
  if (hasOwn(raw, "notes")) {
    if (typeof raw.notes !== "string") return { ok: false, error: "Notes invalides." };
    patch.notes = cleanNotes(raw.notes, 2000);
  }
  return { ok: true, value: patch, confirmConflicts: readConfirm(raw) };
}

export function mergeScheduleInput(current: ScheduleInput, patch: SchedulePatch): { ok: true; value: ScheduleInput } | Err {
  return normalizeWindow({
    jobId: patch.jobId ?? current.jobId,
    employeeId: patch.employeeId !== undefined ? patch.employeeId : current.employeeId,
    subcontractorId:
      patch.subcontractorId !== undefined ? patch.subcontractorId : current.subcontractorId,
    title: patch.title ?? current.title,
    roleOrTrade: patch.roleOrTrade !== undefined ? patch.roleOrTrade : current.roleOrTrade,
    startDate: patch.startDate ?? current.startDate,
    endDate: patch.endDate ?? current.endDate,
    startTime: patch.startTime !== undefined ? patch.startTime : current.startTime,
    endTime: patch.endTime !== undefined ? patch.endTime : current.endTime,
    allDay: patch.allDay ?? current.allDay,
    status: patch.status ?? current.status,
    notes: patch.notes ?? current.notes,
  });
}

function presentFilter(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

export function buildScheduleWhere(
  companyId: string,
  filters: ScheduleFilters = {}
): { ok: true; value: ScheduleWhere } | Err {
  if (!isScheduleId(companyId)) return { ok: false, error: "Entreprise requise." };
  const where: ScheduleWhere = { companyId };
  const jobId = presentFilter(filters.jobId);
  if (jobId) {
    if (!isScheduleId(jobId)) return { ok: false, error: "Filtre de chantier invalide." };
    where.jobId = jobId;
  }
  const employeeId = presentFilter(filters.employeeId);
  if (employeeId) {
    if (!isScheduleId(employeeId)) return { ok: false, error: "Filtre d'employé invalide." };
    where.employeeId = employeeId;
  }
  const subcontractorId = presentFilter(filters.subcontractorId);
  if (subcontractorId) {
    if (!isScheduleId(subcontractorId)) {
      return { ok: false, error: "Filtre de sous-traitant invalide." };
    }
    where.subcontractorId = subcontractorId;
  }
  const status = presentFilter(filters.status);
  if (status) {
    if (!isScheduleStatus(status)) return { ok: false, error: "Filtre de statut invalide." };
    where.status = status;
  }
  const from = presentFilter(filters.from);
  const to = presentFilter(filters.to);
  if (from && !isIsoDate(from)) return { ok: false, error: "Date de début du filtre invalide." };
  if (to && !isIsoDate(to)) return { ok: false, error: "Date de fin du filtre invalide." };
  if (from && to && from > to) {
    return { ok: false, error: "La période filtrée est invalide." };
  }
  const range: ScheduleWhere["AND"] = [];
  if (from) range.push({ endDate: { gte: from } });
  if (to) range.push({ startDate: { lte: to } });
  if (range.length > 0) where.AND = range;
  return { ok: true, value: where };
}

function datesOverlap(left: ScheduleSlot, right: ScheduleSlot) {
  const start = left.startDate > right.startDate ? left.startDate : right.startDate;
  const end = left.endDate < right.endDate ? left.endDate : right.endDate;
  if (start > end) return null;
  return { start, end };
}

function timesOverlap(left: ScheduleSlot, right: ScheduleSlot) {
  const leftAll = left.allDay || !left.startTime || !left.endTime;
  const rightAll = right.allDay || !right.startTime || !right.endTime;
  if (leftAll || rightAll) return true;
  const leftStart = toMinutes(left.startTime ?? "");
  const leftEnd = toMinutes(left.endTime ?? "");
  const rightStart = toMinutes(right.startTime ?? "");
  const rightEnd = toMinutes(right.endTime ?? "");
  if (leftStart == null || leftEnd == null || rightStart == null || rightEnd == null) return true;
  return leftStart < rightEnd && rightStart < leftEnd;
}

function pushConflict(
  conflicts: ScheduleConflict[],
  resourceType: ScheduleConflict["resourceType"],
  resourceId: string,
  resourceName: string,
  left: ScheduleSlot,
  right: ScheduleSlot,
  overlap: { start: string; end: string }
) {
  const [first, second] = left.id <= right.id ? [left, right] : [right, left];
  conflicts.push({
    resourceType,
    resourceId,
    resourceName: resourceName || (resourceType === "employee" ? "Employé" : "Sous-traitant"),
    leftId: first.id,
    rightId: second.id,
    leftJobId: first.jobId,
    rightJobId: second.jobId,
    leftJobLabel: first.jobLabel,
    rightJobLabel: second.jobLabel,
    leftTitle: first.title,
    rightTitle: second.title,
    overlapStart: overlap.start,
    overlapEnd: overlap.end,
  });
}

export function detectConflicts(slots: ScheduleSlot[]): ScheduleConflict[] {
  const active = slots.filter(
    (slot) => ACTIVE_STATUSES.has(slot.status) && isIsoDate(slot.startDate) && isIsoDate(slot.endDate)
  );
  const conflicts: ScheduleConflict[] = [];
  for (let index = 0; index < active.length; index += 1) {
    const left = active[index];
    for (let next = index + 1; next < active.length; next += 1) {
      const right = active[next];
      if (left.id === right.id) continue;
      const overlap = datesOverlap(left, right);
      if (!overlap || !timesOverlap(left, right)) continue;
      if (left.employeeId && left.employeeId === right.employeeId) {
        pushConflict(
          conflicts,
          "employee",
          left.employeeId,
          left.employeeName || right.employeeName || "Employé",
          left,
          right,
          overlap
        );
      }
      if (left.subcontractorId && left.subcontractorId === right.subcontractorId) {
        pushConflict(
          conflicts,
          "subcontractor",
          left.subcontractorId,
          left.subcontractorName || right.subcontractorName || "Sous-traitant",
          left,
          right,
          overlap
        );
      }
    }
  }
  conflicts.sort(
    (left, right) =>
      left.resourceType.localeCompare(right.resourceType) ||
      left.resourceId.localeCompare(right.resourceId) ||
      left.overlapStart.localeCompare(right.overlapStart) ||
      left.leftId.localeCompare(right.leftId) ||
      left.rightId.localeCompare(right.rightId)
  );
  return conflicts.slice(0, 50);
}

export function formatConflictSummary(conflict: ScheduleConflict): string {
  const kind = conflict.resourceType === "employee" ? "L'employé" : "Le sous-traitant";
  return `${kind} ${conflict.resourceName} est planifié en même temps sur ${conflict.leftJobLabel} (${conflict.leftTitle}) et ${conflict.rightJobLabel} (${conflict.rightTitle}), du ${conflict.overlapStart} au ${conflict.overlapEnd}.`;
}

export function conflictingAssignmentIds(conflicts: ScheduleConflict[]): string[] {
  const ids = new Set<string>();
  for (const conflict of conflicts) {
    ids.add(conflict.leftId);
    ids.add(conflict.rightId);
  }
  return [...ids];
}
