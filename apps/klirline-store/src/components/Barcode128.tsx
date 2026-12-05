import { useMemo } from 'react';
import { code128Bars, code128Modules } from '../lib/code128';

/** Code-barres Code 128 en SVG (net à l'impression, aucune dépendance). */
export function Barcode128({ value, height = 64, moduleWidth = 2, className = '' }: { value: string; height?: number; moduleWidth?: number; className?: string }) {
  const { bars, width } = useMemo(() => ({ bars: code128Bars(value), width: code128Modules(value).length }), [value]);
  return (
    <svg
      role="img"
      aria-label={`Code-barres ${value}`}
      viewBox={`0 0 ${width} ${height}`}
      width={width * moduleWidth}
      height={height}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={className}
      data-testid="barcode128"
    >
      <rect x={0} y={0} width={width} height={height} fill="#fff" />
      {bars.map(b => <rect key={b.x} x={b.x} y={0} width={b.w} height={height} fill="#000" />)}
    </svg>
  );
}
