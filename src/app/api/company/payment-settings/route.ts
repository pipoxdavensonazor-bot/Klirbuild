import { NextResponse } from "next/server";
import { hasDatabase } from "@/lib/auth/auth-service";
import { hasPermission, requirePermission } from "@/lib/auth/require-permission";
import { parsePaymentSettingsInput } from "@/lib/payments/payment-details";
import {
  getPaymentSettings,
  savePaymentSettings,
} from "@/lib/payments/payment-settings-service";
import { isStripeInvoiceCheckoutAllowed } from "@/lib/payments/stripe-invoice-access";

export const runtime = "nodejs";

/**
 * Coordonnées de paiement de l'entreprise DE LA SESSION (jamais d'identifiant
 * d'entreprise dans l'URL ou le corps). Les numéros bancaires sont renvoyés en
 * clair à l'entreprise elle-même.
 */
export async function GET() {
  const auth = await requirePermission(["company:manage", "billing:manage", "invoices:read"]);
  if (auth instanceof NextResponse) return auth;

  const settings = await getPaymentSettings(auth.companyId);
  return NextResponse.json({
    settings,
    canEdit: hasPermission(auth, "company:manage"),
    // Pilote l'affichage du bouton « Payer en ligne » (liste blanche serveur).
    stripeInvoiceCheckout: isStripeInvoiceCheckoutAllowed(auth.companyId),
  });
}

export async function PUT(request: Request) {
  // Mêmes droits que la modification du profil d'entreprise.
  const auth = await requirePermission("company:manage");
  if (auth instanceof NextResponse) return auth;

  if (!hasDatabase()) {
    return NextResponse.json({ error: "Base de données requise." }, { status: 503 });
  }

  const body: unknown = await request.json().catch(() => ({}));
  const parsed = parsePaymentSettingsInput(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: Object.values(parsed.errors)[0], errors: parsed.errors },
      { status: 400 }
    );
  }

  const settings = await savePaymentSettings(auth.companyId, parsed.value);
  return NextResponse.json({ settings });
}
