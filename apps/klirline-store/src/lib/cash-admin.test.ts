import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CASH_CANCEL_SUGGESTED_DAYS,
  canCancelCashOrder,
  cashOrderState,
  isCashOrderOverdue,
  isValidCashNote,
  summarizeCommissionsBySeller,
  totalCommissionDue,
  type CashCommissionRow,
} from './cash-admin';
import { FULFILLMENT_LABELS_FR } from './commerce';
import { buildCashCancelEmail, shortOrderCode } from '../../supabase/functions/_shared/cash-cancel-email.ts';

const DAY = 24 * 60 * 60 * 1000;

describe('cash admin helpers', () => {
  it('validates notes (>= 5 chars, trimmed)', () => {
    expect(isValidCashNote('')).toBe(false);
    expect(isValidCashNote('   abcd  ')).toBe(false);
    expect(isValidCashNote('abcde')).toBe(true);
    expect(isValidCashNote(null)).toBe(false);
  });

  it('derives cash order state', () => {
    expect(cashOrderState({ order_status: 'pending', cash_received_at: null })).toBe('awaiting');
    expect(cashOrderState({ order_status: 'completed', cash_received_at: '2026-12-04T00:00:00Z' })).toBe('received');
    expect(cashOrderState({ order_status: 'cancelled', cash_received_at: null })).toBe('cancelled');
    expect(cashOrderState({ order_status: 'failed', cash_received_at: null })).toBe('other');
  });

  it('only allows cancelling a pending, unpaid, undelivered cash order', () => {
    expect(canCancelCashOrder({ order_status: 'pending', cash_received_at: null, fulfillment_status: 'awaiting_cash' })).toBe(true);
    expect(canCancelCashOrder({ order_status: 'pending', cash_received_at: null, fulfillment_status: 'shipped' })).toBe(true);
    expect(canCancelCashOrder({ order_status: 'pending', cash_received_at: null, fulfillment_status: null })).toBe(true);
    expect(canCancelCashOrder({ order_status: 'pending', cash_received_at: null, fulfillment_status: 'delivered' })).toBe(false);
    expect(canCancelCashOrder({ order_status: 'completed', cash_received_at: 'x', fulfillment_status: 'delivered' })).toBe(false);
    expect(canCancelCashOrder({ order_status: 'cancelled', cash_received_at: null, fulfillment_status: 'cancelled' })).toBe(false);
  });

  it('flags overdue orders after the suggested delay, display only', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    const fresh = { order_status: 'pending', cash_received_at: null, created_at: new Date(now - 2 * DAY).toISOString() };
    const old = { ...fresh, created_at: new Date(now - CASH_CANCEL_SUGGESTED_DAYS * DAY - 1000).toISOString() };
    expect(CASH_CANCEL_SUGGESTED_DAYS).toBe(7);
    expect(isCashOrderOverdue(fresh, now)).toBe(false);
    expect(isCashOrderOverdue(old, now)).toBe(true);
    expect(isCashOrderOverdue({ ...old, order_status: 'cancelled' }, now)).toBe(false);
    expect(isCashOrderOverdue({ ...old, created_at: 'nope' }, now)).toBe(false);
  });

  it('summarizes commissions by seller, most due first', () => {
    const base = { commission_rate: 0.08, cash_received_at: null, commission_settled_at: null, commission_settled_by: null, commission_settled_note: null };
    const rows: CashCommissionRow[] = [
      { ...base, fulfillment_id: 'f1', order_id: 'o1', seller_id: 'A', seller_shop_name: 'Shop A', gross_amount: 1000, commission_amount: 80, commission_status: 'due' },
      { ...base, fulfillment_id: 'f2', order_id: 'o2', seller_id: 'A', seller_shop_name: null, gross_amount: 500, commission_amount: 40, commission_status: 'settled' },
      { ...base, fulfillment_id: 'f3', order_id: 'o3', seller_id: 'B', seller_shop_name: 'Shop B', gross_amount: 2500.5, commission_amount: 200.04, commission_status: 'due' },
      { ...base, fulfillment_id: 'f4', order_id: 'o4', seller_id: 'B', seller_shop_name: 'Shop B', gross_amount: 0.1, commission_amount: 0.01, commission_status: 'due' },
    ];
    const s = summarizeCommissionsBySeller(rows);
    expect(s.map(x => x.seller_id)).toEqual(['B', 'A']);
    expect(s[0]).toMatchObject({ due_amount: 200.05, settled_amount: 0, due_count: 2 });
    expect(s[1]).toMatchObject({ due_amount: 80, settled_amount: 40, due_count: 1, seller_shop_name: 'Shop A' });
    expect(totalCommissionDue(rows)).toBe(280.05);
    expect(totalCommissionDue([])).toBe(0);
  });

  it('has a French label for the cancelled fulfillment status', () => {
    expect(FULFILLMENT_LABELS_FR.cancelled).toBe('Annulée');
  });
});

describe('cash cancel e-mail', () => {
  it('builds a plain e-mail with order code, reason and no payment taken', () => {
    const m = buildCashCancelEmail({
      orderId: '00623478-aaaa-bbbb-cccc-1234567890ab',
      buyerName: 'Jean',
      shopName: 'Boutique Soleil',
      productNames: 'Riz 5 kg',
      totalHtg: 1500,
      reason: 'Client jamais venu',
      cancelledBy: 'seller',
    });
    expect(m.subject).toBe('Commande 00623478 annulée — KlirMarket');
    expect(m.text).toContain('Bonjour Jean,');
    expect(m.text).toContain('la boutique Boutique Soleil');
    expect(m.text).toContain('Motif : Client jamais venu');
    expect(m.text).toContain('1 500 HTG');
    expect(m.text).toContain('Aucun montant ne vous a été prélevé');
  });

  it('escapes HTML and falls back when fields are missing', () => {
    const m = buildCashCancelEmail({ orderId: 'abcdef12-0000', reason: '<script>x</script>', cancelledBy: 'admin' });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.text).toContain('Bonjour,');
    expect(m.text).toContain("l'équipe KlirMarket");
    expect(shortOrderCode('abcdef12-3456')).toBe('ABCDEF12');
  });
});

describe('cash admin migration safety', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261205010000_cash_admin_tools.sql', import.meta.url), 'utf8');

  it('views are security_invoker and filtered', () => {
    expect(sql).toMatch(/VIEW public\.cash_commissions\s+WITH \(security_invoker = true\)/);
    expect(sql).toMatch(/VIEW public\.cash_orders_admin\s+WITH \(security_invoker = true\)/);
    expect(sql).toMatch(/f\.seller_id = \(SELECT auth\.uid\(\)\) OR \(SELECT public\.is_admin\(\)\)/);
  });

  it('admin RPCs check is_admin and require a note', () => {
    for (const fn of ['admin_confirm_cash_received', 'admin_mark_commission_settled']) {
      const body = sql.slice(sql.indexOf(`FUNCTION public.${fn}(`));
      expect(body.slice(0, 1500)).toContain('NOT public.is_admin()');
      expect(body.slice(0, 1500)).toContain('length(v_note) < 5');
    }
  });

  it('never reads KYC data and never grants to anon', () => {
    expect(sql).not.toMatch(/vendor_applications\s+[a-z]+\s+ON|FROM public\.vendor_applications|JOIN public\.vendor_applications/);
    expect(sql).not.toMatch(/GRANT [^;]* TO [^;]*anon/);
  });
});
