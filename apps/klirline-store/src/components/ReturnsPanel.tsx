import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, RefreshCw, ScanLine, CheckCircle, XCircle, Truck, Banknote, History, AlertTriangle, Settings, Ticket } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatHtg } from '../lib/commerce';
import { couriersApi, courierDisplayName, type SellerCourier } from '../lib/couriers';
import {
  REFUND_METHOD_LABELS_FR, RETURN_CONDITION_LABELS_FR, RETURN_EVENT_LABELS_FR, RETURN_METHOD_LABELS_FR,
  RETURN_REASON_LABELS_FR, RETURN_STATUS_LABELS_FR, RETURN_STATUS_STYLE, availableReturnActions, conditionNeedsNote,
  isValidRma, normalizeRma, refundMethodsFor, resolveReturnPhotoUrl, returnsApi, splitRefund,
  type ManualRefundMethod, type RefundMethod, type ReturnCondition, type ReturnRequest, type ReturnSettings, type ReturnStatus,
} from '../lib/returns';
import { ReturnTicket } from './ReturnTicket';

type Mode = 'seller' | 'admin';
type Filter = ReturnStatus | 'open' | 'all';
type FulfillmentInfo = { status: string; commission_rate: number; net_amount: number; commission_settled_at: string | null };
type Row = ReturnRequest & { order_fulfillments?: FulfillmentInfo | null };

const FILTERS: [Filter, string][] = [
  ['open', 'En cours'], ['requested', 'À décider'], ['approved', 'Approuvés'], ['in_transit', 'En route'],
  ['received', 'À rembourser'], ['refunded', 'Remboursés'], ['rejected', 'Refusés'], ['all', 'Tous'],
];

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('fr-FR') : '—');

/** Retours côté vendeur (sa boutique, RLS) ou admin (tout). */
export function ReturnsPanel({ mode }: { mode: Mode }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Filter>('open');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [scan, setScan] = useState('');
  const [sellerId, setSellerId] = useState<string | undefined>();
  const [hasPickup, setHasPickup] = useState(true);
  const scanRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      let uid: string | undefined;
      if (mode === 'seller') {
        const { data: { user } } = await supabase.auth.getUser();
        uid = user?.id;
        setSellerId(uid);
        if (uid) {
          const { data: pp } = await supabase.from('seller_pickup_points').select('address').eq('seller_id', uid).maybeSingle();
          setHasPickup(Boolean(pp?.address));
        }
      }
      let q = supabase.from('return_requests')
        .select('*, return_request_items(*), return_events(*), orders(payment_method, total, shipping_full_name, shipping_phone, status), order_fulfillments(status, commission_rate, net_amount, commission_settled_at)')
        .order('created_at', { ascending: false }).limit(200);
      if (uid) q = q.eq('seller_id', uid);
      if (filter === 'open') q = q.in('status', ['requested', 'approved', 'in_transit', 'received']);
      else if (filter === 'refunded') q = q.in('status', ['refunded', 'refund_partial']);
      else if (filter !== 'all') q = q.eq('status', filter);
      if (search.trim()) q = q.ilike('rma', `%${normalizeRma(search).replace(/^RET-?/, '')}%`);
      const { data, error: err } = await q;
      if (err) throw new Error(/does not exist|schema cache/i.test(err.message) ? 'Migration retours non appliquée.' : err.message);
      setRows((data ?? []) as Row[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [mode, filter, search]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true); setError(''); setInfo('');
    try { const m = await fn(); if (m) setInfo(m); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const onScan = () => {
    const rma = normalizeRma(scan);
    if (!isValidRma(rma)) { setError('Numéro de retour invalide (format RET-XXXXXX).'); return; }
    setSearch(rma); setFilter('all'); setScan('');
  };

  return (
    <div className="space-y-4" data-testid={`returns-panel-${mode}`}>
      {mode === 'admin' && <AdminReturnSettings />}
      <div className="bg-white rounded-xl border shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-slate-900 flex items-center gap-2"><RotateCcw className="w-5 h-5 text-brand" /> Retours {mode === 'seller' ? 'de ma boutique' : ''}</h2>
          <button onClick={load} className="ml-auto flex items-center gap-1 text-sm text-gray-500 hover:text-slate-900"><RefreshCw className="w-4 h-4" /> Actualiser</button>
        </div>
        <div className="flex gap-2">
          <div className="flex-1 flex items-center gap-2 border rounded-lg px-3">
            <ScanLine className="w-4 h-4 text-gray-400" />
            <input ref={scanRef} value={scan} onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && onScan()}
              placeholder="Scanner ou saisir le n° de retour (RET-…)" className="flex-1 py-2 text-sm outline-none" data-testid="rma-scan" />
          </div>
          <button onClick={onScan} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-900 text-white">Trouver</button>
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => { setFilter(k); if (k !== 'all') setSearch(''); }}
              className={`px-3 py-1 text-xs font-semibold rounded-full border ${filter === k ? 'bg-brand text-white border-brand' : 'text-gray-600'}`}>{label}</button>
          ))}
          {search && <button onClick={() => setSearch('')} className="px-3 py-1 text-xs rounded-full border border-amber-300 bg-amber-50">Recherche : {search} ✕</button>}
        </div>
      </div>
      {error && <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-2 text-sm"><AlertTriangle className="w-4 h-4" /> {error}</div>}
      {info && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-2 text-sm">{info}</div>}
      {loading ? (
        <p className="text-sm text-gray-500 py-8 text-center">Chargement…</p>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-xl border py-12 text-center text-gray-500 text-sm">Aucun retour.</div>
      ) : (
        rows.map(r => <ReturnCard key={r.id} r={r} mode={mode} busy={busy} run={run} sellerId={sellerId} missingPickup={mode === 'seller' && !hasPickup} onTicket={() => setTicketId(r.id)} />)
      )}
      {ticketId && <ReturnTicket returnId={ticketId} onClose={() => { setTicketId(null); load(); }} />}
    </div>
  );
}

