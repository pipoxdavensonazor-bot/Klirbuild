import { NextResponse } from "next/server";
import { requireCompanyContext } from "@/lib/auth/require-company";
import { prisma } from "@/lib/db";
import {
  connectSocialAccountViaKlirline,
  createSocialCampaign,
  disconnectSocialAccount,
  listSocialAccounts,
  listSocialCampaigns,
  reauthSocialAccount,
  socialAdsLoadErrorMessage,
  syncCampaignInsights,
} from "@/lib/social-ads/social-ads-service";
import {
  connectFreeAccount,
  disconnectFreeAccount,
} from "@/lib/meetings/live-social";
import {
  getAudienceRecommendations,
  getZernioNextSlot,
  isZernioEnabled,
  publishViaZernio,
  syncZernioAccounts,
} from "@/lib/social-ads/zernio-service";
import {
  getZernioConnectionsMeta,
  listZernioConnectionTiles,
} from "@/lib/social-ads/zernio-connections-service";
import { ZernioApiError } from "@/lib/social-ads/zernio-client";
import type { SocialPlatform } from "@/lib/reports/types";
import { requireCompanyPlanFeature } from "@/lib/billing/require-plan-server";

export const runtime = "nodejs";

const SOCIAL_PLATFORMS: readonly string[] = [
  "meta",
  "instagram",
  "facebook",
  "google",
  "linkedin",
  "tiktok",
  "youtube",
];

function isSocialPlatform(v: string): v is SocialPlatform {
  return SOCIAL_PLATFORMS.includes(v);
}

async function companyContext(): Promise<
  { companyId: string; companyName: string } | NextResponse
> {
  const auth = await requireCompanyContext();
  if (auth instanceof NextResponse) return auth;
  let companyName = "Mon entreprise";
  if (process.env.DATABASE_URL) {
    const company = await prisma.company.findUnique({
      where: { id: auth.companyId },
      select: { name: true },
    });
    if (company?.name) companyName = company.name;
  }
  return { companyId: auth.companyId, companyName };
}

export async function GET(request: Request) {
  try {
    const ctx = await companyContext();
    if (ctx instanceof NextResponse) return ctx;
    const { companyId, companyName } = ctx;
    const denied = await requireCompanyPlanFeature(companyId, "social_ads");
    if (denied) return denied;
    const url = new URL(request.url);
    const platform = url.searchParams.get("platform") as SocialPlatform | null;

    const [accounts, campaigns] = await Promise.all([
      listSocialAccounts(companyId, companyName),
      listSocialCampaigns(companyId),
    ]);

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "https://www.klirline.app";

    let audience = null;
    let nextSlot = null;
    if (platform) {
      audience = await getAudienceRecommendations(platform);
      if (isZernioEnabled()) {
        try {
          nextSlot = await getZernioNextSlot(companyId, companyName);
        } catch {
          nextSlot = null;
        }
      }
    }

    const zernioEnabled = isZernioEnabled();
    const [connections, zernioMeta] = zernioEnabled
      ? await Promise.all([
          listZernioConnectionTiles(companyId, companyName),
          getZernioConnectionsMeta(companyId, companyName),
        ])
      : [[], { profileId: null, dashboardUrl: "https://zernio.com/dashboard/connections", enabled: false }];

    return NextResponse.json({
      accounts,
      campaigns,
      connections,
      zernioMeta,
      // Connexion toujours directe dans KlirBuild (incluse dans Business, sans intermédiaire).
      // Une API de publication active reste un repli technique côté serveur uniquement.
      provider: "free",
      connectionMode: "direct",
      publishingApiEnabled: zernioEnabled,
      zernio: {
        enabled: zernioEnabled,
        dashboardUrl: "https://zernio.com/dashboard/connections",
        docsUrl: "https://docs.zernio.com",
        profileId: zernioMeta.profileId,
      },
      klirline: {
        contact: "Contact@klirline.ca",
        managedBy:
          "Marketing PME inclus dans Business — connexion directe de vos comptes, sans intermédiaire",
      },
      audience,
      nextSlot,
      callbackUrl: `${appUrl}/api/social-ads/callback`,
    });
  } catch (err) {
    console.error("[social-ads GET]", err);
    return NextResponse.json(
      {
        accounts: [],
        campaigns: [],
        error: socialAdsLoadErrorMessage(err),
        provider: isZernioEnabled() ? "zernio" : "free",
        klirline: {
          contact: "Contact@klirline.ca",
          managedBy: "Klirline.ca",
        },
        zernio: { enabled: isZernioEnabled() },
      },
      { status: 200 }
    );
  }
}

