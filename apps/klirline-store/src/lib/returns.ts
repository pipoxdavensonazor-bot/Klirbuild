/** Retours et remboursements (KLI-11) : helpers purs + appels RPC. Aucun secret ici. */
import { supabase } from './supabase';
import { splitRefund } from '../../supabase/functions/_shared/return-refund.ts';

export { splitRefund };

export type ReturnStatus =
  | 'requested' | 'approved' | 'rejected' | 'in_transit' | 'received' | 'refunded' | 'refund_partial' | 'cancelled';
export type ReturnReason = 'defective' | 'not_as_described' | 'not_satisfied' | 'other';
export type ReturnMethod = 'office_drop' | 'taxi' | 'courier';
export type ReturnCondition = 'as_new' | 'opened_ok' | 'damaged' | 'incomplete' | 'wrong_item';
export type ManualRefundMethod = 'manual_cash' | 'manual_transfer' | 'manual_wallet';
export type RefundMethod = ManualRefundMethod | 'stripe' | 'hpay';
export type ReturnActorRole = 'buyer' | 'seller' | 'admin';

export type ReturnItem = { id: number; order_item_id: string; product_id: string | null; product_name: string | null; quantity: number; unit_price: number };
export type ReturnEvent = { id: number; action: string; from_status: string | null; to_status: string | null; actor_role: string; note: string | null; created_at: string };

export type ReturnRequest = {
  id: string;
  rma: string;
  order_id: string;
  fulfillment_id: string | null;
  seller_id: string;
  buyer_id: string;
  status: ReturnStatus;
  reason: ReturnReason;
  description: string;
  photo_paths: string[];
  return_method: ReturnMethod;
  items_amount: number;
  decision_note: string | null;
  decided_at: string | null;
  destination: 'seller' | 'klirline' | null;
  return_address_label: string | null;
  return_address: string | null;
  return_address_phone: string | null;
  return_instructions: string | null;
  ticket_count: number;
  shipped_at: string | null;
  shipping_details: Record<string, string>;
  courier_id: string | null;
  picked_up_at: string | null;
  pickup_signed_name: string | null;
  pickup_signature_path: string | null;
  received_at: string | null;
  received_condition: ReturnCondition | null;
  received_note: string | null;
  refund_requested_amount: number | null;
  refund_request_note: string | null;
  refund_amount: number | null;
  refund_method: RefundMethod | null;
  refund_reference: string | null;
  refund_note: string | null;
  refunded_at: string | null;
  refund_commission_amount: number | null;
  refund_net_amount: number | null;
  seller_already_paid: boolean;
  created_at: string;
  updated_at: string;
  return_request_items?: ReturnItem[];
  return_events?: ReturnEvent[];
  orders?: { payment_method: string | null; total: number; shipping_full_name: string | null; shipping_phone: string | null; status: string } | null;
};

export type ReturnSettings = {
  window_days: number;
  default_destination: 'seller' | 'klirline';
  office_label: string | null;
  office_address: string | null;
  office_city: string | null;
  office_phone: string | null;
  office_instructions: string | null;
};

export type ReturnTicketData = {
  return_id: string;
  rma: string;
  order_id: string;
  status: ReturnStatus;
  return_method: ReturnMethod;
  reason: ReturnReason;
  buyer_name: string | null;
  buyer_phone: string | null;
  destination: 'seller' | 'klirline' | null;
  address_label: string | null;
  address: string | null;
  address_phone: string | null;
  instructions: string | null;
  ticket_count: number;
  generated_at: string;
  items: { name: string; quantity: number }[];
};

export type CourierReturn = {
  return_id: string; rma: string; status: ReturnStatus; seller_name: string;
  buyer_name: string | null; buyer_phone: string | null;
  pickup_street: string | null; pickup_city: string | null; pickup_department: string | null;
  destination_label: string | null; destination_address: string | null; destination_phone: string | null; instructions: string | null;
  items: { name: string; quantity: number }[]; courier_assigned_at: string | null; picked_up_at: string | null;
};

