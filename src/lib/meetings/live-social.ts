import { getUploadsKv } from "@/lib/storage/kv";
import { prisma } from "@/lib/db";
import { hasDatabase } from "@/lib/auth/auth-service";
import {
  FREE_LIVE_PLATFORMS,
  FREE_LIVE_PRESETS,
  isFreeLivePlatform,
  safeHttpsUrl,
  validateHandle,
  validateProfileUrl,
  validateRtmpUrl,
  validateStreamKey,
  type Validated,
} from "@/lib/meetings/free-live";
import type { SocialPlatform } from "@/lib/reports/types";

export const LIVE_SOCIAL_PLATFORMS = FREE_LIVE_PLATFORMS;

export type LiveSocialPlatform = (typeof LIVE_SOCIAL_PLATFORMS)[number];

export type LiveSocialDestination = {
  platform: LiveSocialPlatform;
  accountId?: string;
  accountName?: string;
  handle?: string;
  /** Lien de profil https (jamais la clé de stream). */
  profileUrl?: string;
  status: "connected" | "disconnected" | "needs_reauth";
  rtmpUrl?: string;
  /** Vrai si une clé est enregistrée — la clé elle-même n'est JAMAIS renvoyée. */
  hasStreamKey: boolean;
};

type RtmpStore = {
  rtmpUrl?: string;
  streamKey?: string;
  profileUrl?: string;
  updatedAt: string;
};

function rtmpKey(companyId: string, platform: string) {
  return `live-rtmp:${companyId}:${platform}`;
}

const memoryRtmp = new Map<string, RtmpStore>();

export function isLiveSocialPlatform(v: string): v is LiveSocialPlatform {
  return isFreeLivePlatform(v);
}

export async function getRtmpDestination(
  companyId: string,
  platform: LiveSocialPlatform
): Promise<RtmpStore | null> {
  const kv = await getUploadsKv();
  if (kv) {
    const raw = await kv.get(rtmpKey(companyId, platform));
    if (!raw || typeof raw !== "string") return null;
    try {
      return JSON.parse(raw) as RtmpStore;
    } catch {
      return null;
    }
  }
  return memoryRtmp.get(rtmpKey(companyId, platform)) ?? null;
}

export async function saveRtmpDestination(
  companyId: string,
  platform: LiveSocialPlatform,
  input: { rtmpUrl?: string; streamKey?: string; profileUrl?: string }
) {
  const prev = (await getRtmpDestination(companyId, platform)) ?? {
    updatedAt: new Date().toISOString(),
  };
  const next: RtmpStore = {
    rtmpUrl: input.rtmpUrl?.trim() || prev.rtmpUrl,
    streamKey:
      input.streamKey !== undefined
        ? input.streamKey.trim() || undefined
        : prev.streamKey,
    profileUrl:
      input.profileUrl !== undefined
        ? input.profileUrl.trim() || undefined
        : prev.profileUrl,
    updatedAt: new Date().toISOString(),
  };
  const kv = await getUploadsKv();
  if (kv) {
    await kv.put(rtmpKey(companyId, platform), JSON.stringify(next), {
      expirationTtl: 60 * 60 * 24 * 365,
    });
  } else {
    memoryRtmp.set(rtmpKey(companyId, platform), next);
  }
  return next;
}

export async function clearRtmpDestination(
  companyId: string,
  platform: LiveSocialPlatform
) {
  const kv = await getUploadsKv();
  if (kv) {
    await kv.delete(rtmpKey(companyId, platform));
  } else {
    memoryRtmp.delete(rtmpKey(companyId, platform));
  }
}

/** Valide la partie RTMP (URL + clé optionnelle) d'un formulaire de connexion. */
export function validateRtmpInput(input: {
  rtmpUrl?: unknown;
  streamKey?: unknown;
}): Validated<{ rtmpUrl?: string; streamKey?: string }> {
  const out: { rtmpUrl?: string; streamKey?: string } = {};
  if (typeof input.rtmpUrl === "string" && input.rtmpUrl.trim()) {
    const r = validateRtmpUrl(input.rtmpUrl);
    if (!r.ok) return r;
    out.rtmpUrl = r.value;
  }
  if (typeof input.streamKey === "string" && input.streamKey.trim()) {
    const r = validateStreamKey(input.streamKey);
    if (!r.ok) return r;
    out.streamKey = r.value;
  }
  return { ok: true, value: out };
}

