import { useEffect, useRef } from 'react';
import { Printer } from 'lucide-react';
import JsBarcode from 'jsbarcode';
import {
  formatHtgLabel,
  JSBARCODE_FORMAT,
  parseBarcode,
  type BarcodeFormat,
} from '../lib/product-barcode';

type Props = {
  barcode: string;
  format?: BarcodeFormat | null;
  name?: string;
  price?: number | null;
  className?: string;
  /** Compact preview (seller card) vs full label. */
  compact?: boolean;
  showPrint?: boolean;
};

function resolvedFormat(barcode: string, format?: BarcodeFormat | null): BarcodeFormat | null {
  if (format) return format;
  const parsed = parseBarcode(barcode);
  return parsed.ok ? parsed.format : null;
}

export function barcodeSvgMarkup(
  value: string,
  format: BarcodeFormat,
  options?: { height?: number; fontSize?: number },
): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, value, {
    format: JSBARCODE_FORMAT[format],
    displayValue: true,
    fontSize: options?.fontSize ?? 14,
    margin: 8,
    height: options?.height ?? 64,
    background: '#ffffff',
    lineColor: '#0f172a',
  });
  return svg.outerHTML;
}

export function printBarcodeLabel(opts: {
  barcode: string;
  format?: BarcodeFormat | null;
  name: string;
  price: number;
}): void {
  const format = resolvedFormat(opts.barcode, opts.format);
  if (!format) return;
  const svg = barcodeSvgMarkup(opts.barcode, format, { height: 72, fontSize: 16 });
  const w = window.open('', '_blank', 'width=480,height=640');
  if (!w) return;
  w.document.write(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>Étiquette ${escapeHtml(opts.name)}</title>
  <style>
    @page { size: auto; margin: 8mm; }
    body { font-family: Inter, system-ui, sans-serif; color: #0f172a; margin: 0; padding: 16px; }
    .label { width: 280px; border: 1px dashed #94a3b8; border-radius: 8px; padding: 12px 16px; text-align: center; }
    h1 { font-size: 14px; margin: 0 0 4px; line-height: 1.3; }
    .price { font-size: 16px; font-weight: 700; margin: 0 0 8px; }
    .code { font-size: 11px; letter-spacing: 0.04em; color: #475569; }
    svg { max-width: 100%; height: auto; }
  </style>
</head>
<body>
  <div class="label">
    <h1>${escapeHtml(opts.name)}</h1>
    <p class="price">${escapeHtml(formatHtgLabel(opts.price))}</p>
    ${svg}
    <p class="code">${escapeHtml(opts.barcode)} · ${escapeHtml(format)}</p>
  </div>
  <script>window.onload = function () { window.focus(); window.print(); }</script>
</body>
</html>`);
  w.document.close();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const BarcodeLabel = ({
  barcode, format, name, price, className = '', compact = false, showPrint = false,
}: Props) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const resolved = resolvedFormat(barcode, format);

  useEffect(() => {
    if (!svgRef.current || !resolved) return;
    try {
      JsBarcode(svgRef.current, barcode, {
        format: JSBARCODE_FORMAT[resolved],
        displayValue: !compact,
        fontSize: compact ? 10 : 14,
        margin: compact ? 2 : 8,
        height: compact ? 36 : 64,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      svgRef.current.replaceChildren();
    }
  }, [barcode, resolved, compact]);

  if (!resolved) {
    return (
      <p className="text-xs text-red-600">Code-barres illisible.</p>
    );
  }

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <svg ref={svgRef} role="img" aria-label={`Code-barres ${barcode}`} />
      {compact && (
        <p className="text-[10px] font-mono text-slate-600 mt-0.5 tracking-wide">{barcode}</p>
      )}
      {showPrint && name && price != null && (
        <button
          type="button"
          onClick={() => printBarcodeLabel({ barcode, format: resolved, name, price })}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
        >
          <Printer className="w-3.5 h-3.5" /> Imprimer l’étiquette
        </button>
      )}
    </div>
  );
};