// ---------------------------------------------------------------- constantes / libellés
export const RETURN_WINDOW_DAYS_DEFAULT = 7;
/** Frais de taxi / livreur pour renvoyer le colis : toujours au client, jamais remboursés (choix de Philippe). */
export const RETURN_SHIPPING_COST_NOTICE_FR =
  'Les frais de taxi ou de livreur pour renvoyer le colis sont toujours à votre charge et ne sont jamais remboursés. Seul le prix des articles retournés est remboursé.';
export const RETURN_MAX_PHOTOS = 5;
export const RETURN_DESCRIPTION_MIN = 10;
export const RETURN_NOTE_MIN = 5;
export const RETURN_PHOTO_BUCKET = 'return-photos';

export const RETURN_STATUS_LABELS_FR: Record<ReturnStatus, string> = {
  requested: 'Demande envoyée',
  approved: 'Approuvé — à renvoyer',
  rejected: 'Refusé',
  in_transit: 'Colis en route',
  received: 'Colis reçu — remboursement en cours',
  refunded: 'Remboursé',
  refund_partial: 'Remboursé en partie',
  cancelled: 'Demande retirée',
};

export const RETURN_STATUS_STYLE: Record<ReturnStatus, string> = {
  requested: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800',
  rejected: 'bg-red-100 text-red-700',
  in_transit: 'bg-indigo-100 text-indigo-800',
  received: 'bg-violet-100 text-violet-800',
  refunded: 'bg-emerald-100 text-emerald-800',
  refund_partial: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-gray-100 text-gray-500',
};

export const RETURN_REASON_LABELS_FR: Record<ReturnReason, string> = {
  defective: 'Produit défectueux',
  not_as_described: 'Non conforme à la description',
  not_satisfied: 'Pas à la hauteur',
  other: 'Autre',
};

export const RETURN_METHOD_LABELS_FR: Record<ReturnMethod, string> = {
  office_drop: 'Je dépose le colis au bureau',
  taxi: 'J’envoie le colis par taxi',
  courier: 'Un livreur vient le chercher',
};

export const RETURN_CONDITION_LABELS_FR: Record<ReturnCondition, string> = {
  as_new: 'Comme neuf',
  opened_ok: 'Ouvert, en bon état',
  damaged: 'Abîmé',
  incomplete: 'Incomplet',
  wrong_item: 'Mauvais article',
};

export const REFUND_METHOD_LABELS_FR: Record<RefundMethod, string> = {
  manual_cash: 'Espèces (manuel)',
  manual_transfer: 'Virement (manuel)',
  manual_wallet: 'MonCash / NatCash / HPay (manuel)',
  stripe: 'Stripe (automatique)',
  hpay: 'HPay (automatique)',
};

export const RETURN_EVENT_LABELS_FR: Record<string, string> = {
  requested: 'Demande créée', approved: 'Approuvé', rejected: 'Refusé', cancelled: 'Demande retirée',
  ticket_generated: 'Ticket généré', courier_assigned: 'Livreur assigné', courier_unassigned: 'Livreur retiré',
  sent: 'Colis envoyé', picked_up: 'Colis remis au livreur', received: 'Colis reçu',
  refund_requested: 'Remboursement proposé', refunded: 'Remboursé', refund_partial: 'Remboursé en partie',
  seller_already_paid: '⚠ Vendeur déjà versé', commission_already_settled: '⚠ Commission déjà réglée',
  email_sent: 'E-mail envoyé', email_skipped: 'E-mail non envoyé', email_failed: 'E-mail en échec',
};

export const OPEN_RETURN_STATUSES: ReturnStatus[] = ['requested', 'approved', 'in_transit', 'received'];

// ---------------------------------------------------------------- règles (miroir des RPC SQL)
export function returnDeadline(deliveredAt: string | null | undefined, windowDays = RETURN_WINDOW_DAYS_DEFAULT): Date | null {
  if (!deliveredAt) return null;
  const d = new Date(deliveredAt);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + windowDays * 86_400_000);
}

