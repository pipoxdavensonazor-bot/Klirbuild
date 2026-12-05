import { useState } from 'react';
import { Barcode, Camera, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { barcodeSaveError, parseBarcode } from '../lib/product-barcode';
import { BarcodeLabel } from './BarcodeLabel';
import { BarcodeScannerModal } from './BarcodeScannerModal';

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Existing product id, used by the generate-and-persist button. */
  productId?: string | null;
  productName?: string;
  productPrice?: number | null;
  disabled?: boolean;
  /** New product: empty is allowed (auto-generated on save). Existing: show generate. */
  isNew?: boolean;
};

export const BarcodeField = ({
  value, onChange, productId, productName, productPrice, disabled, isNew = false,
}: Props) => {
  const [scanning, setScanning] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [hint, setHint] = useState('');

  const parsed = value.trim() ? parseBarcode(value) : null;
  const showPreview = parsed?.ok === true;

  const generate = async () => {
    setHint('');
    setGenerating(true);
    try {
      if (productId && !isNew) {
        const { data, error } = await supabase.rpc('seller_generate_product_barcode', {
          p_product_id: productId,
        });
        if (error) throw error;
        const code = typeof data === 'string' ? data : (data as { barcode?: string } | null)?.barcode;
        if (!code) throw new Error('Réponse inattendue');
        onChange(code);
        setHint('Code interne généré et enregistré.');
      } else {
        const { data, error } = await supabase.rpc('generate_internal_product_barcode');
        if (error) throw error;
        if (typeof data !== 'string' || !data) throw new Error('Réponse inattendue');
        onChange(data);
        setHint('Code interne généré. Il sera enregistré avec le produit.');
      }
    } catch (e) {
      const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: string }).message) : '';
      setHint(barcodeSaveError(msg, (e as { code?: string })?.code));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1.5">
        Code-barres {isNew ? <span className="text-red-500">*</span> : null}
        {isNew && (
          <span className="text-gray-400 font-normal ml-1">(généré automatiquement s’il est vide)</span>
        )}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            value={value}
            disabled={disabled}
            onChange={e => { onChange(e.target.value); setHint(''); }}
            placeholder="EAN-13, EAN-8, UPC-A ou Code128"
            className="w-full pl-9 pr-3 py-2.5 border rounded-lg text-sm font-mono tracking-wide focus:ring-2 focus:ring-brand"
          />
        </div>
        <button
          type="button"
          onClick={() => setScanning(true)}
          disabled={disabled}
          className="px-3 py-2 border rounded-lg text-sm font-medium text-slate-700 hover:bg-gray-50 inline-flex items-center gap-1.5"
          title="Scanner avec la caméra"
        >
          <Camera className="w-4 h-4" /> <span className="hidden sm:inline">Scanner</span>
        </button>
        <button
          type="button"
          onClick={() => void generate()}
          disabled={disabled || generating}
          className="px-3 py-2 border rounded-lg text-sm font-medium text-slate-700 hover:bg-gray-50 inline-flex items-center gap-1.5 disabled:opacity-50"
          title="Générer un code interne unique"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span className="hidden sm:inline">Générer</span>
        </button>
      </div>
      {parsed && !parsed.ok && value.trim() && (
        <p className="text-xs text-red-600 mt-1">{parsed.error}</p>
      )}
      {parsed?.ok && (
        <p className="text-xs text-slate-500 mt-1">Format détecté : {parsed.format}</p>
      )}
      {hint && <p className="text-xs text-slate-600 mt-1">{hint}</p>}
      {showPrintable(showPreview, parsed, productName, productPrice)}
      <BarcodeScannerModal
        open={scanning}
        onClose={() => setScanning(false)}
        onDetected={(text) => { onChange(text); setHint('Code scanné.'); }}
      />
    </div>
  );
};

function showPrintable(
  show: boolean,
  parsed: ReturnType<typeof parseBarcode> | null,
  name?: string,
  price?: number | null,
) {
  if (!show || !parsed || !parsed.ok) return null;
  return (
    <div className="mt-3 border rounded-lg p-3 bg-slate-50">
      <BarcodeLabel
        barcode={parsed.value}
        format={parsed.format}
        name={name}
        price={price ?? null}
        showPrint={!!name && price != null}
      />
    </div>
  );
}
