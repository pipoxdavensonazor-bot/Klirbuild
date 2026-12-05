import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  courierCounters,
  courierDisplayName,
  courierInviteLinkMessage,
  courierInviteUrl,
  courierStep,
  courierWhatsAppUrl,
  filterParcels,
  groupParcelsBySeller,
  inviteDisplayStatus,
  inviteExpiryLabel,
  inviteStateMessageFr,
  pickupAddressLine,
  pickupMapsUrl,
  type CourierParcel,
} from './couriers';
import { courierInvitePath, isCourierInvitePath, isLivreurPath, parseCourierInviteToken } from './routing';

const TOKEN = 'a'.repeat(32) + 'b'.repeat(32);
const migration = readFileSync(new URL('../../supabase/migrations/20261205070000_courier_invitations.sql', import.meta.url), 'utf8');
const rollback = readFileSync(new URL('../../supabase/rollbacks/20261205070000_courier_invitations.rollback.sql', import.meta.url), 'utf8');

const NOW = new Date('2026-12-05T15:00:00');
function parcel(over: Partial<CourierParcel> = {}): CourierParcel {
  return {
    fulfillment_id: 'f1', order_id: '11111111-aaaa-bbbb-cccc-000000000001', order_ref: '11111111',
    fulfillment_status: 'paid', order_status: 'completed', payment_method: 'hpay', order_date: '2026-12-04T10:00:00Z',
    seller_id: 's1', seller_name: 'Boutique Un', seller_phone: '+50931111111',
    pickup_address: '12 rue du Test', pickup_city: 'Delmas', pickup_department: 'Ouest', pickup_instructions: 'Lun-Sam 9h-17h',
    shipping_full_name: 'Marie Client', shipping_phone: '+50900000001', shipping_street: '5 rue A', shipping_city: 'PV', shipping_department: 'Ouest',
    order_delivery_method: null, items: [{ name: 'Sac bleu', quantity: 2, barcode: 'KLM0123456789' }],
    gross_amount: 200, order_total: 250, cash_to_collect: 0, order_seller_count: 1, delivery_route: null, delivery_note: null,
    estimated_delivery_at: null, courier_assigned_at: '2026-12-05T08:00:00', courier_picked_up_at: null, delivered_at: null,
    client_signed_name: null, client_signed_at: null,
    ...over,
  };
}

