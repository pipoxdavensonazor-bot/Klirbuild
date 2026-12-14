/**
 * Qui a le droit d'encaisser ses factures via le compte Stripe de la plateforme ?
 *
 * Le seul compte Stripe configuré appartient à la plateforme KlirBuild. Sans
 * garde-fou, la facture de n'importe quelle entreprise serait payée sur ce
 * compte. Liste blanche explicite via l'environnement ; vide par défaut =
 * personne. Les abonnements KlirBuild (billing / portail) ne passent PAS par ici.
 *
 * Point de remplacement prévu : quand Stripe Connect sera mis en place, la
 * fonction `resolveInvoiceStripeRoute` retournera un mode « connect » basé sur
 * CompanyPaymentSettings.stripeConnectAccountId (champ réservé, non utilisé).
 */

export const PLATFORM_STRIPE_INVOICE_ENV = "PLATFORM_STRIPE_INVOICE_COMPANY_IDS";

export const STRIPE_INVOICE_FORBIDDEN_MESSAGE =
  "Le paiement en ligne par carte n'est pas activé pour votre entreprise. Utilisez Interac, le virement bancaire ou les autres modes affichés dans « Comment payer ».";

/** Découpe « id1, id2 id3;id4 » en identifiants (sans regex). */
export function parseCompanyIdList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const ids: string[] = [];
  let current = "";
  for (const ch of raw) {
    if (ch === "," || ch === ";" || ch === " " || ch === "\n" || ch === "\r" || ch === "\t") {
      if (current) ids.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current) ids.push(current);
  return ids;
}

export function platformStripeInvoiceCompanyIds(
  env: Record<string, string | undefined> = process.env
): string[] {
  return parseCompanyIdList(env[PLATFORM_STRIPE_INVOICE_ENV]);
}

export type InvoiceStripeRoute = { mode: "platform" } | null;

export function resolveInvoiceStripeRoute(
  companyId: string,
  env: Record<string, string | undefined> = process.env
): InvoiceStripeRoute {
  if (!companyId) return null;
  return platformStripeInvoiceCompanyIds(env).includes(companyId) ? { mode: "platform" } : null;
}

export function isStripeInvoiceCheckoutAllowed(
  companyId: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  return resolveInvoiceStripeRoute(companyId, env) !== null;
}
