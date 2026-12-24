import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import {
  LIVE_STALE_AFTER_MS,
  buildLiveAnnouncement,
  toActiveLiveSummary,
  type ActiveLiveSummary,
} from "@/lib/meetings/live-announce";
import {
  LIVE_AUTO_ANNOUNCE_OBJECTIVE,
  buildMarketingLiveAnnouncement,
  emptyMarketingAnnounceSummary,
  liveAutoAnnounceRecordName,
  marketingLiveShareUrl,
  socialPlatformLabel,
  summarizeMarketingAnnounce,
  type MarketingAnnounceItem,
  type MarketingAnnounceStatus,
  type MarketingAnnounceSummary,
} from "@/lib/meetings/live-marketing-announce";
import { createNotification } from "@/lib/notifications/notification-service";
import { isZernioEnabled, publishViaZernio } from "@/lib/social-ads/zernio-service";

type LiveRow = {
  id: string;
  companyId: string;
  title?: string | null;
  audience: string;
  slug: string;
  shareToken: string;
  clientIds?: string[];
};

export type LiveAnnounceResult = {
  postCreated: boolean;
  notified: boolean;
  marketing: MarketingAnnounceSummary;
};

/** Un compte peut être publié directement seulement s'il a été relié via l'API de publication active. */
export function canPublishDirectly(account: {
  managedBy?: string | null;
  zernioAccountId?: string | null;
}): boolean {
  return (
    isZernioEnabled() &&
    account.managedBy === "zernio" &&
    Boolean(account.zernioAccountId)
  );
}

function statusFromRecord(record: { status: string; publishMode: string | null }): MarketingAnnounceStatus {
  if (record.publishMode === "auto_published") return "published";
  if (record.publishMode === "auto_failed") return "failed";
  return "ready";
}

function finalize(summary: MarketingAnnounceSummary): MarketingAnnounceSummary {
  summary.publishedCount = summary.items.filter((i) => i.status === "published").length;
  summary.readyCount = summary.items.filter((i) => i.status === "ready").length;
  summary.failedCount = summary.items.filter((i) => i.status === "failed").length;
  summary.announcedCount = summary.items.length;
  summary.summary = summarizeMarketingAnnounce(summary);
  return summary;
}

/**
 * Annonce automatique d'un live vers tous les comptes Marketing connectés (SocialAccountConnection).
 * - connexion API active : publication directe ;
 * - connexion directe (incluse, sans intermédiaire) : annonce enregistrée dans Marketing, prête à partager.
 * Idempotent (un enregistrement par live et par compte) ; isolé par plateforme ; ne lève jamais.
 */
export async function announceLiveToMarketingAccounts(
  live: LiveRow
): Promise<MarketingAnnounceSummary> {
  const summary = emptyMarketingAnnounceSummary();
  try {
    const liveUrl = marketingLiveShareUrl(live);
    if (!liveUrl) {
      summary.skippedInternal = true;
      return finalize(summary);
    }
    summary.liveUrl = liveUrl;

    const accounts = await prisma.socialAccountConnection.findMany({
      where: { companyId: live.companyId, status: "connected" },
      orderBy: { platform: "asc" },
    });
    summary.connectedCount = accounts.length;
    if (!accounts.length) return finalize(summary);

    let companyName: string | null = null;
    try {
      const company = await prisma.company.findUnique({
        where: { id: live.companyId },
        select: { name: true },
      });
      companyName = company?.name ?? null;
    } catch {
      companyName = null;
    }

    const content = buildMarketingLiveAnnouncement({
      title: live.title,
      liveUrl,
      companyName,
    });
    summary.content = content;
    const recordName = liveAutoAnnounceRecordName(live.id);

    for (const account of accounts) {
      const base = {
        platform: account.platform,
        label: socialPlatformLabel(account.platform),
        accountId: account.id,
      };
      try {
        const existing = await prisma.socialAdCampaignRecord.findFirst({
          where: {
            companyId: live.companyId,
            accountId: account.id,
            objective: LIVE_AUTO_ANNOUNCE_OBJECTIVE,
            name: recordName,
          },
          select: { id: true, status: true, publishMode: true },
        });
        if (existing) {
          summary.items.push({ ...base, status: statusFromRecord(existing), duplicate: true });
          continue;
        }

        let status: MarketingAnnounceStatus = "ready";
        let publishMode = "auto_ready";
        if (canPublishDirectly(account)) {
          try {
            const published = await publishViaZernio(live.companyId, companyName ?? "Mon entreprise", {
              name: recordName,
              content,
              accountIds: [account.id],
              mode: "now",
              objective: LIVE_AUTO_ANNOUNCE_OBJECTIVE,
            });
            if ("error" in published && published.error) {
              status = "failed";
              publishMode = "auto_failed";
            } else {
              status = "published";
              publishMode = "auto_published";
            }
          } catch (e) {
            status = "failed";
            publishMode = "auto_failed";
            console.warn(
              `[live-announce] publication ${account.platform} failed:`,
              e instanceof Error ? e.message : e
            );
          }
        }

        // Trace dans Marketing (SocialAdCampaignRecord) : texte + lien prêts à partager.
        // La publication directe crée déjà son propre enregistrement ; on garde une trace
        // d'idempotence distincte uniquement si elle n'existe pas encore.
        const already = await prisma.socialAdCampaignRecord.findFirst({
          where: {
            companyId: live.companyId,
            accountId: account.id,
            objective: LIVE_AUTO_ANNOUNCE_OBJECTIVE,
            name: recordName,
          },
          select: { id: true },
        });
        if (already) {
          await prisma.socialAdCampaignRecord.update({
            where: { id: already.id },
            data: { publishMode, status: status === "published" ? "active" : "draft" },
          });
        } else {
          await prisma.socialAdCampaignRecord.create({
            data: {
              companyId: live.companyId,
              accountId: account.id,
              name: recordName,
              platform: account.platform,
              objective: LIVE_AUTO_ANNOUNCE_OBJECTIVE,
              status: status === "published" ? "active" : "draft",
              dailyBudget: 0,
              content,
              publishMode,
              startDate: new Date(),
            },
          });
        }
        summary.items.push({ ...base, status, duplicate: false } satisfies MarketingAnnounceItem);
      } catch (e) {
        // Une plateforme en erreur ne bloque jamais les autres ni le démarrage du live.
        console.warn(
          `[live-announce] marketing ${account.platform} failed:`,
          e instanceof Error ? e.message : e
        );
        summary.items.push({ ...base, status: "failed", duplicate: false });
      }
    }
  } catch (e) {
    console.warn(
      "[live-announce] marketing accounts failed:",
      e instanceof Error ? e.message : e
    );
  }
  return finalize(summary);
}