describe('invitation link', () => {
  it('builds klirline.com/livreur/invitation/<token>', () => {
    expect(courierInvitePath(TOKEN)).toBe(`/livreur/invitation/${TOKEN}`);
    expect(courierInviteUrl('https://klirline.com/', TOKEN)).toBe(`https://klirline.com/livreur/invitation/${TOKEN}`);
  });

  it('parses only well-formed 64-hex tokens', () => {
    expect(parseCourierInviteToken(`/livreur/invitation/${TOKEN}`)).toBe(TOKEN);
    expect(parseCourierInviteToken(`/livreur/invitation/${TOKEN.toUpperCase()}`)).toBe(TOKEN);
    expect(parseCourierInviteToken('/livreur/invitation/abc')).toBeNull();
    expect(parseCourierInviteToken('/livreur')).toBeNull();
    expect(parseCourierInviteToken(`/autre/${TOKEN}`)).toBeNull();
  });

  it('routes invitation paths separately from /livreur', () => {
    expect(isCourierInvitePath(`/livreur/invitation/${TOKEN}`)).toBe(true);
    expect(isCourierInvitePath('/livreur/invitation/mauvais')).toBe(true);
    expect(isCourierInvitePath('/livreur')).toBe(false);
    expect(isLivreurPath(`/livreur/invitation/${TOKEN}`)).toBe(false);
  });

  it('shares the link by WhatsApp (with or without a phone number)', () => {
    const msg = courierInviteLinkMessage('Boutique Un', courierInviteUrl('https://klirline.com', TOKEN));
    expect(msg).toContain(`https://klirline.com/livreur/invitation/${TOKEN}`);
    expect(msg).toMatch(/7 jours/);
    expect(courierWhatsAppUrl('+509 3111-1111', msg)).toMatch(/^https:\/\/wa\.me\/50931111111\?text=/);
    expect(courierWhatsAppUrl(null, msg)).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });

  it('shows status and expiry', () => {
    const future = new Date(NOW.getTime() + 3 * 86_400_000 + 3_600_000).toISOString();
    const past = new Date(NOW.getTime() - 60_000).toISOString();
    expect(inviteDisplayStatus({ status: 'invited', invite_expires_at: future }, NOW)).toBe('pending');
    expect(inviteDisplayStatus({ status: 'invited', invite_expires_at: past }, NOW)).toBe('expired');
    expect(inviteDisplayStatus({ status: 'invited', invite_expires_at: null }, NOW)).toBe('pending');
    expect(inviteDisplayStatus({ status: 'active', invite_expires_at: past }, NOW)).toBe('active');
    expect(inviteDisplayStatus({ status: 'revoked', invite_expires_at: future }, NOW)).toBe('revoked');
    expect(inviteExpiryLabel(future, NOW)).toBe('expire dans 3 j');
    expect(inviteExpiryLabel(new Date(NOW.getTime() + 5 * 3_600_000).toISOString(), NOW)).toBe('expire dans 5 h');
    expect(inviteExpiryLabel(past, NOW)).toBe('expirée');
  });

  it('explains every invitation state in French', () => {
    expect(inviteStateMessageFr('expired')).toMatch(/expiré/);
    expect(inviteStateMessageFr('used')).toMatch(/déjà été utilisé/);
    expect(inviteStateMessageFr('revoked')).toMatch(/annulée/);
    expect(inviteStateMessageFr('invalid')).toMatch(/invalide/);
    expect(inviteStateMessageFr('rate_limited')).toMatch(/Trop de tentatives/);
    expect(inviteStateMessageFr('valid')).toBe('');
  });

  it('names a courier without e-mail', () => {
    expect(courierDisplayName({ display_name: 'Jean', email: null })).toBe('Jean');
    expect(courierDisplayName({ display_name: null, email: null })).toMatch(/invitation par lien/);
  });
});

describe('courier dashboard helpers', () => {
  const toPick = parcel({ fulfillment_id: 'a', payment_method: 'cash', order_status: 'pending', cash_to_collect: 250, fulfillment_status: 'awaiting_cash' });
  const moving = parcel({ fulfillment_id: 'b', fulfillment_status: 'shipped', courier_picked_up_at: '2026-12-05T09:00:00', seller_id: 's2', seller_name: 'Boutique Deux' });
  const today = parcel({ fulfillment_id: 'c', fulfillment_status: 'payout_ready', delivered_at: '2026-12-05T11:00:00', courier_picked_up_at: '2026-12-05T09:00:00' });
  const old = parcel({ fulfillment_id: 'd', fulfillment_status: 'delivered', delivered_at: '2026-12-01T11:00:00' });
  const all = [toPick, moving, today, old];

  it('computes the four counters', () => {
    expect(courierCounters(all, NOW)).toEqual({ toPickUp: 1, inProgress: 1, deliveredToday: 1, cashToCollect: 250 });
    expect(courierCounters([], NOW)).toEqual({ toPickUp: 0, inProgress: 0, deliveredToday: 0, cashToCollect: 0 });
  });

  it('derives the courier step', () => {
    expect(courierStep(toPick)).toBe('assigned');
    expect(courierStep(moving)).toBe('picked_up');
    expect(courierStep(today)).toBe('delivered');
  });

  it('splits tabs and filters by seller and search (name, order, barcode)', () => {
    expect(filterParcels(all, { tab: 'deliver' }).map(p => p.fulfillment_id)).toEqual(['a', 'b']);
    expect(filterParcels(all, { tab: 'history' }).map(p => p.fulfillment_id)).toEqual(['c', 'd']);
    expect(filterParcels(all, { tab: 'deliver', sellerId: 's2' }).map(p => p.fulfillment_id)).toEqual(['b']);
    expect(filterParcels(all, { tab: 'deliver', query: 'marie' })).toHaveLength(2);
    expect(filterParcels(all, { tab: 'deliver', query: 'KLM0123456789' })).toHaveLength(2);
    expect(filterParcels(all, { tab: 'deliver', query: '  zzz ' })).toHaveLength(0);
    expect(filterParcels(all, { tab: 'deliver', query: 'sac' })).toHaveLength(2);
  });

  it('groups parcels by seller and builds the pickup address / Maps link', () => {
    const groups = groupParcelsBySeller(filterParcels(all, { tab: 'deliver' }));
    expect(groups.map(g => [g.seller_name, g.parcels.length])).toEqual([['Boutique Un', 1], ['Boutique Deux', 1]]);
    expect(pickupAddressLine(toPick)).toBe('12 rue du Test, Delmas, Ouest');
    expect(pickupMapsUrl(toPick)).toContain('google.com/maps');
    expect(pickupMapsUrl({ pickup_address: null, pickup_city: null, pickup_department: null })).toBeNull();
  });
});