/** Commande payée ; si livrée, dans le délai. Non livrée : demande possible (délai pas encore ouvert). */
export function isReturnEligible(args: {
  orderStatus: string;
  fulfillmentStatus?: string | null;
  deliveredAt?: string | null;
  windowDays?: number;
  now?: Date;
}): boolean {
  if (args.orderStatus !== 'completed') return false;
  if (args.fulfillmentStatus && ['cancelled', 'awaiting_cash'].includes(args.fulfillmentStatus)) return false;
  const deadline = returnDeadline(args.deliveredAt, args.windowDays);
  if (!deadline) return true;
  return (args.now ?? new Date()).getTime() <= deadline.getTime();
}

/** Quantité encore retournable d'une ligne de commande (les retours refusés / retirés ne comptent pas). */
export function returnableQuantity(
  orderedQty: number,
  orderItemId: string,
  returns: Pick<ReturnRequest, 'status' | 'return_request_items'>[],
): number {
  const used = returns
    .filter(r => r.status !== 'rejected' && r.status !== 'cancelled')
    .flatMap(r => r.return_request_items ?? [])
    .filter(i => i.order_item_id === orderItemId)
    .reduce((s, i) => s + i.quantity, 0);
  return Math.max(orderedQty - used, 0);
}

/** Normalise une saisie / un scan (« ret abc234 », « RETABC234 ») en RET-ABC234. */
export function normalizeRma(input: string | null | undefined): string {
  let v = (input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.startsWith('RET')) v = `RET-${v.slice(3)}`;
  return v;
}

export function isValidRma(input: string | null | undefined): boolean {
  return /^RET-[A-HJ-NP-Z2-9]{6}$/.test(normalizeRma(input));
}

export function conditionNeedsNote(c: ReturnCondition): boolean {
  return c === 'damaged' || c === 'incomplete' || c === 'wrong_item';
}

export function canRefund(r: Pick<ReturnRequest, 'status'>): boolean {
  return r.status === 'received';
}

export function returnItemsTotal(items: { quantity: number; unit_price: number }[]): number {
  return Math.round(items.reduce((s, i) => s + i.quantity * Number(i.unit_price), 0) * 100) / 100;
}

/** Actions proposées à l'écran selon le rôle (la base re-vérifie tout). */
export function availableReturnActions(role: ReturnActorRole, r: Pick<ReturnRequest, 'status' | 'return_method'>): string[] {
  const a: string[] = [];
  if (role === 'buyer') {
    if (['approved', 'in_transit', 'received'].includes(r.status)) a.push('ticket');
    if (r.status === 'approved' && r.return_method !== 'courier') a.push('mark_sent');
    if (r.status === 'requested' || r.status === 'approved') a.push('cancel');
    return a;
  }
  if (r.status === 'requested') a.push('approve', 'reject');
  if (r.status === 'approved' && r.return_method === 'courier') a.push('assign_courier');
  if (r.status === 'approved' || r.status === 'in_transit') a.push('receive');
  if (['approved', 'in_transit', 'received'].includes(r.status)) a.push('ticket');
  if (r.status === 'received') a.push(role === 'admin' ? 'refund' : 'propose_refund');
  return a;
}

/** Méthodes de remboursement proposées à l'admin selon le paiement d'origine. */
export function refundMethodsFor(paymentMethod: string | null | undefined): RefundMethod[] {
  const manual: RefundMethod[] = ['manual_transfer', 'manual_wallet', 'manual_cash'];
  if (paymentMethod === 'stripe') return ['stripe', ...manual];
  if (paymentMethod === 'hpay') return ['hpay', ...manual];
  if (paymentMethod === 'cash') return ['manual_cash', 'manual_wallet', 'manual_transfer'];
  return manual;
}

