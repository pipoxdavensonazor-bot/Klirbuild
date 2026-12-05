/**
 * Règles pures du remboursement d'un retour (KLI-11). Aucun appel réseau ici.
 * Testé par vitest (src/lib/returns.test.ts).
 *
 * - Les remboursements automatiques (Stripe / HPay) ne partent QUE si le secret serveur
 *   RETURNS_PROVIDER_REFUNDS_ENABLED vaut exactement "true" (absent = désactivé).
 * - HPay (doc officielle, /paymentRefund/, lue le 2026-12-05) : remboursement TOTAL seulement,
 *   72 heures maximum après le paiement, solde du terminal suffisant. Sinon : remboursement manuel.
 * - Stripe : POST /v1/refunds (payment_intent, amount en cents), partiel possible.
 */

export const HPAY_REFUND_WINDOW_HOURS = 72;

export function providerRefundsEnabled(flag: string | undefined | null): boolean {
  return (flag ?? "").trim() === "true";
}

/** Part du montant Stripe (en cents USD) correspondant au montant HTG remboursé. */
export function stripeRefundCents(refundHtg: number, orderTotalHtg: number, chargedCents: number): number {
  if (!(refundHtg > 0) || !(orderTotalHtg > 0) || !(chargedCents > 0)) return 0;
  if (refundHtg >= orderTotalHtg) return chargedCents;
  return Math.min(chargedCents, Math.floor((chargedCents * refundHtg) / orderTotalHtg));
}

export type HpayRefundCheck = { ok: true } | { ok: false; reason: "partial" | "too_late" | "not_hpay" | "no_reference" };

export function hpayRefundEligibility(args: {
  paymentMethod: string | null | undefined;
  transactionId: string | null | undefined;
  refundHtg: number;
  alreadyRefundedHtg: number;
  orderTotalHtg: number;
  paidAt: Date | string | null | undefined;
  now?: Date;
}): HpayRefundCheck {
  if (args.paymentMethod !== "hpay") return { ok: false, reason: "not_hpay" };
  if (!args.transactionId) return { ok: false, reason: "no_reference" };
  // HPay ne sait rembourser que la totalité de la commande, en une fois.
  if (args.alreadyRefundedHtg > 0 || Math.abs(args.refundHtg - args.orderTotalHtg) > 0.005) return { ok: false, reason: "partial" };
  const paid = args.paidAt ? new Date(args.paidAt) : null;
  const now = args.now ?? new Date();
  if (!paid || Number.isNaN(paid.getTime()) || now.getTime() - paid.getTime() > HPAY_REFUND_WINDOW_HOURS * 3600_000) {
    return { ok: false, reason: "too_late" };
  }
  return { ok: true };
}

/** Partage d'un remboursement entre commission Klirline et dû vendeur (aligné sur la RPC SQL). */
export function splitRefund(amountHtg: number, commissionRate: number): { commission: number; net: number } {
  const amount = Math.round(amountHtg * 100) / 100;
  const commission = Math.round(amount * commissionRate * 100) / 100;
  return { commission, net: Math.round((amount - commission) * 100) / 100 };
}
