import { describe, expect, it } from "vitest";
import {
  assignmentIntersectsRange,
  buildScheduleWhere,
  detectConflicts,
  formatConflictSummary,
  inclusiveDayCount,
  parseScheduleCreate,
  parseSchedulePatch,
  scheduleJobHref,
  startOfIsoWeek,
  transitionError,
  weekdayShortFr,
  weekDays,
  type ScheduleSlot,
} from "@/lib/construction/schedule-conflicts";

function slot(overrides: Partial<ScheduleSlot> = {}): ScheduleSlot {
  return {
    id: "asg_1",
    jobId: "job_1",
    jobLabel: "CH-1 · Plateau",
    employeeId: "emp_1",
    employeeName: "Alex Rivera",
    subcontractorId: null,
    subcontractorName: null,
    title: "Coffrage",
    startDate: "2026-06-02",
    endDate: "2026-06-04",
    startTime: null,
    endTime: null,
    allDay: true,
    status: "scheduled",
    ...overrides,
  };
}

describe("schedule conflict detection", () => {
  it("flags the same employee on two chantiers in the same window", () => {
    const conflicts = detectConflicts([
      slot(),
      slot({
        id: "asg_2",
        jobId: "job_2",
        jobLabel: "CH-2 · Toiture",
        title: "Toiture",
        startDate: "2026-06-04",
        endDate: "2026-06-06",
      }),
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      resourceType: "employee",
      resourceId: "emp_1",
      leftId: "asg_1",
      rightId: "asg_2",
      overlapStart: "2026-06-04",
      overlapEnd: "2026-06-04",
    });
    expect(formatConflictSummary(conflicts[0])).toContain("Alex Rivera");
    expect(formatConflictSummary(conflicts[0])).toContain("CH-2 · Toiture");
  });

  it("flags the same subcontractor and ignores unrelated resources", () => {
    const conflicts = detectConflicts([
      slot({ employeeId: null, employeeName: null, subcontractorId: "sub_1", subcontractorName: "Béton Plus" }),
      slot({
        id: "asg_2",
        jobId: "job_9",
        employeeId: "emp_2",
        employeeName: "Sam Chen",
        subcontractorId: "sub_1",
        subcontractorName: "Béton Plus",
      }),
      slot({ id: "asg_3", employeeId: "emp_3", employeeName: "Jordan Lee" }),
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].resourceType).toBe("subcontractor");
    expect(conflicts[0].resourceId).toBe("sub_1");
  });

  it("does not treat touching hours, inactive statuses, or separate days as conflicts", () => {
    expect(
      detectConflicts([
        slot({ allDay: false, startTime: "08:00", endTime: "12:00" }),
        slot({ id: "asg_2", allDay: false, startTime: "12:00", endTime: "16:30" }),
      ])
    ).toHaveLength(0);
    expect(
      detectConflicts([
        slot({ status: "cancelled" }),
        slot({ id: "asg_2", status: "completed", jobId: "job_2" }),
      ])
    ).toHaveLength(0);
    expect(
      detectConflicts([
        slot({ startDate: "2026-06-01", endDate: "2026-06-01" }),
        slot({ id: "asg_2", startDate: "2026-06-02", endDate: "2026-06-02" }),
      ])
    ).toHaveLength(0);
  });

  it("conflicts when hours overlap, including an all-day assignment", () => {
    expect(
      detectConflicts([
        slot({ allDay: false, startTime: "08:00", endTime: "12:01", status: "in_progress" }),
        slot({ id: "asg_2", allDay: false, startTime: "12:00", endTime: "16:30", status: "scheduled" }),
      ])
    ).toHaveLength(1);
    expect(
      detectConflicts([
        slot({ allDay: true, startTime: null, endTime: null }),
        slot({ id: "asg_2", allDay: false, startTime: "15:00", endTime: "16:30" }),
      ])
    ).toHaveLength(1);
  });

  it("uses each day's hours on a multi-day assignment", () => {
    expect(
      detectConflicts([
        slot({
          startDate: "2026-06-01",
          endDate: "2026-06-03",
          allDay: false,
          startTime: "08:00",
          endTime: "12:00",
        }),
        slot({
          id: "asg_2",
          startDate: "2026-06-03",
          endDate: "2026-06-05",
          allDay: false,
          startTime: "13:00",
          endTime: "17:00",
        }),
      ])
    ).toHaveLength(0);
    expect(
      detectConflicts([
        slot({
          startDate: "2026-06-01",
          endDate: "2026-06-03",
          allDay: false,
          startTime: "08:00",
          endTime: "12:00",
        }),
        slot({
          id: "asg_2",
          startDate: "2026-06-03",
          endDate: "2026-06-05",
          allDay: false,
          startTime: "10:00",
          endTime: "16:00",
        }),
      ])
    ).toHaveLength(1);
  });
});

