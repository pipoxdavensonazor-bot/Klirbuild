import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Ticket, Send, XCircle, Camera, AlertTriangle } from 'lucide-react';
import { supabase, type OrderItem, type Product } from '../lib/supabase';
import { formatHtg } from '../lib/commerce';
import {
  RETURN_DESCRIPTION_MIN, RETURN_MAX_PHOTOS, RETURN_METHOD_LABELS_FR, RETURN_REASON_LABELS_FR, RETURN_SHIPPING_COST_NOTICE_FR, RETURN_STATUS_LABELS_FR,
  RETURN_STATUS_STYLE, RETURN_WINDOW_DAYS_DEFAULT, availableReturnActions, isReturnEligible, returnDeadline,
  returnableQuantity, returnsApi, uploadReturnPhoto, type ReturnMethod, type ReturnReason, type ReturnRequest,
} from '../lib/returns';
import { ReturnTicket } from './ReturnTicket';

type Item = OrderItem & { product: Product | null };
type Fulfillment = { id: string; seller_id: string; status: string; delivered_at: string | null };

/** Retours d'une commande, côté acheteur (Mes commandes). */
export function BuyerOrderReturns({ orderId, orderStatus, items }: { orderId: string; orderStatus: string; items: Item[] }) {
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [fulfillments, setFulfillments] = useState<Fulfillment[]>([]);
  const [windowDays, setWindowDays] = useState(RETURN_WINDOW_DAYS_DEFAULT);
  const [unavailable, setUnavailable] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, f, s] = await Promise.all([
        returnsApi.forOrders([orderId]),
        supabase.from('order_fulfillments').select('id, seller_id, status, delivered_at').eq('order_id', orderId),
        returnsApi.settings(),
      ]);
      setReturns(r);
      setFulfillments((f.data ?? []) as Fulfillment[]);
      if (s?.window_days) setWindowDays(s.window_days);
    } catch {
      setUnavailable(true); // migration pas encore appliquée : on n'affiche rien
    }
  }, [orderId]);

  useEffect(() => { load(); }, [load]);

  if (unavailable || orderStatus !== 'completed') return null;

  const sellerOf = (it: Item) => it.product?.seller_id ?? '';
  const eligibleItems = items.filter(it => {
    const f = fulfillments.find(x => x.seller_id === sellerOf(it));
    return f && isReturnEligible({ orderStatus, fulfillmentStatus: f.status, deliveredAt: f.delivered_at, windowDays })
      && returnableQuantity(it.quantity, it.id, returns) > 0;
  });
  const deliveredDates = fulfillments.map(f => returnDeadline(f.delivered_at, windowDays)).filter(Boolean) as Date[];
  const lastDeadline = deliveredDates.length ? new Date(Math.max(...deliveredDates.map(d => d.getTime()))) : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2" data-testid="buyer-returns">
      {returns.map(r => (
        <BuyerReturnCard key={r.id} r={r} busy={busy} onTicket={() => setTicketId(r.id)} run={run} />
      ))}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {eligibleItems.length > 0 ? (
        <button
          onClick={() => setFormOpen(true)}
          className="w-full flex items-center justify-center gap-2 border border-brand/30 text-brand font-semibold text-sm rounded-lg py-2 hover:bg-brand-50"
        >
          <RotateCcw className="w-4 h-4" /> Demander un retour / remboursement
        </button>
      ) : null}
      {eligibleItems.length > 0 && lastDeadline && (
        <p className="text-[11px] text-gray-500 text-center">Retour possible jusqu’au {lastDeadline.toLocaleDateString('fr-FR')} ({windowDays} jours après la livraison).</p>
      )}
      {formOpen && (
        <ReturnRequestForm
          orderId={orderId}
          items={eligibleItems}
          returns={returns}
          onClose={() => setFormOpen(false)}
          onCreated={async () => { setFormOpen(false); await load(); }}
        />
      )}
      {ticketId && <ReturnTicket returnId={ticketId} onClose={() => { setTicketId(null); load(); }} />}
    </div>
  );
}

