import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  jobFindFirst: vi.fn(),
  employeeFindFirst: vi.fn(),
  employeeFindMany: vi.fn(),
  subFindFirst: vi.fn(),
  subFindMany: vi.fn(),
  userFindFirst: vi.fn(),
  assignmentFindMany: vi.fn(),
  assignmentFindFirst: vi.fn(),
  assignmentCreate: vi.fn(),
  assignmentUpdateMany: vi.fn(),
  assignmentDeleteMany: vi.fn(),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => true,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionJob: { findFirst: (...args: unknown[]) => mocks.jobFindFirst(...args) },
    employeeProfile: {
      findFirst: (...args: unknown[]) => mocks.employeeFindFirst(...args),
      findMany: (...args: unknown[]) => mocks.employeeFindMany(...args),
    },
    constructionSubcontractor: {
      findFirst: (...args: unknown[]) => mocks.subFindFirst(...args),
      findMany: (...args: unknown[]) => mocks.subFindMany(...args),
    },
    user: { findFirst: (...args: unknown[]) => mocks.userFindFirst(...args) },
    constructionScheduleAssignment: {
      findMany: (...args: unknown[]) => mocks.assignmentFindMany(...args),
      findFirst: (...args: unknown[]) => mocks.assignmentFindFirst(...args),
      create: (...args: unknown[]) => mocks.assignmentCreate(...args),
      updateMany: (...args: unknown[]) => mocks.assignmentUpdateMany(...args),
      deleteMany: (...args: unknown[]) => mocks.assignmentDeleteMany(...args),
    },
  },
}));

import {
  createScheduleAssignment,
  deleteScheduleAssignment,
  listScheduleAssignments,
  updateScheduleAssignment,
} from "@/lib/construction/schedule-service";

const stamp = new Date("2026-06-01T12:00:00.000Z");

function row(overrides: Record<string, unknown> = {}) {
  const companyId = (overrides.companyId as string) ?? "co_a";
  const jobId = (overrides.jobId as string) ?? "job_1";
  return {
    id: "asg_1",
    companyId,
    jobId,
    employeeId: "emp_1",
    subcontractorId: null,
    title: "Coffrage",
    roleOrTrade: "Charpentier",
    startDate: "2026-06-02",
    endDate: "2026-06-04",
    startTime: null,
    endTime: null,
    allDay: true,
    status: "scheduled",
    notes: "",
    createdById: "user_1",
    createdAt: stamp,
    updatedAt: stamp,
    job: {
      id: jobId,
      companyId,
      number: jobId === "job_2" ? "CH-2" : "CH-1",
      name: jobId === "job_2" ? "Toiture" : "Plateau",
    },
    employee: { id: "emp_1", companyId, name: "Alex Rivera" },
    subcontractor: null,
    ...overrides,
  };
}

