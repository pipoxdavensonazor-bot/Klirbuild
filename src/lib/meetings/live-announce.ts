/**
 * Annonce & activation automatique des lives (module pur : client + serveur).
 * - bandeau « EN DIRECT » dans toute l'application ;
 * - post de feed + notification à l'ouverture d'un live ;
 * - activation automatique des pages /live/[slug] et /client-live/[token].
 */

export type LiveStatus = "scheduled" | "live" | "ended";

export const APP_ORIGIN = "https://klirline.app";

/** Intervalle de sondage du bandeau « EN DIRECT » (onglet visible). */
export const LIVE_BANNER_POLL_MS = 25_000;
/** Intervalle de sondage des pages spectateur (onglet visible). */
export const LIVE_VIEWER_POLL_MS = 7_000;
/** Un live « en cours » depuis plus longtemps est considéré comme oublié. */
export const LIVE_STALE_AFTER_MS = 12 * 60 * 60 * 1000;

export function normalizeLiveStatus(value: unknown): LiveStatus | null {
  return value === "scheduled" || value === "live" || value === "ended" ? value : null;
}

export function isLiveActive(
  status: unknown,
  startedAt?: string | Date | null,
  now: number = Date.now()
): boolean {
  if (status !== "live") return false;
  if (!startedAt) return true;
  const t = new Date(startedAt).getTime();
  if (Number.isNaN(t)) return true;
  return now - t < LIVE_STALE_AFTER_MS;
}

/** Vue d'un spectateur selon l'état du live. */
export type LiveViewState = "waiting" | "live" | "ended" | "unknown";

export function liveViewState(status: unknown): LiveViewState {
  const s = normalizeLiveStatus(status);
  if (s === "scheduled") return "waiting";
  if (s === "live") return "live";
  if (s === "ended") return "ended";
  return "unknown";
}

/** Délai du prochain sondage : null = ne plus sonder (live terminé / onglet masqué). */
export function nextPollDelay(
  state: LiveViewState,
  baseMs: number,
  tabVisible: boolean
): number | null {
  if (state === "ended") return null;
  if (!tabVisible) return null;
  return baseMs;
}

/** Lien de jointure DANS l'application, pour les membres connectés. */
export function memberLivePath(liveId: string): string {
  return `/feed?live=${encodeURIComponent(liveId)}`;
}

export type ActiveLiveSummary = {
  id: string;
  title: string;
  slug: string;
  audience: string;
  startedAt: string | null;
  joinPath: string;
};

export function toActiveLiveSummary(row: {
  id: string;
  title?: string | null;
  slug: string;
  audience: string;
  startedAt?: Date | string | null;
}): ActiveLiveSummary {
  const started =
    row.startedAt instanceof Date
      ? row.startedAt.toISOString()
      : typeof row.startedAt === "string"
        ? row.startedAt
        : null;
  return {
    id: row.id,
    title: row.title?.trim() || "Live KlirBuild",
    slug: row.slug,
    audience: row.audience,
    startedAt: started,
    joinPath: memberLivePath(row.id),
  };
}

export type LiveAnnouncement = {
  postBody: string;
  notificationTitle: string;
  notificationBody: string;
  href: string;
};

/** Textes d'annonce (post de feed + notification) d'un live qui démarre. */
export function buildLiveAnnouncement(input: {
  id: string;
  title?: string | null;
  audience: string;
  slug: string;
  shareToken: string;
}): LiveAnnouncement {
  const title = (input.title?.trim() || "Live KlirBuild").slice(0, 120);
  const href = memberLivePath(input.id);
  const sharePath =
    input.audience === "public"
      ? `/live/${input.slug}`
      : input.audience === "clients"
        ? `/client-live/${input.shareToken}`
        : href;
  return {
    postBody: `🔴 EN DIRECT — ${title}\nRejoignez le live maintenant : ${APP_ORIGIN}${sharePath}`,
    notificationTitle: `🔴 EN DIRECT — ${title}`,
    notificationBody: "Le live vient de commencer. Touchez pour le rejoindre dans KlirBuild.",
    href,
  };
}
