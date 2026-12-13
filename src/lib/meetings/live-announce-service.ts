import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import {
  LIVE_STALE_AFTER_MS,
  buildLiveAnnouncement,
  toActiveLiveSummary,
  type ActiveLiveSummary,
} from "@/lib/meetings/live-announce";
import { createNotification } from "@/lib/notifications/notification-service";

type LiveRow = {
  id: string;
  companyId: string;
  title?: string | null;
  audience: string;
  slug: string;
  shareToken: string;
  clientIds?: string[];
};

/**
 * Annonce automatique d'un live qui démarre : post de feed + notification.
 * Idempotent (un seul post / une seule notification par live) et « best effort » :
 * ne lève jamais d'erreur — démarrer un live ne doit pas échouer à cause de l'annonce.
 */
export async function announceLiveStarted(
  live: LiveRow,
  author?: { id?: string; name?: string }
): Promise<{ postCreated: boolean; notified: boolean }> {
  const result = { postCreated: false, notified: false };
  if (!hasDatabase()) return result;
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
      const created = await createNotification({
        companyId: live.companyId,
        title: text.notificationTitle,
        body: text.notificationBody,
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
