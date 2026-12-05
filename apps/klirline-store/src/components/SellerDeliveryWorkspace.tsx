import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, Check, CheckCircle, Loader2, MapPin, Package,
  PenLine, Route, Truck, Wallet,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  FULFILLMENT_LABELS_FR,
  formatHtg,
  isAutoPayoutDue,
  type FulfillmentStatus,
} from '../lib/commerce';
import { resolveDeliveryUrl, uploadDeliveryProof, uploadDeliverySignature } from '../lib/kyc-upload';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import type { CourierAssignment, SellerFulfillmentRow } from './SellerFulfillmentsPanel';
import { courierDisplayName, couriersApi, isOpenDelivery, type SellerCourier } from '../lib/couriers';
import { CASH_CANCEL_SUGGESTED_DAYS, canCancelCashOrder, isValidCashNote } from '../lib/cash-admin';
import { CANCEL_EMAIL_LABELS_FR, cancelCashOrder } from '../lib/cash-orders-api';

const METHODS = [
  { id: 'moto-taxi', label: 'Moto-taxi' },
  { id: 'courier', label: 'Coursier / camionnette' },
  { id: 'pickup', label: 'Retrait en boutique' },
  { id: 'bus', label: 'Transport inter-département' },
  { id: 'other', label: 'Autre' },
] as const;

type Props = {
  row: SellerFulfillmentRow;
  onBack: () => void;
  onUpdated: () => void;
  couriers?: SellerCourier[];
  assignment?: CourierAssignment | null;
  courierName?: string | null;
};

