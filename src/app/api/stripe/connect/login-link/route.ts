import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import { createConnectLoginLink } from "@/lib/payments/stripe-connect-service";

export const runtime = "nodejs";

/** Lien unique vers le tableau de bord Stripe Express de l'entreprise. */
export async function POST() {
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await createConnectLoginLink(auth.companyId);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ url: result.url });
  } catch (err) {
    console.error("[stripe/connect] login link", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Lien Stripe indisponible." }, { status: 502 });
  }
}
