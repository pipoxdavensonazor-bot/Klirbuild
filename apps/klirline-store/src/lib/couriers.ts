/** Accès livreur (KLI-9) : helpers purs + appels RPC. Aucun secret ici. */
import { supabase } from './supabase';
import type { FulfillmentStatus } from './commerce';
import { LIVREUR_PATH } from './routing';

export { LIVREUR_PATH };

export type CourierLinkStatus = 'invited' | 'active' | 'revoked';

export type SellerCourier = {
  id: string;
  seller_id: string;
  courier_id: string | null;
  email: string;
  display_name: string | null;
  phone: string | null;
  status: CourierLinkStatus;
  invited_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

export type CourierDeliveryItem = { name: string; quantity: number };

export type CourierDelivery = {
  fulfillment_id: string;
  order_id: string;
  fulfillment_status: FulfillmentStatus;
  order_status: string;
  payment_method: string | null;
  order_date: string;
  seller_name: string;
  shipping_full_name: string | null;
  shipping_phone: string | null;
  shipping_street: string | null;
  shipping_city: string | null;
  shipping_department: string | null;
  order_delivery_method: string | null;
  items: CourierDeliveryItem[];
  gross_amount: number;
  order_total: number;
  cash_to_collect: number;
  order_seller_count: number;
  delivery_route: string | null;
  delivery_note: string | null;
  estimated_delivery_at: string | null;
  courier_assigned_at: string | null;
  delivered_at: string | null;
  client_signed_name: string | null;
  client_signed_at: string | null;
};

export const COURIER_STATUS_LABELS_FR: Record<CourierLinkStatus, string> = {
  invited: 'Invité',
  active: 'Actif',
  revoked: 'Retiré',
};

const OPEN_STATUSES: FulfillmentStatus[] = ['awaiting_cash', 'paid', 'preparing', 'shipped'];

export function normalizeCourierEmail(input: string | null | undefined): string {
  return (input ?? '').trim().toLowerCase();
}

export function isValidCourierEmail(input: string | null | undefined): boolean {
  const e = normalizeCourierEmail(input);
  return e.length >= 6 && e.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
}

/** Fiche encore à livrer (le livreur peut la confirmer / le vendeur peut l'assigner). */
export function isOpenDelivery(status: string | null | undefined): boolean {
  return OPEN_STATUSES.includes(status as FulfillmentStatus);
}

/** Espèces à encaisser par le livreur avant de valider la remise. */
export function needsCashCollection(d: Pick<CourierDelivery, 'payment_method' | 'order_status' | 'cash_to_collect'>): boolean {
  return d.payment_method === 'cash' && d.order_status === 'pending' && Number(d.cash_to_collect) > 0;
}

/** Commande Cash multi-vendeurs : la confirmation des espèces reste à l'admin. */
export function isBlockedMultiSellerCash(d: Pick<CourierDelivery, 'payment_method' | 'order_status' | 'order_seller_count'>): boolean {
  return d.payment_method === 'cash' && d.order_status === 'pending' && Number(d.order_seller_count) > 1;
}

export function deliveryAddressLine(d: Pick<CourierDelivery, 'shipping_street' | 'shipping_city' | 'shipping_department'>): string {
  return [d.shipping_street, d.shipping_city, d.shipping_department]
    .map(s => (s ?? '').trim())
    .filter(Boolean)
    .join(', ');
}

export function mapsUrl(d: Pick<CourierDelivery, 'shipping_street' | 'shipping_city' | 'shipping_department'>): string | null {
  const line = deliveryAddressLine(d);
  if (!line) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${line}, Haïti`)}`;
}

export function telUrl(phone: string | null | undefined): string | null {
  const p = (phone ?? '').replace(/[^\d+]/g, '');
  return p.length >= 6 ? `tel:${p}` : null;
}

export function courierDisplayName(c: Pick<SellerCourier, 'display_name' | 'email'>): string {
  return (c.display_name ?? '').trim() || c.email;
}

export function courierInviteMessage(sellerName: string, origin: string, email: string): string {
  const base = origin.replace(/\/$/, '');
  return `Bonjour, ${sellerName || 'votre vendeur'} vous ajoute comme livreur sur Klirline. `
    + `Créez votre compte (ou connectez-vous) avec l’e-mail ${email}, confirmez-le, puis ouvrez ${base}${LIVREUR_PATH} pour voir vos livraisons.`;
}

/** Traduit les erreurs SQL des RPC livreur en français. */
export function courierErrorFr(message: string | null | undefined): string {
  const m = message ?? '';
  const table: Array<[RegExp, string]> = [
    [/function .* does not exist|schema cache|seller_couriers.*does not exist|Could not find the function/i,
      'Fonction livreur pas encore activée sur la base (migration KLI-9 non appliquée).'],
    [/approved sellers/i, 'Seuls les vendeurs approuvés peuvent ajouter des livreurs.'],
    [/invite yourself/i, 'Vous ne pouvez pas vous ajouter vous-même comme livreur.'],
    [/Invalid e-mail/i, 'Adresse e-mail invalide.'],
    [/Too many couriers/i, 'Maximum 50 livreurs par vendeur.'],
    [/not an active courier/i, 'Ce livreur n’est pas (ou plus) actif pour cette boutique.'],
    [/Cannot assign a courier/i, 'Cette livraison est terminée : impossible de changer de livreur.'],
    [/Cash must be collected/i, 'Encaissez les espèces et cochez la case avant de valider.'],
    [/Multi-seller cash order/i, 'Commande Cash avec plusieurs vendeurs : la confirmation des espèces est faite par Klirline.'],
    [/Signer name/i, 'Indiquez le nom de la personne qui signe.'],
    [/signature is required/i, 'Signature du client obligatoire.'],
    [/Delivery photo is required/i, 'Photo de livraison obligatoire.'],
    [/Invalid delivery photo/i, 'Photo de livraison invalide, reprenez-la.'],
    [/Cannot confirm delivery from status/i, 'Cette livraison ne peut plus être confirmée (statut déjà changé).'],
    [/not paid|not payable/i, 'Commande non payée : ne remettez pas le colis, contactez le vendeur.'],
    [/Forbidden|permission denied/i, 'Accès refusé pour cette livraison.'],
    [/Authentication required/i, 'Connectez-vous pour continuer.'],
  ];
  for (const [re, fr] of table) if (re.test(m)) return fr;
  return m || 'Erreur inconnue';
}

// ---------------------------------------------------------------- appels RPC
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) throw new Error(courierErrorFr(error.message));
  return data as T;
}