function ReturnCard({ r, mode, busy, run, sellerId, onTicket, missingPickup }: {
  r: Row; mode: Mode; busy: boolean; sellerId?: string; onTicket: () => void; missingPickup?: boolean;
  run: (fn: () => Promise<string | void>) => Promise<void>;
}) {
  const actions = availableReturnActions(mode, r);
  const [note, setNote] = useState('');
  const [dest, setDest] = useState<'' | 'seller' | 'klirline'>('');
  const [condition, setCondition] = useState<ReturnCondition>('as_new');
  const [amount, setAmount] = useState<string>(String(r.refund_requested_amount ?? r.items_amount));
  const [method, setMethod] = useState<RefundMethod>(refundMethodsFor(r.orders?.payment_method)[0]);
  const [reference, setReference] = useState('');
  const [couriers, setCouriers] = useState<SellerCourier[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const f = r.order_fulfillments;
  const amt = Math.round(Number(amount.replace(',', '.')) * 100) / 100;
  const split = splitRefund(Number.isFinite(amt) ? amt : 0, Number(f?.commission_rate ?? 0.08));

  useEffect(() => {
    if (!actions.includes('assign_courier')) return;
    couriersApi.listLinks(mode === 'seller' ? sellerId : r.seller_id).then(l => setCouriers(l.filter(c => c.status === 'active' && c.courier_id))).catch(() => {});
  }, [r.id, r.seller_id, mode, sellerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const showPhotos = async () => setPhotoUrls((await Promise.all(r.photo_paths.map(resolveReturnPhotoUrl))).filter(Boolean) as string[]);

  return (
    <div className="bg-white rounded-xl border shadow-sm p-4 text-sm space-y-2" data-testid="return-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold font-mono text-slate-900">{r.rma}</p>
          <p className="text-xs text-gray-500">Commande {r.order_id.slice(0, 8).toUpperCase()} · {r.orders?.payment_method ?? '—'} · créé {fmt(r.created_at)}</p>
          <p className="text-xs text-gray-500">{r.orders?.shipping_full_name ?? 'Client'}{r.orders?.shipping_phone ? ` · ${r.orders.shipping_phone}` : ''}</p>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${RETURN_STATUS_STYLE[r.status]}`}>{RETURN_STATUS_LABELS_FR[r.status]}</span>
      </div>
      <p>{(r.return_request_items ?? []).map(i => `${i.product_name ?? 'Article'} × ${i.quantity}`).join(', ')} · <strong>{formatHtg(Number(r.items_amount))}</strong></p>
      <p className="text-xs"><strong>{RETURN_REASON_LABELS_FR[r.reason]}</strong> · {RETURN_METHOD_LABELS_FR[r.return_method]}</p>
      <p className="text-xs text-gray-700 whitespace-pre-line bg-slate-50 rounded p-2">{r.description}</p>
      <div className="flex flex-wrap gap-2 items-center">
        <button onClick={showPhotos} className="text-xs underline text-brand">Voir les {r.photo_paths.length} photo(s)</button>
        {photoUrls.map(u => <a key={u} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt="Photo du retour" className="w-14 h-14 object-cover rounded" /></a>)}
      </div>
      {r.return_address && <p className="text-xs">Retour à : <strong>{r.return_address_label}</strong>, {r.return_address}</p>}
      {Object.keys(r.shipping_details ?? {}).length > 0 && (
        <p className="text-xs text-indigo-700">Envoi : {Object.entries(r.shipping_details).map(([k, v]) => `${k.replace('taxi_', '')} ${v}`).join(' · ')}</p>
      )}
      {r.pickup_signed_name && <p className="text-xs text-indigo-700">Remis au livreur le {fmt(r.picked_up_at)} · signé par {r.pickup_signed_name}</p>}
      {r.received_at && <p className="text-xs text-violet-700">Reçu le {fmt(r.received_at)} · {r.received_condition ? RETURN_CONDITION_LABELS_FR[r.received_condition] : ''}{r.received_note ? ` · ${r.received_note}` : ''}</p>}
      {r.refund_requested_amount != null && r.status === 'received' && (
        <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">Proposition vendeur : {formatHtg(Number(r.refund_requested_amount))}{r.refund_request_note ? ` · ${r.refund_request_note}` : ''}</p>
      )}
      {r.refund_amount != null && (
        <p className="text-xs text-emerald-800">Remboursé {formatHtg(Number(r.refund_amount))} · {r.refund_method ? REFUND_METHOD_LABELS_FR[r.refund_method] : ''} · {fmt(r.refunded_at)}
          {r.refund_commission_amount != null && ` · commission −${formatHtg(Number(r.refund_commission_amount))}, vendeur −${formatHtg(Number(r.refund_net_amount))}`}</p>
      )}
      {r.seller_already_paid && <p className="text-xs text-red-700 font-semibold">⚠ Vendeur déjà versé : {formatHtg(Number(r.refund_net_amount ?? 0))} à récupérer auprès du vendeur.</p>}

      {/* ---- actions */}
      {actions.includes('ticket') && (
        <button onClick={onTicket} className="mr-2 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border"><Ticket className="w-3.5 h-3.5" /> Ticket</button>
      )}
      {actions.includes('approve') && (
        <div className="border-t pt-2 space-y-2">
          {missingPickup && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="missing-pickup">
              Vous n’avez pas encore de point de retrait : renseignez-le (onglet Livraisons › Point de retrait) avant d’approuver ce retour. Vous pouvez refuser sans point de retrait.
            </p>
          )}
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Motif (obligatoire pour refuser)" className="w-full border rounded-lg px-3 py-1.5 text-xs" />
          {mode === 'admin' && (
            <select value={dest} onChange={e => setDest(e.target.value as typeof dest)} className="border rounded-lg px-2 py-1.5 text-xs">
              <option value="">Adresse de retour : réglage par défaut</option>
              <option value="seller">Adresse du vendeur</option>
              <option value="klirline">Bureau Klirline</option>
            </select>
          )}
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => run(async () => { const x = await returnsApi.decide(r.id, true, note, dest || undefined); void returnsApi.notify(x.id, 'approved'); return `Retour ${x.rma} approuvé.`; })}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white disabled:opacity-50" ><CheckCircle className="w-3.5 h-3.5" /> Approuver</button>
            <button disabled={busy} onClick={() => run(async () => { const x = await returnsApi.decide(r.id, false, note); void returnsApi.notify(x.id, 'rejected'); return `Retour ${x.rma} refusé.`; })}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white disabled:opacity-50"><XCircle className="w-3.5 h-3.5" /> Refuser</button>
          </div>
        </div>
      )}
      {actions.includes('assign_courier') && (
        <div className="border-t pt-2 flex items-center gap-2 text-xs">
          <Truck className="w-4 h-4 text-gray-500" />
          <select disabled={busy} value={r.courier_id ?? ''} onChange={e => run(async () => { await returnsApi.assignCourier(r.id, e.target.value || null); return 'Livreur mis à jour.'; })} className="border rounded-lg px-2 py-1.5">
            <option value="">— Assigner un livreur pour la collecte —</option>
            {couriers.map(c => <option key={c.id} value={c.courier_id!}>{courierDisplayName(c)}</option>)}
          </select>
        </div>
      )}
      {actions.includes('receive') && (
        <div className="border-t pt-2 space-y-2">
          <p className="text-xs font-semibold">Réception du colis (vérifiez le n° {r.rma} sur le colis)</p>
          <div className="flex flex-wrap gap-2">
            <select value={condition} onChange={e => setCondition(e.target.value as ReturnCondition)} className="border rounded-lg px-2 py-1.5 text-xs">
              {(Object.keys(RETURN_CONDITION_LABELS_FR) as ReturnCondition[]).map(c => <option key={c} value={c}>{RETURN_CONDITION_LABELS_FR[c]}</option>)}
            </select>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder={conditionNeedsNote(condition) ? 'Note obligatoire' : 'Note (facultatif)'} className="flex-1 border rounded-lg px-3 py-1.5 text-xs" />
            <button disabled={busy} onClick={() => run(async () => { const x = await returnsApi.receive(r.rma, condition, note); void returnsApi.notify(x.id, 'received'); return `Colis ${x.rma} réceptionné.`; })}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-violet-600 text-white disabled:opacity-50">Confirmer la réception</button>
          </div>
        </div>
      )}
      {(actions.includes('propose_refund') || actions.includes('refund')) && (
        <div className="border-t pt-2 space-y-2">
          <p className="text-xs font-semibold flex items-center gap-1"><Banknote className="w-4 h-4" /> {mode === 'admin' ? 'Rembourser le client' : 'Proposer un remboursement (validé par l’admin)'}</p>
          <div className="flex flex-wrap gap-2">
            <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" className="w-28 border rounded-lg px-2 py-1.5 text-xs" aria-label="Montant HTG" />
            {mode === 'admin' && (
              <select value={method} onChange={e => setMethod(e.target.value as RefundMethod)} className="border rounded-lg px-2 py-1.5 text-xs">
                {refundMethodsFor(r.orders?.payment_method).map(m => <option key={m} value={m}>{REFUND_METHOD_LABELS_FR[m]}</option>)}
              </select>
            )}
            {mode === 'admin' && method.startsWith('manual') && (
              <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Référence (n° transaction…)" className="border rounded-lg px-2 py-1.5 text-xs" />
            )}
            <input value={note} onChange={e => setNote(e.target.value)} placeholder={mode === 'admin' ? 'Note obligatoire : qui, comment, quand' : 'Note'} className="flex-1 border rounded-lg px-3 py-1.5 text-xs" />
          </div>
          <p className="text-[11px] text-gray-500">Max {formatHtg(Number(r.items_amount))} (articles, hors livraison). Retiré au vendeur : {formatHtg(split.net)} · commission 8 % annulée : {formatHtg(split.commission)}.</p>
          {mode === 'admin' && f?.status === 'paid_out' && <p className="text-[11px] text-red-700 font-semibold">⚠ Ce vendeur a déjà été versé : le montant devra être récupéré auprès de lui.</p>}
          {mode === 'admin' && f?.commission_settled_at && <p className="text-[11px] text-amber-700">Commission déjà réglée par le vendeur : à lui rendre ou déduire.</p>}
          {mode === 'admin' && (method === 'stripe' || method === 'hpay') && (
            <p className="text-[11px] text-amber-700">Automatique : désactivé tant que le serveur n’est pas activé (aucun argent ne part en test). {method === 'hpay' && 'HPay : total de la commande seulement, sous 72 h.'}</p>
          )}
          <button disabled={busy} onClick={() => run(async () => {
            if (!(amt > 0)) throw new Error('Montant invalide.');
            if (mode === 'seller') { await returnsApi.proposeRefund(r.id, amt, note); return 'Proposition envoyée à l’admin.'; }
            if (!window.confirm(`Enregistrer un remboursement de ${formatHtg(amt)} (${REFUND_METHOD_LABELS_FR[method]}) pour ${r.rma} ?`)) return;
            if (method === 'stripe' || method === 'hpay') await returnsApi.providerRefund(r.id, amt, method, note);
            else await returnsApi.recordManualRefund(r.id, amt, method as ManualRefundMethod, reference, note);
            void returnsApi.notify(r.id, 'refunded');
            return `Remboursement ${r.rma} enregistré.`;
          })} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-brand text-white disabled:opacity-50">
            {mode === 'admin' ? 'Enregistrer le remboursement' : 'Proposer'}
          </button>
        </div>
      )}
      <button onClick={() => setShowLog(v => !v)} className="flex items-center gap-1 text-xs text-gray-500 hover:text-slate-900"><History className="w-3.5 h-3.5" /> Journal ({r.return_events?.length ?? 0})</button>
      {showLog && (
        <ul className="text-[11px] text-gray-600 border-l-2 pl-3 space-y-0.5">
          {[...(r.return_events ?? [])].sort((a, b) => a.id - b.id).map(e => (
            <li key={e.id}>{fmt(e.created_at)} · <strong>{RETURN_EVENT_LABELS_FR[e.action] ?? e.action}</strong> · {e.actor_role}{e.note ? ` · ${e.note}` : ''}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdminReturnSettings() {
  const [s, setS] = useState<ReturnSettings | null>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { returnsApi.settings().then(setS).catch(() => {}); }, []);
  if (!s) return null;
  const set = (k: keyof ReturnSettings, v: string | number) => setS({ ...s, [k]: v });
  return (
    <div className="bg-white rounded-xl border shadow-sm p-4 text-sm">
      <button onClick={() => setOpen(v => !v)} className="flex items-center gap-2 font-semibold text-slate-900">
        <Settings className="w-4 h-4" /> Réglages des retours · {s.window_days} jours · {s.office_address ? `bureau : ${s.office_address}` : 'adresse du bureau non renseignée'}
      </button>
      {open && (
        <div className="grid sm:grid-cols-2 gap-2 mt-3">
          <label className="text-xs">Délai (jours après livraison)
            <input type="number" min={1} max={90} value={s.window_days} onChange={e => set('window_days', Number(e.target.value))} className="w-full border rounded px-2 py-1.5" /></label>
          <label className="text-xs">Adresse de retour par défaut
            <select value={s.default_destination} onChange={e => set('default_destination', e.target.value)} className="w-full border rounded px-2 py-1.5">
              <option value="seller">Point de retrait du vendeur</option>
              <option value="klirline">Bureau Klirline</option>
            </select></label>
          <input placeholder="Nom (ex. Bureau Klirline)" value={s.office_label ?? ''} onChange={e => set('office_label', e.target.value)} className="border rounded px-2 py-1.5 text-xs" />
          <input placeholder="Adresse du bureau" value={s.office_address ?? ''} onChange={e => set('office_address', e.target.value)} className="border rounded px-2 py-1.5 text-xs" />
          <input placeholder="Ville" value={s.office_city ?? ''} onChange={e => set('office_city', e.target.value)} className="border rounded px-2 py-1.5 text-xs" />
          <input placeholder="Téléphone" value={s.office_phone ?? ''} onChange={e => set('office_phone', e.target.value)} className="border rounded px-2 py-1.5 text-xs" />
          <input placeholder="Horaires / instructions" value={s.office_instructions ?? ''} onChange={e => set('office_instructions', e.target.value)} className="sm:col-span-2 border rounded px-2 py-1.5 text-xs" />
          <button onClick={async () => { try { setS(await returnsApi.saveSettings(s)); setMsg('Enregistré.'); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } }}
            className="sm:col-span-2 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white">Enregistrer</button>
          {msg && <p className="sm:col-span-2 text-xs text-gray-600">{msg}</p>}
        </div>
      )}
    </div>
  );
}
