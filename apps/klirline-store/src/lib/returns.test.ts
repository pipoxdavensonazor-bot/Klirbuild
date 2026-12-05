import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  OPEN_RETURN_STATUSES, RETURN_SHIPPING_COST_NOTICE_FR, RETURN_STATUS_LABELS_FR, RETURN_WINDOW_DAYS_DEFAULT, availableReturnActions, canRefund, conditionNeedsNote, isReturnEligible,
  isValidRma, normalizeRma, refundMethodsFor, returnDeadline, returnErrorFr, returnItemsTotal, returnableQuantity, splitRefund,
  type ReturnRequest,
} from './returns';
import { buildReturnEmail } from '../../supabase/functions/_shared/return-email.ts';
import { hpayRefundEligibility, providerRefundsEnabled, stripeRefundCents } from '../../supabase/functions/_shared/return-refund.ts';

const migration = readFileSync(new URL('../../supabase/migrations/20261205060000_store_returns.sql', import.meta.url), 'utf8');
const refundFn = readFileSync(new URL('../../supabase/functions/return-refund/index.ts', import.meta.url), 'utf8');
const notifyFn = readFileSync(new URL('../../supabase/functions/return-notify/index.ts', import.meta.url), 'utf8');

describe('délai et éligibilité', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  it('7 jours après la livraison par défaut', () => {
    expect(RETURN_WINDOW_DAYS_DEFAULT).toBe(7);
    expect(returnDeadline('2026-12-01T12:00:00Z')?.toISOString()).toBe('2026-12-08T12:00:00.000Z');
    expect(returnDeadline(null)).toBeNull();
  });
  it('commande payée et livrée dans le délai', () => {
    expect(isReturnEligible({ orderStatus: 'completed', fulfillmentStatus: 'payout_ready', deliveredAt: '2026-12-15T00:00:00Z', now })).toBe(true);
    expect(isReturnEligible({ orderStatus: 'completed', fulfillmentStatus: 'payout_ready', deliveredAt: '2026-12-10T00:00:00Z', now })).toBe(false);
    expect(isReturnEligible({ orderStatus: 'completed', fulfillmentStatus: 'payout_ready', deliveredAt: '2026-12-10T00:00:00Z', windowDays: 14, now })).toBe(true);
  });
  it('payée non livrée : possible ; non payée / annulée : non', () => {
    expect(isReturnEligible({ orderStatus: 'completed', fulfillmentStatus: 'paid', deliveredAt: null, now })).toBe(true);
    expect(isReturnEligible({ orderStatus: 'pending', fulfillmentStatus: 'awaiting_cash', now })).toBe(false);
    expect(isReturnEligible({ orderStatus: 'completed', fulfillmentStatus: 'cancelled', now })).toBe(false);
  });
});

describe('quantités et montants', () => {
  const rr = (status: ReturnRequest['status'], qty: number) => ({ status, return_request_items: [{ id: 1, order_item_id: 'oi1', product_id: null, product_name: 'X', quantity: qty, unit_price: 100 }] });
  it('les retours refusés ou retirés libèrent la quantité', () => {
    expect(returnableQuantity(3, 'oi1', [rr('requested', 1), rr('rejected', 2), rr('cancelled', 1)])).toBe(2);
    expect(returnableQuantity(1, 'oi1', [rr('refunded', 1)])).toBe(0);
    expect(returnableQuantity(2, 'oi2', [rr('requested', 2)])).toBe(2);
  });
  it('total des articles', () => {
    expect(returnItemsTotal([{ quantity: 2, unit_price: 99.99 }, { quantity: 1, unit_price: 0.02 }])).toBe(200);
  });
  it('partage commission 8 % / vendeur (aligné SQL : 60 → 4,80 + 55,20)', () => {
    expect(splitRefund(60, 0.08)).toEqual({ commission: 4.8, net: 55.2 });
    expect(splitRefund(100, 0.08)).toEqual({ commission: 8, net: 92 });
    expect(splitRefund(33.33, 0.08)).toEqual({ commission: 2.67, net: 30.66 });
  });
});

describe('RMA', () => {
  it('normalise un scan ou une saisie', () => {
    expect(normalizeRma(' ret abc234 ')).toBe('RET-ABC234');
    expect(normalizeRma('RETABC234')).toBe('RET-ABC234');
    expect(isValidRma('ret-abc234')).toBe(true);
    expect(isValidRma('RET-ABC10O')).toBe(false); // 0, 1, O, I exclus (lisibilité)
    expect(isValidRma('RET-ABC23')).toBe(false);
  });
  it('même alphabet que la base', () => {
    expect(migration).toContain("'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'");
    expect(migration).toContain("'^RET-[A-HJ-NP-Z2-9]{6}$'");
  });
});

