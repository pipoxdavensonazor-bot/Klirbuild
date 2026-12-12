import { hasDatabase } from "@/lib/auth/auth-service";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { prisma } from "@/lib/db";
import {
  buildScheduleWhere,
  detectConflicts,
  isIsoDate,
  isScheduleId,
  isScheduleStatus,
  mergeScheduleInput,
  parseScheduleCreate,
  parseSchedulePatch,
  transitionError,
  type ScheduleAssignmentDto,
  type ScheduleConflict,
  type ScheduleFilters,
  type ScheduleInput,
  type ScheduleSlot,
  type ScheduleStatus,
} from "@/lib/construction/schedule-conflicts";

export type ScheduleDirectory = {
  employees: { id: string; name: string; jobTitle: string | null }[];
  subcontractors: { id: string; name: string; trade: string }[];
};

export type ScheduleListResult = {
  assignments: ScheduleAssignmentDto[];
  conflicts: ScheduleConflict[];
  directory: ScheduleDirectory;
};

export type ScheduleServiceError = {
  error: string;
  code: "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "DATABASE";
  conflicts?: ScheduleConflict[];
};

const assignmentInclude = {
  job: { select: { id: true, companyId: true, number: true, name: true } },
  employee: { select: { id: true, companyId: true, name: true } },
  subcontractor: { select: { id: true, companyId: true, companyName: true } },
} as const;

type AssignmentRow = {
  id: string;
  companyId: string;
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
  status: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
  job: { id: string; companyId: string; number: string; name: string } | null;
  employee: { id: string; companyId: string; name: string } | null;
  subcontractor: { id: string; companyId: string; companyName: string } | null;
};

function failure(
  error: string,
  code: ScheduleServiceError["code"],
  conflicts?: ScheduleConflict[]
): ScheduleServiceError {
  return conflicts && conflicts.length > 0 ? { error, code, conflicts } : { error, code };
}

