"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Radio, X } from "lucide-react";
import { apiUrl } from "@/lib/api-client";
import {
  LIVE_BANNER_POLL_MS,
  type ActiveLiveSummary,
} from "@/lib/meetings/live-announce";

const DISMISS_KEY = "klirbuild:live-banner-dismissed";

function readDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Bandeau « EN DIRECT » affiché automatiquement en haut de l'application quand
 * un live de l'entreprise est en cours ; disparaît seul à la fin du live.
 * Sondage doux (25 s, onglet visible uniquement).
 */
export function ActiveLiveBanner() {
  const t = useTranslations();
  const [lives, setLives] = useState<ActiveLiveSummary[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const stoppedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (stoppedRef.current || document.visibilityState !== "visible") return;
    try {
      const res = await fetch(apiUrl("/api/live/active"), {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        stoppedRef.current = true; // pas de session / pas d'accès : on arrête
        setLives([]);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { lives?: ActiveLiveSummary[] };
      setLives(Array.isArray(data.lives) ? data.lives : []);
    } catch {
      /* réseau : on réessaie au prochain cycle */
    }
  }, []);

  useEffect(() => {
    setDismissed(readDismissed());
    void refresh();
    const timer = window.setInterval(() => void refresh(), LIVE_BANNER_POLL_MS);
    const onVisible = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const visible = lives.filter((l) => !dismissed.includes(l.id));
  if (!visible.length) return null;

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  }

  return (
    <div role="status" aria-live="polite" className="space-y-px">
      {visible.map((live) => (
        <div
          key={live.id}
          className="flex flex-wrap items-center justify-between gap-2 bg-red-600 px-4 py-2 text-sm text-white"
        >
          <p className="flex min-w-0 items-center gap-2 font-medium">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
            </span>
            <span className="font-semibold">{t("live.bannerLive")}</span>
            <span className="truncate">· {live.title}</span>
          </p>
          <div className="flex items-center gap-2">
            <Link
              href={live.joinPath}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1 text-sm font-semibold text-red-700 hover:bg-red-50"
            >
              <Radio className="h-4 w-4" />
              Rejoindre le live
            </Link>
            <button
              type="button"
              aria-label={t("live.hideBanner")}
              className="rounded p-1 hover:bg-red-700"
              onClick={() => dismiss(live.id)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