export const couriersApi = {
  invite: (email: string, displayName?: string, phone?: string) =>
    rpc<SellerCourier>('seller_invite_courier', {
      p_email: normalizeCourierEmail(email),
      p_display_name: displayName?.trim() || null,
      p_phone: phone?.trim() || null,
    }),
  revoke: (linkId: string) => rpc<SellerCourier>('seller_revoke_courier', { p_link_id: linkId }),
  assign: (fulfillmentId: string, courierId: string | null) =>
    rpc<unknown>('seller_assign_courier', { p_fulfillment_id: fulfillmentId, p_courier_id: courierId }),
  acceptInvites: () => rpc<number>('courier_accept_invites'),
  myDeliveries: async () => {
    const rows = await rpc<CourierDelivery[]>('get_courier_deliveries', { p_include_done: true });
    return (rows ?? []).map(r => ({ ...r, items: Array.isArray(r.items) ? r.items : [] }));
  },
  confirmDelivery: (args: {
    fulfillmentId: string;
    signaturePath: string;
    signedName: string;
    photoPath: string;
    note?: string | null;
    cashReceived?: boolean;
  }) =>
    rpc<{ status: string; already: boolean; cash_confirmed: boolean }>('courier_confirm_delivery', {
      p_fulfillment_id: args.fulfillmentId,
      p_signature_path: args.signaturePath,
      p_signed_name: args.signedName.trim(),
      p_photo_path: args.photoPath,
      p_note: args.note?.trim() || null,
      p_cash_received: Boolean(args.cashReceived),
    }),
  /** Liens visibles par RLS : ceux du vendeur connecté (ou tous pour l'admin). */
  listLinks: async (sellerId?: string) => {
    let q = supabase
      .from('seller_couriers')
      .select('id, seller_id, courier_id, email, display_name, phone, status, invited_at, accepted_at, revoked_at')
      .order('created_at', { ascending: false });
    if (sellerId) q = q.eq('seller_id', sellerId);
    const { data, error } = await q;
    if (error) throw new Error(courierErrorFr(error.message));
    return (data ?? []) as SellerCourier[];
  },
};