function safeLabel(value: string, max = 160) {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function mapAssignment(companyId: string, row: AssignmentRow): ScheduleAssignmentDto | null {
  if (row.companyId !== companyId || !row.job || row.job.companyId !== companyId) return null;
  if (!isScheduleStatus(row.status) || !isIsoDate(row.startDate) || !isIsoDate(row.endDate)) return null;
  const employeeOk = Boolean(row.employee && row.employee.companyId === companyId && row.employeeId);
  const subOk = Boolean(
    row.subcontractor && row.subcontractor.companyId === companyId && row.subcontractorId
  );
  const jobNumber = safeLabel(row.job.number, 40) || "CH";
  const jobName = safeLabel(row.job.name, 140) || "Chantier";
  return {
    id: row.id,
    jobId: row.jobId,
    jobNumber,
    jobName,
    jobLabel: `${jobNumber} · ${jobName}`,
    employeeId: employeeOk ? row.employeeId : null,
    employeeName: employeeOk && row.employee ? safeLabel(row.employee.name, 120) : null,
    subcontractorId: subOk ? row.subcontractorId : null,
    subcontractorName: subOk && row.subcontractor ? safeLabel(row.subcontractor.companyName, 140) : null,
    title: safeLabel(row.title, 140) || "Affectation",
    roleOrTrade: row.roleOrTrade ? safeLabel(row.roleOrTrade, 80) || null : null,
    startDate: row.startDate,
    endDate: row.endDate,
    startTime: row.allDay ? null : row.startTime,
    endTime: row.allDay ? null : row.endTime,
    allDay: row.allDay,
    status: row.status,
    notes: row.notes.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, 2000),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function slotFromInput(id: string, input: ScheduleInput, labels: {
  jobLabel: string;
  employeeName: string | null;
  subcontractorName: string | null;
}): ScheduleSlot {
  return {
    id,
    jobId: input.jobId,
    jobLabel: labels.jobLabel,
    employeeId: input.employeeId,
    employeeName: labels.employeeName,
    subcontractorId: input.subcontractorId,
    subcontractorName: labels.subcontractorName,
    title: input.title,
    startDate: input.startDate,
    endDate: input.endDate,
    startTime: input.startTime,
    endTime: input.endTime,
    allDay: input.allDay,
    status: input.status,
  };
}

function inputFromAssignment(assignment: ScheduleAssignmentDto): ScheduleInput {
  return {
    jobId: assignment.jobId,
    employeeId: assignment.employeeId,
    subcontractorId: assignment.subcontractorId,
    title: assignment.title,
    roleOrTrade: assignment.roleOrTrade,
    startDate: assignment.startDate,
    endDate: assignment.endDate,
    startTime: assignment.startTime,
    endTime: assignment.endTime,
    allDay: assignment.allDay,
    status: assignment.status,
    notes: assignment.notes,
  };
}

async function requireJob(companyId: string, jobId: string) {
  const job = await prisma.constructionJob.findFirst({
    where: { id: jobId, companyId },
    select: { id: true, companyId: true, number: true, name: true },
  });
  if (!job || job.companyId !== companyId) return null;
  return job;
}

async function requireEmployee(companyId: string, employeeId: string) {
  const employee = await prisma.employeeProfile.findFirst({
    where: { id: employeeId, companyId },
    select: { id: true, companyId: true, name: true },
  });
  if (!employee || employee.companyId !== companyId) return null;
  return employee;
}

async function requireSubcontractor(companyId: string, subcontractorId: string) {
  const subcontractor = await prisma.constructionSubcontractor.findFirst({
    where: { id: subcontractorId, companyId },
    select: { id: true, companyId: true, companyName: true },
  });
  if (!subcontractor || subcontractor.companyId !== companyId) return null;
  return subcontractor;
}

async function resolveCreator(companyId: string, email: string) {
  const safeEmail = email.trim().slice(0, 320);
  if (!safeEmail) return null;
  const user = await prisma.user.findFirst({
    where: { email: safeEmail, companyId },
    select: { id: true, companyId: true },
  });
  if (!user || user.companyId !== companyId || !isScheduleId(user.id)) return null;
  return user.id;
}

async function loadActiveOverlaps(
  companyId: string,
  input: Pick<ScheduleInput, "startDate" | "endDate" | "employeeId" | "subcontractorId">,
  excludeId?: string
) {
  const or: Array<{ employeeId: string } | { subcontractorId: string }> = [];
  if (input.employeeId) or.push({ employeeId: input.employeeId });
  if (input.subcontractorId) or.push({ subcontractorId: input.subcontractorId });
  if (or.length === 0) return [];
  const rows = await prisma.constructionScheduleAssignment.findMany({
    where: {
      companyId,
      status: { in: ["scheduled", "in_progress"] },
      startDate: { lte: input.endDate },
      endDate: { gte: input.startDate },
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: or,
    },
    include: assignmentInclude,
    take: 200,
  });
  return rows
    .map((row) => mapAssignment(companyId, row))
    .filter((row): row is ScheduleAssignmentDto => row !== null);
}

function conflictsWith(
  candidate: ScheduleSlot,
  others: ScheduleAssignmentDto[]
): ScheduleConflict[] {
  return detectConflicts([candidate, ...others]).filter(
    (conflict) => conflict.leftId === candidate.id || conflict.rightId === candidate.id
  );
}

async function conflictsForVisible(companyId: string, assignments: ScheduleAssignmentDto[]) {
  const active = assignments.filter((assignment) => isActive(assignment.status));
  const employeeIds = [
    ...new Set(active.map((assignment) => assignment.employeeId).filter((id): id is string => Boolean(id && isScheduleId(id)))),
  ].slice(0, 100);
  const subcontractorIds = [
    ...new Set(
      active
        .map((assignment) => assignment.subcontractorId)
        .filter((id): id is string => Boolean(id && isScheduleId(id)))
    ),
  ].slice(0, 100);
  if (employeeIds.length === 0 && subcontractorIds.length === 0) return detectConflicts(assignments);
  const dates = active.map((assignment) => assignment.startDate).concat(active.map((assignment) => assignment.endDate));
  const from = dates.reduce((min, value) => (value < min ? value : min), dates[0] ?? "");
  const to = dates.reduce((max, value) => (value > max ? value : max), dates[0] ?? "");
  if (!isIsoDate(from) || !isIsoDate(to)) return detectConflicts(assignments);
  const or: Array<{ employeeId: { in: string[] } } | { subcontractorId: { in: string[] } }> = [];
  if (employeeIds.length > 0) or.push({ employeeId: { in: employeeIds } });
  if (subcontractorIds.length > 0) or.push({ subcontractorId: { in: subcontractorIds } });
  const rows = await prisma.constructionScheduleAssignment.findMany({
    where: {
      companyId,
      status: { in: ["scheduled", "in_progress"] },
      startDate: { lte: to },
      endDate: { gte: from },
      OR: or,
    },
    include: assignmentInclude,
    take: 500,
  });
  const byId = new Map<string, ScheduleAssignmentDto>();
  for (const assignment of assignments) byId.set(assignment.id, assignment);
  for (const row of rows) {
    const mapped = mapAssignment(companyId, row);
    if (mapped && !byId.has(mapped.id)) byId.set(mapped.id, mapped);
  }
  const visible = new Set(assignments.map((assignment) => assignment.id));
  return detectConflicts([...byId.values()]).filter(
    (conflict) => visible.has(conflict.leftId) || visible.has(conflict.rightId)
  );
}

function isActive(status: ScheduleStatus) {
  return status === "scheduled" || status === "in_progress";
}

async function reloadAssignment(companyId: string, id: string) {
  const row = await prisma.constructionScheduleAssignment.findFirst({
    where: { id, companyId },
    include: assignmentInclude,
  });
  if (!row) return null;
  return mapAssignment(companyId, row);
}

export async function listScheduleAssignments(
  companyId: string,
  filters: ScheduleFilters = {}
): Promise<ScheduleListResult | ScheduleServiceError> {
  if (!hasDatabase()) return failure(DATABASE_REQUIRED_MESSAGE, "DATABASE");
  const where = buildScheduleWhere(companyId, filters);
  if (!where.ok) return failure(where.error, "VALIDATION");
  const [rows, employees, subcontractors] = await Promise.all([
    prisma.constructionScheduleAssignment.findMany({
      where: where.value,
      include: assignmentInclude,
      orderBy: [{ startDate: "asc" }, { startTime: "asc" }, { title: "asc" }],
      take: 500,
    }),
    prisma.employeeProfile.findMany({
      where: { companyId },
      select: { id: true, companyId: true, name: true, jobTitle: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.constructionSubcontractor.findMany({
      where: { companyId },
      select: { id: true, companyId: true, companyName: true, trade: true },
      orderBy: { companyName: "asc" },
      take: 500,
    }),
  ]);
  const assignments = rows
    .map((row) => mapAssignment(companyId, row))
    .filter((row): row is ScheduleAssignmentDto => row !== null);
  const conflicts = await conflictsForVisible(companyId, assignments);
  return {
    assignments,
    conflicts,
    directory: {
      employees: employees
        .filter((employee) => employee.companyId === companyId && isScheduleId(employee.id))
        .map((employee) => ({
          id: employee.id,
          name: safeLabel(employee.name, 120) || "Employé",
          jobTitle: employee.jobTitle ? safeLabel(employee.jobTitle, 80) || null : null,
        })),
      subcontractors: subcontractors
        .filter((subcontractor) => subcontractor.companyId === companyId && isScheduleId(subcontractor.id))
        .map((subcontractor) => ({
          id: subcontractor.id,
          name: safeLabel(subcontractor.companyName, 140) || "Sous-traitant",
          trade: safeLabel(subcontractor.trade, 80),
        })),
    },
  };
}

export async function createScheduleAssignment(
  companyId: string,
  actorEmail: string,
  raw: unknown
): Promise<{ assignment: ScheduleAssignmentDto; conflicts: ScheduleConflict[] } | ScheduleServiceError> {
  if (!hasDatabase()) return failure(DATABASE_REQUIRED_MESSAGE, "DATABASE");
  if (!isScheduleId(companyId)) return failure("Entreprise requise.", "VALIDATION");
  const parsed = parseScheduleCreate(raw);
  if (!parsed.ok) return failure(parsed.error, "VALIDATION");
  const input = parsed.value;
  const job = await requireJob(companyId, input.jobId);
  if (!job) return failure("Chantier introuvable.", "NOT_FOUND");
  const employee = input.employeeId ? await requireEmployee(companyId, input.employeeId) : null;
  if (input.employeeId && !employee) return failure("Employé introuvable.", "NOT_FOUND");
  const subcontractor = input.subcontractorId
    ? await requireSubcontractor(companyId, input.subcontractorId)
    : null;
  if (input.subcontractorId && !subcontractor) return failure("Sous-traitant introuvable.", "NOT_FOUND");

  const draft = slotFromInput("draft", input, {
    jobLabel: `${safeLabel(job.number, 40)} · ${safeLabel(job.name, 140)}`,
    employeeName: employee ? safeLabel(employee.name, 120) : null,
    subcontractorName: subcontractor ? safeLabel(subcontractor.companyName, 140) : null,
  });
  const overlaps = isActive(input.status) ? await loadActiveOverlaps(companyId, input) : [];
  const conflicts = isActive(input.status) ? conflictsWith(draft, overlaps) : [];
  if (conflicts.length > 0 && !parsed.confirmConflicts) {
    return failure(
      "Conflit d'horaire. Confirmez pour enregistrer cette affectation.",
      "CONFLICT",
      conflicts
    );
  }

  const createdById = await resolveCreator(companyId, actorEmail);
  const created = await prisma.constructionScheduleAssignment.create({
    data: {
      companyId,
      jobId: job.id,
      employeeId: employee?.id ?? null,
      subcontractorId: subcontractor?.id ?? null,
      title: input.title,
      roleOrTrade: input.roleOrTrade,
      startDate: input.startDate,
      endDate: input.endDate,
      startTime: input.startTime,
      endTime: input.endTime,
      allDay: input.allDay,
      status: input.status,
      notes: input.notes,
      createdById,
    },
    include: assignmentInclude,
  });
  const assignment = mapAssignment(companyId, created);
  if (!assignment) return failure("Affectation introuvable.", "NOT_FOUND");
  const savedConflicts = conflicts.map((conflict) => ({
    ...conflict,
    leftId: conflict.leftId === "draft" ? assignment.id : conflict.leftId,
    rightId: conflict.rightId === "draft" ? assignment.id : conflict.rightId,
  }));
  return { assignment, conflicts: savedConflicts };
}

export async function updateScheduleAssignment(
  companyId: string,
  id: string,
  raw: unknown
): Promise<{ assignment: ScheduleAssignmentDto; conflicts: ScheduleConflict[] } | ScheduleServiceError> {
  if (!hasDatabase()) return failure(DATABASE_REQUIRED_MESSAGE, "DATABASE");
  if (!isScheduleId(companyId) || !isScheduleId(id)) {
    return failure("Affectation introuvable.", "NOT_FOUND");
  }
  const existing = await reloadAssignment(companyId, id);
  if (!existing) return failure("Affectation introuvable.", "NOT_FOUND");
  const parsed = parseSchedulePatch(raw);
  if (!parsed.ok) return failure(parsed.error, "VALIDATION");
  if (parsed.value.status) {
    const blocked = transitionError(existing.status, parsed.value.status);
    if (blocked) return failure(blocked, "VALIDATION");
  }
  const merged = mergeScheduleInput(inputFromAssignment(existing), parsed.value);
  if (!merged.ok) return failure(merged.error, "VALIDATION");
  const input = merged.value;

  const job = await requireJob(companyId, input.jobId);
  if (!job) return failure("Chantier introuvable.", "NOT_FOUND");
  const employee = input.employeeId ? await requireEmployee(companyId, input.employeeId) : null;
  if (input.employeeId && !employee) return failure("Employé introuvable.", "NOT_FOUND");
  const subcontractor = input.subcontractorId
    ? await requireSubcontractor(companyId, input.subcontractorId)
    : null;
  if (input.subcontractorId && !subcontractor) return failure("Sous-traitant introuvable.", "NOT_FOUND");

  const candidate = slotFromInput(existing.id, input, {
    jobLabel: `${safeLabel(job.number, 40)} · ${safeLabel(job.name, 140)}`,
    employeeName: employee ? safeLabel(employee.name, 120) : null,
    subcontractorName: subcontractor ? safeLabel(subcontractor.companyName, 140) : null,
  });
  const overlaps = isActive(input.status) ? await loadActiveOverlaps(companyId, input, existing.id) : [];
  const conflicts = isActive(input.status) ? conflictsWith(candidate, overlaps) : [];
  if (conflicts.length > 0 && !parsed.confirmConflicts) {
    return failure(
      "Conflit d'horaire. Confirmez pour enregistrer cette affectation.",
      "CONFLICT",
      conflicts
    );
  }

  const updated = await prisma.constructionScheduleAssignment.updateMany({
    where: { id: existing.id, companyId },
    data: {
      jobId: job.id,
      employeeId: employee?.id ?? null,
      subcontractorId: subcontractor?.id ?? null,
      title: input.title,
      roleOrTrade: input.roleOrTrade,
      startDate: input.startDate,
      endDate: input.endDate,
      startTime: input.startTime,
      endTime: input.endTime,
      allDay: input.allDay,
      status: input.status,
      notes: input.notes,
    },
  });
  if (updated.count === 0) return failure("Affectation introuvable.", "NOT_FOUND");
  const assignment = await reloadAssignment(companyId, existing.id);
  if (!assignment) return failure("Affectation introuvable.", "NOT_FOUND");
  return { assignment, conflicts };
}

export async function deleteScheduleAssignment(
  companyId: string,
  id: string
): Promise<{ ok: true } | ScheduleServiceError> {
  if (!hasDatabase()) return failure(DATABASE_REQUIRED_MESSAGE, "DATABASE");
  if (!isScheduleId(companyId) || !isScheduleId(id)) {
    return failure("Affectation introuvable.", "NOT_FOUND");
  }
  const deleted = await prisma.constructionScheduleAssignment.deleteMany({
    where: { id, companyId },
  });
  if (deleted.count === 0) return failure("Affectation introuvable.", "NOT_FOUND");
  return { ok: true };
}