/**
 * Connexion gratuite sans OAuth ni Zernio : enregistre le nom de page (base KlirBuild)
 * et, pour les plateformes Live, l'URL RTMP / la clé / le lien de profil (KV chiffré côté Cloudflare).
 * Toutes les écritures sont limitées à `companyId`.
 */
export async function connectFreeAccount(
  companyId: string,
  platform: SocialPlatform,
  input: {
    handle?: unknown;
    profileUrl?: unknown;
    rtmpUrl?: unknown;
    streamKey?: unknown;
  }
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!hasDatabase()) {
    return { ok: false, error: "Base de données requise pour enregistrer la connexion." };
  }
  const handle = validateHandle(input.handle);
  if (!handle.ok) return handle;

  let profileUrl: string | undefined;
  if (typeof input.profileUrl === "string" && input.profileUrl.trim()) {
    const p = validateProfileUrl(input.profileUrl);
    if (!p.ok) return p;
    profileUrl = p.value;
  }

  const isLive = isLiveSocialPlatform(platform);
  let rtmp: { rtmpUrl?: string; streamKey?: string } = {};
  if (isLive) {
    const r = validateRtmpInput(input);
    if (!r.ok) return r;
    rtmp = r.value;
  }

  await prisma.socialAccountConnection.upsert({
    where: { companyId_platform: { companyId, platform } },
    create: {
      companyId,
      platform,
      accountName: handle.value,
      handle: handle.value,
      status: "connected",
      managedBy: "free",
      connectedAt: new Date(),
      currency: "CAD",
    },
    update: {
      accountName: handle.value,
      handle: handle.value,
      status: "connected",
      managedBy: "free",
      connectedAt: new Date(),
    },
  });

  if (isLive) {
    const preset = FREE_LIVE_PRESETS[platform];
    await saveRtmpDestination(companyId, platform, {
      rtmpUrl: rtmp.rtmpUrl ?? (preset.rtmpUrl || undefined),
      streamKey: rtmp.streamKey,
      profileUrl,
    });
  }
  return { ok: true };
}

export async function disconnectFreeAccount(
  companyId: string,
  platform: SocialPlatform
) {
  if (hasDatabase()) {
    await prisma.socialAccountConnection.updateMany({
      where: { companyId, platform },
      data: { status: "disconnected", connectedAt: null },
    });
  }
  if (isLiveSocialPlatform(platform)) {
    await clearRtmpDestination(companyId, platform);
  }
}

export async function listLiveSocialDestinations(
  companyId: string
): Promise<LiveSocialDestination[]> {
  const accounts = hasDatabase()
    ? await prisma.socialAccountConnection.findMany({
        where: {
          companyId,
          platform: { in: [...LIVE_SOCIAL_PLATFORMS] },
        },
      })
    : [];

  const byPlatform = new Map(accounts.map((a) => [a.platform, a]));

  const out: LiveSocialDestination[] = [];
  for (const platform of LIVE_SOCIAL_PLATFORMS) {
    const row = byPlatform.get(platform);
    const rtmp = await getRtmpDestination(companyId, platform);
    const status =
      row?.status === "connected"
        ? "connected"
        : row?.status === "needs_reauth"
          ? "needs_reauth"
          : "disconnected";
    out.push({
      platform,
      accountId: row?.id,
      accountName: row?.accountName,
      handle: row?.handle,
      profileUrl: safeHttpsUrl(rtmp?.profileUrl) ?? undefined,
      status,
      rtmpUrl: rtmp?.rtmpUrl,
      hasStreamKey: Boolean(rtmp?.streamKey),
    });
  }
  return out;
}

export function liveAnnounceMessage(input: {
  title: string;
  liveUrl: string;
  companyName?: string;
}) {
  const brand = input.companyName?.trim() || "KlirBuild";
  return `🔴 LIVE — ${input.title}\n\nRejoignez-nous en direct sur ${brand} :\n${input.liveUrl}`;
}
