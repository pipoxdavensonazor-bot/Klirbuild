import { useEffect, type RefObject } from 'react';
import {
  applyStickyBuyBarHeight,
  BUY_BAR_LARGE_SCREEN_MQ,
  clearStickyBuyBarHeight,
} from './stickyBuyBar';

/** Publishes the visible mobile buy-bar height as a CSS variable on <html>. */
export function useStickyBuyBarReserve(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const apply = () => applyStickyBuyBarHeight(el);
    apply();

    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.addEventListener('resize', apply);
    const mq = window.matchMedia(BUY_BAR_LARGE_SCREEN_MQ);
    mq.addEventListener('change', apply);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', apply);
      mq.removeEventListener('change', apply);
      clearStickyBuyBarHeight();
    };
  }, [ref]);
}
