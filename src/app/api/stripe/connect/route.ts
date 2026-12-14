import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import {
  disconnectConnectAccount,
  getConnectStatus,
  refreshConnectStatus,
} from "@/lib/payments/stripe-connect-service";

export const runtime = "nodejs";

/** Statut Stripe Connect de l'entreprise de la session. `?refresh=1` relit le compte chez Stripe. */
export async function GET(request: Request) {
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  try {
    const status = refresh
      ? await refreshConnectStatus(auth.companyId)
      : await getConnectStatus(auth.companyId);
    return NextResponse.json({ connect: status });
  } catch (err) {
    console.error("[stripe/connect] statut", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { connect: await getConnectStatus(auth.companyId), warning: "Statut Stripe non rafraîchi." },
      { status: 200 }
    );
  }
}

/** Déconnecte le compte Stripe de l'entreprise (le compte Stripe n'est pas supprimé). */
export async function DELETE() {
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;
  const status = await disconnectConnectAccount(auth.companyId);
  return NextResponse.json({ connect: status });
}