describe('actions par rôle', () => {
  it('acheteur', () => {
    expect(availableReturnActions('buyer', { status: 'requested', return_method: 'taxi' })).toEqual(['cancel']);
    expect(availableReturnActions('buyer', { status: 'approved', return_method: 'taxi' })).toEqual(['ticket', 'mark_sent', 'cancel']);
    expect(availableReturnActions('buyer', { status: 'approved', return_method: 'courier' })).toEqual(['ticket', 'cancel']);
    expect(availableReturnActions('buyer', { status: 'received', return_method: 'taxi' })).toEqual(['ticket']);
  });
  it('vendeur propose, admin rembourse, jamais avant réception', () => {
    for (const s of ['requested', 'approved', 'in_transit'] as const) {
      expect(availableReturnActions('admin', { status: s, return_method: 'taxi' })).not.toContain('refund');
      expect(canRefund({ status: s })).toBe(false);
    }
    expect(availableReturnActions('seller', { status: 'received', return_method: 'taxi' })).toContain('propose_refund');
    expect(availableReturnActions('seller', { status: 'received', return_method: 'taxi' })).not.toContain('refund');
    expect(availableReturnActions('admin', { status: 'received', return_method: 'taxi' })).toContain('refund');
    expect(availableReturnActions('seller', { status: 'approved', return_method: 'courier' })).toContain('assign_courier');
    expect(conditionNeedsNote('damaged')).toBe(true);
    expect(conditionNeedsNote('as_new')).toBe(false);
  });
  it('moyens de remboursement selon le paiement d’origine', () => {
    expect(refundMethodsFor('stripe')[0]).toBe('stripe');
    expect(refundMethodsFor('hpay')[0]).toBe('hpay');
    expect(refundMethodsFor('cash')[0]).toBe('manual_cash');
    expect(refundMethodsFor('moncash')).not.toContain('stripe');
  });
  it('libellés et erreurs', () => {
    expect(Object.keys(RETURN_STATUS_LABELS_FR)).toHaveLength(8);
    expect(OPEN_RETURN_STATUSES).toEqual(['requested', 'approved', 'in_transit', 'received']);
    expect(returnErrorFr('Refund only after the product is received (status approved)')).toMatch(/après réception/);
    expect(returnErrorFr('relation "return_requests" does not exist')).toMatch(/Migration/);
  });
});

describe('remboursements prestataires (désactivés par défaut)', () => {
  it('flag serveur : seulement "true" exact', () => {
    expect(providerRefundsEnabled(undefined)).toBe(false);
    expect(providerRefundsEnabled('')).toBe(false);
    expect(providerRefundsEnabled('1')).toBe(false);
    expect(providerRefundsEnabled('TRUE')).toBe(false);
    expect(providerRefundsEnabled('true')).toBe(true);
  });
  it('return-refund vérifie le flag AVANT tout appel Stripe / HPay', () => {
    const flag = refundFn.indexOf('providerRefundsEnabled(Deno.env.get("RETURNS_PROVIDER_REFUNDS_ENABLED"))');
    expect(flag).toBeGreaterThan(0);
    expect(refundFn.indexOf('await stripeRefund(')).toBeGreaterThan(flag);
    expect(refundFn.indexOf('await hpayRefund(')).toBeGreaterThan(flag);
    expect(refundFn).not.toMatch(/console\.(log|error)\([^)]*(KEY|SECRET|token)/i);
    expect(notifyFn).toContain('RETURNS_EMAILS_ENABLED');
  });
  it('Stripe : part proportionnelle du montant encaissé', () => {
    expect(stripeRefundCents(100, 200, 1530)).toBe(765);
    expect(stripeRefundCents(200, 200, 1530)).toBe(1530);
    expect(stripeRefundCents(0, 200, 1530)).toBe(0);
  });
  it('HPay : total seulement, sous 72 h', () => {
    const base = { paymentMethod: 'hpay', transactionId: 'x-1', refundHtg: 351, alreadyRefundedHtg: 0, orderTotalHtg: 351, now: new Date('2026-12-06T00:00:00Z') };
    expect(hpayRefundEligibility({ ...base, paidAt: '2026-12-05T01:58:00Z' })).toEqual({ ok: true });
    expect(hpayRefundEligibility({ ...base, paidAt: '2026-12-01T00:00:00Z' })).toEqual({ ok: false, reason: 'too_late' });
    expect(hpayRefundEligibility({ ...base, refundHtg: 100, paidAt: '2026-12-05T01:58:00Z' })).toEqual({ ok: false, reason: 'partial' });
    expect(hpayRefundEligibility({ ...base, paymentMethod: 'stripe', paidAt: '2026-12-05T01:58:00Z' })).toEqual({ ok: false, reason: 'not_hpay' });
  });
});

