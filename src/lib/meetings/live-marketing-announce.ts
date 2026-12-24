/**
 * Annonce automatique d'un live vers les comptes Marketing connectés (module pur).
 * - lien partageable selon l'audience (public → /live/{slug}, clients → /client-live/{token}) ;
 * - texte d'annonce propre ;
 * - résumé lisible par plateforme pour l'équipe.
 */

import { APP_ORIGIN } from "@/lib/meetings/live-announce";

/** Objectif enregistré dans SocialAdCampaignRecord pour les annonces automatiques de live. */
export const LIVE_AUTO_ANNOUNCE_OBJECTIVE = "live_announce";

export type MarketingAnnounceStatus =
  /** Publié directement via une connexion API active. */
  | "published"
  /** Compte connecté en mode direct : annonce enregistrée, prête à partager en 1 clic. */
  | "ready"
  /** La publication directe a échoué : annonce enregistrée pour partage manuel. */
  | "failed";

export type MarketingAnnounceItem = {
  platform: string;
  label: string;
  accountId: string;
  status: MarketingAnnounceStatus;
  /** Vrai si l'annonce existait déjà pour ce live (aucun doublon créé). */
  duplicate: boolean;
};

export type MarketingAnnounceSummary = {
  /** Nombre de comptes Marketing connectés de l'entreprise. */
  connectedCount: number;
  /** Comptes annoncés (publiés ou prêts à partager). */
  announcedCount: number;
  publishedCount: number;
  readyCount: number;
  failedCount: number;
  /** Live réservé à l'équipe : aucune annonce externe. */
  skippedInternal: boolean;
  liveUrl: string | null;
  content: string | null;
  items: MarketingAnnounceItem[];
  summary: string;
};

export const SOCIAL_PLATFORM_LABELS: Record<string, string> = {
  meta: "Meta",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  youtube: "YouTube",
  google: "Google",
  x: "X",
  twitter: "X",
};

export function socialPlatformLabel(platform: string): string {
  return SOCIAL_PLATFORM_LABELS[platform] ?? platform;
}

export function emptyMarketingAnnounceSummary(
  partial: Partial<MarketingAnnounceSummary> = {}
): MarketingAnnounceSummary {
  return {
    connectedCount: 0,
    announcedCount: 0,
    publishedCount: 0,
    readyCount: 0,
    failedCount: 0,
    skippedInternal: false,
    liveUrl: null,
    content: null,
    items: [],
    summary: "",
    ...partial,
  };
}

/** Nom stable de l'enregistrement Marketing d'une annonce de live (clé d'idempotence). */
export function liveAutoAnnounceRecordName(liveId: string): string {
  return `Annonce live ${liveId}`;
}

/**
 * Lien partageable à l'extérieur pour un live.
 * - public : /live/{slug}
 * - clients : /client-live/{token}
 * - équipe seulement : null (pas d'annonce externe)
 */
export function marketingLiveShareUrl(live: {
  audience: string;
  slug: string;
  shareToken: string;
}): string | null {
  if (live.audience === "public") return `${APP_ORIGIN}/live/${encodeURIComponent(live.slug)}`;
  if (live.audience === "clients") {
    return `${APP_ORIGIN}/client-live/${encodeURIComponent(live.shareToken)}`;
  }
  return null;
}

export function buildMarketingLiveAnnouncement(input: {
  title?: string | null;
  liveUrl: string;
  companyName?: string | null;
}): string {
  const title = (input.title?.trim() || "Live KlirBuild").slice(0, 120);
  const brand = input.companyName?.trim();
  return `🔴 EN DIRECT — ${title}\n\nRejoignez-nous en direct${brand ? ` avec ${brand}` : ""} :\n${input.liveUrl}`;
}

function joinLabels(labels: string[]): string {
  const unique = [...new Set(labels)];
  if (unique.length <= 1) return unique.join("");
  return `${unique.slice(0, -1).join(", ")} et ${unique[unique.length - 1]}`;
}

/** Phrase de statut affichée à l'équipe après le démarrage du live. */
export function summarizeMarketingAnnounce(
  s: Omit<MarketingAnnounceSummary, "summary">
): string {
  if (s.skippedInternal) {
    return "Live réservé à l'équipe : aucune annonce sur les réseaux sociaux.";
  }
  if (s.connectedCount === 0) {
    return "Aucun compte Marketing connecté — connectez vos réseaux dans Marketing PME (inclus dans Business).";
  }
  const published = s.items.filter((i) => i.status === "published").map((i) => i.label);
  const ready = s.items.filter((i) => i.status !== "published").map((i) => i.label);
  const parts: string[] = [];
  if (published.length) {
    parts.push(`Annoncé automatiquement sur ${joinLabels(published)}`);
  }
  if (ready.length) {
    parts.push(
      `${published.length ? "a" : "A"}nnonce prête à partager en 1 clic sur ${joinLabels(ready)}`
    );
  }
  const head = `Annoncé sur ${s.announcedCount} compte(s) connecté(s)`;
  return parts.length ? `${head} — ${parts.join(" ; ")}.` : `${head}.`;
}
