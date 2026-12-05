import { useCallback, useState } from 'react';
import { Camera, Loader2, Package, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatHtgLabel, normalizeBarcode, parseBarcode } from '../lib/product-barcode';
import { BarcodeLabel } from './BarcodeLabel';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import type { BarcodeFormat } from '../lib/product-barcode';

type Row = {
  id: string;
  name: string;
  price: number;
  image_url: string | null;
  barcode: string | null;
  barcode_format: BarcodeFormat | null;
  seller_id: string | null;
  seller_shop_name: string | null;
  published: boolean | null;
  in_stock: boolean | null;
  created_at: string;
};

export const AdminProductsPanel = () => {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = useCallback(async (raw: string) => {
    const q = raw.trim();
    if (!q) {
      setError('Saisissez un code-barres, un nom ou un identifiant.');
      setRows([]);
      return;
    }
    setLoading(true);
    setError('');
    setSearched(true);
    const { data, error: rpcError } = await supabase.rpc('admin_search_products', { p_query: q });
    if (rpcError) {
      setError(rpcError.message);
      setRows([]);
    } else {
      setRows((data ?? []) as Row[]);
    }
    setLoading(false);
  }, []);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border shadow-sm p-4">
        <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
          <Package className="w-5 h-5 text-brand" /> Produits et code-barres
        </h2>
        <form
          className="flex gap-2"
          onSubmit={e => { e.preventDefault(); void search(query); }}
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Code-barres, nom du produit ou identifiant…"
              className="w-full pl-9 pr-3 py-2.5 border rounded-lg text-sm focus:ring-2 focus:ring-brand"
            />
          </div>
          <button
            type="button"
            onClick={() => setScanning(true)}
            className="px-3 py-2 border rounded-lg text-sm font-medium text-slate-700 hover:bg-gray-50 inline-flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4" /> Scanner
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 bg-brand text-white rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Rechercher'}
          </button>
        </form>
        {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      ) : searched && rows.length === 0 && !error ? (
        <p className="text-center text-gray-500 text-sm py-12">Aucun produit trouvé.</p>
      ) : (
        <div className="space-y-3">
          {rows.map(row => {
            const parsed = row.barcode ? parseBarcode(row.barcode) : null;
            return (
              <div key={row.id} className="bg-white rounded-xl border shadow-sm p-4 flex flex-wrap gap-4">
                {row.image_url ? (
                  <img src={row.image_url} alt="" className="w-20 h-20 object-cover rounded-lg bg-slate-100" />
                ) : (
                  <div className="w-20 h-20 rounded-lg bg-slate-100" />
                )}
                <div className="flex-1 min-w-[16rem]">
                  <p className="font-semibold text-slate-900">{row.name}</p>
                  <p className="text-sm text-brand font-bold">{formatHtgLabel(Number(row.price))}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {row.seller_shop_name || (row.seller_id ? 'Vendeur' : 'Produit seed (sans vendeur)')}
                    {row.published === false ? ' · non publié' : ''}
                    {row.in_stock === false ? ' · hors stock' : ''}
                  </p>
                  <p className="text-[11px] font-mono text-gray-400 mt-1">{row.id}</p>
                </div>
                <div className="min-w-[10rem]">
                  {row.barcode && parsed?.ok ? (
                    <BarcodeLabel
                      barcode={row.barcode}
                      format={row.barcode_format ?? parsed.format}
                      name={row.name}
                      price={Number(row.price)}
                      compact
                      showPrint
                    />
                  ) : (
                    <p className="text-xs text-gray-400">Pas de code-barres</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BarcodeScannerModal
        open={scanning}
        onClose={() => setScanning(false)}
        onDetected={(text) => {
          const next = normalizeBarcode(text) ?? text;
          setQuery(next);
          void search(next);
        }}
      />
    </div>
  );
};