/**
 * Annonce automatique d'un live qui démarre : post de feed + notification
 * + annonce sur les comptes Marketing connectés.
 * Idempotent (un seul post / une seule notification / une annonce par compte et par live)
 * et « best effort » : ne lève jamais d'erreur — démarrer un live ne doit pas échouer à cause de l'annonce.
 */
export async function announceLiveStarted(
  live: LiveRow,
  author?: { id?: string; name?: string }
): Promise<LiveAnnounceResult> {
  const result: LiveAnnounceResult = {
    postCreated: false,
    notified: false,
    marketing: emptyMarketingAnnounceSummary(),
  };
  if (!hasDatabase()) return result;

  // Comptes Marketing connectés (isolé : ne bloque jamais le post / la notification).
  try {
    result.marketing = await announceLiveToMarketingAccounts(live);
  } catch (e) {
    console.warn(
      "[live-announce] marketing failed:",
      e instanceof Error ? e.message : e
    );
  }

  try {
    const text = buildLiveAnnouncement(live);

    const existingPost = await prisma.feedPost.findFirst({
      where: { liveSessionId: live.id, companyId: live.companyId },
      select: { id: true },
    });
    if (!existingPost) {
      await prisma.feedPost.create({
        data: {
          companyId: live.companyId,
          authorId: author?.id,
          authorName: author?.name || "KlirBuild",
          body: text.postBody,
          audience: live.audience,
          liveSessionId: live.id,
          clientIds: live.clientIds ?? [],
        },
      });
      result.postCreated = true;
    }

    const existingNotif = await prisma.notification.findFirst({
      where: { companyId: live.companyId, href: text.href, title: text.notificationTitle },
      select: { id: true },
    });
    if (!existingNotif) {
      const marketingLine = result.marketing.summary;
      const created = await createNotification({
        companyId: live.companyId,
        title: text.notificationTitle,
        body: marketingLine
          ? `${text.notificationBody}\nMarketing : ${marketingLine}`
          : text.notificationBody,
        href: text.href,
      });
      result.notified = Boolean(created);
    }
  } catch (e) {
    console.warn(
      "[live-announce] failed:",
      e instanceof Error ? e.message : e
    );
  }
  return result;
}

/** Lives « en direct » de l'entreprise (bandeau global de l'application). */
export async function listActiveLives(companyId: string): Promise<ActiveLiveSummary[]> {
  if (!hasDatabase()) return [];
  try {
    const rows = await prisma.liveSession.findMany({
      where: {
        companyId,
        status: "live",
        OR: [
          { startedAt: null },
          { startedAt: { gte: new Date(Date.now() - LIVE_STALE_AFTER_MS) } },
        ],
      },
      orderBy: { startedAt: "desc" },
      take: 5,
    });
    return rows.map(toActiveLiveSummary);
  } catch {
    return [];
  }
}
