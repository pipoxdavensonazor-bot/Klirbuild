import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/auth-service";
import { canApp } from "@/lib/workforce/types";
import { prisma } from "@/lib/db";
import {
  connectFreeAccount,
  disconnectFreeAccount,
  isLiveSocialPlatform,
  listLiveSocialDestinations,
  liveAnnounceMessage,
  LIVE_SOCIAL_PLATFORMS,
  saveRtmpDestination,
  validateRtmpInput,
} from "@/lib/meetings/live-social";
import { safeHttpsUrl } from "@/lib/meetings/free-live";
import {
  isZernioEnabled,
  publishViaZernio,
} from "@/lib/social-ads/zernio-service";

export const runtime = "nodejs";

async function hostContext() {
  const session = await requireSession();
  if (session instanceof NextResponse) return { error: session };
  if (!canApp(session.role, "live:host") && !canApp(session.role, "meetings:host")) {
    return {
      error: NextResponse.json({ error: "Permission refusée." }, { status: 403 }),
    };
  }
  let companyName = "Mon entreprise";
  const company = await prisma.company.findUnique({
    where: { id: session.companyId },
    select: { name: true },
  });
  if (company?.name) companyName = company.name;
  return { enriched: session, companyName };
}

export async function GET() {
  const ctx = await hostContext();
  if ("error" in ctx && ctx.error) return ctx.error;

  const destinations = await listLiveSocialDestinations(ctx.enriched.companyId);
  return NextResponse.json({
    destinations,
    // Connexion toujours directe dans KlirBuild (sans intermédiaire).
    provider: "free",
    connectionMode: "direct",
    platforms: [...LIVE_SOCIAL_PLATFORMS],
  });
}

export async function POST(request: Request) {
  const ctx = await hostContext();
  if ("error" in ctx && ctx.error) return ctx.error;

  const body = await request.json().catch(() => ({}));
  const action = typeof body.action === "string" ? body.action : "";
  const companyId = ctx.enriched.companyId;
  const companyName = ctx.companyName;

  if (action === "oauth_url") {
    const platform =
      typeof body.platform === "string" ? body.platform.trim() : "";
    if (!isLiveSocialPlatform(platform)) {
      return NextResponse.json({ error: "Plateforme invalide." }, { status: 400 });
    }
    // Connexion directe : le formulaire s'ouvre dans KlirBuild, aucune redirection externe,
    // même si une API de publication est configurée.
    return NextResponse.json({
      freeConnect: true,
      platform,
      provider: "free",
      connectionMode: "direct",
    });
  }

  if (action === "connect_free") {
    const platform =
      typeof body.platform === "string" ? body.platform.trim() : "";
    if (!isLiveSocialPlatform(platform)) {
      return NextResponse.json({ error: "Plateforme invalide." }, { status: 400 });
    }
    const result = await connectFreeAccount(companyId, platform, {
      handle: body.handle,
      profileUrl: body.profileUrl,
      rtmpUrl: body.rtmpUrl,
      streamKey: body.streamKey,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    const destinations = await listLiveSocialDestinations(companyId);
    return NextResponse.json({ ok: true, destinations });
  }

  if (action === "disconnect_free") {
    const platform =
      typeof body.platform === "string" ? body.platform.trim() : "";
    if (!isLiveSocialPlatform(platform)) {
      return NextResponse.json({ error: "Plateforme invalide." }, { status: 400 });
    }
    await disconnectFreeAccount(companyId, platform);
    const destinations = await listLiveSocialDestinations(companyId);
    return NextResponse.json({ ok: true, destinations });
  }

  if (action === "save_rtmp") {
    const platform =
      typeof body.platform === "string" ? body.platform.trim() : "";
    if (!isLiveSocialPlatform(platform)) {
      return NextResponse.json({ error: "Plateforme invalide." }, { status: 400 });
    }
    const rtmp = validateRtmpInput({
      rtmpUrl: body.rtmpUrl,
      streamKey: body.streamKey,
    });
    if (!rtmp.ok) {
      return NextResponse.json({ error: rtmp.error }, { status: 400 });
    }
    await saveRtmpDestination(companyId, platform, rtmp.value);
    const destinations = await listLiveSocialDestinations(companyId);
    return NextResponse.json({ ok: true, destinations });
  }

  if (action === "announce") {
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim()
        : "Live KlirBuild";
    const liveUrl = safeHttpsUrl(body.liveUrl) ?? "";
    const platformIds = Array.isArray(body.platforms)
      ? body.platforms.filter(
          (p: unknown): p is string =>
            typeof p === "string" && isLiveSocialPlatform(p)
        )
      : [];
    if (!liveUrl) {
      return NextResponse.json(
        { error: "URL du live requise (https://…)." },
        { status: 400 }
      );
    }
    if (!platformIds.length) {
      return NextResponse.json(
        { error: "Choisissez au moins un réseau." },
        { status: 400 }
      );
    }

    const accounts = await prisma.socialAccountConnection.findMany({
      where: {
        companyId,
        platform: { in: platformIds },
        status: "connected",
      },
    });

    if (!accounts.length) {
      return NextResponse.json(
        {
          error:
            "Aucun compte connecté. Connectez YouTube / Facebook / TikTok / Instagram d’abord.",
        },
        { status: 400 }
      );
    }

    const content = liveAnnounceMessage({ title, liveUrl, companyName });

    // Publication directe seulement si l'API de publication est active et que tous les comptes
    // ciblés y sont reliés ; sinon annonce enregistrée dans Marketing, prête à partager.
    const directPublish =
      isZernioEnabled() &&
      accounts.every((a) => a.managedBy === "zernio" && Boolean(a.zernioAccountId));

    if (!directPublish) {
      for (const account of accounts) {
        try {
          await prisma.socialAdCampaignRecord.create({
            data: {
              companyId,
              accountId: account.id,
              name: `Annonce live — ${title}`.slice(0, 160),
              platform: account.platform,
              objective: "live_announce",
              status: "draft",
              dailyBudget: 0,
              content,
              publishMode: "manual_ready",
              startDate: new Date(),
            },
          });
        } catch {
          /* suivi best effort */
        }
      }
      return NextResponse.json({
        ok: true,
        simulated: true,
        message:
          "Annonce prête et enregistrée dans Marketing PME : copiez le texte ci-dessous et collez-le dans vos publications (inclus, sans intermédiaire).",
        content,
        accountIds: accounts.map((a) => a.id),
        destinations: await listLiveSocialDestinations(companyId),
      });
    }

    const published = await publishViaZernio(companyId, companyName, {
      name: `Live — ${title}`,
      content,
      accountIds: accounts.map((a) => a.id),
      mode: "now",
      objective: "awareness",
    });
    if ("error" in published && published.error) {
      return NextResponse.json({ error: published.error }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      published,
      destinations: await listLiveSocialDestinations(companyId),
    });
  }

  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}
