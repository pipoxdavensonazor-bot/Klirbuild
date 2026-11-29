import { useEffect, useState } from 'react';
import { Loader2, Store } from 'lucide-react';
import { supabase, HAITI_DEPARTMENTS } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

type PickupRow = {
  address: string | null;
  city: string | null;
  department: string | null;
  instructions: string | null;
};

/**
 * Adresse de retrait publique (affichée aux acheteurs qui choisissent « Retrait en boutique »).
 * Distincte de l'adresse KYC, qui n'est jamais montrée aux acheteurs.
 */
export function SellerPickupSettings() {
  const { session } = useAuth();
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [department, setDepartment] = useState('');
  const [instructions, setInstructions] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!session?.user?.id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('seller_pickup_points')
        .select('address, city, department, instructions')
        .eq('seller_id', session.user.id)
        .maybeSingle();
      if (cancelled) return;
      const row = data as PickupRow | null;
      if (row) {
        setAddress(row.address ?? '');
        setCity(row.city ?? '');
        setDepartment(row.department ?? '');
        setInstructions(row.instructions ?? '');
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [session?.user?.id]);

  const save = async () => {
    setSaving(true);
    setMsg('');
    setErr('');
    const trimmed = address.trim();
    if (trimmed && trimmed.length < 3) {
      setErr('Adresse trop courte.');
      setSaving(false);
      return;
    }
    const { error } = await supabase.rpc('seller_set_pickup_point', {
      p_address: trimmed || null,
      p_city: city.trim() || null,
      p_department: department || null,
      p_instructions: instructions.trim() || null,
    });
    if (error) {
      setErr(
        error.message.includes('not_a_seller')
          ? 'Réservé aux vendeurs approuvés.'
          : 'Enregistrement impossible. Réessayez.',
      );
    } else {
      setMsg(
        trimmed
          ? 'Adresse de retrait enregistrée. Elle sera montrée aux acheteurs qui choisissent le retrait.'
          : 'Sans adresse de retrait, l’acheteur voit seulement votre ville et « le vendeur vous contactera ».',
      );
    }
    setSaving(false);
  };

  if (!session) return null;

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-5 mb-6" data-testid="seller-pickup-settings">
      <div className="flex items-center gap-2 mb-3">
        <Store className="w-5 h-5 text-brand" />
        <h3 className="font-semibold text-slate-900">Adresse de retrait</h3>
      </div>
      <p className="text-sm text-gray-600 mb-4">
        Lieu où les acheteurs viennent chercher leur commande (« Retrait en boutique »). Cette adresse est
        publique ; votre adresse KYC n’est jamais montrée. Laissez vide pour convenir du lieu avec l’acheteur.
      </p>
      {loading ? (
        <Loader2 className="w-5 h-5 animate-spin text-brand" />
      ) : (
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="text-gray-700 font-medium">Adresse de retrait</span>
            <input
              value={address}
              onChange={e => setAddress(e.target.value)}
              maxLength={300}
              placeholder="Ex. 12, rue Capois (boutique au rez-de-chaussée)"
              className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="text-gray-700 font-medium">Ville</span>
              <input
                value={city}
                onChange={e => setCity(e.target.value)}
                maxLength={120}
                className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm">
              <span className="text-gray-700 font-medium">Département</span>
              <select
                value={department}
                onChange={e => setDepartment(e.target.value)}
                className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="">—</option>
                {HAITI_DEPARTMENTS.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            <span className="text-gray-700 font-medium">Horaires / instructions (facultatif)</span>
            <input
              value={instructions}
              onChange={e => setInstructions(e.target.value)}
              maxLength={300}
              placeholder="Ex. Lun–sam 9 h–17 h, appeler avant de passer"
              className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
          {msg && <p className="text-sm text-emerald-700">{msg}</p>}
          {err && <p className="text-sm text-red-600">{err}</p>}
        </div>
      )}
    </div>
  );
}
