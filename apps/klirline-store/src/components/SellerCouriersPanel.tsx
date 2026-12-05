import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Loader2, MessageCircle, RefreshCw, Truck, UserMinus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  courierDisplayName,
  courierInviteLinkMessage,
  courierInviteUrl,
  courierWhatsAppUrl,
  couriersApi,
  INVITE_STATUS_LABELS_FR,
  inviteDisplayStatus,
  inviteExpiryLabel,
  isValidCourierEmail,
  type CreatedInvite,
  type InviteDisplayStatus,
  type SellerCourier,
} from '../lib/couriers';

const STATUS_STYLE: Record<InviteDisplayStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  expired: 'bg-red-100 text-red-700',
  active: 'bg-emerald-100 text-emerald-800',
  revoked: 'bg-gray-100 text-gray-500',
};

type Props = {
  /** Appelé après chaque changement (pour rafraîchir l'assignation des livraisons). */
  onChanged?: () => void;
};

type FreshInvite = { invite: CreatedInvite; phone: string | null; name: string | null };

/** Onglet Livraisons du vendeur : inviter (lien), régénérer, retirer ses livreurs. */
export function SellerCouriersPanel({ onChanged }: Props) {
  const { user } = useAuth();
  const [links, setLinks] = useState<SellerCourier[]>([]);
  const [shopName, setShopName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [showRevoked, setShowRevoked] = useState(false);
  const [fresh, setFresh] = useState<FreshInvite | null>(null);
  const [copied, setCopied] = useState(false);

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

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase.from('vendor_applications').select('business_name').eq('user_id', user.id).eq('status', 'approved').limit(1)
      .then(({ data }) => { if (!cancelled) setShopName(((data ?? [])[0] as { business_name?: string } | undefined)?.business_name ?? ''); });
    return () => { cancelled = true; };
  }, [user]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://klirline.com';
  const urlOf = (f: FreshInvite) => courierInviteUrl(origin, f.invite.token);
  const messageOf = (f: FreshInvite) => courierInviteLinkMessage(shopName, urlOf(f));

  const create = async () => {
    setError('');
    setInfo('');
    setCopied(false);
    if (email.trim() && !isValidCourierEmail(email)) { setError('Adresse e-mail invalide (ou laissez-la vide).'); return; }
    setBusy(true);
    try {
      const invite = await couriersApi.createInvite(email, name, phone);
      setFresh({ invite, phone: phone.trim() || null, name: name.trim() || null });
      setEmail(''); setName(''); setPhone('');
      await load(); // pas de onChanged ici : un lien en attente ne change aucune assignation (et le rechargement parent masquerait le lien affiché)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Création impossible');
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async (link: SellerCourier) => {
    setError('');
    setInfo('');
    setCopied(false);
    setBusy(true);
    try {
      const invite = await couriersApi.regenerateInvite(link.id);
      setFresh({ invite, phone: link.phone, name: link.display_name });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Régénération impossible');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (link: SellerCourier) => {
    const pending = link.status === 'invited';
    const msg = pending
      ? `Annuler l’invitation de ${courierDisplayName(link)} ? Le lien ne fonctionnera plus.`
      : `Retirer ${courierDisplayName(link)} ? Ses livraisons non terminées lui seront retirées.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError('');
    try {
      await couriersApi.revoke(link.id);
      if (fresh?.invite.link_id === link.id) setFresh(null);
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retrait impossible');
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async (f: FreshInvite) => {
    try {
      await navigator.clipboard.writeText(urlOf(f));
      setCopied(true);
    } catch {
      window.prompt('Copiez ce lien :', urlOf(f));
    }
  };

  const visible = links.filter(l => showRevoked || l.status !== 'revoked');

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 mb-6" data-testid="seller-couriers">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Truck className="w-5 h-5 text-brand" /> Mes livreurs</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Créez un lien d’invitation et envoyez-le à votre livreur : il crée son compte, puis voit seulement les colis
            que vous lui assignez (adresse client, articles, Cash à encaisser), les récupère chez vous et fait signer le client.
          </p>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm mb-3" role="alert">{error}</div>}
      {info && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2 text-sm mb-3">{info}</div>}

      <div className="grid sm:grid-cols-3 gap-2 mb-4">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Nom du livreur" maxLength={80} aria-label="Nom du livreur"
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Téléphone / WhatsApp" maxLength={30} aria-label="Téléphone du livreur"
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="E-mail (facultatif)" aria-label="E-mail du livreur (facultatif)"
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <button type="button" disabled={busy} onClick={create} data-testid="create-invite"
          className="sm:col-span-3 sm:justify-self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Créer le lien d’invitation
        </button>
      </div>

      {fresh && (
        <div className="mb-4 border border-emerald-200 bg-emerald-50 rounded-xl p-3 space-y-2" data-testid="fresh-invite">
          <p className="text-sm font-semibold text-emerald-900">
            Lien d’invitation{fresh.name ? ` pour ${fresh.name}` : ''} — valable 7 jours, un seul usage
          </p>
          <input readOnly value={urlOf(fresh)} onFocus={e => e.currentTarget.select()} aria-label="Lien d’invitation"
            className="w-full border border-emerald-300 bg-white rounded-lg px-3 py-2 text-xs font-mono" data-testid="invite-url" />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copyLink(fresh)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border text-xs font-semibold text-brand">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Lien copié' : 'Copier le lien'}
            </button>
            <a href={courierWhatsAppUrl(fresh.phone, messageOf(fresh))} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
              <MessageCircle className="w-3.5 h-3.5" /> Envoyer par WhatsApp
            </a>
          </div>
          <p className="text-[11px] text-emerald-900">
            Ce lien n’est affiché qu’une seule fois (il n’est pas conservé en clair). Si vous le perdez, utilisez « Régénérer le lien » :
            l’ancien lien cesse de fonctionner.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-brand" /></div>
      ) : visible.length === 0 ? (
        <p className="text-sm text-gray-500">Aucun livreur pour l’instant.</p>
      ) : (
        <ul className="divide-y">
          {visible.map(l => {
            const st = inviteDisplayStatus(l);
            return (
              <li key={l.id} className="py-2.5 flex flex-wrap items-center gap-2" data-testid="courier-row">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-semibold text-slate-900">{courierDisplayName(l)}</p>
                  <p className="text-xs text-gray-500">
                    {[(l.display_name ?? '').trim() ? l.email : null, l.phone].filter(Boolean).join(' · ') || 'Aucun contact enregistré'}
                    {st === 'pending' && l.invite_expires_at ? ` · ${inviteExpiryLabel(l.invite_expires_at)}` : ''}
                    {st === 'active' && l.accepted_at ? ` · depuis le ${new Date(l.accepted_at).toLocaleDateString('fr-FR')}` : ''}
                  </p>
                </div>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[st]}`}>
                  {INVITE_STATUS_LABELS_FR[st]}
                </span>
                {(st === 'pending' || st === 'expired' || st === 'revoked') && (
                  <button type="button" disabled={busy} onClick={() => regenerate(l)}
                    className="text-xs text-brand font-semibold inline-flex items-center gap-1">
                    <RefreshCw className="w-3.5 h-3.5" /> {st === 'revoked' ? 'Réinviter' : 'Régénérer le lien'}
                  </button>
                )}
                {l.status !== 'revoked' && (
                  <button type="button" disabled={busy} onClick={() => revoke(l)} className="text-xs text-red-700 font-semibold inline-flex items-center gap-1">
                    <UserMinus className="w-3.5 h-3.5" /> {l.status === 'invited' ? 'Annuler' : 'Retirer'}
                  </button>
                )}
              </li>
            );
          })}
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