describe("schedule date filters and status transitions", () => {
  it("keeps assignments that intersect an inclusive range", () => {
    expect(assignmentIntersectsRange("2026-06-01", "2026-06-03", "2026-06-03", "2026-06-10")).toBe(true);
    expect(assignmentIntersectsRange("2026-05-01", "2026-05-31", "2026-06-01", "2026-06-07")).toBe(false);
    expect(assignmentIntersectsRange("2026-06-08", "2026-06-10", "2026-06-01", "2026-06-07")).toBe(false);
    expect(assignmentIntersectsRange("2026-06-01", "2026-06-30", "2026-06-01", null)).toBe(true);
    expect(assignmentIntersectsRange("2026-06-01", "2026-06-30", null, "2026-05-31")).toBe(false);
  });

  it("builds a company-scoped where clause and rejects unsafe filters", () => {
    expect(
      buildScheduleWhere("co_a", {
        from: "2026-06-01",
        to: "2026-06-07",
        jobId: "job_1",
        employeeId: "emp_1",
        subcontractorId: "sub_1",
        status: "in_progress",
      })
    ).toEqual({
      ok: true,
      value: {
        companyId: "co_a",
        jobId: "job_1",
        employeeId: "emp_1",
        subcontractorId: "sub_1",
        status: "in_progress",
        AND: [{ endDate: { gte: "2026-06-01" } }, { startDate: { lte: "2026-06-07" } }],
      },
    });
    const injected = buildScheduleWhere("co_a", { jobId: "job' OR 1=1" });
    expect(injected.ok).toBe(false);
    if (!injected.ok) expect(injected.error).not.toContain("OR 1=1");
    expect(buildScheduleWhere("../etc", { from: "2026-06-01" }).ok).toBe(false);
    expect(buildScheduleWhere("co_a", { status: "deleted" }).ok).toBe(false);
    expect(buildScheduleWhere("co_a", { from: "2026-06-08", to: "2026-06-01" }).ok).toBe(false);
  });

  it("allows the planning workflow and blocks skipped statuses", () => {
    expect(transitionError("scheduled", "in_progress")).toBeNull();
    expect(transitionError("scheduled", "completed")).toBeNull();
    expect(transitionError("scheduled", "cancelled")).toBeNull();
    expect(transitionError("in_progress", "scheduled")).toBeNull();
    expect(transitionError("in_progress", "completed")).toBeNull();
    expect(transitionError("completed", "scheduled")).toBeNull();
    expect(transitionError("completed", "in_progress")).toBeNull();
    expect(transitionError("cancelled", "scheduled")).toBeNull();
    expect(transitionError("scheduled", "scheduled")).toBeNull();
    expect(transitionError("completed", "cancelled")).toBe("Transition de statut invalide.");
    expect(transitionError("cancelled", "in_progress")).toBe("Transition de statut invalide.");
    expect(transitionError("cancelled", "completed")).toBe("Transition de statut invalide.");
  });

  it("parses create and patch input without trusting tenant or confirmation flags", () => {
    const created = parseScheduleCreate({
      companyId: "co_evil",
      createdById: "user_evil",
      jobId: "job_1",
      employeeId: "emp_1",
      title: "  Coffrage\nétage  ",
      startDate: "2026-06-01",
      endDate: "2026-06-03",
      allDay: false,
      startTime: "08:00",
      endTime: "16:30",
      confirmConflicts: "true",
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.confirmConflicts).toBe(false);
      expect(created.value.title).toBe("Coffrage étage");
      expect(created.value).not.toHaveProperty("companyId");
      expect(created.value.startTime).toBe("08:00");
    }
    expect(
      parseScheduleCreate({
        jobId: "job_1",
        title: "Long",
        startDate: "2026-01-01",
        endDate: "2027-01-02",
        employeeId: "emp_1",
      }).ok
    ).toBe(false);
    expect(inclusiveDayCount("2026-01-01", "2027-01-01")).toBe(366);
    expect(
      parseScheduleCreate({
        jobId: "job_1",
        title: "Sans ressource",
        startDate: "2026-06-01",
        endDate: "2026-06-01",
      }).ok
    ).toBe(false);
    const patched = parseSchedulePatch({ status: "in_progress", confirmConflicts: true });
    expect(patched.ok).toBe(true);
    if (patched.ok) {
      expect(patched.value).toEqual({ status: "in_progress" });
      expect(patched.confirmConflicts).toBe(true);
    }
    expect(parseSchedulePatch({ status: "archived" }).ok).toBe(false);
  });

  it("builds a safe chantier link and a Monday week", () => {
    expect(scheduleJobHref("job_1")).toBe("/construction/schedule?jobId=job_1");
    expect(scheduleJobHref("javascript:alert(1)")).toBe("/construction/schedule");
    expect(scheduleJobHref("../admin")).toBe("/construction/schedule");
    expect(startOfIsoWeek("2026-01-01")).toBe("2025-12-29");
    expect(startOfIsoWeek("2026-01-05")).toBe("2026-01-05");
    expect(weekdayShortFr("2026-01-05")).toBe("lun.");
    expect(weekDays("2026-01-05")).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
      "2026-01-08",
      "2026-01-09",
      "2026-01-10",
      "2026-01-11",
    ]);
  });
});