export function returnErrorFr(message: string | null | undefined): string {
  const m = message ?? '';
  const map: [RegExp, string][] = [
    [/Return window expired/i, 'Le délai de retour est dépassé.'],
    [/Order is not paid/i, 'Cette commande n’est pas payée : pas de retour possible.'],
    [/1 and 5 photos/i, 'Ajoutez entre 1 et 5 photos.'],
    [/Invalid photo/i, 'Une photo est invalide : renvoyez-la.'],
    [/Description must be/i, 'Décrivez le problème (10 caractères minimum).'],
    [/Quantity not returnable/i, 'Quantité trop élevée (déjà en retour ?).'],
    [/single seller/i, 'Une demande par vendeur : sélectionnez les articles d’une seule boutique.'],
    [/Seller pickup point missing/i, 'Ce vendeur n’a pas de point de retrait : il doit d’abord le renseigner (Tableau de bord › Livraisons › Point de retrait) avant d’approuver un retour.'],
    [/office address not configured/i, 'L’adresse du bureau Klirline n’est pas encore renseignée : choisissez l’adresse du vendeur.'],
    [/reason \(>= 5/i, 'Motif obligatoire (5 caractères minimum).'],
    [/note \(>= 5/i, 'Note obligatoire (5 caractères minimum).'],
    [/only after the product is received/i, 'Remboursement possible seulement après réception du produit.'],
    [/Invalid refund amount/i, 'Montant invalide (au plus le prix des articles retournés).'],
    [/exceeds the order total/i, 'Le total remboursé dépasserait le montant de la commande.'],
    [/Only manual refunds/i, 'Stripe / HPay passent par le remboursement automatique.'],
    [/not an active courier/i, 'Ce livreur n’est pas actif pour cette boutique.'],
    [/Admin only/i, 'Réservé à l’admin.'],
    [/not found/i, 'Retour introuvable.'],
    [/does not exist|schema cache/i, 'Migration retours non appliquée.'],
    [/already decided/i, 'Demande déjà traitée.'],
    [/Cannot receive/i, 'Ce retour ne peut pas être réceptionné (statut).'],
    [/Cannot cancel/i, 'La demande ne peut plus être retirée.'],
  ];
  for (const [re, fr] of map) if (re.test(m)) return fr;
  return m || 'Erreur inconnue';
}

// ---------------------------------------------------------------- appels
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) throw new Error(returnErrorFr(error.message));
  return data as T;
}

async function callFunction(name: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Session expirée, reconnectez-vous.');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

const RETURN_SELECT = '*, return_request_items(*), return_events(*), orders(payment_method, total, shipping_full_name, shipping_phone, status)';

export async function uploadReturnPhoto(file: File): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Connectez-vous pour envoyer des photos.');
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Photo JPG, PNG ou WebP seulement.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Photo trop lourde (5 Mo max).');
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${user.id}/return-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(RETURN_PHOTO_BUCKET).upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error(/bucket|not found|row-level/i.test(error.message) ? 'Stockage des retours non configuré (migration).' : error.message);
  return path;
}

