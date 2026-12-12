import { NextResponse } from "next/server";
import { enrichSession, requireSession } from "@/lib/auth/auth-service";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";
import {
  createScheduleAssignment,
  deleteScheduleAssignment,
  listScheduleAssignments,
  updateScheduleAssignment,
  type ScheduleServiceError,
} from "@/lib/construction/schedule-service";
import type { ScheduleFilters } from "@/lib/construction/schedule-conflicts";

async function constructionSession() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;
  const enriched = await enrichSession(session);
  if (!enriched?.companyId) {
    return NextResponse.json(
      { error: "Session expirée — reconnectez-vous." },
      { status: 401 }
    );
  }
  const denied = await requireCompanyPlanFeature(enriched.companyId, "construction_os");
  if (denied) return denied;
  return enriched;
}

function statusFor(code: ScheduleServiceError["code"]) {
  if (code === "DATABASE") return 503;
  if (code === "NOT_FOUND") return 404;
  if (code === "CONFLICT") return 409;
  return 400;
}

function jsonError(result: ScheduleServiceError) {
  return NextResponse.json(
    {
      error: result.error,
      code: result.code,
      ...(result.conflicts ? { conflicts: result.conflicts } : {}),
    },
    { status: statusFor(result.code) }
  );
}

function isServiceError(result: object): result is ScheduleServiceError {
  return "code" in result && "error" in result;
}

async function readBody(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false as const,
      error: { error: "Requête invalide.", code: "VALIDATION" as const },
    };
  }
  return { ok: true as const, value: body as Record<string, unknown> };
}

function filtersFrom(request: Request): ScheduleFilters {
  const url = new URL(request.url);
  return {
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
    jobId: url.searchParams.get("jobId"),
    employeeId: url.searchParams.get("employeeId"),
    subcontractorId: url.searchParams.get("subcontractorId"),
    status: url.searchParams.get("status"),
  };
}

export async function listScheduleResponse(request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const result = await listScheduleAssignments(session.companyId, filtersFrom(request));
  if (isServiceError(result)) return jsonError(result);
  return NextResponse.json(result);
}

export async function createScheduleResponse(request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const body = await readBody(request);
  if (!body.ok) return jsonError(body.error);
  const result = await createScheduleAssignment(session.companyId, session.email, body.value);
  if (isServiceError(result)) return jsonError(result);
  return NextResponse.json(result, { status: 201 });
}

export async function updateScheduleResponse(id: string, request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const body = await readBody(request);
  if (!body.ok) return jsonError(body.error);
  const result = await updateScheduleAssignment(session.companyId, id, body.value);
  if (isServiceError(result)) return jsonError(result);
  return NextResponse.json(result);
}

export async function deleteScheduleResponse(id: string) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const result = await deleteScheduleAssignment(session.companyId, id);
  if (isServiceError(result)) return jsonError(result);
  return NextResponse.json(result);
}
