import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Truck, UserMinus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  courierDisplayName,
  couriersApi,
  INVITE_STATUS_LABELS_FR,
  inviteDisplayStatus,
  inviteExpiryLabel,
  isOpenDelivery,
  type InviteDisplayStatus,
  type SellerCourier,
} from '../lib/couriers';

const STATUS_STYLE: Record<InviteDisplayStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  expired: 'bg-red-100 text-red-700',
  active: 'bg-emerald-100 text-emerald-800',
  revoked: 'bg-gray-100 text-gray-500',
};

type FulfillmentLite = {
  id: string; seller_id: string; courier_id: string | null; status: string; delivered_by_role: string | null;
  courier_picked_up_at: string | null;
};

/** Admin : tous les livreurs de tous les vendeurs (KLI-9). */
export function AdminCouriersPanel() {
  const [links, setLinks] = useState<SellerCourier[]>([]);
  const [sellers, setSellers] = useState<Record<string, string>>({});
  const [fx, setFx] = useState<FulfillmentLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<InviteDisplayStatus | 'all'>('active');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const all = await couriersApi.listLinks();
      setLinks(all);
      const sellerIds = [...new Set(all.map(l => l.seller_id))];
      if (sellerIds.length) {
        const { data: apps } = await supabase
          .from('vendor_applications')
          .select('user_id, business_name, status, created_at')
          .in('user_id', sellerIds)
          .order('created_at', { ascending: false });
        const map: Record<string, string> = {};
        for (const a of (apps ?? []) as Array<{ user_id: string; business_name: string }>) {
          if (!map[a.user_id]) map[a.user_id] = a.business_name;
        }
        setSellers(map);
        const { data: f } = await supabase
          .from('order_fulfillments')
          .select('id, seller_id, courier_id, status, delivered_by_role, courier_picked_up_at')
          .not('courier_id', 'is', null)
          .limit(1000);
        setFx((f ?? []) as FulfillmentLite[]);
      } else {
        setSellers({});
        setFx([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const m: Record<string, { open: number; pickedUp: number; delivered: number }> = {};
    for (const f of fx) {
      if (!f.courier_id) continue;
      const k = `${f.seller_id}:${f.courier_id}`;
      m[k] ??= { open: 0, pickedUp: 0, delivered: 0 };
      if (isOpenDelivery(f.status)) { m[k].open += 1; if (f.courier_picked_up_at) m[k].pickedUp += 1; }
      else if (f.delivered_by_role === 'courier') m[k].delivered += 1;
    }
    return m;
  }, [fx]);

  const revoke = async (l: SellerCourier) => {
    if (!window.confirm(`Retirer ${courierDisplayName(l)} de ${sellers[l.seller_id] ?? 'ce vendeur'} ?`)) return;
    setBusy(true);
    setError('');
    try {
      await couriersApi.revoke(l.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retrait impossible');
    } finally {
      setBusy(false);
    }
  };

  const visible = links.filter(l => filter === 'all' || inviteDisplayStatus(l) === filter);

  return (
    <div className="space-y-4" data-testid="admin-couriers">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Truck className="w-5 h-5 text-brand" /> Livreurs</h2>
        <div className="ml-auto flex gap-1">
          {(['active', 'pending', 'expired', 'revoked', 'all'] as const).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)}
              className={`px-3 py-1 text-xs rounded-full border ${filter === f ? 'bg-brand text-white border-brand' : 'bg-white text-gray-600'}`}>
              {f === 'all' ? 'Tous' : INVITE_STATUS_LABELS_FR[f]} ({f === 'all' ? links.length : links.filter(l => inviteDisplayStatus(l) === f).length})
            </button>
          ))}
          <button type="button" onClick={load} className="p-1 text-gray-500" aria-label="Actualiser"><RefreshCw className="w-4 h-4" /></button>
        </div>
      </div>
      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">{error}</div>}
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand" /></div>
      ) : visible.length === 0 ? (
        <p className="bg-white rounded-xl border p-6 text-center text-sm text-gray-500">Aucun livreur.</p>
      ) : (
        <div className="bg-white rounded-xl border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 text-left">
              <tr>
                <th className="px-3 py-2">Livreur</th>
                <th className="px-3 py-2">Vendeur</th>
                <th className="px-3 py-2">Statut</th>
                <th className="px-3 py-2 text-right">En cours</th>
                <th className="px-3 py-2 text-right">Livrées</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map(l => {
                const c = l.courier_id ? counts[`${l.seller_id}:${l.courier_id}`] : undefined;
                return (
                  <tr key={l.id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">{courierDisplayName(l)}</p>
                      <p className="text-xs text-gray-500">{[(l.display_name ?? '').trim() ? l.email : null, l.phone].filter(Boolean).join(' · ') || 'Invitation par lien'}</p>
                    </td>
                    <td className="px-3 py-2 text-gray-700">{sellers[l.seller_id] ?? l.seller_id.slice(0, 8)}</td>
                    <td className="px-3 py-2">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[inviteDisplayStatus(l)]}`}>{INVITE_STATUS_LABELS_FR[inviteDisplayStatus(l)]}</span>
                      {inviteDisplayStatus(l) === 'pending' && l.invite_expires_at && <p className="text-[11px] text-gray-500 mt-0.5">{inviteExpiryLabel(l.invite_expires_at)}</p>}
                    </td>
                    <td className="px-3 py-2 text-right">{c?.open ?? 0}{c?.pickedUp ? <span className="block text-[11px] text-gray-500">dont {c.pickedUp} récupéré{c.pickedUp > 1 ? 's' : ''}</span> : null}</td>
                    <td className="px-3 py-2 text-right">{c?.delivered ?? 0}</td>
                    <td className="px-3 py-2 text-right">
                      {l.status !== 'revoked' && (
                        <button type="button" disabled={busy} onClick={() => revoke(l)} className="text-xs text-red-700 font-semibold inline-flex items-center gap-1">
                          <UserMinus className="w-3.5 h-3.5" /> Retirer
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500">
        Preuves de remise (signature, photo) : visibles dans la fiche de chaque commande côté vendeur ; l’admin y a accès via le bucket privé delivery-proofs.
      </p>
    </div>
  );
}
