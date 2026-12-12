import { NextResponse } from "next/server";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { enrichSession, requireSession } from "@/lib/auth/auth-service";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";
import type { PlanFeatureKey } from "@/lib/billing/plans";
import {
  executePayslipAction,
  listPayslips,
  renderPayslipPdf,
} from "@/lib/payroll/payroll-service";
import {
  canManagePayslips,
  canReadAllPayslips,
  canReadPayslips,
} from "@/lib/payroll/payslip-access";

const PAYSLIP_ID = /^[A-Za-z0-9_-]{8,64}$/;

async function context() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;
  const enriched = await enrichSession(session);
  if (!enriched) {
    return NextResponse.json(
      { error: "Session expirée — reconnectez-vous." },
      { status: 401 }
    );
  }
  return enriched;
}

function statusFor(error: string) {
  if (error === DATABASE_REQUIRED_MESSAGE || error === "DATABASE_URL requis.") return 503;
  return 400;
}

export async function listPayslipsResponse(feature: PlanFeatureKey) {
  const session = await context();
  if (session instanceof NextResponse) return session;
  if (!canReadPayslips(session.role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const denied = await requireCompanyPlanFeature(session.companyId, feature);
  if (denied) return denied;

  const payslips = await listPayslips(session.companyId);
  const email = session.email.trim().toLowerCase();
  const visible = canReadAllPayslips(session.role)
    ? payslips
    : payslips.filter((row) => row.employeeEmail.toLowerCase() === email);
  return NextResponse.json({ payslips: visible });
}

export async function payslipActionResponse(feature: PlanFeatureKey, request: Request) {
  const session = await context();
  if (session instanceof NextResponse) return session;
  if (!canManagePayslips(session.role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const denied = await requireCompanyPlanFeature(session.companyId, feature);
  if (denied) return denied;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await executePayslipAction(session.companyId, body);
  if ("error" in result && result.error) {
    return NextResponse.json(result, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}

export async function payslipPdfResponse(feature: PlanFeatureKey, payslipId: string) {
  const session = await context();
  if (session instanceof NextResponse) return session;
  if (!canReadPayslips(session.role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const denied = await requireCompanyPlanFeature(session.companyId, feature);
  if (denied) return denied;
  if (!PAYSLIP_ID.test(payslipId)) {
    return NextResponse.json({ error: "Fiche de paie introuvable." }, { status: 404 });
  }

  const pdf = await renderPayslipPdf(
    session.companyId,
    payslipId,
    canReadAllPayslips(session.role) ? undefined : session.email
  );
  if ("error" in pdf) {
    const status = pdf.error === DATABASE_REQUIRED_MESSAGE ? 503 : 404;
    return NextResponse.json({ error: pdf.error }, { status });
  }

  return new NextResponse(Buffer.from(pdf.bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdf.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