function Step({
  n, title, done, active, children,
}: {
  n: number;
  title: string;
  done?: boolean;
  active?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${active ? 'border-brand bg-white' : 'border-gray-100 bg-white/80'}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
          done ? 'bg-emerald-600 text-white' : active ? 'bg-brand text-white' : 'bg-gray-200 text-gray-600'
        }`}>
          {done ? <Check className="w-4 h-4" /> : n}
        </span>
        <h3 className="font-semibold text-slate-900">{title}</h3>
      </div>
      {children}
    </section>
  );
}

export function SellerDeliveryWorkspace({ row, onBack, onUpdated, couriers = [], assignment = null, courierName = null }: Props) {
  const [method, setMethod] = useState(row.delivery_method ?? 'moto-taxi');
  const [carrier, setCarrier] = useState(row.delivery_carrier ?? '');
  const [route, setRoute] = useState(row.delivery_route ?? '');
  const [tracking, setTracking] = useState(row.delivery_tracking_code ?? '');
  const [eta, setEta] = useState(
    row.estimated_delivery_at
      ? new Date(row.estimated_delivery_at).toISOString().slice(0, 16)
      : '',
  );
  const [note, setNote] = useState(row.delivery_note ?? '');
  const [signedName, setSignedName] = useState(row.client_signed_name ?? '');
  const [photoPath, setPhotoPath] = useState(row.delivery_photo_url ?? '');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasSig, setHasSig] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelInfo, setCancelInfo] = useState('');
  const sigRef = useRef<SignaturePadHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const status = row.fulfillment_status as FulfillmentStatus;
  const planDone = Boolean(row.delivery_method || row.delivery_route || row.delivery_carrier);
  const shipped = Boolean(row.shipped_at) || ['shipped', 'delivered', 'payout_ready', 'paid_out'].includes(status);
  const delivered = ['delivered', 'payout_ready', 'paid_out'].includes(status) || Boolean(row.delivered_at);
  const canEditPlan = !['payout_ready', 'paid_out', 'disputed'].includes(status);
  const canShip = status === 'paid' || status === 'preparing';
  const canConfirm = status === 'shipped' || status === 'preparing' || status === 'paid';
  const canClaim =
    status === 'delivered' ||
    (status === 'shipped' && isAutoPayoutDue(row.shipped_at));

  const savePlan = async () => {
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('seller_update_delivery_plan', {
      p_fulfillment_id: row.fulfillment_id,
      p_method: method,
      p_carrier: carrier || null,
      p_route: route || null,
      p_tracking_code: tracking || null,
      p_estimated_at: eta ? new Date(eta).toISOString() : null,
    });
    if (err) setError(err.message);
    else onUpdated();
    setBusy(false);
  };

  const markShipped = async () => {
    setBusy(true);
    setError('');
    if (canEditPlan && (method || route || carrier)) {
      await supabase.rpc('seller_update_delivery_plan', {
        p_fulfillment_id: row.fulfillment_id,
        p_method: method,
        p_carrier: carrier || null,
        p_route: route || null,
        p_tracking_code: tracking || null,
        p_estimated_at: eta ? new Date(eta).toISOString() : null,
      });
    }
    const { error: err } = await supabase.rpc('seller_mark_shipped', {
      p_fulfillment_id: row.fulfillment_id,
    });
    if (err) setError(err.message);
    else onUpdated();
    setBusy(false);
  };

  const awaitingCash = status === 'awaiting_cash';

  const confirmCash = async () => {
    if (!window.confirm('Confirmer que vous avez reçu le paiement en espèces pour cette commande ?')) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('confirm_cash_payment', {
      p_order_id: row.order_id,
    });
    if (err) setError(err.message);
    else onUpdated();
    setBusy(false);
  };

  const isCashOrder = row.payout_provider === 'cash';
  const sellerCanCancel = isCashOrder && canCancelCashOrder({
    order_status: row.order_payment_status,
    cash_received_at: null,
    fulfillment_status: status,
  });

  const cancelCash = async () => {
    const reason = cancelReason.trim();
    if (!isValidCashNote(reason)) {
      setError('Indiquez un motif (5 caractères minimum) : il sera envoyé au client.');
      return;
    }
    if (!window.confirm('Annuler cette commande jamais retirée ? Le client sera prévenu par e-mail.')) return;
    setBusy(true);
    setError('');
    try {
      const r = await cancelCashOrder(row.order_id, reason);
      setCancelInfo(`Commande annulée. ${CANCEL_EMAIL_LABELS_FR[r.email] ?? ''}`);
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Annulation impossible');
    } finally {
      setBusy(false);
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
      setError(e instanceof Error ? e.message : 'Échec upload photo');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelivery = async () => {
    if (!photoPath) {
      setError('Photo de livraison obligatoire.');
      return;
    }
    if (!sigRef.current?.hasInk()) {
      setError('Signature du client obligatoire à la remise.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const sigFile = await sigRef.current.toFile(`sig-${row.fulfillment_id}.png`);
      const sigPath = await uploadDeliverySignature(sigFile);
      const { error: err } = await supabase.rpc('seller_confirm_delivery', {
        p_fulfillment_id: row.fulfillment_id,
        p_photo_path: photoPath,
        p_note: note || null,
        p_signature_path: sigPath,
        p_signed_name: signedName || row.shipping_full_name || null,
      });
      if (err) setError(err.message);
      else onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échec confirmation');
    } finally {
      setBusy(false);
    }
  };

  const claimPayout = async () => {
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('seller_claim_payout', {
      p_fulfillment_id: row.fulfillment_id,
    });
    if (err) setError(err.message);
    else onUpdated();
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
      >
        <ArrowLeft className="w-4 h-4" /> Retour aux livraisons
      </button>

      <div className="bg-brand-dark text-white rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-accent text-xs font-bold uppercase tracking-wide mb-1">Fiche livraison</p>
            <h2 className="font-display text-xl font-semibold">{row.product_names || 'Commande'}</h2>
            <p className="text-sm text-slate-300 mt-1">
              #{row.order_id.slice(0, 8).toUpperCase()} · {new Date(row.order_date).toLocaleString('fr-FR')}
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-white/15">
            {FULFILLMENT_LABELS_FR[status] ?? status}
          </span>
        </div>
        {(row.shipping_full_name || row.shipping_city) && (
          <p className="text-sm text-slate-200 mt-4 flex items-start gap-2">
            <MapPin className="w-4 h-4 text-accent flex-shrink-0 mt-0.5" />
            <span>
              <strong>{row.shipping_full_name}</strong>
              {row.shipping_phone ? ` · ${row.shipping_phone}` : ''}
              <br />
              {[row.shipping_street, row.shipping_city, row.shipping_department].filter(Boolean).join(', ')}
            </span>
          </p>
        )}
        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          <div className="bg-white/10 rounded-lg py-2">
            <p className="text-[10px] text-slate-400 uppercase">Brut</p>
            <p className="text-sm font-bold">{formatHtg(Number(row.gross_amount))}</p>
          </div>
          <div className="bg-white/10 rounded-lg py-2">
            <p className="text-[10px] text-slate-400 uppercase">Commission</p>
            <p className="text-sm font-bold">−{formatHtg(Number(row.commission_amount))}</p>
          </div>
          <div className="bg-accent/20 rounded-lg py-2">
            <p className="text-[10px] text-accent uppercase">Net</p>
            <p className="text-sm font-bold text-accent">{formatHtg(Number(row.net_amount))}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">{error}</div>
      )}

      <CourierAssignBlock
        row={row}
        couriers={couriers}
        assignment={assignment}
        courierName={courierName}
        onUpdated={onUpdated}
      />

      {awaitingCash && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
          <p className="text-sm font-semibold text-emerald-900 flex items-center gap-2">
            <Wallet className="w-4 h-4" /> Paiement en espèces
          </p>
          <p className="text-xs text-emerald-800">
            Encaissez le montant total de la commande au retrait ou à la livraison, puis confirmez ici.
            Aucun versement en ligne : vous gardez les espèces. La commission Klirline
            ({formatHtg(Number(row.commission_amount))}) reste due.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={confirmCash}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold px-4 py-2.5 rounded-xl"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            J’ai reçu les espèces
          </button>
        </div>
      )}

      {cancelInfo && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm">{cancelInfo}</div>
      )}

      {sellerCanCancel && (
        <div className="bg-white border border-red-200 rounded-2xl p-4 space-y-2" data-testid="seller-cash-cancel">
          <p className="text-sm font-semibold text-red-800">Commande jamais retirée ?</p>
          <p className="text-xs text-gray-600">
            Si le client ne vient pas (nous conseillons d’attendre {CASH_CANCEL_SUGGESTED_DAYS} jours et de le relancer),
            vous pouvez annuler. Le client est prévenu par e-mail et aucune commission n’est due.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder="Motif (ex. client injoignable depuis 7 jours)"
              maxLength={500}
              className="flex-1 border rounded-lg px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={busy}
              onClick={cancelCash}
              className="px-4 py-2 text-sm font-semibold rounded-xl border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              Annuler la commande
            </button>
          </div>
        </div>
      )}

      <Step n={1} title="Plan de livraison & itinéraire" done={planDone} active={canEditPlan && !shipped}>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-gray-600">
            Mode
            <select
              value={method}
              disabled={!canEditPlan || busy}
              onChange={e => setMethod(e.target.value)}
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
            >
              {METHODS.map(m => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-gray-600">
            Transporteur / contact
            <input
              value={carrier}
              disabled={!canEditPlan || busy}
              onChange={e => setCarrier(e.target.value)}
              placeholder="Ex. Jean (moto) · +509…"
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-gray-600 sm:col-span-2">
            Itinéraire
            <textarea
              value={route}
              disabled={!canEditPlan || busy}
              onChange={e => setRoute(e.target.value)}
              rows={3}
              placeholder="Ex. Delmas 33 → Pétion-Ville → Carrefour · passage marché en Fer"
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm resize-y"
            />
          </label>
          <label className="block text-xs font-medium text-gray-600">
            Code suivi (optionnel)
            <input
              value={tracking}
              disabled={!canEditPlan || busy}
              onChange={e => setTracking(e.target.value)}
              placeholder="Réf. interne"
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-gray-600">
            Livraison estimée
            <input
              type="datetime-local"
              value={eta}
              disabled={!canEditPlan || busy}
              onChange={e => setEta(e.target.value)}
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
        </div>
        {canEditPlan && (
          <button
            type="button"
            disabled={busy}
            onClick={savePlan}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-brand text-white text-sm font-semibold hover:bg-brand-mid disabled:opacity-50"
          >
            <Route className="w-4 h-4" />
            {busy ? 'Enregistrement…' : 'Enregistrer le plan'}
          </button>
        )}
      </Step>

      <Step n={2} title="Expédition" done={shipped} active={canShip}>
        <p className="text-sm text-gray-600 mb-3">
          Quand le colis part vers le client, marquez-le comme expédié. Le client verra le statut dans ses commandes.
        </p>
        {canShip ? (
          <button
            type="button"
            disabled={busy}
            onClick={markShipped}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 text-white text-sm font-semibold hover:bg-amber-600 disabled:opacity-50"
          >
            <Truck className="w-4 h-4" /> Marquer expédié
          </button>
        ) : shipped ? (
          <p className="text-sm text-emerald-700 font-medium inline-flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4" />
            Expédié le {row.shipped_at ? new Date(row.shipped_at).toLocaleString('fr-FR') : '—'}
          </p>
        ) : null}
      </Step>

      <Step n={3} title="Vérification livraison — photo + signature" done={delivered} active={canConfirm && !delivered}>
        <p className="text-sm text-gray-600 mb-4">
          À la remise : photo du colis + signature du client. Ensuite le versement net devient disponible.
        </p>

        {delivered ? (
          <div className="space-y-2 text-sm text-emerald-800">
            <p className="font-medium inline-flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4" />
              Livré le {row.delivered_at ? new Date(row.delivered_at).toLocaleString('fr-FR') : '—'}
            </p>
            {row.client_signed_name && (
              <p>Signé par : <strong>{row.client_signed_name}</strong></p>
            )}
            {assignment?.delivered_by_role === 'courier' && (
              <p>Remis par le livreur{courierName ? ` ${courierName}` : ''}.</p>
            )}
            <DeliveryProofs signaturePath={row.client_signature_path ?? null} photoPath={row.delivery_photo_url} />
          </div>
        ) : (
          <>
            {photoPreview ? (
              <img src={photoPreview} alt="Preuve" className="w-full h-40 object-cover rounded-xl border mb-3" />
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="w-full border-2 border-dashed border-gray-300 rounded-xl py-8 text-sm font-medium text-gray-700 hover:border-brand mb-3 flex flex-col items-center gap-2"
              >
                {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : <Camera className="w-6 h-6 text-brand" />}
                Photo de livraison
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={e => onPhoto(e.target.files?.[0] ?? null)}
            />

            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nom du signataire
            </label>
            <input
              value={signedName}
              onChange={e => setSignedName(e.target.value)}
              placeholder={row.shipping_full_name || 'Nom du client'}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-3"
            />

            <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-gray-600">
              <PenLine className="w-3.5 h-3.5" /> Signature client
              {hasSig && <span className="text-emerald-600">· OK</span>}
            </div>
            <SignaturePad ref={sigRef} onChange={setHasSig} disabled={busy} />

            <label className="block text-xs font-medium text-gray-600 mt-3 mb-1">Note</label>
            <input
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Ex. Remis en main propre, pièce présentée"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-4"
            />

            {canConfirm && (
              <button
                type="button"
                disabled={busy || !photoPath}
                onClick={confirmDelivery}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
              >
                <Package className="w-4 h-4" /> Valider livraison + signature
              </button>
            )}
          </>
        )}
      </Step>

      <Step n={4} title="Versement" done={status === 'paid_out'} active={canClaim}>
        {status === 'paid_out' ? (
          <p className="text-sm text-gray-600 inline-flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-green-600" /> Versement enregistré
          </p>
        ) : status === 'payout_ready' ? (
          <p className="text-sm text-gray-600 inline-flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-amber-600" /> Versement prêt — pas encore versé. Klirline effectue le virement.
          </p>
        ) : canClaim ? (
          <button
            type="button"
            disabled={busy}
            onClick={claimPayout}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-accent text-brand-dark text-sm font-semibold hover:bg-accent-hover disabled:opacity-50"
          >
            <Wallet className="w-4 h-4" /> Demander le versement ({formatHtg(Number(row.net_amount))})
          </button>
        ) : (
          <p className="text-sm text-gray-500">
            Disponible après vérification livraison (ou auto J+7 après expédition).
          </p>
        )}
      </Step>
    </div>
  );
}

/** Preuves de remise (signature + photo), lues par URL signée depuis le bucket privé. */
function DeliveryProofs({ signaturePath, photoPath }: { signaturePath: string | null; photoPath: string | null }) {
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, p] = await Promise.all([resolveDeliveryUrl(signaturePath), resolveDeliveryUrl(photoPath)]);
      if (alive) { setSigUrl(s); setPhotoUrl(p); }
    })();
    return () => { alive = false; };
  }, [signaturePath, photoPath]);
  if (!signaturePath && !photoPath) return null;
  return (
    <div className="grid grid-cols-2 gap-2 pt-1" data-testid="delivery-proofs">
      {signaturePath && (
        <a href={sigUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="block">
          <p className="text-[11px] text-gray-500 mb-1">Signature</p>
          {sigUrl ? <img src={sigUrl} alt="Signature du client" className="w-full h-24 object-contain bg-white rounded-lg border" />
            : <div className="w-full h-24 rounded-lg border bg-gray-100" />}
        </a>
      )}
      {photoPath && (
        <a href={photoUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="block">
          <p className="text-[11px] text-gray-500 mb-1">Photo</p>
          {photoUrl ? <img src={photoUrl} alt="Photo de livraison" className="w-full h-24 object-cover rounded-lg border" />
            : <div className="w-full h-24 rounded-lg border bg-gray-100" />}
        </a>
      )}
    </div>
  );
}

/** Assignation d'un livreur à cette livraison (KLI-9). */
function CourierAssignBlock({
  row, couriers, assignment, courierName, onUpdated,
}: {
  row: SellerFulfillmentRow;
  couriers: SellerCourier[];
  assignment: CourierAssignment | null;
  courierName: string | null;
  onUpdated: () => void;
}) {
  const current = assignment?.courier_id ?? '';
  const [choice, setChoice] = useState(current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setChoice(current); }, [current]);

  if (!isOpenDelivery(row.fulfillment_status)) return null;

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await couriersApi.assign(row.fulfillment_id, choice || null);
      onUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Assignation impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-2" data-testid="courier-assign">
      <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
        <Truck className="w-4 h-4 text-brand" /> Livreur
        {current && <span className="text-xs font-normal text-gray-500">· assigné à {courierName ?? 'un livreur'}</span>}
      </p>
      {current && (
        <p className="text-xs" data-testid="courier-pickup-step">
          {assignment?.courier_picked_up_at
            ? <span className="text-emerald-700 font-semibold">✓ Récupéré chez vous le {new Date(assignment.courier_picked_up_at).toLocaleString('fr-FR')}</span>
            : <span className="text-amber-700">En attente de récupération par le livreur</span>}
        </p>
      )}
      {couriers.length === 0 ? (
        <p className="text-xs text-gray-500">
          Aucun livreur actif. Créez un lien d’invitation dans « Mes livreurs » : le livreur devient actif dès qu’il crée son compte avec ce lien.
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <select value={choice} onChange={e => setChoice(e.target.value)} disabled={busy}
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm">
            <option value="">— Aucun (je livre moi-même) —</option>
            {couriers.map(c => (
              <option key={c.id} value={c.courier_id ?? ''}>{courierDisplayName(c)}</option>
            ))}
          </select>
          <button type="button" disabled={busy || choice === current} onClick={save}
            className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold disabled:opacity-50">
            {busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      )}
      <p className="text-[11px] text-gray-500">
        Le livreur voit l’adresse, le téléphone, les articles et le montant Cash à encaisser, puis fait signer le client.
      </p>
      {err && <p className="text-xs text-red-700">{err}</p>}
    </div>
  );
}
