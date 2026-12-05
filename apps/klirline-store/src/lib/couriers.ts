/** Accès livreur (KLI-9) : helpers purs + appels RPC. Aucun secret ici. */
import { supabase } from './supabase';
import type { FulfillmentStatus } from './commerce';
import { courierInvitePath, LIVREUR_PATH } from './routing';

export { LIVREUR_PATH };

export type CourierLinkStatus = 'invited' | 'active' | 'revoked';

export type SellerCourier = {
  id: string;
  seller_id: string;
  courier_id: string | null;
  /** Facultatif : une invitation par lien peut être créée sans e-mail. */
  email: string | null;
  display_name: string | null;
  phone: string | null;
  status: CourierLinkStatus;
  invited_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  invite_expires_at?: string | null;
  invite_used_at?: string | null;
};

export type CourierDeliveryItem = { name: string; quantity: number; barcode?: string | null };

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

/** Colis du tableau de bord livreur (get_courier_parcels). */
export type CourierParcel = CourierDelivery & {
  order_ref: string;
  seller_id: string;
  seller_phone: string | null;
  pickup_address: string | null;
  pickup_city: string | null;
  pickup_department: string | null;
  pickup_instructions: string | null;
  courier_picked_up_at: string | null;
};

export type CourierSellerInfo = {
  link_id: string;
  seller_id: string;
  seller_name: string;
  seller_phone: string | null;
  pickup_address: string | null;
  pickup_city: string | null;
  pickup_department: string | null;
  pickup_instructions: string | null;
  linked_at: string | null;
};

export type CourierInviteState = 'valid' | 'expired' | 'used' | 'revoked' | 'invalid' | 'rate_limited';
export type CourierInviteInfo = { state: CourierInviteState; seller_name?: string; expires_at?: string | null; mine?: boolean };
export type CourierAcceptResult = {
  state: 'accepted' | 'expired' | 'used' | 'revoked' | 'invalid' | 'rate_limited' | 'own';
  already?: boolean;
  seller_name?: string;
};
export type CreatedInvite = { link_id: string; token: string; expires_at: string };

export type CourierTab = 'deliver' | 'returns' | 'history';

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
  return (c.display_name ?? '').trim() || c.email || 'Livreur (invitation par lien)';
}

/** Ancien message (invitation par e-mail, sans lien). Conservé pour les liens créés avant KLI-12. */
export function courierInviteMessage(sellerName: string, origin: string, email: string): string {
  const base = origin.replace(/\/$/, '');
  return `Bonjour, ${sellerName || 'votre vendeur'} vous ajoute comme livreur sur Klirline. `
    + `Créez votre compte (ou connectez-vous) avec l’e-mail ${email}, confirmez-le, puis ouvrez ${base}${LIVREUR_PATH} pour voir vos livraisons.`;
}

