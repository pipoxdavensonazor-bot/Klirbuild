/** CSS variable used by the WhatsApp FAB to sit above the mobile buy bar. */
export const STICKY_BUY_BAR_CSS_VAR = '--store-sticky-buy-bar-height';
export const STICKY_BUY_BAR_ID = 'store-sticky-buy-bar';

/** Tailwind `lg` starts at 1024px; the buy bar is `lg:hidden`. */
export const BUY_BAR_LARGE_SCREEN_MQ = '(min-width: 1024px)';

export function stickyBuyBarOffsetPx(opts: { isLargeScreen: boolean; height: number }): number {
  if (opts.isLargeScreen) return 0;
  return Math.max(0, Math.round(opts.height));
}

export function applyStickyBuyBarHeight(el: HTMLElement | null, isLargeScreen?: boolean): number {
  const large =
    isLargeScreen ??
    (typeof window !== 'undefined' && window.matchMedia(BUY_BAR_LARGE_SCREEN_MQ).matches);
  const height = el ? el.getBoundingClientRect().height : 0;
  const offset = stickyBuyBarOffsetPx({ isLargeScreen: large, height });
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty(STICKY_BUY_BAR_CSS_VAR, `${offset}px`);
  }
  return offset;
}

export function clearStickyBuyBarHeight() {
  if (typeof document !== 'undefined') {
    document.documentElement.style.removeProperty(STICKY_BUY_BAR_CSS_VAR);
  }
}
