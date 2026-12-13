"use client";

import { useEffect, useRef, useState } from "react";
import {
  LIVE_VIEWER_POLL_MS,
  liveViewState,
  nextPollDelay,
  normalizeLiveStatus,
  type LiveStatus,
  type LiveViewState,
} from "@/lib/meetings/live-announce";

/**
 * Sonde doucement (onglet visible) l'état d'un live pour activer la page
 * automatiquement dès que le live démarre, ou afficher « Live terminé ».
 * `fetchStatus` retourne null quand l'élément n'est pas un live (ex. réunion) :
 * le sondage s'arrête alors.
 */
export function useLiveStatus(
  fetchStatus: () => Promise<LiveStatus | null>,
  intervalMs: number = LIVE_VIEWER_POLL_MS
): { status: LiveStatus | null; view: LiveViewState; loaded: boolean } {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const fetchRef = useRef(fetchStatus);
  const lastRef = useRef<LiveStatus | null>(null);

  useEffect(() => {
    fetchRef.current = fetchStatus;
  }, [fetchStatus]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      let next: LiveStatus | null = null;
      let failed = false;
      try {
        next = normalizeLiveStatus(await fetchRef.current());
      } catch {
        failed = true; // erreur réseau passagère : on réessaie au prochain cycle
      }
      if (cancelled) return;
      setLoaded(true);
      if (next) {
        lastRef.current = next;
        setStatus(next);
      }
      schedule(failed ? (lastRef.current ?? "scheduled") : next);
    };

    const schedule = (current: LiveStatus | null) => {
      if (timer) clearTimeout(timer);
      if (!current) return; // pas un live : rien à sonder
      const delay = nextPollDelay(
        liveViewState(current),
        intervalMs,
        document.visibilityState === "visible"
      );
      if (delay !== null) timer = setTimeout(() => void tick(), delay);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void tick();
      }
    };

    void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs]);

  return { status, view: liveViewState(status), loaded };
}