describe('choix de Philippe (2026-12-05)', () => {
  it('frais de taxi / livreur : au client, jamais remboursés, dits clairement', () => {
    expect(RETURN_SHIPPING_COST_NOTICE_FR).toMatch(/toujours à votre charge/);
    expect(RETURN_SHIPPING_COST_NOTICE_FR).toMatch(/jamais remboursés/);
    expect(readFileSync(new URL('../components/BuyerOrderReturns.tsx', import.meta.url), 'utf8')).toContain('RETURN_SHIPPING_COST_NOTICE_FR');
    expect(readFileSync(new URL('../components/ReturnTicket.tsx', import.meta.url), 'utf8')).toContain('RETURN_SHIPPING_COST_NOTICE_FR');
    const mail = buildReturnEmail({ kind: 'approved', rma: 'RET-ABC234', orderId: 'x', returnMethod: 'courier' });
    expect(mail.text).toContain('toujours à votre charge');
  });
  it('base : 7 jours, destination vendeur, pas de repli bureau, bureau vide', () => {
    expect(migration).toContain('window_days integer NOT NULL DEFAULT 7');
    expect(migration).toContain("default_destination text NOT NULL DEFAULT 'seller'");
    expect(migration).toContain('Seller pickup point missing');
    expect(migration).not.toMatch(/INSERT INTO public\.return_settings[^;]*office_address/);
  });
  it('message clair pour un vendeur sans point de retrait', () => {
    expect(returnErrorFr('Seller pickup point missing: the seller must set a pickup point before approving a return')).toMatch(/point de retrait/);
  });
});

describe('migration : garde-fous', () => {
  it('ne touche pas au trigger paid_out ni au statut des fiches', () => {
    expect(migration).not.toMatch(/DROP TRIGGER|guard_fulfillment_paid_out\s*\(/i);
    expect(migration).not.toMatch(/order_fulfillments\s+SET[^;]*\bstatus\s*=/i);
  });
  it('RLS activée et aucune écriture directe pour les clients', () => {
    for (const tb of ['return_requests', 'return_request_items', 'return_events', 'return_settings']) {
      expect(migration).toContain(`ALTER TABLE public.${tb} ENABLE ROW LEVEL SECURITY`);
    }
    expect(migration).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*TO authenticated/i);
  });
});

describe('e-mails (gabarits)', () => {
  it('approuvé : adresse, ticket, mode', () => {
    const m = buildReturnEmail({ kind: 'approved', rma: 'RET-ABC234', orderId: '00623478-6526-4120-9f5c-0f74bcbac172', buyerName: 'Jean',
      address: '12 rue Test, Pétion-Ville', addressLabel: 'Bureau Klirline', returnMethod: 'taxi', items: [{ name: 'Sac', quantity: 1 }] });
    expect(m.subject).toBe('Retour RET-ABC234 approuvé — KlirMarket');
    expect(m.text).toContain('Bureau Klirline — 12 rue Test, Pétion-Ville');
    expect(m.text).toContain('commande n° 00623478');
    expect(m.text).toContain('Sac × 1');
  });
  it('échappe le HTML', () => {
    const m = buildReturnEmail({ kind: 'rejected', rma: 'RET-ABC234', orderId: 'x', decisionNote: '<script>alert(1)</script>' });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
  });
  it('remboursé partiel avec montant', () => {
    const m = buildReturnEmail({ kind: 'refunded', rma: 'RET-ABC234', orderId: 'x', refundAmountHtg: 60, refundPartial: true, refundMethod: 'manual_wallet' });
    expect(m.text).toContain('partiellement remboursé : 60 HTG');
    expect(m.text).toContain('portefeuille mobile');
  });
  it('toutes les étapes ont un sujet', () => {
    for (const kind of ['requested', 'approved', 'rejected', 'received', 'refunded'] as const) {
      expect(buildReturnEmail({ kind, rma: 'RET-ABC234', orderId: 'x' }).subject).toMatch(/RET-ABC234/);
    }
  });
});
