import { NextResponse } from "next/server";
import { enrichSession, requireSession } from "@/lib/auth/auth-service";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";
import {
  parseSubcontractorBillInput,
  parseSubcontractorInput,
  readAcknowledgeRisk,
  RECORD_ID,
} from "@/lib/construction/subcontractor-input";
import {
  approveSubcontractorBill,
  createSubcontractor,
  createSubcontractorBill,
  deleteSubcontractor,
  listSubcontractorBills,
  listSubcontractors,
  paySubcontractorBill,
  releaseSubcontractorHoldback,
  updateSubcontractor,
  updateSubcontractorBill,
  type ServiceError,
} from "@/lib/construction/subcontractor-service";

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

function jsonError(result: ServiceError) {
  const status =
    result.code === "NOT_FOUND"
      ? 404
      : result.code === "CONFLICT" || result.code === "COMPLIANCE_ACK_REQUIRED"
        ? 409
        : 400;
  return NextResponse.json(
    {
      error: result.error,
      code: result.code,
      ...(result.compliance ? { compliance: result.compliance } : {}),
    },
    { status }
  );
}

async function readBody(
  request: Request
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: ServiceError }> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      error: { error: "Requête invalide.", code: "VALIDATION" },
    };
  }
  return { ok: true, body: body as Record<string, unknown> };
}

function invalidId() {
  return NextResponse.json({ error: "Élément introuvable.", code: "NOT_FOUND" }, { status: 404 });
}

export async function listSubcontractorsResponse() {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const result = await listSubcontractors(session.companyId);
  return NextResponse.json(result);
}

export async function createSubcontractorResponse(request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const parsedBody = await readBody(request);
  if (!parsedBody.ok) return jsonError(parsedBody.error);
  const input = parseSubcontractorInput(parsedBody.body);
  if ("error" in input) return jsonError({ error: input.error, code: "VALIDATION" });
  const result = await createSubcontractor(session.companyId, input);
  return NextResponse.json(result, { status: 201 });
}

export async function updateSubcontractorResponse(id: string, request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  if (!RECORD_ID.test(id)) return invalidId();
  const parsedBody = await readBody(request);
  if (!parsedBody.ok) return jsonError(parsedBody.error);
  const input = parseSubcontractorInput(parsedBody.body);
  if ("error" in input) return jsonError({ error: input.error, code: "VALIDATION" });
  const result = await updateSubcontractor(session.companyId, id, input);
  if ("error" in result) return jsonError(result);
  return NextResponse.json(result);
}

export async function deleteSubcontractorResponse(id: string) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  if (!RECORD_ID.test(id)) return invalidId();
  const result = await deleteSubcontractor(session.companyId, id);
  if ("error" in result) return jsonError(result);
  return NextResponse.json(result);
}

export async function listSubcontractorBillsResponse() {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const result = await listSubcontractorBills(session.companyId);
  return NextResponse.json(result);
}

export async function createSubcontractorBillResponse(request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  const parsedBody = await readBody(request);
  if (!parsedBody.ok) return jsonError(parsedBody.error);
  const input = parseSubcontractorBillInput(parsedBody.body);
  if ("error" in input) return jsonError({ error: input.error, code: "VALIDATION" });
  const result = await createSubcontractorBill(session.companyId, input);
  if ("error" in result) return jsonError(result);
  return NextResponse.json(result, { status: 201 });
}

export async function mutateSubcontractorBillResponse(id: string, request: Request) {
  const session = await constructionSession();
  if (session instanceof NextResponse) return session;
  if (!RECORD_ID.test(id)) return invalidId();
  const parsedBody = await readBody(request);
  if (!parsedBody.ok) return jsonError(parsedBody.error);
  const body = parsedBody.body;
  const action = typeof body.action === "string" ? body.action : "save";
  const acknowledgeRisk = readAcknowledgeRisk(body);

  if (action === "approve") {
    const result = await approveSubcontractorBill(session.companyId, id, acknowledgeRisk);
    if ("error" in result) return jsonError(result);
    return NextResponse.json(result);
  }
  if (action === "pay") {
    const result = await paySubcontractorBill(session.companyId, id, acknowledgeRisk);
    if ("error" in result) return jsonError(result);
    return NextResponse.json(result);
  }
  if (action === "release_holdback") {
    const result = await releaseSubcontractorHoldback(session.companyId, id, acknowledgeRisk);
    if ("error" in result) return jsonError(result);
    return NextResponse.json(result);
  }
  if (action !== "save") {
    return jsonError({ error: "Action invalide.", code: "VALIDATION" });
  }

  const input = parseSubcontractorBillInput(body);
  if ("error" in input) return jsonError({ error: input.error, code: "VALIDATION" });
  const result = await updateSubcontractorBill(session.companyId, id, input);
  if ("error" in result) return jsonError(result);
  return NextResponse.json(result);
}
