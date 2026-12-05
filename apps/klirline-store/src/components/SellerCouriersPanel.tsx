import { useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, MessageCircle, Truck, UserMinus, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  COURIER_STATUS_LABELS_FR,
  courierDisplayName,
  courierInviteMessage,
  couriersApi,
  isValidCourierEmail,
  type SellerCourier,
} from '../lib/couriers';

const STATUS_STYLE: Record<string, string> = {
  invited: 'bg-amber-100 text-amber-800',
  active: 'bg-emerald-100 text-emerald-800',
  revoked: 'bg-gray-100 text-gray-500',
};

type Props = {
  /** Appelé après chaque changement (pour rafraîchir l'assignation des livraisons). */
  onChanged?: () => void;
};

/** Onglet Livraisons du vendeur : ajouter / retirer ses livreurs. */
export function SellerCouriersPanel({ onChanged }: Props) {
  const { user } = useAuth();
  const [links, setLinks] = useState<SellerCourier[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [showRevoked, setShowRevoked] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      setLinks(await couriersApi.listLinks(user.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://klirline.com';

  const invite = async () => {
    setError('');
    setInfo('');
    if (!isValidCourierEmail(email)) { setError('Adresse e-mail invalide.'); return; }
    setBusy(true);
    try {
      const link = await couriersApi.invite(email, name, phone);
      setInfo(link.status === 'active'
        ? 'Ce livreur est déjà actif.'
        : 'Livreur ajouté. Envoyez-lui le message ci-dessous : il doit se connecter avec cet e-mail puis ouvrir /livreur.');
      setEmail(''); setName(''); setPhone('');
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ajout impossible');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (link: SellerCourier) => {
    if (!window.confirm(`Retirer ${courierDisplayName(link)} ? Ses livraisons non terminées lui seront retirées.`)) return;
    setBusy(true);
    setError('');
    try {
      await couriersApi.revoke(link.id);
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retrait impossible');
    } finally {
      setBusy(false);
    }
  };

  const copyMessage = async (link: SellerCourier) => {
    const msg = courierInviteMessage('', origin, link.email);
    try {
      await navigator.clipboard.writeText(msg);
      setInfo('Message copié.');
    } catch {
      window.prompt('Copiez ce message :', msg);
    }
  };

  const whatsappUrl = (link: SellerCourier) => {
    const msg = courierInviteMessage('', origin, link.email);
    const digits = (link.phone ?? '').replace(/\D/g, '');
    return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const visible = links.filter(l => showRevoked || l.status !== 'revoked');

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 mb-6" data-testid="seller-couriers">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Truck className="w-5 h-5 text-brand" /> Mes livreurs</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Ajoutez vos livreurs par e-mail. Ils voient seulement les livraisons que vous leur assignez,
            font signer le client sur leur téléphone ({origin.replace(/^https?:\/\//, '')}/livreur) et encaissent le Cash.
          </p>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm mb-3">{error}</div>}
      {info && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2 text-sm mb-3">{info}</div>}

      <div className="grid sm:grid-cols-4 gap-2 mb-4">
        <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="E-mail du livreur *"
          className="sm:col-span-2 border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Nom" maxLength={80}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Téléphone / WhatsApp" maxLength={30}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <button type="button" disabled={busy} onClick={invite}
          className="sm:col-span-4 sm:justify-self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Ajouter le livreur
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-brand" /></div>
      ) : visible.length === 0 ? (
        <p className="text-sm text-gray-500">Aucun livreur pour l’instant.</p>
      ) : (
        <ul className="divide-y">
          {visible.map(l => (
            <li key={l.id} className="py-2.5 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-semibold text-slate-900">{courierDisplayName(l)}</p>
                <p className="text-xs text-gray-500">{l.email}{l.phone ? ` · ${l.phone}` : ''}</p>
              </div>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[l.status]}`}>
                {COURIER_STATUS_LABELS_FR[l.status]}
              </span>
              {l.status === 'invited' && (
                <>
                  <button type="button" onClick={() => copyMessage(l)} className="text-xs text-brand font-semibold inline-flex items-center gap-1">
                    <Copy className="w-3.5 h-3.5" /> Copier l’invitation
                  </button>
                  <a href={whatsappUrl(l)} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-1">
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                </>
              )}
              {l.status !== 'revoked' && (
                <button type="button" disabled={busy} onClick={() => revoke(l)} className="text-xs text-red-700 font-semibold inline-flex items-center gap-1">
                  <UserMinus className="w-3.5 h-3.5" /> Retirer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {links.some(l => l.status === 'revoked') && (
        <button type="button" onClick={() => setShowRevoked(s => !s)} className="mt-2 text-xs text-gray-500 hover:underline">
          {showRevoked ? 'Masquer les livreurs retirés' : 'Afficher les livreurs retirés'}
        </button>
      )}
    </section>
  );
}
