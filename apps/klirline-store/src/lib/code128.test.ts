import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, code128Bars, code128Modules, code128Values } from './code128';

describe('Code 128 B', () => {
  it('a 107 motifs de 11 modules (Stop : 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    CODE128_PATTERNS.forEach((p, i) => {
      const sum = [...p].reduce((s, c) => s + Number(c), 0);
      expect(sum).toBe(i === 106 ? 13 : 11);
    });
    expect(new Set(CODE128_PATTERNS.slice(0, 106)).size).toBe(106);
  });

  it('calcule la somme de contrôle (Start B + pondération)', () => {
    // "RET-AB2C9Z" : 104 + Σ i·v = 2016 ≡ 59 (mod 103)
    const v = code128Values('RET-AB2C9Z');
    expect(v[0]).toBe(104);
    expect(v.at(-1)).toBe(106);
    expect(v.at(-2)).toBe(59);
  });

  it('produit exactement les modules de l’encodeur de référence (python-barcode)', () => {
    const ref = '1101001000011000101110100011010001101110001010011011100101000110001000101100011001110010100010001101110010110011101100010111000110101100011101011';
    expect(code128Modules('RET-AB2C9Z', 0).map(b => (b ? 1 : 0)).join('')).toBe(ref);
  });

  it('ajoute les zones de silence et regroupe les barres', () => {
    const mods = code128Modules('RET-ABC234');
    expect(mods.slice(0, 10).every(b => !b)).toBe(true);
    expect(mods.slice(-10).every(b => !b)).toBe(true);
    const bars = code128Bars('RET-ABC234');
    expect(bars[0]).toEqual({ x: 10, w: 2 }); // Start B = 2-1-1-2-1-4
    expect(bars.every(b => b.w >= 1 && b.w <= 4)).toBe(true);
  });

  it('refuse les caractères hors ASCII imprimable', () => {
    expect(() => code128Values('RET-É')).toThrow(/non encodable/);
  });
});
