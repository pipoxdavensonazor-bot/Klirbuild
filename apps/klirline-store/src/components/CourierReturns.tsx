import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, Phone, RotateCcw } from 'lucide-react';
import { mapsUrl, telUrl } from '../lib/couriers';
import { uploadDeliverySignature } from '../lib/kyc-upload';
import { returnsApi, RETURN_STATUS_LABELS_FR, type CourierReturn } from '../lib/returns';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';

/** Espace livreur : colis retour à collecter chez le client (KLI-11, réutilise KLI-9). */
export function CourierReturns({ onCount }: { onCount?: (n: number) => void } = {}) {
  const [rows, setRows] = useState<CourierReturn[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await returnsApi.courierReturns();
      setRows(list);
      onCount?.(list.filter(r => r.status === 'approved').length);
    } catch { setRows([]); onCount?.(0); }
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  if (!rows.length) {
    return (
      <div className="bg-white rounded-2xl border p-6 text-center text-sm text-gray-600" data-testid="courier-returns-empty">
        <p className="font-semibold text-slate-900">Aucun retour à collecter</p>
        <p>Quand un vendeur vous assigne la collecte d’un retour chez un client, il apparaît ici.</p>
      </div>
    );
  }
  const active = rows.find(r => r.return_id === activeId);

  return (
    <div className="space-y-3" data-testid="courier-returns">
      <h2 className="text-sm font-semibold text-gray-700 pt-2 flex items-center gap-1.5"><RotateCcw className="w-4 h-4" /> Retours à collecter ({rows.filter(r => r.status === 'approved').length})</h2>
      {active ? (
        <PickupForm row={active} onDone={async () => { setActiveId(null); await load(); }} onBack={() => setActiveId(null)} />
      ) : rows.map(r => (
        <button key={r.return_id} type="button" onClick={() => r.status === 'approved' && setActiveId(r.return_id)}
          className="w-full text-left bg-white rounded-2xl border p-4">
          <div className="flex justify-between gap-2">
            <p className="font-semibold text-slate-900">{r.buyer_name || 'Client'} · <span className="font-mono">{r.rma}</span></p>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100">{RETURN_STATUS_LABELS_FR[r.status]}</span>
          </div>
          <p className="text-sm text-gray-700 mt-1 flex gap-1.5"><MapPin className="w-4 h-4 text-brand mt-0.5" />Chez : {[r.pickup_street, r.pickup_city, r.pickup_department].filter(Boolean).join(', ') || '—'}</p>
          <p className="text-xs text-gray-500 mt-1">À rapporter : {r.destination_label} — {r.destination_address}</p>
        </button>
      ))}
    </div>
  );
}

function PickupForm({ row, onDone, onBack }: { row: CourierReturn; onDone: () => Promise<void>; onBack: () => void }) {
  const sigRef = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(row.buyer_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tel = telUrl(row.buyer_phone);
  const maps = mapsUrl({ shipping_street: row.pickup_street, shipping_city: row.pickup_city, shipping_department: row.pickup_department });

  const confirm = async () => {
    setError('');
    if (name.trim().length < 2) { setError('Nom de la personne qui remet le colis.'); return; }
    if (!sigRef.current?.hasInk()) { setError('Faites signer le client.'); return; }
    setBusy(true);
    try {
      const file = await sigRef.current.toFile(`signature-retour-${row.rma}.png`);
      const path = await uploadDeliverySignature(file);
      await returnsApi.courierPickup(row.return_id, path, name);
      await onDone();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="bg-white rounded-2xl border p-4 space-y-3 text-sm">
      <button onClick={onBack} className="text-xs text-gray-500">← Retour</button>
      <p className="font-bold">Collecte du retour <span className="font-mono">{row.rma}</span></p>
      <p>{row.items.map(i => `${i.name} × ${i.quantity}`).join(', ')}</p>
      <p className="text-xs">Vérifiez que le n° <strong>{row.rma}</strong> est collé sur le colis.</p>
      <div className="flex gap-2">
        {tel && <a href={tel} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"><Phone className="w-3.5 h-3.5" /> Appeler</a>}
        {maps && <a href={maps} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold"><MapPin className="w-3.5 h-3.5" /> Itinéraire</a>}
      </div>
      <input value={name} onChange={e => setName(e.target.value)} placeholder="Nom de la personne" className="w-full border rounded-lg px-3 py-2" />
      <SignaturePad ref={sigRef} disabled={busy} />
      <p className="text-xs text-gray-500">À rapporter : {row.destination_label} — {row.destination_address}{row.destination_phone ? ` · ${row.destination_phone}` : ''}</p>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button disabled={busy} onClick={confirm} className="w-full bg-brand text-white font-semibold rounded-lg py-2.5 disabled:opacity-50">{busy ? 'Envoi…' : 'Colis récupéré (signé)'}</button>
    </div>
  );
}
