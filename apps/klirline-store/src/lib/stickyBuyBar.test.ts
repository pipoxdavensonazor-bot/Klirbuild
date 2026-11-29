import { expect, test } from 'vitest';
import { stickyBuyBarOffsetPx } from './stickyBuyBar';

test('aucun décalage sur grand écran (barre masquée)', () => {
  expect(stickyBuyBarOffsetPx({ isLargeScreen: true, height: 88 })).toBe(0);
});

test('sur mobile, l’offset égale la hauteur mesurée de la barre', () => {
  expect(stickyBuyBarOffsetPx({ isLargeScreen: false, height: 87.6 })).toBe(88);
  expect(stickyBuyBarOffsetPx({ isLargeScreen: false, height: 0 })).toBe(0);
});
