import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle, Clock, Percent, RefreshCw, XCircle, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatHtg } from '../lib/commerce';
import {
  CASH_CANCEL_SUGGESTED_DAYS,
  CASH_STATE_LABELS_FR,
  canCancelCashOrder,
  cashOrderState,
  isCashOrderOverdue,
  isValidCashNote,
  summarizeCommissionsBySeller,
  totalCommissionDue,
  type CashCommissionRow,
  type CashOrderAdminRow,
  type CashOrderState,
} from '../lib/cash-admin';
import { CANCEL_EMAIL_LABELS_FR, cancelCashOrder } from '../lib/cash-orders-api';

type Filter = 'awaiting' | 'received' | 'cancelled' | 'all';

const STATE_STYLE: Record<CashOrderState, string> = {
  awaiting: 'bg-amber-100 text-amber-800',
  received: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-gray-100 text-gray-500',
  other: 'bg-slate-100 text-slate-700',
};

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleString('fr-FR') : '—');

export function AdminCashPanel() {
  const [orders, setOrders] = useState<CashOrderAdminRow[]>([]);
  const [commissions, setCommissions] = useState<CashCommissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [filter, setFilter] = useState<Filter>('awaiting');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [o, c] = await Promise.all([
      supabase.from('cash_orders_admin').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('cash_commissions').select('*').order('cash_received_at', { ascending: false }).limit(500),
    ]);
    if (o.error) setError(/does not exist|schema cache/i.test(o.error.message) ? 'Migration Cash admin non appliquée.' : o.error.message);
    else setOrders((o.data ?? []) as CashOrderAdminRow[]);
    if (!c.error) setCommissions((c.data ?? []) as CashCommissionRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const noteFor = (key: string) => notes[key] ?? '';
  const setNote = (key: string, v: string) => setNotes(n => ({ ...n, [key]: v }));

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const msg = await fn();
      if (msg) setInfo(msg);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmCash = (row: CashOrderAdminRow) => run(async () => {
    const note = noteFor(row.order_id).trim();
    if (!isValidCashNote(note)) throw new Error('Note obligatoire (5 caractères minimum) : qui a reçu les espèces, où, combien.');
    if (!window.confirm(`Confirmer la réception de ${formatHtg(Number(row.total))} en espèces pour la commande ${row.order_id.slice(0, 8).toUpperCase()} ?`)) return;
    const { error: err } = await supabase.rpc('admin_confirm_cash_received', { p_order_id: row.order_id, p_note: note });
    if (err) throw new Error(err.message);
    setNote(row.order_id, '');
    return 'Espèces confirmées.';
  });

  const cancelOrder = (row: CashOrderAdminRow) => run(async () => {
    const reason = noteFor(row.order_id).trim();
    if (!isValidCashNote(reason)) throw new Error('Motif obligatoire (5 caractères minimum), il sera envoyé à l’acheteur.');
    if (!window.confirm(`Annuler la commande ${row.order_id.slice(0, 8).toUpperCase()} ? L’acheteur sera prévenu par e-mail.`)) return;
    const r = await cancelCashOrder(row.order_id, reason);
    setNote(row.order_id, '');
    return `Commande annulée. ${CANCEL_EMAIL_LABELS_FR[r.email] ?? ''}`;
  });

  const settleCommission = (row: CashCommissionRow) => run(async () => {
    const key = `c:${row.fulfillment_id}`;
    const note = noteFor(key).trim();
    if (!isValidCashNote(note)) throw new Error('Note obligatoire (5 caractères minimum) : mode et référence du règlement.');
    if (!window.confirm(`Marquer la commission de ${formatHtg(Number(row.commission_amount))} comme réglée ?`)) return;
    const { error: err } = await supabase.rpc('admin_mark_commission_settled', { p_fulfillment_id: row.fulfillment_id, p_note: note });
    if (err) throw new Error(err.message);
    setNote(key, '');
    return 'Commission marquée réglée.';
  });

  const counts = useMemo(() => {
    const c = { awaiting: 0, received: 0, cancelled: 0, all: orders.length };
    for (const o of orders) {
      const s = cashOrderState(o);
      if (s === 'awaiting' || s === 'received' || s === 'cancelled') c[s] += 1;
    }
    return c;
  }, [orders]);

  const visible = orders.filter(o => filter === 'all' || cashOrderState(o) === filter);
  const sellers = useMemo(() => summarizeCommissionsBySeller(commissions), [commissions]);
  const totalDue = totalCommissionDue(commissions);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
        <p className="font-semibold flex items-center gap-2"><Banknote className="w-4 h-4" /> Commandes payées en espèces</p>
        <p className="text-xs mt-1">
          Le vendeur encaisse les espèces ; Klirline ne verse rien. La commission de 8 % est due par le vendeur.
          Une commande en attente depuis plus de {CASH_CANCEL_SUGGESTED_DAYS} jours est signalée : aucune annulation automatique.
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}
      {info && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm">{info}</div>}

      <section>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {(['awaiting', 'received', 'cancelled', 'all'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full border ${filter === f ? 'bg-brand text-white border-brand' : 'bg-white text-slate-700'}`}
            >
              {f === 'all' ? 'Toutes' : CASH_STATE_LABELS_FR[f]} ({counts[f]})
            </button>
          ))}
          <button onClick={load} className="ml-auto text-xs text-brand font-semibold flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Actualiser</button>
        </div>

        {visible.length === 0 ? (
          <div className="bg-white rounded-xl border py-12 text-center text-gray-500 text-sm">Aucune commande Cash dans cette liste.</div>
        ) : (
          <div className="space-y-3">
            {visible.map(row => {
              const state = cashOrderState(row);
              const overdue = isCashOrderOverdue(row);
              return (
                <div key={`${row.order_id}:${row.fulfillment_id ?? ''}`} data-testid="cash-order-row" className="bg-white rounded-xl border shadow-sm p-4">
                  <div className="flex flex-wrap justify-between gap-2 mb-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Commande {row.order_id.slice(0, 8).toUpperCase()} · {formatHtg(Number(row.total))}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {fmtDate(row.created_at)} · {row.delivery_method === 'pickup' ? 'Retrait en boutique' : 'Livraison'}
                        {row.seller_shop_name ? ` · ${row.seller_shop_name}` : ''}
                      </p>
                      <p className="text-xs text-gray-500">
                        Client : {row.shipping_full_name || '—'}{row.shipping_phone ? ` · ${row.shipping_phone}` : ''}{row.shipping_city ? ` · ${row.shipping_city}` : ''}
                      </p>
                      {row.product_names && <p className="text-xs text-gray-400">{row.product_names}</p>}
                    </div>
                    <div className="text-right space-y-1">
                      <span className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-full ${STATE_STYLE[state]}`}>
                        {state === 'awaiting' ? <Clock className="w-3 h-3 inline mr-1 -mt-0.5" /> : state === 'received' ? <CheckCircle className="w-3 h-3 inline mr-1 -mt-0.5" /> : <XCircle className="w-3 h-3 inline mr-1 -mt-0.5" />}
                        {CASH_STATE_LABELS_FR[state]}
                      </span>
                      {overdue && <p className="text-[11px] font-semibold text-red-600">+{CASH_CANCEL_SUGGESTED_DAYS} j : à relancer ou annuler</p>}
                      {row.commission_amount != null && state === 'received' && (
                        <p className="text-[11px] text-gray-500">Commission {formatHtg(Number(row.commission_amount))} · {row.commission_settled_at ? 'réglée' : 'due'}</p>
                      )}
                    </div>
                  </div>

                  {state === 'received' && (
                    <p className="text-xs text-gray-500">
                      Reçu le {fmtDate(row.cash_received_at)} par {row.cash_received_by ? `${row.cash_received_by.slice(0, 8)}…` : '—'}
                      {row.cash_received_note ? ` · « ${row.cash_received_note} »` : ''}
                    </p>
                  )}
                  {state === 'cancelled' && (
                    <p className="text-xs text-gray-500">
                      Annulée le {fmtDate(row.cancelled_at)} par {row.cancelled_by ? `${row.cancelled_by.slice(0, 8)}…` : '—'}
                      {row.cancel_reason ? ` · « ${row.cancel_reason} »` : ''}
                    </p>
                  )}

                  {state === 'awaiting' && (
                    <div className="flex flex-col sm:flex-row gap-2 mt-2">
                      <input
                        value={noteFor(row.order_id)}
                        onChange={e => setNote(row.order_id, e.target.value)}
                        placeholder="Note obligatoire (réception) ou motif d’annulation…"
                        maxLength={500}
                        className="flex-1 border rounded-lg px-3 py-2 text-sm"
                      />
                      <button
                        disabled={busy}
                        onClick={() => confirmCash(row)}
                        className="px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Confirmer les espèces reçues
                      </button>
                      {canCancelCashOrder(row) && (
                        <button
                          disabled={busy}
                          onClick={() => cancelOrder(row)}
                          className="px-3 py-2 text-xs font-semibold rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Annuler (jamais retirée)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2"><Percent className="w-4 h-4 text-brand" /> Commissions Cash dues par vendeur</h2>
          <span className="text-sm font-semibold text-slate-900">Total dû : {formatHtg(totalDue)}</span>
        </div>
        {sellers.length === 0 ? (
          <div className="bg-white rounded-xl border py-10 text-center text-gray-500 text-sm">Aucune commission Cash (aucune vente Cash encaissée).</div>
        ) : (
          <div className="space-y-3">
            {sellers.map(s => (
              <div key={s.seller_id} className="bg-white rounded-xl border shadow-sm p-4">
                <div className="flex flex-wrap justify-between gap-2 mb-2">
                  <p className="font-semibold text-slate-900">{s.seller_shop_name || `Vendeur ${s.seller_id.slice(0, 8)}…`}</p>
                  <p className="text-sm">
                    <span className="font-semibold text-red-700">Dû {formatHtg(s.due_amount)}</span>
                    <span className="text-gray-400"> · réglé {formatHtg(s.settled_amount)}</span>
                  </p>
                </div>
                <div className="divide-y">
                  {s.rows.map(r => (
                    <div key={r.fulfillment_id} className="py-2 flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="flex-1 text-xs text-gray-600">
                        Commande {r.order_id.slice(0, 8).toUpperCase()} · vente {formatHtg(Number(r.gross_amount))} · commission <b>{formatHtg(Number(r.commission_amount))}</b>
                        {' · '}{r.commission_status === 'settled'
                          ? <span className="text-emerald-700">réglée le {fmtDate(r.commission_settled_at)}{r.commission_settled_note ? ` (« ${r.commission_settled_note} »)` : ''}</span>
                          : <span className="text-red-700 font-semibold">due</span>}
                      </div>
                      {r.commission_status === 'due' && (
                        <div className="flex gap-2">
                          <input
                            value={noteFor(`c:${r.fulfillment_id}`)}
                            onChange={e => setNote(`c:${r.fulfillment_id}`, e.target.value)}
                            placeholder="Note : mode + référence"
                            maxLength={500}
                            className="border rounded-lg px-2 py-1.5 text-xs w-48"
                          />
                          <button
                            disabled={busy}
                            onClick={() => settleCommission(r)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-brand text-white hover:bg-brand-mid disabled:opacity-50"
                          >
                            Marquer commission réglée
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
