import { NextResponse } from "next/server";
import { requireCompanyContext } from "@/lib/auth/require-company";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";
import { canAny, type AppPermission } from "@/lib/workforce/types";

const READ: AppPermission[] = ["accounting:read", "accounting:manage"];
const MANAGE: AppPermission[] = ["accounting:manage"];

/** Session + company + permission comptable + plan "accounting" (même gate que /api/accounting). */
export async function requireExpensesAccess(
  level: "read" | "manage"
): Promise<{ companyId: string; email: string } | NextResponse> {
  const ctx = await requireCompanyContext();
  if (ctx instanceof NextResponse) return ctx;
  if (!canAny(ctx.session.role, level === "manage" ? MANAGE : READ)) {
    return NextResponse.json({ error: "Permission refusée." }, { status: 403 });
  }
  const denied = await requireCompanyPlanFeature(ctx.companyId, "accounting");
  if (denied) return denied;
  return { companyId: ctx.companyId, email: ctx.session.email };
}

export function expenseErrorStatus(message: string): number {
  if (message.includes("DATABASE_URL") || message.includes("base de données")) return 503;
  if (message.includes("introuvable")) return 404;
  if (message.includes("déjà comptabilisée")) return 409;
  return 400;
}

export function expenseJson(result: object, okStatus = 200) {
  if ("error" in result && typeof result.error === "string") {
    return NextResponse.json({ error: result.error }, { status: expenseErrorStatus(result.error) });
  }
  return NextResponse.json(result, { status: okStatus });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}
