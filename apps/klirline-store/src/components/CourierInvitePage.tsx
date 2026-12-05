import { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Loader2, Store, Truck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  couriersApi,
  inviteStateMessageFr,
  type CourierInviteInfo,
} from '../lib/couriers';

type Props = {
  /** Jeton lu dans /livreur/invitation/<jeton> (null = lien mal formé). */
  token: string | null;
  onAccepted: () => void;
  onHome: () => void;
};

type Mode = 'signup' | 'signin';

/** Page publique d'invitation livreur : nom de la boutique, création de compte ou connexion, puis acceptation côté serveur. */
export function CourierInvitePage({ token, onAccepted, onHome }: Props) {
  const { user, loading: authLoading, signIn, signUp, signOut } = useAuth();
  const [info, setInfo] = useState<CourierInviteInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [mode, setMode] = useState<Mode>('signup');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!token) { setInfo({ state: 'invalid' }); setLoadingInfo(false); return; }
    couriersApi.getInvitation(token)
      .then(r => { if (!cancelled) setInfo(r); })
      .catch(e => { if (!cancelled) { setInfo(null); setError(e instanceof Error ? e.message : 'Chargement impossible'); } })
      .finally(() => { if (!cancelled) setLoadingInfo(false); });
    return () => { cancelled = true; };
  }, [token]);

  const accept = useCallback(async () => {
    if (!token) return;
    const r = await couriersApi.acceptInvitation(token);
    if (r.state !== 'accepted') {
      setError(inviteStateMessageFr(r.state));
      return false;
    }
    setDone(r.seller_name ?? info?.seller_name ?? 'la boutique');
    return true;
  }, [token, info?.seller_name]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const mail = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { setError('Adresse e-mail invalide.'); return; }
    if (password.length < 6) { setError('Mot de passe : 6 caractères minimum.'); return; }
    if (mode === 'signup' && fullName.trim().length < 2) { setError('Indiquez votre nom complet.'); return; }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { error: err } = await signUp(mail, password);
        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          setError(err ?? 'Compte créé. Connectez-vous avec le même e-mail et mot de passe, puis acceptez l’invitation.');
          setMode('signin');
          return;
        }
        const uid = data.session.user.id;
        await supabase.from('profiles').upsert({ id: uid, display_name: fullName.trim(), phone: phone.trim() || null });
      } else {
        const { error: err } = await signIn(mail, password);
        if (err) { setError(/invalid login/i.test(err) ? 'E-mail ou mot de passe incorrect.' : err); return; }
      }
      await accept();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible');
    } finally {
      setBusy(false);
    }
  };

  const acceptLoggedIn = async () => {
    setError('');
    setBusy(true);
    try { await accept(); } catch (err) { setError(err instanceof Error ? err.message : 'Action impossible'); } finally { setBusy(false); }
  };

  const shop = info?.seller_name ?? 'un vendeur';
  const usable = info?.state === 'valid';

  return (
    <div className="min-h-screen bg-haiti-sand">
      <div className="bg-brand-dark text-white px-4 py-4">
        <div className="max-w-lg mx-auto flex items-center gap-3">
          <Truck className="w-5 h-5 text-accent" />
          <h1 className="font-semibold text-lg">Invitation livreur</h1>
        </div>
      </div>
      <div className="max-w-lg mx-auto p-4 space-y-4">
        {loadingInfo || authLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-brand" /></div>
        ) : done ? (
          <div className="bg-white rounded-2xl border p-6 text-center space-y-3" data-testid="invite-done">
            <CheckCircle className="w-10 h-10 text-emerald-600 mx-auto" />
            <p className="font-semibold text-slate-900">Vous êtes livreur pour {done}</p>
            <p className="text-sm text-gray-600">Vos colis à livrer apparaîtront dans votre tableau de bord dès que le vendeur vous en assigne.</p>
            <button type="button" onClick={onAccepted} data-testid="invite-go"
              className="w-full py-3 rounded-xl bg-brand text-white font-semibold">Ouvrir mon tableau de bord</button>
          </div>
        ) : !info || !usable ? (
          <div className="bg-white rounded-2xl border p-6 text-center space-y-3" data-testid="invite-unusable">
            <p className="font-semibold text-slate-900">Invitation indisponible</p>
            <p className="text-sm text-gray-600">{info ? inviteStateMessageFr(info.state) : (error || 'Chargement impossible. Réessayez.')}</p>
            {info?.seller_name && info.state !== 'invalid' && <p className="text-xs text-gray-500">Boutique : {info.seller_name}</p>}
            <button type="button" onClick={onHome} className="w-full py-3 rounded-xl border font-semibold text-brand">Retour à Klirline</button>
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl border p-5 text-center space-y-1" data-testid="invite-shop">
              <Store className="w-8 h-8 text-brand mx-auto" />
              <p className="text-xs text-gray-500">Vous êtes invité comme livreur par</p>
              <p className="text-xl font-bold text-slate-900">{shop}</p>
              <p className="text-xs text-gray-500">Vous verrez seulement les colis que cette boutique vous assigne.</p>
            </div>

            {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm" role="alert">{error}</div>}

            {user ? (
              <div className="bg-white rounded-2xl border p-5 space-y-3">
                <p className="text-sm text-gray-700">Connecté en tant que <strong>{user.email ?? user.phone ?? 'votre compte'}</strong>.</p>
                <button type="button" disabled={busy} onClick={acceptLoggedIn} data-testid="invite-accept"
                  className="w-full py-3 rounded-xl bg-brand text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Accepter l’invitation
                </button>
                <button type="button" onClick={() => { void signOut(); }} className="w-full text-xs text-gray-500 hover:underline">
                  Ce n’est pas mon compte — changer de compte
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="bg-white rounded-2xl border p-5 space-y-3" data-testid="invite-form">
                <div className="flex gap-1 bg-gray-100 rounded-xl p-1" role="tablist">
                  <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); }}
                    className={`flex-1 text-sm font-semibold rounded-lg py-2 ${mode === 'signup' ? 'bg-white shadow text-brand' : 'text-gray-600'}`}>Créer mon compte</button>
                  <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setError(''); }}
                    className={`flex-1 text-sm font-semibold rounded-lg py-2 ${mode === 'signin' ? 'bg-white shadow text-brand' : 'text-gray-600'}`}>J’ai déjà un compte</button>
                </div>
                {mode === 'signup' && (
                  <>
                    <label className="block text-xs font-medium text-gray-600">Nom complet
                      <input value={fullName} onChange={e => setFullName(e.target.value)} autoComplete="name" maxLength={80} data-testid="invite-name"
                        className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
                    </label>
                    <label className="block text-xs font-medium text-gray-600">Téléphone / WhatsApp (facultatif)
                      <input value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" maxLength={30} data-testid="invite-phone"
                        className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
                    </label>
                  </>
                )}
                <label className="block text-xs font-medium text-gray-600">E-mail
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" data-testid="invite-email"
                    className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
                </label>
                <label className="block text-xs font-medium text-gray-600">Mot de passe
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} data-testid="invite-password"
                    className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2.5 text-base" />
                </label>
                <button type="submit" disabled={busy} data-testid="invite-submit"
                  className="w-full py-3 rounded-xl bg-brand text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {mode === 'signup' ? 'Créer mon compte et accepter' : 'Me connecter et accepter'}
                </button>
                <p className="text-[11px] text-gray-500">La connexion par SMS n’est pas disponible pour l’instant : utilisez un e-mail et un mot de passe.</p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
