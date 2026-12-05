/** Validation and helpers for KlirMarket product barcodes (KLI-10). */

export const BARCODE_FORMATS = ['EAN-13', 'EAN-8', 'UPC-A', 'CODE128'] as const;
export type BarcodeFormat = (typeof BARCODE_FORMATS)[number];

export const INTERNAL_BARCODE_PREFIX = 'KLM';
export const INTERNAL_BARCODE_RE = /^KLM[0-9A-F]{10}$/;
export const MAX_BARCODE_LENGTH = 64;

/** jsbarcode format names used to render an SVG / canvas. */
export const JSBARCODE_FORMAT: Record<BarcodeFormat, string> = {
  'EAN-13': 'EAN13',
  'EAN-8': 'EAN8',
  'UPC-A': 'UPC',
  CODE128: 'CODE128',
};

export type ParsedBarcode = {
  value: string;
  format: BarcodeFormat;
};

export type BarcodeParseResult =
  | { ok: true; value: string; format: BarcodeFormat }
  | { ok: false; error: string };

/** Strip spaces and hyphens; uppercase Code128; keep digits for GTIN codes. */
export function normalizeBarcode(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim().replace(/[\s-]+/g, '');
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return trimmed;
  return trimmed.toUpperCase();
}

/** GS1 check digit: weights 3,1,3… from the right of the body (no check digit). */
export function gs1CheckDigit(body: string): number {
  if (!/^\d+$/.test(body) || body.length === 0) {
    throw new Error('GS1 body must be digits');
  }
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const fromRight = body.length - i;
    const weight = fromRight % 2 === 1 ? 3 : 1;
    sum += Number(body[i]) * weight;
  }
  return (10 - (sum % 10)) % 10;
}

export function hasValidGs1CheckDigit(code: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$/.test(code)) return false;
  const body = code.slice(0, -1);
  const check = Number(code.slice(-1));
  return gs1CheckDigit(body) === check;
}

function isAllowedCode128(value: string): boolean {
  return value.length >= 1 && value.length <= MAX_BARCODE_LENGTH && /^[A-Z0-9._]+$/.test(value);
}

export function parseBarcode(raw: string | null | undefined): BarcodeParseResult {
  const value = normalizeBarcode(raw);
  if (!value) {
    return { ok: false, error: 'Saisissez ou générez un code-barres.' };
  }
  if (value.length > MAX_BARCODE_LENGTH) {
    return { ok: false, error: `Le code-barres dépasse ${MAX_BARCODE_LENGTH} caractères.` };
  }

  if (/^\d{13}$/.test(value)) {
    if (!hasValidGs1CheckDigit(value)) {
      return { ok: false, error: 'Chiffre de contrôle EAN-13 invalide.' };
    }
    return { ok: true, value, format: 'EAN-13' };
  }
  if (/^\d{12}$/.test(value)) {
    if (!hasValidGs1CheckDigit(value)) {
      return { ok: false, error: 'Chiffre de contrôle UPC-A invalide.' };
    }
    return { ok: true, value, format: 'UPC-A' };
  }
  if (/^\d{8}$/.test(value)) {
    if (!hasValidGs1CheckDigit(value)) {
      return { ok: false, error: 'Chiffre de contrôle EAN-8 invalide.' };
    }
    return { ok: true, value, format: 'EAN-8' };
  }
  if (/^\d+$/.test(value)) {
    return {
      ok: false,
      error: 'Un code uniquement chiffré doit être un EAN-13, un EAN-8 ou un UPC-A valide.',
    };
  }
  if (!isAllowedCode128(value)) {
    return {
      ok: false,
      error: 'Code128 : lettres, chiffres, point ou tiret bas uniquement (64 caractères max).',
    };
  }
  return { ok: true, value, format: 'CODE128' };
}

export function isInternalBarcode(value: string | null | undefined): boolean {
  const v = normalizeBarcode(value);
  return !!v && INTERNAL_BARCODE_RE.test(v);
}

export function formatHtgLabel(price: number): string {
  const n = Number.isFinite(price) ? price : 0;
  return `${n.toLocaleString('fr-HT')} HTG`;
}

/** Map a Postgres unique-violation or check-digit error to a French sentence. */
export function barcodeSaveError(message: string | null | undefined, code?: string | null): string {
  const msg = message ?? '';
  if (code === '23505' || /products_seller_barcode_uniq|duplicate key.*barcode/i.test(msg)) {
    return 'Ce code-barres existe déjà parmi vos produits.';
  }
  if (/check digit|contrôle/i.test(msg)) return msg;
  if (/Invalid barcode|barcode/i.test(msg)) return msg;
  return msg || 'Impossible d’enregistrer le code-barres.';
}
