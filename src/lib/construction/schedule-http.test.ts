import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  enrichSession: vi.fn(),
  requireCompanyPlanFeature: vi.fn(),
  listScheduleAssignments: vi.fn(),
  createScheduleAssignment: vi.fn(),
  updateScheduleAssignment: vi.fn(),
  deleteScheduleAssignment: vi.fn(),
}));

vi.mock("@/lib/auth/auth-service", () => ({
  requireSession: (...args: unknown[]) => mocks.requireSession(...args),
  enrichSession: (...args: unknown[]) => mocks.enrichSession(...args),
}));

vi.mock("@/lib/billing/require-plan-server", () => ({
  requireCompanyPlanFeature: (...args: unknown[]) => mocks.requireCompanyPlanFeature(...args),
}));

vi.mock("@/lib/construction/schedule-service", () => ({
  listScheduleAssignments: (...args: unknown[]) => mocks.listScheduleAssignments(...args),
  createScheduleAssignment: (...args: unknown[]) => mocks.createScheduleAssignment(...args),
  updateScheduleAssignment: (...args: unknown[]) => mocks.updateScheduleAssignment(...args),
  deleteScheduleAssignment: (...args: unknown[]) => mocks.deleteScheduleAssignment(...args),
}));

import {
  createScheduleResponse,
  deleteScheduleResponse,
  listScheduleResponse,
  updateScheduleResponse,
} from "@/lib/construction/schedule-http";

const session = {
  email: "sam@example.com",
  companyId: "co_cookie",
  role: "COMPANY_ADMIN",
  exp: 1,
};

describe("schedule http gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stops when the session is missing and does not check the plan", async () => {
    const unauthorized = NextResponse.json({ error: "Connexion requise" }, { status: 401 });
    mocks.requireSession.mockResolvedValue(unauthorized);
    const response = await listScheduleResponse(new Request("http://localhost/api/construction/schedule"));
    expect(response).toBe(unauthorized);
    expect(mocks.enrichSession).not.toHaveBeenCalled();
    expect(mocks.requireCompanyPlanFeature).not.toHaveBeenCalled();
    expect(mocks.listScheduleAssignments).not.toHaveBeenCalled();
  });

  it("requires the construction plan for the enriched company", async () => {
    const denied = NextResponse.json({ error: "plan" }, { status: 403 });
    mocks.requireSession.mockResolvedValue(session);
    mocks.enrichSession.mockResolvedValue({ ...session, companyId: "co_real" });
    mocks.requireCompanyPlanFeature.mockResolvedValue(denied);
    const response = await listScheduleResponse(
      new Request("http://localhost/api/construction/schedule?companyId=co_evil")
    );
    expect(response).toBe(denied);
    expect(mocks.requireCompanyPlanFeature).toHaveBeenCalledWith("co_real", "construction_os");
    expect(mocks.listScheduleAssignments).not.toHaveBeenCalled();
  });

  it("lists with the enriched company and ignores a companyId query", async () => {
    mocks.requireSession.mockResolvedValue(session);
    mocks.enrichSession.mockResolvedValue({ ...session, companyId: "co_real" });
    mocks.requireCompanyPlanFeature.mockResolvedValue(null);
    mocks.listScheduleAssignments.mockResolvedValue({
      assignments: [],
      conflicts: [],
      directory: { employees: [], subcontractors: [] },
    });
    const response = await listScheduleResponse(
      new Request(
        "http://localhost/api/construction/schedule?companyId=co_evil&from=2026-06-01&to=2026-06-07&jobId=job_1&status=scheduled"
      )
    );
    expect(response.status).toBe(200);
    expect(mocks.listScheduleAssignments).toHaveBeenCalledWith("co_real", {
      from: "2026-06-01",
      to: "2026-06-07",
      jobId: "job_1",
      employeeId: null,
      subcontractorId: null,
      status: "scheduled",
    });
  });

  it("creates, updates, and deletes with the enriched company", async () => {
    mocks.requireSession.mockResolvedValue(session);
    mocks.enrichSession.mockResolvedValue({ ...session, companyId: "co_real" });
    mocks.requireCompanyPlanFeature.mockResolvedValue(null);
    mocks.createScheduleAssignment.mockResolvedValue({ assignment: { id: "asg_1" }, conflicts: [] });
    mocks.updateScheduleAssignment.mockResolvedValue({ assignment: { id: "asg_1" }, conflicts: [] });
    mocks.deleteScheduleAssignment.mockResolvedValue({ ok: true });

    const created = await createScheduleResponse(
      new Request("http://localhost/api/construction/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: "co_evil", title: "Coffrage" }),
      })
    );
    expect(created.status).toBe(201);
    expect(mocks.createScheduleAssignment).toHaveBeenCalledWith(
      "co_real",
      "sam@example.com",
      expect.objectContaining({ title: "Coffrage", companyId: "co_evil" })
    );

    const updated = await updateScheduleResponse(
      "asg_1",
      new Request("http://localhost/api/construction/schedule/asg_1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "in_progress" }),
      })
    );
    expect(updated.status).toBe(200);
    expect(mocks.updateScheduleAssignment).toHaveBeenCalledWith("co_real", "asg_1", {
      status: "in_progress",
    });

    const removed = await deleteScheduleResponse("asg_1");
    expect(removed.status).toBe(200);
    expect(mocks.deleteScheduleAssignment).toHaveBeenCalledWith("co_real", "asg_1");
  });
});
