/**
 * Qui a le droit d'encaisser ses factures via le compte Stripe de la plateforme ?
 *
 * Le seul compte Stripe configuré appartient à la plateforme KlirBuild. Sans
 * garde-fou, la facture de n'importe quelle entreprise serait payée sur ce
 * compte. Liste blanche explicite via l'environnement ; vide par défaut =
 * personne. Les abonnements KlirBuild (billing / portail) ne passent PAS par ici.
 *
 * Les autres entreprises encaissent sur LEUR compte Stripe Connect Express
 * (voir stripe-connect-service.ts / resolveInvoiceStripeRoute).
 */

export const PLATFORM_STRIPE_INVOICE_ENV = "PLATFORM_STRIPE_INVOICE_COMPANY_IDS";

export const STRIPE_INVOICE_FORBIDDEN_MESSAGE =
  "Le paiement en ligne par carte n'est pas activé pour votre entreprise. Connectez votre compte Stripe dans Paramètres → Entreprise, ou utilisez Interac, le virement bancaire ou les autres modes affichés dans « Comment payer ».";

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

/**
 * Route d'encaissement d'une facture par carte :
 * - « platform » : compte Stripe de la plateforme (liste blanche, ex. Adm Klirbuild) ;
 * - « connect » : compte Connect Express de l'entreprise (charge de destination) ;
 * - null : paiement en ligne refusé (403, bouton masqué).
 */
export type InvoiceStripeRoute =
  | { mode: "platform" }
  | { mode: "connect"; accountId: string }
  | null;

export type ConnectAccountState = {
  accountId: string | null;
  chargesEnabled: boolean;
} | null;

/** Choix pur (testable) de la route, à partir de l'état Connect de LA MÊME entreprise. */
export function chooseInvoiceStripeRoute(
  companyId: string,
  connect: ConnectAccountState,
  env: Record<string, string | undefined> = process.env
): InvoiceStripeRoute {
  if (!companyId) return null;
  if (platformStripeInvoiceCompanyIds(env).includes(companyId)) return { mode: "platform" };
  if (connect?.accountId && connect.chargesEnabled && connect.accountId.startsWith("acct_")) {
    return { mode: "connect", accountId: connect.accountId };
  }
  return null;
}

/** L'entreprise figure-t-elle dans la liste blanche du compte de la plateforme ? */
export function isStripeInvoiceCheckoutAllowed(
  companyId: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  return chooseInvoiceStripeRoute(companyId, null, env) !== null;
}

// ── Commission de la plateforme sur les paiements Connect ─────────────────

export const CONNECT_FEE_ENV = "STRIPE_CONNECT_APPLICATION_FEE_BPS";
/** Plafond de sécurité : 20 % (2000 points de base). */
export const MAX_CONNECT_FEE_BPS = 2000;

/** Points de base (1 % = 100). Absent, invalide ou négatif → 0 ; plafonné à 2000. */
export function connectApplicationFeeBps(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env[CONNECT_FEE_ENV]?.trim();
  if (!raw) return 0;
  let n = 0;
  for (const ch of raw) {
    if (ch < "0" || ch > "9") return 0;
    n = n * 10 + (ch.charCodeAt(0) - 48);
    if (n > 100000) break;
  }
  return Math.min(n, MAX_CONNECT_FEE_BPS);
}

/** Commission en cents (arrondi inférieur), jamais supérieure au montant. */
export function connectApplicationFeeAmount(
  amountCents: number,
  env: Record<string, string | undefined> = process.env
): number {
  const bps = connectApplicationFeeBps(env);
  if (!Number.isFinite(amountCents) || amountCents <= 0 || bps <= 0) return 0;
  return Math.min(Math.floor((amountCents * bps) / 10000), amountCents);
}
