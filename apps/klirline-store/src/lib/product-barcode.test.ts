import { describe, expect, it } from 'vitest';
import {
  barcodeSaveError,
  formatHtgLabel,
  gs1CheckDigit,
  hasValidGs1CheckDigit,
  INTERNAL_BARCODE_RE,
  isInternalBarcode,
  JSBARCODE_FORMAT,
  normalizeBarcode,
  parseBarcode,
} from './product-barcode';

describe('normalizeBarcode', () => {
  it('strips spaces and hyphens, uppercases Code128', () => {
    expect(normalizeBarcode('  5901 2341-23457 ')).toBe('5901234123457');
    expect(normalizeBarcode('klmABC12def0')).toBe('KLMABC12DEF0');
    expect(normalizeBarcode('   ')).toBeNull();
    expect(normalizeBarcode(null)).toBeNull();
  });
});

describe('GS1 check digits', () => {
  it('accepts well-known valid codes', () => {
    // UPC-A example (Coca-Cola classic in textbooks)
    expect(hasValidGs1CheckDigit('036000291452')).toBe(true);
    expect(gs1CheckDigit('03600029145')).toBe(2);
    // EAN-8
    expect(hasValidGs1CheckDigit('96385074')).toBe(true);
    expect(gs1CheckDigit('9638507')).toBe(4);
    // EAN-13 (ISBN-13)
    expect(hasValidGs1CheckDigit('9780201379624')).toBe(true);
  });

  it('rejects a flipped check digit', () => {
    expect(hasValidGs1CheckDigit('036000291453')).toBe(false);
    expect(hasValidGs1CheckDigit('96385075')).toBe(false);
    expect(hasValidGs1CheckDigit('9780201379625')).toBe(false);
  });
});

describe('parseBarcode', () => {
  it('classifies EAN-13, EAN-8, UPC-A and Code128', () => {
    expect(parseBarcode('9780201379624')).toEqual({ ok: true, value: '9780201379624', format: 'EAN-13' });
    expect(parseBarcode('9638 5074')).toEqual({ ok: true, value: '96385074', format: 'EAN-8' });
    expect(parseBarcode('036000291452')).toEqual({ ok: true, value: '036000291452', format: 'UPC-A' });
    expect(parseBarcode('KLMAB12CD34')).toEqual({ ok: true, value: 'KLMAB12CD34', format: 'CODE128' });
    expect(parseBarcode('SKU.2026_A')).toEqual({ ok: true, value: 'SKU.2026_A', format: 'CODE128' });
  });

  it('rejects invalid check digits and odd-length numeric codes', () => {
    expect(parseBarcode('9780201379625').ok).toBe(false);
    expect(parseBarcode('12345671').ok).toBe(false);
    expect(parseBarcode('1234567').ok).toBe(false);
    expect(parseBarcode('123456789013').ok).toBe(false);
  });

  it('rejects empty or illegal Code128 characters', () => {
    expect(parseBarcode('').ok).toBe(false);
    expect(parseBarcode('ABC DEF')).toEqual({ ok: true, value: 'ABCDEF', format: 'CODE128' });
    expect(parseBarcode('ABC*DEF').ok).toBe(false);
    expect(parseBarcode('éan').ok).toBe(false);
  });

  it('treats internal KLM codes as Code128 of the expected shape', () => {
    expect(INTERNAL_BARCODE_RE.test('KLM0123456789')).toBe(true);
    expect(isInternalBarcode('klmABCDEF0123')).toBe(true);
    expect(isInternalBarcode('KLM123')).toBe(false);
    expect(parseBarcode('KLM0123456789')).toEqual({
      ok: true,
      value: 'KLM0123456789',
      format: 'CODE128',
    });
  });
});

describe('helpers', () => {
  it('maps unique violations and formats a price label', () => {
    expect(barcodeSaveError('duplicate key', '23505')).toMatch(/existe déjà/);
    expect(barcodeSaveError('duplicate key value violates unique constraint "products_seller_barcode_uniq"')).toMatch(/existe déjà/);
    expect(formatHtgLabel(351)).toMatch(/351/);
    expect(JSBARCODE_FORMAT['EAN-13']).toBe('EAN13');
    expect(JSBARCODE_FORMAT.CODE128).toBe('CODE128');
  });
});
