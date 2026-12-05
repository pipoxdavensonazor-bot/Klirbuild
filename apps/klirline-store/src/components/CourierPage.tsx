import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Banknote, Camera, CheckCircle, ChevronRight, Loader2, MapPin, Package,
  PenLine, Phone, RefreshCw, Truck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { FULFILLMENT_LABELS_FR, formatHtg } from '../lib/commerce';
import {
  couriersApi,
  deliveryAddressLine,
  isBlockedMultiSellerCash,
  isOpenDelivery,
  mapsUrl,
  needsCashCollection,
  telUrl,
  type CourierDelivery,
} from '../lib/couriers';
import { resolveDeliveryUrl, uploadDeliveryProof, uploadDeliverySignature } from '../lib/kyc-upload';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import { CourierReturns } from './CourierReturns';

type Props = {
  onBack: () => void;
  onSignIn: () => void;
};

/** Espace livreur mobile : /livreur. Ne montre que les livraisons assignées au livreur connecté. */
export function CourierPage({ onBack, onSignIn }: Props) {
  const { user, loading: authLoading } = useAuth();
  const [rows, setRows] = useState<CourierDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const n = await couriersApi.acceptInvites();
      if (n > 0) setJoined(n);
      setRows(await couriersApi.myDeliveries());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const header = (
    <div className="bg-brand-dark text-white px-4 py-4 sticky top-0 z-10">
      <div className="max-w-lg mx-auto flex items-center gap-3">
        <button type="button" onClick={activeId ? () => setActiveId(null) : onBack} aria-label="Retour" className="p-1 -ml-1">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Truck className="w-5 h-5 text-accent" />
        <h1 className="font-semibold text-lg">Espace livreur</h1>
        {user && !activeId && (
          <button type="button" onClick={load} className="ml-auto p-1" aria-label="Actualiser">
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
    </div>
  );

  if (authLoading) {
    return <div className="min-h-screen bg-haiti-sand">{header}</div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-haiti-sand">
        {header}
        <div className="max-w-lg mx-auto p-4">
          <div className="bg-white rounded-2xl border p-6 text-center space-y-3">
            <p className="font-semibold text-slate-900">Connectez-vous pour voir vos livraisons</p>
            <p className="text-sm text-gray-600">
              Utilisez l’adresse e-mail que votre vendeur a enregistrée. Si vous n’avez pas encore de compte,
              créez-le avec cette adresse et confirmez-la.
            </p>
            <button type="button" onClick={onSignIn} className="w-full py-3 rounded-xl bg-brand text-white font-semibold">
              Se connecter / créer un compte
            </button>
          </div>
        </div>
      </div>
    );
  }

  const active = rows.find(r => r.fulfillment_id === activeId) ?? null;
  if (active) {
    return (
      <div className="min-h-screen bg-haiti-sand">
        {header}
        <div className="max-w-lg mx-auto p-4">
          <CourierDeliveryDetail
            row={active}
            onDone={async () => { await load(); }}
          />
        </div>
      </div>
    );
  }

  const open = rows.filter(r => isOpenDelivery(r.fulfillment_status));
  const done = rows.filter(r => !isOpenDelivery(r.fulfillment_status));

  return (
    <div className="min-h-screen bg-haiti-sand">
      {header}
      <div className="max-w-lg mx-auto p-4 space-y-4">
        {joined > 0 && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm">
            Vous êtes maintenant livreur pour {joined} boutique{joined > 1 ? 's' : ''}.
          </div>
        )}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">{error}</div>
        )}
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-brand" /></div>
        ) : rows.length === 0 && !error ? (
          <div className="bg-white rounded-2xl border p-6 text-center text-sm text-gray-600 space-y-2">
            <p className="font-semibold text-slate-900">Aucune livraison assignée</p>
            <p>
              Connecté avec <strong>{user.email}</strong>. Le vendeur doit vous ajouter avec cette adresse,
              puis vous assigner une livraison.
            </p>
          </div>
        ) : (
          <>
            <h2 className="text-sm font-semibold text-gray-700">À livrer ({open.length})</h2>
            {open.map(r => <DeliveryCard key={r.fulfillment_id} row={r} onOpen={() => setActiveId(r.fulfillment_id)} />)}
            {done.length > 0 && (
              <>
                <h2 className="text-sm font-semibold text-gray-700 pt-2">Livrées (30 jours)</h2>
                {done.map(r => <DeliveryCard key={r.fulfillment_id} row={r} onOpen={() => setActiveId(r.fulfillment_id)} />)}
              </>
            )}
          </>
        )}
        <CourierReturns />
      </div>
    </div>
  );
}

function DeliveryCard({ row, onOpen }: { row: CourierDelivery; onOpen: () => void }) {
  const cash = needsCashCollection(row);
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-white rounded-2xl border p-4 active:bg-gray-50">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-slate-900">{row.shipping_full_name || 'Client'}</p>
          <p className="text-xs text-gray-500">{row.seller_name} · #{row.order_id.slice(0, 8).toUpperCase()}</p>
        </div>
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
          {FULFILLMENT_LABELS_FR[row.fulfillment_status] ?? row.fulfillment_status}
        </span>
      </div>
      <p className="text-sm text-gray-700 mt-2 flex items-start gap-1.5">
        <MapPin className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
        {deliveryAddressLine(row) || 'Adresse non renseignée'}
      </p>
      <div className="flex items-center justify-between mt-3">
        {cash ? (
          <span className="text-sm font-bold text-emerald-700 inline-flex items-center gap-1">
            <Banknote className="w-4 h-4" /> À encaisser : {formatHtg(Number(row.cash_to_collect))}
          </span>
        ) : (
          <span className="text-xs text-gray-500">{row.payment_method === 'cash' ? 'Espèces déjà reçues' : 'Déjà payé en ligne'}</span>
        )}
        <ChevronRight className="w-4 h-4 text-gray-400" />
      </div>
    </button>
  );
}

function CourierDeliveryDetail({ row, onDone }: { row: CourierDelivery; onDone: () => void | Promise<void> }) {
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

  const open = isOpenDelivery(row.fulfillment_status);
  const cash = needsCashCollection(row);
  const blocked = isBlockedMultiSellerCash(row);
  const tel = telUrl(row.shipping_phone);
  const maps = mapsUrl(row);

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
      <div className="bg-white rounded-2xl border p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-gray-500">{row.seller_name} · #{row.order_id.slice(0, 8).toUpperCase()}</p>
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
            <li key={i} className="flex justify-between"><span>{it.name}</span><span className="font-semibold">× {it.quantity}</span></li>
          ))}
        </ul>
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