export async function resolveReturnPhotoUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(RETURN_PHOTO_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

export const returnsApi = {
  settings: async (): Promise<ReturnSettings | null> => {
    const { data } = await supabase.from('return_settings').select('*').maybeSingle();
    return (data as ReturnSettings | null) ?? null;
  },
  forOrders: async (orderIds: string[]): Promise<ReturnRequest[]> => {
    if (!orderIds.length) return [];
    const { data, error } = await supabase.from('return_requests').select(RETURN_SELECT).in('order_id', orderIds).order('created_at', { ascending: false });
    if (error) throw new Error(returnErrorFr(error.message));
    return (data ?? []) as ReturnRequest[];
  },
  /** RLS : le vendeur ne reçoit que sa boutique, l'admin tout. */
  list: async (opts: { status?: ReturnStatus | 'open' | 'all'; rma?: string; sellerId?: string } = {}): Promise<ReturnRequest[]> => {
    let q = supabase.from('return_requests').select(RETURN_SELECT).order('created_at', { ascending: false }).limit(200);
    if (opts.sellerId) q = q.eq('seller_id', opts.sellerId);
    if (opts.status === 'open') q = q.in('status', OPEN_RETURN_STATUSES);
    else if (opts.status && opts.status !== 'all') q = q.eq('status', opts.status);
    if (opts.rma?.trim()) q = q.ilike('rma', `%${normalizeRma(opts.rma).replace(/^RET-?/, '')}%`);
    const { data, error } = await q;
    if (error) throw new Error(returnErrorFr(error.message));
    return (data ?? []) as ReturnRequest[];
  },
  create: (args: { orderId: string; items: { order_item_id: string; quantity: number }[]; reason: ReturnReason; description: string; photoPaths: string[]; method: ReturnMethod }) =>
    rpc<ReturnRequest>('buyer_create_return', {
      p_order_id: args.orderId, p_items: args.items, p_reason: args.reason,
      p_description: args.description.trim(), p_photo_paths: args.photoPaths, p_return_method: args.method,
    }),
  cancel: (id: string) => rpc<ReturnRequest>('buyer_cancel_return', { p_return_id: id }),
  decide: (id: string, approve: boolean, note?: string, destination?: 'seller' | 'klirline') =>
    rpc<ReturnRequest>('return_decide', { p_return_id: id, p_approve: approve, p_note: note?.trim() || null, p_destination: destination ?? null }),
  ticket: (id: string) => rpc<ReturnTicketData>('return_ticket', { p_return_id: id }),
  markSent: (id: string, details: Record<string, string>) => rpc<ReturnRequest>('buyer_mark_return_sent', { p_return_id: id, p_details: details }),
  assignCourier: (id: string, courierId: string | null) => rpc<ReturnRequest>('return_assign_courier', { p_return_id: id, p_courier_id: courierId }),
  courierReturns: async () => {
    const rows = await rpc<CourierReturn[]>('get_courier_returns');
    return (rows ?? []).map(r => ({ ...r, items: Array.isArray(r.items) ? r.items : [] }));
  },
  courierPickup: (id: string, signaturePath: string, signedName: string) =>
    rpc<ReturnRequest>('courier_confirm_return_pickup', { p_return_id: id, p_signature_path: signaturePath, p_signed_name: signedName.trim() }),
  receive: (rma: string, condition: ReturnCondition, note?: string) =>
    rpc<ReturnRequest>('return_confirm_received', { p_rma: normalizeRma(rma), p_condition: condition, p_note: note?.trim() || null }),
  proposeRefund: (id: string, amount: number, note?: string) =>
    rpc<ReturnRequest>('seller_request_return_refund', { p_return_id: id, p_amount: amount, p_note: note?.trim() || null }),
  recordManualRefund: (id: string, amount: number, method: ManualRefundMethod, reference: string, note: string) =>
    rpc<ReturnRequest>('admin_record_return_refund', { p_return_id: id, p_amount: amount, p_method: method, p_reference: reference.trim() || null, p_note: note.trim() }),
  saveSettings: (s: ReturnSettings) =>
    rpc<ReturnSettings>('admin_set_return_settings', {
      p_window_days: s.window_days, p_default_destination: s.default_destination, p_office_label: s.office_label,
      p_office_address: s.office_address, p_office_city: s.office_city, p_office_phone: s.office_phone, p_office_instructions: s.office_instructions,
    }),
  /** Remboursement Stripe / HPay : Edge Function return-refund (désactivée par défaut côté serveur). */
  providerRefund: async (id: string, amount: number, method: 'stripe' | 'hpay', note: string) => {
    const r = await callFunction('return-refund', { returnId: id, amount, method, note });
    if (!r.ok) {
      if (r.status === 404 && !r.data.error) throw new Error('Remboursement automatique non disponible (fonction non déployée) : faites un remboursement manuel.');
      throw new Error(String(r.data.message ?? r.data.error ?? `HTTP ${r.status}`));
    }
    return r.data;
  },
  /** E-mail acheteur (best effort, jamais bloquant). */
  notify: async (id: string, kind: 'requested' | 'approved' | 'rejected' | 'received' | 'refunded'): Promise<string> => {
    try {
      const r = await callFunction('return-notify', { returnId: id, kind });
      return r.ok ? String(r.data.email ?? 'unknown') : 'unavailable';
    } catch {
      return 'unavailable';
    }
  },
};