function BuyerReturnCard({ r, busy, onTicket, run }: {
  r: ReturnRequest; busy: boolean; onTicket: () => void; run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const actions = availableReturnActions('buyer', r);
  const [sendOpen, setSendOpen] = useState(false);
  const [taxi, setTaxi] = useState({ taxi_driver: '', taxi_phone: '', taxi_plate: '', note: '' });

  return (
    <div className="border border-slate-200 rounded-lg px-3 py-2.5 text-xs text-slate-700 bg-white">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5 text-brand" /> Retour <span className="font-mono">{r.rma}</span></p>
        <span className={`px-2 py-0.5 rounded-full font-semibold ${RETURN_STATUS_STYLE[r.status]}`}>{RETURN_STATUS_LABELS_FR[r.status]}</span>
      </div>
      <p className="mt-1">{(r.return_request_items ?? []).map(i => `${i.product_name ?? 'Article'} × ${i.quantity}`).join(', ')} · {formatHtg(Number(r.items_amount))}</p>
      <p className="text-gray-500">{RETURN_REASON_LABELS_FR[r.reason]} · {RETURN_METHOD_LABELS_FR[r.return_method]}</p>
      {r.status === 'rejected' && r.decision_note && <p className="text-red-700 mt-1">Motif : {r.decision_note}</p>}
      {r.return_address && ['approved', 'in_transit'].includes(r.status) && (
        <p className="mt-1">À renvoyer : <strong>{r.return_address_label}</strong>, {r.return_address}</p>
      )}
      {r.status === 'approved' && r.return_method === 'courier' && <p className="mt-1 text-blue-700">Un livreur va vous contacter pour récupérer le colis.</p>}
      {(r.status === 'refunded' || r.status === 'refund_partial') && r.refund_amount != null && (
        <p className="mt-1 text-emerald-700 font-semibold">Remboursé : {formatHtg(Number(r.refund_amount))}</p>
      )}
      <div className="flex flex-wrap gap-2 mt-2">
        {actions.includes('ticket') && (
          <button onClick={onTicket} className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand text-white font-semibold"><Ticket className="w-3.5 h-3.5" /> Ticket de retour</button>
        )}
        {actions.includes('mark_sent') && (
          <button onClick={() => setSendOpen(v => !v)} className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 text-white font-semibold"><Send className="w-3.5 h-3.5" /> {r.return_method === 'taxi' ? 'J’ai envoyé le colis' : 'J’ai déposé le colis'}</button>
        )}
        {actions.includes('cancel') && (
          <button disabled={busy} onClick={() => window.confirm('Retirer cette demande de retour ?') && run(async () => { await returnsApi.cancel(r.id); })}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md border text-gray-600"><XCircle className="w-3.5 h-3.5" /> Retirer</button>
        )}
      </div>
      {sendOpen && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {r.return_method === 'taxi' && (<>
            <input className="border rounded px-2 py-1" placeholder="Nom du chauffeur" value={taxi.taxi_driver} onChange={e => setTaxi({ ...taxi, taxi_driver: e.target.value })} />
            <input className="border rounded px-2 py-1" placeholder="Téléphone du chauffeur" value={taxi.taxi_phone} onChange={e => setTaxi({ ...taxi, taxi_phone: e.target.value })} />
            <input className="border rounded px-2 py-1" placeholder="Plaque (facultatif)" value={taxi.taxi_plate} onChange={e => setTaxi({ ...taxi, taxi_plate: e.target.value })} />
          </>)}
          <input className="border rounded px-2 py-1 col-span-2" placeholder="Note (facultatif)" value={taxi.note} onChange={e => setTaxi({ ...taxi, note: e.target.value })} />
          <button disabled={busy} onClick={() => run(async () => { await returnsApi.markSent(r.id, taxi); setSendOpen(false); })}
            className="col-span-2 px-3 py-1.5 rounded-md bg-indigo-600 text-white font-semibold disabled:opacity-50">Confirmer l’envoi</button>
        </div>
      )}
    </div>
  );
}

