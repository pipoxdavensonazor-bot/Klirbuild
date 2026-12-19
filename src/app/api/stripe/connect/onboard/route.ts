import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import { startConnectOnboarding } from "@/lib/payments/stripe-connect-service";

export const runtime = "nodejs";

/** Crée le compte Express au besoin et renvoie le lien d'onboarding Stripe. */
export async function POST() {
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await startConnectOnboarding(auth.companyId);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ url: result.url });
  } catch (err) {
    console.error("[stripe/connect] onboarding", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Impossible de démarrer l'inscription Stripe. Vérifiez que Stripe Connect est activé." },
      { status: 502 }
    );
  }
}