/** Lien d'invitation : https://klirline.com/livreur/invitation/<jeton>. */
export function courierInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}${courierInvitePath(token)}`;
}

export function courierInviteLinkMessage(sellerName: string, url: string): string {
  return `Bonjour, ${sellerName || 'votre vendeur'} vous invite comme livreur sur Klirline. `
    + `Créez votre compte (ou connectez-vous) ici : ${url} — le lien est valable 7 jours et ne sert qu’une fois.`;
}

export function courierWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 8
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export type InviteDisplayStatus = 'pending' | 'expired' | 'active' | 'revoked';

/** État affiché au vendeur / à l'admin pour un lien livreur. */
export function inviteDisplayStatus(
  l: Pick<SellerCourier, 'status' | 'invite_expires_at'>, now: Date = new Date(),
): InviteDisplayStatus {
  if (l.status === 'active') return 'active';
  if (l.status === 'revoked') return 'revoked';
  if (l.invite_expires_at && new Date(l.invite_expires_at).getTime() > now.getTime()) return 'pending';
  // invitation créée avant KLI-12 (par e-mail, sans jeton) : reste « en attente »
  if (!l.invite_expires_at) return 'pending';
  return 'expired';
}

export const INVITE_STATUS_LABELS_FR: Record<InviteDisplayStatus, string> = {
  pending: 'Invitation en attente',
  expired: 'Invitation expirée',
  active: 'Actif',
  revoked: 'Retiré',
};

export function inviteExpiryLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - now.getTime();
  if (ms <= 0) return 'expirée';
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return `expire dans ${days} j`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  return `expire dans ${hours} h`;
}

export function inviteStateMessageFr(state: CourierInviteState | CourierAcceptResult['state']): string {
  switch (state) {
    case 'valid':
    case 'accepted': return '';
    case 'expired': return 'Ce lien d’invitation a expiré. Demandez un nouveau lien au vendeur.';
    case 'used': return 'Ce lien a déjà été utilisé. Demandez un nouveau lien au vendeur.';
    case 'revoked': return 'Cette invitation a été annulée par le vendeur.';
    case 'own': return 'Vous ne pouvez pas accepter votre propre invitation avec ce compte.';
    case 'rate_limited': return 'Trop de tentatives. Réessayez dans quelques minutes.';
    default: return 'Lien d’invitation invalide. Vérifiez le lien ou demandez-en un nouveau au vendeur.';
  }
}

// ---------------------------------------------------------------- tableau de bord
export function isSameLocalDay(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export type CourierCounters = { toPickUp: number; inProgress: number; deliveredToday: number; cashToCollect: number };

/** À récupérer = assigné, pas encore récupéré ; en cours = récupéré, pas livré ; Cash = espèces à encaisser sur les colis ouverts. */
export function courierCounters(parcels: CourierParcel[], now: Date = new Date()): CourierCounters {
  let toPickUp = 0, inProgress = 0, deliveredToday = 0, cashToCollect = 0;
  for (const p of parcels) {
    if (isOpenDelivery(p.fulfillment_status)) {
      if (p.courier_picked_up_at) inProgress++; else toPickUp++;
      if (needsCashCollection(p)) cashToCollect += Number(p.cash_to_collect) || 0;
    } else if (isSameLocalDay(p.delivered_at, now)) {
      deliveredToday++;
    }
  }
  return { toPickUp, inProgress, deliveredToday, cashToCollect };
}

export type ParcelFilter = { tab: Exclude<CourierTab, 'returns'>; sellerId?: string | null; query?: string };

function norm(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function filterParcels(parcels: CourierParcel[], f: ParcelFilter): CourierParcel[] {
  const q = norm(f.query).trim();
  return parcels.filter(p => {
    if ((f.tab === 'deliver') !== isOpenDelivery(p.fulfillment_status)) return false;
    if (f.sellerId && p.seller_id !== f.sellerId) return false;
    if (!q) return true;
    const hay = [
      p.order_ref, p.order_id, p.seller_name, p.shipping_full_name, p.shipping_phone, deliveryAddressLine(p),
      ...p.items.flatMap(i => [i.name, i.barcode]),
    ].map(norm).join(' ');
    return hay.includes(q);
  });
}

export type SellerGroup = { seller_id: string; seller_name: string; parcels: CourierParcel[]; first: CourierParcel };

export function groupParcelsBySeller(parcels: CourierParcel[]): SellerGroup[] {
  const map = new Map<string, SellerGroup>();
  for (const p of parcels) {
    const g = map.get(p.seller_id);
    if (g) g.parcels.push(p);
    else map.set(p.seller_id, { seller_id: p.seller_id, seller_name: p.seller_name, parcels: [p], first: p });
  }
  return [...map.values()];
}

export function pickupAddressLine(p: Pick<CourierParcel, 'pickup_address' | 'pickup_city' | 'pickup_department'>): string {
  return [p.pickup_address, p.pickup_city, p.pickup_department].map(s => (s ?? '').trim()).filter(Boolean).join(', ');
}

export function pickupMapsUrl(p: Pick<CourierParcel, 'pickup_address' | 'pickup_city' | 'pickup_department'>): string | null {
  const line = pickupAddressLine(p);
  return line ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${line}, Haïti`)}` : null;
}

/** Étape livreur d'un colis : assigné → récupéré chez le vendeur → livré. */
export function courierStep(p: Pick<CourierParcel, 'fulfillment_status' | 'courier_picked_up_at'>): 'assigned' | 'picked_up' | 'delivered' {
  if (!isOpenDelivery(p.fulfillment_status)) return 'delivered';
  return p.courier_picked_up_at ? 'picked_up' : 'assigned';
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
    [/Courier already active/i, 'Ce livreur est déjà actif pour votre boutique.'],
    [/Cannot pick up/i, 'Ce colis ne peut plus être marqué comme récupéré.'],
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
  /** Crée une invitation par lien (e-mail facultatif). Le jeton en clair n'est renvoyé QU'ICI. */
  createInvite: (email?: string, displayName?: string, phone?: string) =>
    rpc<CreatedInvite>('seller_create_courier_invite', {
      p_email: normalizeCourierEmail(email) || null,
      p_display_name: displayName?.trim() || null,
      p_phone: phone?.trim() || null,
    }),
  regenerateInvite: (linkId: string) => rpc<CreatedInvite>('seller_regenerate_courier_invite', { p_link_id: linkId }),
  /** Page publique : nom de la boutique + état du lien (aucune autre donnée). */
  getInvitation: (token: string) => rpc<CourierInviteInfo>('get_courier_invitation', { p_token: token }),
  acceptInvitation: (token: string) => rpc<CourierAcceptResult>('accept_courier_invitation', { p_token: token }),
  markPickedUp: (fulfillmentId: string) =>
    rpc<{ status: string; already: boolean; picked_up_at: string }>('courier_mark_picked_up', { p_fulfillment_id: fulfillmentId }),
  myParcels: async () => {
    const rows = await rpc<CourierParcel[]>('get_courier_parcels', { p_include_done: true });
    return (rows ?? []).map(r => ({ ...r, items: Array.isArray(r.items) ? r.items : [] }));
  },
  mySellers: async () => (await rpc<CourierSellerInfo[]>('get_courier_sellers')) ?? [],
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
      .select('id, seller_id, courier_id, email, display_name, phone, status, invited_at, accepted_at, revoked_at, invite_expires_at, invite_used_at')
      .order('created_at', { ascending: false });
    if (sellerId) q = q.eq('seller_id', sellerId);
    const { data, error } = await q;
    if (error) throw new Error(courierErrorFr(error.message));
    return (data ?? []) as SellerCourier[];
  },
};