function ReturnRequestForm({ orderId, items, returns, onClose, onCreated }: {
  orderId: string; items: Item[]; returns: ReturnRequest[]; onClose: () => void; onCreated: () => Promise<void>;
}) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<ReturnReason>('defective');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<ReturnMethod>('office_drop');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const selected = items.filter(it => (qty[it.id] ?? 0) > 0);
  const sellers = [...new Set(selected.map(it => it.product?.seller_id ?? ''))];

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setError('');
    try {
      const room = RETURN_MAX_PHOTOS - photos.length;
      const paths: string[] = [];
      for (const f of Array.from(files).slice(0, room)) paths.push(await uploadReturnPhoto(f));
      setPhotos(p => [...p, ...paths]);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  const submit = async () => {
    setError('');
    if (!selected.length) { setError('Choisissez au moins un article.'); return; }
    if (description.trim().length < RETURN_DESCRIPTION_MIN) { setError('Décrivez le problème (10 caractères minimum).'); return; }
    if (!photos.length) { setError('Ajoutez au moins une photo.'); return; }
    setBusy(true);
    try {
      // Une demande par vendeur (chaque boutique traite ses propres retours).
      for (const seller of sellers) {
        const r = await returnsApi.create({
          orderId,
          items: selected.filter(it => (it.product?.seller_id ?? '') === seller).map(it => ({ order_item_id: it.id, quantity: qty[it.id] })),
          reason, description, photoPaths: photos, method,
        });
        void returnsApi.notify(r.id, 'requested');
      }
      await onCreated();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center overflow-y-auto p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-5 space-y-4" data-testid="return-form">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 flex items-center gap-2"><RotateCcw className="w-5 h-5 text-brand" /> Retour / remboursement</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-slate-900"><XCircle className="w-5 h-5" /></button>
        </div>
        <div>
          <p className="text-sm font-semibold mb-1">Articles à retourner</p>
          {items.map(it => {
            const max = returnableQuantity(it.quantity, it.id, returns);
            return (
              <div key={it.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                <span className="truncate">{it.product?.name ?? 'Article'} <span className="text-gray-400">({formatHtg(it.price)})</span></span>
                <select className="border rounded px-2 py-1" value={qty[it.id] ?? 0} onChange={e => setQty({ ...qty, [it.id]: Number(e.target.value) })}>
                  {Array.from({ length: max + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            );
          })}
          {sellers.length > 1 && <p className="text-[11px] text-amber-700 mt-1">Articles de {sellers.length} boutiques : {sellers.length} demandes seront créées.</p>}
        </div>
        <div>
          <p className="text-sm font-semibold mb-1">Motif</p>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(RETURN_REASON_LABELS_FR) as ReturnReason[]).map(k => (
              <label key={k} className={`border rounded-lg px-2 py-1.5 text-xs cursor-pointer ${reason === k ? 'border-brand bg-brand-50' : ''}`}>
                <input type="radio" className="mr-1" checked={reason === k} onChange={() => setReason(k)} />{RETURN_REASON_LABELS_FR[k]}
              </label>
            ))}
          </div>
        </div>
        <textarea className="w-full border rounded-lg p-2 text-sm" rows={3} maxLength={2000} placeholder="Décrivez le problème…" value={description} onChange={e => setDescription(e.target.value)} />
        <div>
          <p className="text-sm font-semibold mb-1">Photos ({photos.length}/{RETURN_MAX_PHOTOS})</p>
          <label className={`flex items-center justify-center gap-2 border-2 border-dashed rounded-lg py-3 text-sm text-gray-600 ${photos.length >= RETURN_MAX_PHOTOS ? 'opacity-50' : 'cursor-pointer'}`}>
            <Camera className="w-4 h-4" /> Ajouter des photos
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" disabled={busy || photos.length >= RETURN_MAX_PHOTOS} onChange={e => addPhotos(e.target.files)} />
          </label>
        </div>
        <div>
          <p className="text-sm font-semibold mb-1">Comment renvoyer le colis ?</p>
          {(Object.keys(RETURN_METHOD_LABELS_FR) as ReturnMethod[]).map(k => (
            <label key={k} className={`block border rounded-lg px-3 py-2 text-sm mb-1.5 cursor-pointer ${method === k ? 'border-brand bg-brand-50' : ''}`}>
              <input type="radio" className="mr-2" checked={method === k} onChange={() => setMethod(k)} />{RETURN_METHOD_LABELS_FR[k]}
            </label>
          ))}
          <p className="text-[11px] text-gray-500">L’adresse de retour vous est donnée quand la demande est approuvée.</p>
          <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-1" data-testid="form-shipping-notice">{RETURN_SHIPPING_COST_NOTICE_FR}</p>
        </div>
        <p className="text-[11px] text-gray-500 flex gap-1"><AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> Le remboursement est fait après réception et vérification du produit.</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} onClick={submit} className="w-full bg-brand hover:bg-brand-mid text-white font-semibold rounded-lg py-2.5 disabled:opacity-50">
          {busy ? 'Envoi…' : 'Envoyer la demande'}
        </button>
      </div>
    </div>
  );
}
