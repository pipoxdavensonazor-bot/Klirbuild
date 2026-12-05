import { useRef, useState } from 'react';
import { Barcode, CalendarClock, Camera, CheckCircle, Loader2, MapPin, Package, PackageCheck, PenLine, Phone, Store } from 'lucide-react';
import { FULFILLMENT_LABELS_FR, formatHtg } from '../lib/commerce';
import {
  courierStep,
  couriersApi,
  deliveryAddressLine,
  isBlockedMultiSellerCash,
  isOpenDelivery,
  mapsUrl,
  needsCashCollection,
  pickupAddressLine,
  pickupMapsUrl,
  telUrl,
  type CourierParcel,
} from '../lib/couriers';
import { resolveDeliveryUrl, uploadDeliveryProof, uploadDeliverySignature } from '../lib/kyc-upload';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('fr-FR') : '—');

/** Frise : assigné → récupéré chez le vendeur → livré. */
export function CourierSteps({ row }: { row: Pick<CourierParcel, 'fulfillment_status' | 'courier_picked_up_at' | 'delivered_at' | 'courier_assigned_at'> }) {
  const step = courierStep(row);
  const items: Array<{ key: string; label: string; at: string | null; done: boolean }> = [
    { key: 'assigned', label: 'Assigné', at: row.courier_assigned_at, done: true },
    { key: 'picked_up', label: 'Récupéré chez le vendeur', at: row.courier_picked_up_at, done: step !== 'assigned' },
    { key: 'delivered', label: 'Livré', at: row.delivered_at, done: step === 'delivered' },
  ];
  return (
    <ol className="grid grid-cols-3 gap-1 text-[11px]" data-testid="courier-steps">
      {items.map(it => (
        <li key={it.key} className={`rounded-lg px-2 py-1.5 border ${it.done ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>
          <p className="font-semibold leading-tight">{it.done ? '✓ ' : ''}{it.label}</p>
          <p className="leading-tight">{it.at && it.done ? fmt(it.at) : '—'}</p>
        </li>
      ))}
    </ol>
  );
}

export function CourierParcelDetail({ row, onDone }: { row: CourierParcel; onDone: () => void | Promise<void> }) {
  const sigRef = useRef<SignaturePadHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [hasSig, setHasSig] = useState(false);
  const [signedName, setSignedName] = useState(row.shipping_full_name ?? '');
  const [note, setNote] = useState('');
  const [cashOk, setCashOk] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [pickedAt, setPickedAt] = useState<string | null>(row.courier_picked_up_at);
  const [pickBusy, setPickBusy] = useState(false);
  const open = isOpenDelivery(row.fulfillment_status);
  const pickedUp = Boolean(pickedAt);
  const cash = needsCashCollection(row);
  const blocked = isBlockedMultiSellerCash(row);
  const tel = telUrl(row.shipping_phone);
  const maps = mapsUrl(row);
  const sellerTel = telUrl(row.seller_phone);
  const pickupLine = pickupAddressLine(row);
  const pickupMaps = pickupMapsUrl(row);

  const markPickedUp = async () => {
    setError('');
    setPickBusy(true);
    try {
      const r = await couriersApi.markPickedUp(row.fulfillment_id);
      setPickedAt(r.picked_up_at);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action impossible');
    } finally {
      setPickBusy(false);
    }
  };

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const path = await uploadDeliveryProof(file);
      setPhotoPath(path);
      setPhotoPreview(await resolveDeliveryUrl(path));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échec envoi photo');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setError('');
    if (signedName.trim().length < 2) { setError('Indiquez le nom de la personne qui signe.'); return; }
    if (!photoPath) { setError('Photo de livraison obligatoire.'); return; }
    if (!sigRef.current?.hasInk()) { setError('Faites signer le client dans le cadre.'); return; }
    if (cash && !cashOk) { setError(`Encaissez ${formatHtg(Number(row.cash_to_collect))} et cochez la case.`); return; }
    setBusy(true);
    try {
      const sigFile = await sigRef.current.toFile(`signature-${row.fulfillment_id}.png`);
      const sigPath = await uploadDeliverySignature(sigFile);
      const r = await couriersApi.confirmDelivery({
        fulfillmentId: row.fulfillment_id,
        signaturePath: sigPath,
        signedName,
        photoPath,
        note,
        cashReceived: cash ? cashOk : false,
      });
      setSuccess(r.cash_confirmed ? 'Livraison validée et espèces enregistrées.' : 'Livraison validée.');
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Validation impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <CourierSteps row={{ ...row, courier_picked_up_at: pickedAt }} />

      <div className="bg-white rounded-2xl border p-4 space-y-2" data-testid="parcel-seller">
        <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><Store className="w-4 h-4 text-brand" /> À récupérer chez {row.seller_name}</p>
        <p className="text-sm text-gray-700 flex items-start gap-1.5">
          <MapPin className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
          {pickupLine || 'Adresse de retrait non renseignée : appelez le vendeur.'}
        </p>
        {row.pickup_instructions && <p className="text-xs text-gray-600 flex items-start gap-1.5"><CalendarClock className="w-3.5 h-3.5 mt-0.5" /> {row.pickup_instructions}</p>}
        <div className="grid grid-cols-2 gap-2">
          {sellerTel ? (
            <a href={sellerTel} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold text-brand">
              <Phone className="w-4 h-4" /> Appeler le vendeur
            </a>
          ) : <span className="py-2.5 text-center text-xs text-gray-400 border rounded-xl">Pas de téléphone vendeur</span>}
          {pickupMaps ? (
            <a href={pickupMaps} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold text-brand">
              <MapPin className="w-4 h-4" /> Itinéraire retrait
            </a>
          ) : <span className="py-2.5 text-center text-xs text-gray-400 border rounded-xl">Pas d’adresse de retrait</span>}
        </div>
        {open && !pickedUp && (
          <button type="button" disabled={pickBusy} onClick={markPickedUp} data-testid="mark-picked-up"
            className="w-full py-3 rounded-xl bg-brand text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
            {pickBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <PackageCheck className="w-5 h-5" />}
            J’ai récupéré le colis chez le vendeur
          </button>
        )}
        {pickedAt && <p className="text-xs text-emerald-700 font-semibold">✓ Récupéré le {fmt(pickedAt)}</p>}
      </div>

      <div className="bg-white rounded-2xl border p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-gray-500">Commande #{row.order_ref || row.order_id.slice(0, 8).toUpperCase()} · {fmt(row.order_date)}</p>
            <p className="text-lg font-semibold text-slate-900">{row.shipping_full_name || 'Client'}</p>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
            {FULFILLMENT_LABELS_FR[row.fulfillment_status] ?? row.fulfillment_status}
          </span>
        </div>
        <p className="text-sm text-gray-700 flex items-start gap-1.5">
          <MapPin className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
          {deliveryAddressLine(row) || 'Adresse non renseignée'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {tel ? (
            <a href={tel} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold text-brand">
              <Phone className="w-4 h-4" /> Appeler
            </a>
          ) : <span className="py-2.5 text-center text-xs text-gray-400 border rounded-xl">Pas de téléphone</span>}
          {maps ? (
            <a href={maps} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold text-brand">
              <MapPin className="w-4 h-4" /> Itinéraire
            </a>
          ) : <span className="py-2.5 text-center text-xs text-gray-400 border rounded-xl">Pas d’adresse</span>}
        </div>
        {row.shipping_phone && <p className="text-xs text-gray-500">Tél. {row.shipping_phone}</p>}
        {row.delivery_route && <p className="text-xs text-gray-600">Itinéraire vendeur : {row.delivery_route}</p>}
        {row.delivery_note && <p className="text-xs text-gray-600">Note : {row.delivery_note}</p>}
      </div>

      <div className="bg-white rounded-2xl border p-4">
        <p className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><Package className="w-4 h-4" /> Articles</p>
        <ul className="text-sm text-gray-700 space-y-1">
          {row.items.length === 0 ? <li className="text-gray-400">—</li> : row.items.map((it, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>
                {it.name}
                {it.barcode && <span className="block text-[11px] text-gray-500 font-mono flex items-center gap-1"><Barcode className="w-3 h-3" /> {it.barcode}</span>}
              </span>
              <span className="font-semibold">× {it.quantity}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-gray-600 flex justify-between"><span>Total de la commande</span><span className="font-semibold">{formatHtg(Number(row.order_total))}</span></p>
        {cash ? (
          <div className="mt-3 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <p className="text-xs text-emerald-800 uppercase font-semibold">À encaisser en espèces</p>
            <p className="text-2xl font-bold text-emerald-800">{formatHtg(Number(row.cash_to_collect))}</p>
          </div>
        ) : (
          <p className="mt-3 text-xs text-gray-500">
            {row.payment_method === 'cash' ? 'Espèces déjà reçues : rien à encaisser.' : 'Payé en ligne : rien à encaisser.'}
          </p>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">{error}</div>}
      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4" /> {success}
        </div>
      )}

      {!open ? (
        <div className="bg-white rounded-2xl border p-4 text-sm text-emerald-800 space-y-1">
          <p className="font-semibold flex items-center gap-1.5"><CheckCircle className="w-4 h-4" /> Livré</p>
          {row.delivered_at && <p>Le {new Date(row.delivered_at).toLocaleString('fr-FR')}</p>}
          {row.client_signed_name && <p>Signé par : <strong>{row.client_signed_name}</strong></p>}
        </div>
      ) : blocked ? (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-sm">
          Commande Cash avec plusieurs vendeurs : remettez le colis et encaissez comme convenu,
          la confirmation des espèces sera faite par Klirline. Contactez le vendeur.
        </div>
      ) : !pickedUp ? (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-sm" data-testid="pickup-first">
          Récupérez d’abord le colis chez le vendeur, puis appuyez sur « J’ai récupéré le colis » pour débloquer la remise au client.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><PenLine className="w-4 h-4" /> Remise au client</p>

          {photoPreview ? (
            <img src={photoPreview} alt="Photo de livraison" className="w-full h-40 object-cover rounded-xl border" />
          ) : (
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
              className="w-full border-2 border-dashed border-gray-300 rounded-xl py-4 text-sm text-gray-700 flex items-center justify-center gap-2">
              <Camera className="w-5 h-5 text-brand" /> Photo du colis (obligatoire)
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
            onChange={e => onPhoto(e.target.files?.[0] ?? null)} />

          <label className="block text-xs font-medium text-gray-600">
            Nom de la personne qui reçoit
            <input value={signedName} onChange={e => setSignedName(e.target.value)} maxLength={120}
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
          </label>

          <div>
            <p className="text-xs font-medium text-gray-600 mb-1">
              Signature du client {hasSig && <span className="text-emerald-600">· OK</span>}
            </p>
            <SignaturePad ref={sigRef} onChange={setHasSig} disabled={busy} />
            <button type="button" onClick={() => sigRef.current?.clear()} className="mt-1 text-xs text-brand font-semibold">
              Effacer la signature
            </button>
          </div>

          <label className="block text-xs font-medium text-gray-600">
            Note (facultatif)
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={500}
              placeholder="Ex. remis au gardien"
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
          </label>

          {cash && (
            <label className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-sm text-emerald-900">
              <input type="checkbox" checked={cashOk} onChange={e => setCashOk(e.target.checked)} className="mt-0.5 w-5 h-5" />
              J’ai reçu {formatHtg(Number(row.cash_to_collect))} en espèces du client.
            </label>
          )}

          <p className="text-[11px] text-gray-500">
            Heure enregistrée automatiquement à la validation : {new Date().toLocaleString('fr-FR')} (approx.).
          </p>

          <button type="button" disabled={busy || !hasSig || !photoPath || (cash && !cashOk)} onClick={confirm}
            className="w-full py-3.5 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
            Valider la livraison
          </button>
        </div>
      )}
    </div>
  );
}