export async function POST(request: Request) {
  const ctx = await companyContext();
  if (ctx instanceof NextResponse) return ctx;
  const { companyId, companyName } = ctx;
  const denied = await requireCompanyPlanFeature(companyId, "social_ads");
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const action = typeof body.action === "string" ? body.action : "connect";

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "https://www.klirline.app";
  const callbackUrl = `${appUrl}/api/social-ads/callback`;

  try {
    if (action === "oauth_url") {
      const platformOrKey =
        (typeof body.platformId === "string" && body.platformId) ||
        (body.platform as SocialPlatform | undefined);
      if (!platformOrKey) {
        return NextResponse.json({ error: "Plateforme requise." }, { status: 400 });
      }
      // Connexion directe : formulaire dans KlirBuild, aucune redirection vers un intermédiaire,
      // même si une API de publication est configurée en environnement.
      return NextResponse.json({
        freeConnect: true,
        platform: platformOrKey,
        provider: "free",
        connectionMode: "direct",
      });
    }

    if (action === "connect_free") {
      const platform = typeof body.platform === "string" ? body.platform.trim() : "";
      if (!isSocialPlatform(platform)) {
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
      const accounts = await listSocialAccounts(companyId, companyName);
      return NextResponse.json({ ok: true, accounts, message: "Compte connecté (gratuit)." });
    }

    if (action === "sync_accounts") {
      if (!isZernioEnabled()) {
        return NextResponse.json({ error: "ZERNIO_API_KEY non configuré." }, { status: 503 });
      }
      const result = await syncZernioAccounts(companyId, companyName);
      const [accounts, connections] = await Promise.all([
        listSocialAccounts(companyId, companyName),
        listZernioConnectionTiles(companyId, companyName),
      ]);
      return NextResponse.json({ ...result, accounts, connections });
    }

    if (action === "connect") {
      const platform = body.platform as SocialPlatform;
      const accountId = typeof body.accountId === "string" ? body.accountId : "";
      if (!platform && !accountId) {
        return NextResponse.json({ error: "Plateforme ou ID requis." }, { status: 400 });
      }
      let plat = platform;
      if (!plat && accountId) {
        const accounts = await listSocialAccounts(companyId, companyName);
        plat = accounts.find((a) => a.id === accountId)?.platform ?? "meta";
      }
      const result = await connectSocialAccountViaKlirline(companyId, plat, {
        accountName: typeof body.accountName === "string" ? body.accountName : companyName,
        handle: typeof body.handle === "string" ? body.handle : undefined,
        adAccountId: typeof body.adAccountId === "string" ? body.adAccountId : undefined,
        klirlineRef: typeof body.klirlineRef === "string" ? body.klirlineRef : undefined,
      });
      return NextResponse.json({
        ...result,
        message: `Compte ${plat} connecté.`,
      });
    }

    if (action === "disconnect") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return NextResponse.json({ error: "ID requis." }, { status: 400 });
      const existing = await prisma.socialAccountConnection.findFirst({
            where: { id, companyId },
            select: { platform: true },
          });
      const result = await disconnectSocialAccount(companyId, id);
      if ("error" in result && result.error) {
        return NextResponse.json({ error: result.error }, { status: 404 });
      }
      if (existing && isSocialPlatform(existing.platform)) {
        // Connexion directe : efface aussi la clé de stream / URL RTMP enregistrées.
        await disconnectFreeAccount(companyId, existing.platform);
      }
      return NextResponse.json(result);
    }

    if (action === "reauth") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return NextResponse.json({ error: "ID requis." }, { status: 400 });
      await reauthSocialAccount(companyId, id);
      const platform = (body.platform as SocialPlatform) ?? "meta";
      // Réautorisation directe dans KlirBuild (formulaire de connexion), sans intermédiaire.
      return NextResponse.json({ freeConnect: true, platform, provider: "free" });
    }

    if (action === "sync") {
      const result = await syncCampaignInsights(companyId);
      const campaigns = await listSocialCampaigns(companyId);
      return NextResponse.json({ ...result, campaigns });
    }

    if (action === "audience") {
      const platform = body.platform as SocialPlatform;
      if (!platform) return NextResponse.json({ error: "Plateforme requise." }, { status: 400 });
      const audience = await getAudienceRecommendations(platform);
      let nextSlot = null;
      if (isZernioEnabled()) {
        try {
          nextSlot = await getZernioNextSlot(companyId, companyName);
        } catch {
          nextSlot = null;
        }
      }
      return NextResponse.json({ audience, nextSlot });
    }

    if (action === "publish") {
      // Repli technique : la publication directe n'est tentée que si une API de publication est
      // active ET que tous les comptes ciblés y sont reliés. Sinon (connexion directe incluse),
      // l'annonce est enregistrée dans Marketing, prête à publier en 1 clic.
      let directPublish = false;
      if (isZernioEnabled()) {
        const ids = Array.isArray(body.accountIds)
          ? body.accountIds.filter((id: unknown) => typeof id === "string")
          : typeof body.accountId === "string" && body.accountId
            ? [body.accountId]
            : [];
        if (ids.length) {
          const targets = await prisma.socialAccountConnection.findMany({
            where: { id: { in: ids }, companyId, status: "connected" },
            select: { managedBy: true, zernioAccountId: true },
          });
          directPublish =
            targets.length > 0 &&
            targets.every((t) => t.managedBy === "zernio" && Boolean(t.zernioAccountId));
        }
      }
      if (!directPublish) {
        const content = [
          typeof body.headline === "string" ? body.headline : "",
          typeof body.primaryText === "string" ? body.primaryText : "",
          typeof body.callToAction === "string" ? body.callToAction : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        const accountId =
          typeof body.accountId === "string" && body.accountId
            ? body.accountId
            : Array.isArray(body.accountIds) && typeof body.accountIds[0] === "string"
              ? body.accountIds[0]
              : "";
        const result = await createSocialCampaign(companyId, {
          name: typeof body.name === "string" ? body.name : "",
          accountId,
          platform: body.platform as SocialPlatform,
          objective: body.objective,
          dailyBudget: typeof body.dailyBudget === "number" ? body.dailyBudget : undefined,
          content: content || (typeof body.content === "string" ? body.content : undefined),
        });
        if ("error" in result && result.error) {
          return NextResponse.json({ error: result.error }, { status: 400 });
        }
        return NextResponse.json({
          ...result,
          simulated: true,
          content,
          message:
            "Annonce enregistrée dans Marketing PME — prête à publier en 1 clic sur vos comptes connectés.",
        });
      }
      const mode = body.mode as "now" | "schedule" | "queue";
      const headline = typeof body.headline === "string" ? body.headline : "";
      const primaryText = typeof body.primaryText === "string" ? body.primaryText : "";
      const callToAction = typeof body.callToAction === "string" ? body.callToAction : "";
      const content = [headline, primaryText, callToAction].filter(Boolean).join("\n\n");

      const accountIds = Array.isArray(body.accountIds)
        ? body.accountIds.filter((id: unknown) => typeof id === "string")
        : undefined;

      const result = await publishViaZernio(companyId, companyName, {
        name: typeof body.name === "string" ? body.name : "Publication",
        content: content || (typeof body.content === "string" ? body.content : ""),
        accountId: typeof body.accountId === "string" ? body.accountId : undefined,
        accountIds,
        platform: body.platform as SocialPlatform | undefined,
        mode: mode ?? "now",
        scheduledFor: typeof body.scheduledFor === "string" ? body.scheduledFor : undefined,
        timezone: typeof body.timezone === "string" ? body.timezone : "America/Toronto",
        mediaUrls: Array.isArray(body.mediaUrls) ? body.mediaUrls : undefined,
        objective: typeof body.objective === "string" ? body.objective : undefined,
        dailyBudget: typeof body.dailyBudget === "number" ? body.dailyBudget : undefined,
      });

      if ("error" in result && result.error) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      return NextResponse.json(result);
    }

    if (action === "launch_campaign") {
      const result = await createSocialCampaign(companyId, {
        name: typeof body.name === "string" ? body.name : "",
        accountId: typeof body.accountId === "string" ? body.accountId : "",
        platform: body.platform as SocialPlatform,
        objective: body.objective,
        dailyBudget: typeof body.dailyBudget === "number" ? body.dailyBudget : undefined,
      });
      if ("error" in result && result.error) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (err) {
    if (err instanceof ZernioApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
