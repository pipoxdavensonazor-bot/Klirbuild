import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LIVREUR_PATH,
  courierDisplayName,
  courierErrorFr,
  courierInviteMessage,
  deliveryAddressLine,
  isBlockedMultiSellerCash,
  isOpenDelivery,
  isValidCourierEmail,
  mapsUrl,
  needsCashCollection,
  normalizeCourierEmail,
  telUrl,
} from './couriers';
import { isLivreurPath } from './routing';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261205030000_courier_access.sql', import.meta.url),
  'utf8',
);
const rollback = readFileSync(
  new URL('../../supabase/rollbacks/20261205030000_courier_access.rollback.sql', import.meta.url),
  'utf8',
);

describe('courier helpers', () => {
  it('normalizes and validates e-mails', () => {
    expect(normalizeCourierEmail('  Jean@Ex.COM ')).toBe('jean@ex.com');
    expect(isValidCourierEmail('jean@ex.com')).toBe(true);
    expect(isValidCourierEmail('jean@ex')).toBe(false);
    expect(isValidCourierEmail('')).toBe(false);
    expect(isValidCourierEmail(null)).toBe(false);
  });

  it('knows which deliveries are still open', () => {
    for (const s of ['awaiting_cash', 'paid', 'preparing', 'shipped']) expect(isOpenDelivery(s)).toBe(true);
    for (const s of ['delivered', 'payout_ready', 'paid_out', 'cancelled', 'disputed', null]) expect(isOpenDelivery(s)).toBe(false);
  });

  it('asks for cash only on pending cash orders', () => {
    expect(needsCashCollection({ payment_method: 'cash', order_status: 'pending', cash_to_collect: 250 })).toBe(true);
    expect(needsCashCollection({ payment_method: 'cash', order_status: 'completed', cash_to_collect: 0 })).toBe(false);
    expect(needsCashCollection({ payment_method: 'hpay', order_status: 'completed', cash_to_collect: 0 })).toBe(false);
  });

  it('blocks multi-seller cash orders for couriers', () => {
    expect(isBlockedMultiSellerCash({ payment_method: 'cash', order_status: 'pending', order_seller_count: 2 })).toBe(true);
    expect(isBlockedMultiSellerCash({ payment_method: 'cash', order_status: 'pending', order_seller_count: 1 })).toBe(false);
    expect(isBlockedMultiSellerCash({ payment_method: 'hpay', order_status: 'completed', order_seller_count: 3 })).toBe(false);
  });

  it('builds address, maps and tel links', () => {
    const d = { shipping_street: ' Rue 5 ', shipping_city: 'Delmas', shipping_department: null };
    expect(deliveryAddressLine(d)).toBe('Rue 5, Delmas');
    expect(mapsUrl(d)).toContain('google.com/maps/search');
    expect(mapsUrl({ shipping_street: null, shipping_city: '', shipping_department: null })).toBeNull();
    expect(telUrl('+509 3412-3456')).toBe('tel:+50934123456');
    expect(telUrl('12')).toBeNull();
  });

  it('formats names, invite message and errors', () => {
    expect(courierDisplayName({ display_name: ' ', email: 'a@b.co' })).toBe('a@b.co');
    expect(courierDisplayName({ display_name: 'Jean', email: 'a@b.co' })).toBe('Jean');
    const msg = courierInviteMessage('Boutique X', 'https://klirline.com/', 'a@b.co');
    expect(msg).toContain('https://klirline.com/livreur');
    expect(msg).toContain('a@b.co');
    expect(courierErrorFr('Cash must be collected before confirming delivery')).toMatch(/espèces/);
    expect(courierErrorFr('Could not find the function public.get_courier_deliveries')).toMatch(/migration/);
    expect(courierErrorFr('Forbidden')).toMatch(/refusé/);
    expect(courierErrorFr('Delivery photo is required')).toMatch(/Photo de livraison obligatoire/);
  });

  it('routes /livreur', () => {
    expect(LIVREUR_PATH).toBe('/livreur');
    expect(isLivreurPath('/livreur')).toBe(true);
    expect(isLivreurPath('/livreur/')).toBe(true);
    expect(isLivreurPath('/livreurs')).toBe(false);
  });
});

describe('courier migration safety', () => {
  it('moves to payout_ready (never paid_out) and requires a photo', () => {
    const confirm = migration.slice(migration.indexOf('FUNCTION public.courier_confirm_delivery'));
    const body = confirm.slice(0, confirm.indexOf('$$;'));
    expect(body).toContain("status = 'payout_ready'");
    expect(body).not.toMatch(/status\s*=\s*'paid_out'/);
    expect(body).toContain("'Delivery photo is required'");
  });

  it('keeps the paid_out guard untouched and has RLS on the new table', () => {
    expect(migration).not.toMatch(/(DROP|CREATE OR REPLACE|ALTER)\s+(TRIGGER|FUNCTION)[^;]*(guard_fulfillment_paid_out|paid_out_guard)/i);
    expect(migration).not.toMatch(/DISABLE\s+TRIGGER/i);
    expect(migration).toContain('ALTER TABLE public.seller_couriers ENABLE ROW LEVEL SECURITY');
    expect(migration).toMatch(/REVOKE ALL ON public\.seller_couriers FROM PUBLIC, anon, authenticated/);
  });

  it('locks every new function away from anon', () => {
    const fns = [...migration.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]);
    expect(fns.length).toBe(6);
    for (const fn of fns) {
      expect(migration).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`));
      expect(rollback).toContain(`DROP FUNCTION IF EXISTS public.${fn}(`);
    }
  });

  it('rollback removes table, columns and storage policy', () => {
    expect(rollback).toContain('DROP TABLE IF EXISTS public.seller_couriers');
    expect(rollback).toContain('DROP COLUMN IF EXISTS courier_id');
    expect(rollback).toContain('DROP POLICY IF EXISTS delivery_proofs_seller_select ON storage.objects');
  });
});
