import { NextResponse } from "next/server";
import { enrichSession, requireSession } from "@/lib/auth/auth-service";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";
import type { DemoSession } from "@/lib/auth/demo-session";

export type ConstructionAccess = {
  companyId: string;
  email: string;
  role: DemoSession["role"];
};

/** Session enrichie + plan Construction, comme les autres routes /construction. */
export async function requireConstructionAccess(): Promise<
  ConstructionAccess | NextResponse
> {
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
  return {
    companyId: enriched.companyId,
    email: enriched.email,
    role: enriched.role,
  };
}
