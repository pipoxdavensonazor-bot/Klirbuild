import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Banknote, CalendarClock, ChevronRight, Loader2, MapPin, PackageCheck, Phone, RefreshCw, Search, Store, Truck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { FULFILLMENT_LABELS_FR, formatHtg } from '../lib/commerce';
import {
  courierCounters,
  courierStep,
  couriersApi,
  deliveryAddressLine,
  filterParcels,
  groupParcelsBySeller,
  needsCashCollection,
  pickupAddressLine,
  pickupMapsUrl,
  telUrl,
  type CourierParcel,
  type CourierSellerInfo,
  type CourierTab,
} from '../lib/couriers';
import { CourierParcelDetail } from './CourierParcelDetail';
import { CourierReturns } from './CourierReturns';
import { returnsApi } from '../lib/returns';

type Props = {
  onBack: () => void;
  onSignIn: () => void;
};

const TAB_LABELS: Record<CourierTab, string> = { deliver: 'À livrer', returns: 'Retours à collecter', history: 'Historique' };

/** Tableau de bord livreur mobile : /livreur. Ne montre que les colis assignés au livreur connecté par ses vendeurs. */
export function CourierPage({ onBack, onSignIn }: Props) {
  const { user, loading: authLoading } = useAuth();
  const [rows, setRows] = useState<CourierParcel[]>([]);
  const [sellers, setSellers] = useState<CourierSellerInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<CourierTab>('deliver');
  const [sellerId, setSellerId] = useState('');
  const [query, setQuery] = useState('');
  const [returnsCount, setReturnsCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      try {
        const n = await couriersApi.acceptInvites(); // anciennes invitations par e-mail (KLI-9)
        if (n > 0) setJoined(n);
      } catch { /* sans effet : le lien d'invitation est la voie principale */ }
      const [parcels, shops] = await Promise.all([couriersApi.myParcels(), couriersApi.mySellers()]);
      setRows(parcels);
      setSellers(shops);
      returnsApi.courierReturns().then(l => setReturnsCount(l.filter(r => r.status === 'approved').length)).catch(() => setReturnsCount(0));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
      setRows([]);
      setSellers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const counters = useMemo(() => courierCounters(rows), [rows]);
  const sellerOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sellers) m.set(s.seller_id, s.seller_name);
    for (const r of rows) m.set(r.seller_id, r.seller_name);
    return [...m.entries()].map(([id, name]) => ({ id, name }));
  }, [rows, sellers]);
  const shown = useMemo(
    () => (tab === 'returns' ? [] : filterParcels(rows, { tab, sellerId: sellerId || null, query })),
    [rows, tab, sellerId, query],
  );
  const groups = useMemo(() => groupParcelsBySeller(shown), [shown]);
  const sellerInfo = (id: string) => sellers.find(s => s.seller_id === id);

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
            <p className="font-semibold text-slate-900">Connectez-vous pour voir vos colis</p>
            <p className="text-sm text-gray-600">
              Vous avez reçu un lien d’invitation d’un vendeur ? Ouvrez-le pour créer votre compte livreur.
              Sinon, connectez-vous avec le compte que vous avez déjà créé.
            </p>
            <button type="button" onClick={onSignIn} className="w-full py-3 rounded-xl bg-brand text-white font-semibold">
              Se connecter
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
          <CourierParcelDetail key={active.fulfillment_id} row={active} onDone={async () => { await load(); }} />
        </div>
      </div>
    );
  }

  const stat = (label: string, value: string | number, testid: string, tone = 'text-slate-900') => (
    <div className="bg-white rounded-xl border p-3" data-testid={testid}>
      <p className="text-[11px] text-gray-500 leading-tight">{label}</p>
      <p className={`text-xl font-bold ${tone}`}>{value}</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-haiti-sand pb-10">
      {header}
      <div className="max-w-lg mx-auto p-4 space-y-4">
        {joined > 0 && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm">
            Vous êtes maintenant livreur pour {joined} boutique{joined > 1 ? 's' : ''}.
          </div>
        )}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm" role="alert">{error}</div>
        )}

        <div className="grid grid-cols-2 gap-2" data-testid="courier-counters">
          {stat('À récupérer', counters.toPickUp, 'counter-pickup')}
          {stat('En cours de livraison', counters.inProgress, 'counter-progress')}
          {stat('Livrés aujourd’hui', counters.deliveredToday, 'counter-today', 'text-emerald-700')}
          {stat('Cash à encaisser', formatHtg(counters.cashToCollect), 'counter-cash', 'text-emerald-700')}
        </div>

        <div className="flex gap-1 bg-white rounded-xl border p-1" role="tablist">
          {(Object.keys(TAB_LABELS) as CourierTab[]).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`tab-${t}`}
              className={`flex-1 text-xs font-semibold rounded-lg px-1.5 py-2 ${tab === t ? 'bg-brand text-white' : 'text-gray-600'}`}>
              {TAB_LABELS[t]}
              {t === 'returns' && returnsCount > 0 ? ` (${returnsCount})` : ''}
              {t === 'deliver' ? ` (${counters.toPickUp + counters.inProgress})` : ''}
            </button>
          ))}
        </div>

        {tab !== 'returns' && (
          <div className="flex gap-2">
            <label className="flex-1 relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Rechercher (n°, client, produit, code-barres)"
                aria-label="Rechercher un colis" data-testid="parcel-search"
                className="w-full border border-gray-300 rounded-xl pl-9 pr-3 py-2.5 text-sm bg-white" />
            </label>
            {sellerOptions.length > 1 && (
              <select value={sellerId} onChange={e => setSellerId(e.target.value)} aria-label="Filtrer par vendeur" data-testid="seller-filter"
                className="border border-gray-300 rounded-xl px-2 py-2.5 text-sm bg-white max-w-[9rem]">
                <option value="">Tous les vendeurs</option>
                {sellerOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
          </div>
        )}

        {tab === 'returns' ? (
          <CourierReturns onCount={setReturnsCount} />
        ) : loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-brand" /></div>
        ) : groups.length === 0 ? (
          <div className="bg-white rounded-2xl border p-6 text-center text-sm text-gray-600 space-y-2" data-testid="courier-empty">
            {rows.length === 0 && sellers.length === 0 ? (
              <>
                <p className="font-semibold text-slate-900">Vous n’êtes lié à aucune boutique</p>
                <p>Ouvrez le lien d’invitation envoyé par un vendeur pour être ajouté comme livreur. Connecté avec <strong>{user.email ?? user.phone ?? 'votre compte'}</strong>.</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-slate-900">{tab === 'deliver' ? 'Aucun colis à livrer' : 'Aucune livraison dans l’historique'}</p>
                <p>{query || sellerId ? 'Aucun résultat pour ce filtre.' : 'Le vendeur doit vous assigner un colis.'}</p>
              </>
            )}
          </div>
        ) : (
          groups.map(g => {
            const info = sellerInfo(g.seller_id);
            const first = g.first;
            const tel = telUrl(info?.seller_phone ?? first.seller_phone);
            const pickup = {
              pickup_address: info?.pickup_address ?? first.pickup_address,
              pickup_city: info?.pickup_city ?? first.pickup_city,
              pickup_department: info?.pickup_department ?? first.pickup_department,
            };
            const line = pickupAddressLine(pickup);
            const maps = pickupMapsUrl(pickup);
            const hours = info?.pickup_instructions ?? first.pickup_instructions;
            return (
              <section key={g.seller_id} className="space-y-2" data-testid="seller-group">
                <div className="bg-white rounded-2xl border border-brand/30 p-3 space-y-1.5">
                  <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Store className="w-4 h-4 text-brand" /> {g.seller_name}
                    <span className="ml-auto text-xs font-normal text-gray-500">{g.parcels.length} colis</span>
                  </p>
                  <p className="text-xs text-gray-700 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-brand flex-shrink-0 mt-0.5" />
                    {line || 'Adresse de retrait non renseignée'}
                  </p>
                  {hours && <p className="text-xs text-gray-600 flex items-start gap-1.5"><CalendarClock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" /> {hours}</p>}
                  <div className="flex gap-2 pt-1">
                    {tel && (
                      <a href={tel} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                        <Phone className="w-3.5 h-3.5" /> Appeler
                      </a>
                    )}
                    {maps && (
                      <a href={maps} target="_blank" rel="noopener noreferrer" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold text-brand">
                        <MapPin className="w-3.5 h-3.5" /> Itinéraire
                      </a>
                    )}
                  </div>
                </div>
                {g.parcels.map(r => <ParcelCard key={r.fulfillment_id} row={r} onOpen={() => setActiveId(r.fulfillment_id)} />)}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

function ParcelCard({ row, onOpen }: { row: CourierParcel; onOpen: () => void }) {
  const cash = needsCashCollection(row);
  const step = courierStep(row);
  const itemsLine = row.items.map(i => `${i.name} × ${i.quantity}`).join(', ');
  return (
    <button type="button" onClick={onOpen} data-testid="parcel-card" className="w-full text-left bg-white rounded-2xl border p-4 active:bg-gray-50">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-slate-900">{row.shipping_full_name || 'Client'}</p>
          <p className="text-xs text-gray-500">#{row.order_ref || row.order_id.slice(0, 8).toUpperCase()} · {new Date(row.order_date).toLocaleDateString('fr-FR')}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
            {FULFILLMENT_LABELS_FR[row.fulfillment_status] ?? row.fulfillment_status}
          </span>
          {step === 'assigned' && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">À récupérer</span>}
          {step === 'picked_up' && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 inline-flex items-center gap-1"><PackageCheck className="w-3 h-3" /> Récupéré</span>}
        </div>
      </div>
      <p className="text-sm text-gray-700 mt-2 flex items-start gap-1.5">
        <MapPin className="w-4 h-4 text-brand flex-shrink-0 mt-0.5" />
        {deliveryAddressLine(row) || 'Adresse non renseignée'}
      </p>
      {itemsLine && <p className="text-xs text-gray-500 mt-1 line-clamp-2">{itemsLine}</p>}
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
