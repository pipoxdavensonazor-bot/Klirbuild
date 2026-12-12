import { NextResponse } from "next/server";
import { requireCompanyContext } from "@/lib/auth/require-company";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";

/**
 * Same gate as the other Construction OS APIs: requireSession (which
 * revalidates the cookie through enrichSession), then the company plan.
 */
export async function requireConstructionCompany(): Promise<
  { companyId: string } | NextResponse
> {
  const ctx = await requireCompanyContext();
  if (ctx instanceof NextResponse) return ctx;
  const denied = await requireCompanyPlanFeature(ctx.companyId, "construction_os");
  if (denied) return denied;
  return { companyId: ctx.companyId };
}

export function constructionErrorStatus(message: string): number {
  if (message.includes("DATABASE_URL")) return 503;
  if (message.includes("existe déjà")) return 409;
  if (message.includes("introuvable")) return 404;
  return 400;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}

export function jsonResult(result: object) {
  if ("error" in result && typeof result.error === "string") {
    return NextResponse.json(
      { error: result.error },
      { status: constructionErrorStatus(result.error) }
    );
  }
  return NextResponse.json(result);
}