describe('KLI-12 migration safety', () => {
  it('stores only a hash of the token, never the clear token', () => {
    expect(migration).toContain('invite_token_hash');
    expect(migration).toContain("sha256(convert_to(");
    expect(migration).toMatch(/GRANT SELECT \([^)]*\)\s+ON public\.seller_couriers TO authenticated/);
    const grant = migration.match(/GRANT SELECT \(([^)]*)\)\s+ON public\.seller_couriers/)?.[1] ?? '';
    expect(grant).not.toContain('invite_token_hash');
  });

  it('expires after 7 days, is single use and rate limited', () => {
    expect(migration).toContain("now() + interval '7 days'");
    expect(migration).toContain('invite_used_at');
    expect(migration).toContain("interval '10 minutes'");
    expect(migration).toMatch(/>= 20/);
    expect(migration).toContain('ALTER TABLE public.courier_invite_attempts ENABLE ROW LEVEL SECURITY');
  });

  it('only get_courier_invitation is open to anon; everything else is locked', () => {
    const anonGrants = [...migration.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]);
    expect(anonGrants).toEqual(['get_courier_invitation']);
    const fns = [...migration.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]);
    for (const fn of fns.filter(f => !f.startsWith('_') && f !== 'get_courier_invitation')) {
      expect(migration).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`));
    }
    expect(fns.length).toBeGreaterThan(8);
    expect((migration.match(/SET search_path = ''/g) ?? []).length).toBeGreaterThanOrEqual(fns.length);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\._courier_invite_hash/);
  });

  it('does not touch the paid_out guard or move a parcel to paid_out', () => {
    const code = migration.replace(/\/\*[\s\S]*?\*\//, '');
    expect(code).not.toMatch(/status\s*=\s*'paid_out'/);
    expect(code).not.toMatch(/THEN\s+'paid_out'/);
    expect(code).not.toMatch(/DISABLE\s+TRIGGER/i);
    expect(code).not.toMatch(/(DROP|CREATE OR REPLACE|ALTER)\s+TRIGGER/i);
    expect(code).not.toMatch(/guard_cash_fulfillment|order_fulfillments_paid_out_guard/);
  });

  it('rollback drops everything new and restores the KLI-9 functions', () => {
    for (const fn of ['get_courier_parcels', 'get_courier_sellers', 'courier_mark_picked_up', 'accept_courier_invitation',
      'get_courier_invitation', 'seller_regenerate_courier_invite', 'seller_create_courier_invite']) {
      expect(rollback).toContain(`DROP FUNCTION IF EXISTS public.${fn}(`);
    }
    expect(rollback).toContain('DROP TABLE IF EXISTS public.courier_invite_attempts');
    expect(rollback).toContain('DROP COLUMN IF EXISTS courier_picked_up_at');
    expect(rollback).toContain('ALTER COLUMN email SET NOT NULL');
    expect(rollback).toContain('CREATE OR REPLACE FUNCTION public.seller_revoke_courier');
    expect(rollback).toContain('CREATE OR REPLACE FUNCTION public.seller_assign_courier');
    expect(rollback).toMatch(/^BEGIN;/m);
    expect(rollback).toMatch(/COMMIT;\s*$/);
  });
});
