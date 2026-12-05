/** Outils admin / vendeur pour les commandes Cash (espèces). */

/** Délai proposé (non automatique) avant d'annuler une commande Cash jamais retirée. */
export const CASH_CANCEL_SUGGESTED_DAYS = 7;

/** Longueur minimale d'une note / d'un motif (aligné sur les RPC SQL). */
export const CASH_NOTE_MIN_LENGTH = 5;

export function isValidCashNote(note: string | null | undefined): boolean {
  return (note ?? '').trim().length >= CASH_NOTE_MIN_LENGTH;
}

export type CashOrderAdminRow = {
  order_id: string;
  created_at: string;
  order_status: string;
  total: number;
  shipping_fee: number;
  delivery_method: string;
  shipping_full_name: string | null;
  shipping_phone: string | null;
  shipping_city: string | null;
  shipping_department: string | null;
  cash_received_at: string | null;
  cash_received_by: string | null;
  cash_received_note: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  fulfillment_id: string | null;
  seller_id: string | null;
  fulfillment_status: string | null;
  commission_amount: number | null;
  commission_settled_at: string | null;
  seller_shop_name: string | null;
  product_names: string | null;
  buyer_contactable: boolean;
};

export type CashCommissionRow = {
  fulfillment_id: string;
  order_id: string;
  seller_id: string;
  seller_shop_name: string | null;
  gross_amount: number;
  commission_rate: number;
  commission_amount: number;
  cash_received_at: string | null;
  commission_status: 'due' | 'settled';
  commission_settled_at: string | null;
  commission_settled_by: string | null;
  commission_settled_note: string | null;
};

export type CashOrderState = 'awaiting' | 'received' | 'cancelled' | 'other';

export function cashOrderState(row: Pick<CashOrderAdminRow, 'order_status' | 'cash_received_at'>): CashOrderState {
  if (row.order_status === 'cancelled') return 'cancelled';
  if (row.order_status === 'completed' && row.cash_received_at) return 'received';
  if (row.order_status === 'pending') return 'awaiting';
  return 'other';
}

export const CASH_STATE_LABELS_FR: Record<CashOrderState, string> = {
  awaiting: 'En attente des espèces',
  received: 'Espèces reçues',
  cancelled: 'Annulée',
  other: 'Autre',
};

/** Annulable : en attente, espèces non reçues, fiche vendeur pas encore livrée. */
export function canCancelCashOrder(
  row: Pick<CashOrderAdminRow, 'order_status' | 'cash_received_at' | 'fulfillment_status'>,
): boolean {
  if (row.order_status !== 'pending' || row.cash_received_at) return false;
  return !row.fulfillment_status || ['awaiting_cash', 'paid', 'preparing', 'shipped'].includes(row.fulfillment_status);
}

/** En attente depuis plus que le délai proposé : à relancer ou annuler (affichage seulement). */
export function isCashOrderOverdue(
  row: Pick<CashOrderAdminRow, 'order_status' | 'cash_received_at' | 'created_at'>,
  now = Date.now(),
  days = CASH_CANCEL_SUGGESTED_DAYS,
): boolean {
  if (cashOrderState(row) !== 'awaiting') return false;
  const t = new Date(row.created_at).getTime();
  if (!Number.isFinite(t)) return false;
  return now - t >= days * 24 * 60 * 60 * 1000;
}

export type SellerCommissionSummary = {
  seller_id: string;
  seller_shop_name: string | null;
  due_amount: number;
  settled_amount: number;
  due_count: number;
  rows: CashCommissionRow[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Regroupe les commissions par vendeur ; vendeurs avec le plus dû en premier. */
export function summarizeCommissionsBySeller(rows: CashCommissionRow[]): SellerCommissionSummary[] {
  const map = new Map<string, SellerCommissionSummary>();
  for (const r of rows) {
    const s = map.get(r.seller_id) ?? {
      seller_id: r.seller_id,
      seller_shop_name: r.seller_shop_name,
      due_amount: 0,
      settled_amount: 0,
      due_count: 0,
      rows: [],
    };
    const amt = Number(r.commission_amount) || 0;
    if (r.commission_status === 'settled') s.settled_amount = round2(s.settled_amount + amt);
    else { s.due_amount = round2(s.due_amount + amt); s.due_count += 1; }
    if (!s.seller_shop_name && r.seller_shop_name) s.seller_shop_name = r.seller_shop_name;
    s.rows.push(r);
    map.set(r.seller_id, s);
  }
  return [...map.values()].sort((a, b) => b.due_amount - a.due_amount);
}

export function totalCommissionDue(rows: CashCommissionRow[]): number {
  return round2(rows.filter(r => r.commission_status === 'due').reduce((s, r) => s + (Number(r.commission_amount) || 0), 0));
}
