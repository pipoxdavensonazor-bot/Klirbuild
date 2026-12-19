import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import { appUrl } from "@/lib/stripe";
import { startConnectOnboarding } from "@/lib/payments/stripe-connect-service";

export const runtime = "nodejs";

/**
 * `refresh_url` des Account Links : Stripe y renvoie le navigateur quand le lien a
 * expiré ou a déjà servi. On régénère un lien pour l'entreprise de la session.
 */
export async function GET() {
  const settingsUrl = `${appUrl()}/settings?stripe_connect=refresh_failed`;
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) {
    return NextResponse.redirect(`${appUrl()}/login?next=%2Fsettings`, 303);
  }
  try {
    const result = await startConnectOnboarding(auth.companyId);
    if ("error" in result) return NextResponse.redirect(settingsUrl, 303);
    return NextResponse.redirect(result.url, 303);
  } catch {
    return NextResponse.redirect(settingsUrl, 303);
  }
}