describe("schedule service tenancy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.employeeFindMany.mockResolvedValue([
      { id: "emp_1", companyId: "co_a", name: "Alex Rivera", jobTitle: "Charpentier" },
      { id: "emp_b", companyId: "co_b", name: "Eve Other", jobTitle: "Admin" },
    ]);
    mocks.subFindMany.mockResolvedValue([]);
    mocks.userFindFirst.mockResolvedValue({ id: "user_1", companyId: "co_a" });
  });

  it("filters by date range inside the company and reports a cross-chantier conflict", async () => {
    const foreign = row({
      id: "asg_foreign",
      companyId: "co_b",
      jobId: "job_b",
      job: { id: "job_b", companyId: "co_b", number: "XX", name: "Secret" },
      employee: { id: "emp_b", companyId: "co_b", name: "Eve Other" },
    });
    const otherJob = row({
      id: "asg_2",
      jobId: "job_2",
      title: "Toiture",
      startDate: "2026-06-03",
      endDate: "2026-06-05",
    });
    mocks.assignmentFindMany.mockImplementation(async (args: { where: { jobId?: string } }) => {
      if (args.where.jobId) return [row(), foreign];
      return [row(), otherJob];
    });

    const result = await listScheduleAssignments("co_a", {
      from: "2026-06-01",
      to: "2026-06-07",
      jobId: "job_1",
    });

    expect(mocks.assignmentFindMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          companyId: "co_a",
          jobId: "job_1",
          AND: [{ endDate: { gte: "2026-06-01" } }, { startDate: { lte: "2026-06-07" } }],
        },
      })
    );
    const partnerWhere = mocks.assignmentFindMany.mock.calls[1][0].where;
    expect(partnerWhere.companyId).toBe("co_a");
    expect(partnerWhere.jobId).toBeUndefined();
    expect(partnerWhere.OR).toEqual([{ employeeId: { in: ["emp_1"] } }]);
    expect(result).toMatchObject({
      assignments: [{ id: "asg_1", jobName: "Plateau" }],
      conflicts: [
        {
          resourceType: "employee",
          resourceId: "emp_1",
          leftJobId: "job_1",
          rightJobId: "job_2",
        },
      ],
      directory: { employees: [{ id: "emp_1", name: "Alex Rivera" }] },
    });
    if ("assignments" in result) {
      expect(result.assignments.map((assignment) => assignment.id)).not.toContain("asg_foreign");
      expect(JSON.stringify(result)).not.toContain("Eve Other");
      expect(JSON.stringify(result)).not.toContain("Secret");
    }
  });

  it("does not query when the filter is not a safe identifier", async () => {
    const result = await listScheduleAssignments("co_a", { employeeId: "emp' OR 1=1" });
    expect(result).toMatchObject({ code: "VALIDATION" });
    expect(mocks.assignmentFindMany).not.toHaveBeenCalled();
  });

  it("refuses a chantier or employee from another company", async () => {
    mocks.jobFindFirst.mockResolvedValueOnce({
      id: "job_b",
      companyId: "co_b",
      number: "XX",
      name: "Secret",
    });
    const wrongJob = await createScheduleAssignment("co_a", "sam@example.com", {
      jobId: "job_b",
      employeeId: "emp_1",
      title: "Coffrage",
      startDate: "2026-06-02",
      endDate: "2026-06-02",
      companyId: "co_b",
    });
    expect(wrongJob).toMatchObject({ code: "NOT_FOUND" });

    mocks.jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "co_a",
      number: "CH-1",
      name: "Plateau",
    });
    mocks.employeeFindFirst.mockResolvedValue({ id: "emp_b", companyId: "co_b", name: "Eve" });
    const wrongEmployee = await createScheduleAssignment("co_a", "sam@example.com", {
      jobId: "job_1",
      employeeId: "emp_b",
      title: "Coffrage",
      startDate: "2026-06-02",
      endDate: "2026-06-02",
    });
    expect(wrongEmployee).toMatchObject({ code: "NOT_FOUND", error: "Employé introuvable." });
    expect(mocks.assignmentCreate).not.toHaveBeenCalled();
    expect(mocks.jobFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job_1", companyId: "co_a" } })
    );
  });

  it("blocks an overlapping save until it is explicitly confirmed", async () => {
    mocks.jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "co_a",
      number: "CH-1",
      name: "Plateau",
    });
    mocks.employeeFindFirst.mockResolvedValue({ id: "emp_1", companyId: "co_a", name: "Alex Rivera" });
    mocks.assignmentFindMany.mockResolvedValue([
      row({ id: "asg_2", jobId: "job_2", title: "Toiture" }),
    ]);

    const blocked = await createScheduleAssignment("co_a", "sam@example.com", {
      jobId: "job_1",
      employeeId: "emp_1",
      title: "Coffrage",
      startDate: "2026-06-02",
      endDate: "2026-06-04",
      companyId: "co_evil",
      confirmConflicts: false,
    });
    expect(blocked).toMatchObject({ code: "CONFLICT" });
    expect(mocks.assignmentCreate).not.toHaveBeenCalled();

    mocks.assignmentCreate.mockImplementation(async (args: { data: Record<string, unknown> }) =>
      row({ ...args.data, id: "asg_new" })
    );
    const saved = await createScheduleAssignment("co_a", "sam@example.com", {
      jobId: "job_1",
      employeeId: "emp_1",
      title: "Coffrage",
      startDate: "2026-06-02",
      endDate: "2026-06-04",
      companyId: "co_evil",
      confirmConflicts: true,
    });
    expect(mocks.assignmentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: "co_a",
          jobId: "job_1",
          employeeId: "emp_1",
          createdById: "user_1",
          status: "scheduled",
        }),
      })
    );
    const data = mocks.assignmentCreate.mock.calls[0][0].data;
    expect(data.companyId).not.toBe("co_evil");
    expect(saved).toMatchObject({ assignment: { id: "asg_new", jobName: "Plateau" } });
    if ("assignment" in saved) expect(saved.conflicts.length).toBeGreaterThan(0);
  });

  it("applies allowed status changes and refuses skipped ones", async () => {
    let current = row();
    mocks.assignmentFindFirst.mockImplementation(async () => current);
    mocks.jobFindFirst.mockResolvedValue(current.job);
    mocks.employeeFindFirst.mockResolvedValue(current.employee);
    mocks.assignmentFindMany.mockResolvedValue([]);
    mocks.assignmentUpdateMany.mockImplementation(async (args: { data: { status?: string } }) => {
      current = row({ ...current, status: args.data.status });
      return { count: 1 };
    });

    const started = await updateScheduleAssignment("co_a", "asg_1", { status: "in_progress" });
    expect(started).toMatchObject({ assignment: { status: "in_progress" } });
    expect(mocks.assignmentUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "asg_1", companyId: "co_a" },
        data: expect.objectContaining({ status: "in_progress" }),
      })
    );

    mocks.assignmentUpdateMany.mockClear();
    current = row({ status: "completed" });
    const skipped = await updateScheduleAssignment("co_a", "asg_1", { status: "cancelled" });
    expect(skipped).toMatchObject({ code: "VALIDATION", error: "Transition de statut invalide." });
    expect(mocks.assignmentUpdateMany).not.toHaveBeenCalled();
  });

  it("does not update an overlapping assignment without confirmation", async () => {
    mocks.assignmentFindFirst.mockResolvedValue(row());
    mocks.jobFindFirst.mockResolvedValue({
      id: "job_1",
      companyId: "co_a",
      number: "CH-1",
      name: "Plateau",
    });
    mocks.employeeFindFirst.mockResolvedValue({ id: "emp_1", companyId: "co_a", name: "Alex Rivera" });
    mocks.assignmentFindMany.mockResolvedValue([row({ id: "asg_2", jobId: "job_2" })]);
    const result = await updateScheduleAssignment("co_a", "asg_1", {
      startDate: "2026-06-02",
      endDate: "2026-06-04",
    });
    expect(result).toMatchObject({ code: "CONFLICT" });
    expect(mocks.assignmentUpdateMany).not.toHaveBeenCalled();
  });

  it("deletes only inside the company and ignores unsafe ids", async () => {
    mocks.assignmentDeleteMany.mockResolvedValue({ count: 1 });
    const deleted = await deleteScheduleAssignment("co_a", "asg_1");
    expect(deleted).toEqual({ ok: true });
    expect(mocks.assignmentDeleteMany).toHaveBeenCalledWith({
      where: { id: "asg_1", companyId: "co_a" },
    });

    mocks.assignmentDeleteMany.mockClear();
    const rejected = await deleteScheduleAssignment("co_a", "asg_1; drop table");
    expect(rejected).toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.assignmentDeleteMany).not.toHaveBeenCalled();

    mocks.assignmentDeleteMany.mockResolvedValue({ count: 0 });
    const missing = await deleteScheduleAssignment("co_a", "asg_missing");
    expect(missing).toMatchObject({ code: "NOT_FOUND" });
  });
});
