"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useState } from "react";
import { Check, Copy, Megaphone, Radio, Square, Video } from "lucide-react";
import { ShareLinkMenu } from "@/components/shared/share-link-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FreeJitsiRoomCard } from "@/components/meetings/free-jitsi-room-card";
import { LiveSocialConnections } from "@/components/meetings/live-social-connections";
import { apiUrl } from "@/lib/api-client";
import { jitsiJoinUrl } from "@/lib/meetings/free-live";
import type { MarketingAnnounceSummary } from "@/lib/meetings/live-marketing-announce";
import {
  absoluteAppPath,
  copyText,
  type MeetingAudience,
} from "@/lib/meetings/ui";

type StartedLive = {
  id: string;
  title: string;
  audience: MeetingAudience;
  publicPath: string;
  clientPath: string;
  studioUrl: string | null;
  marketing: MarketingAnnounceSummary | null;
};

/**
 * « Lancer un Live gratuit (0 $) » — 1 clic : salle Jitsi gratuite (aucune clé Daily),
 * liens à partager avec boutons Copier, studio, et guide OBS pour YouTube / Facebook /
 * Instagram / TikTok / LinkedIn.
 */
export function FreeLiveLauncher({ compact }: { compact?: boolean }) {
  const [title, setTitle] = useState("");
  const [audience, setAudience] = useState<MeetingAudience>("public");
  const [live, setLive] = useState<StartedLive | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useTranslations();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);

  async function start() {
    setBusy(true);
    setError("");
    try {
      const liveTitle = title.trim() || "Live KlirBuild";
      const res = await fetch(apiUrl("/api/live/new"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", title: liveTitle, audience }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.live?.id) {
        setError(data.error || t("live.launchFailed"));
        return;
      }
      let studioUrl: string | null = null;
      const tokRes = await fetch(apiUrl(`/api/live/${encodeURIComponent(data.live.id)}`), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "token" }),
      });
      if (tokRes.ok) {
        const tok = await tokRes.json().catch(() => ({}));
        studioUrl = jitsiJoinUrl(tok.roomUrl, { displayName: "Animateur" });
      }
      setLive({
        id: data.live.id,
        title: liveTitle,
        audience,
        publicPath: data.live.publicPath,
        clientPath: data.live.clientPath,
        studioUrl,
        marketing: (data.announcement?.marketing as MarketingAnnounceSummary | undefined) ?? null,
      });
      setStudioOpen(Boolean(studioUrl));
    } catch {
      setError(t("live.networkUnavailable"));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!live) return;
    setBusy(true);
    try {
      await fetch(apiUrl(`/api/live/${encodeURIComponent(live.id)}`), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      });
      setLive(null);
      setStudioOpen(false);
      setTitle("");
    } finally {
      setBusy(false);
    }
  }

  async function copy(path: string, key: string) {
    if (await copyText(absoluteAppPath(path))) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1800);
    }
  }

  const sharePath =
    live && live.audience === "public" ? live.publicPath : live?.clientPath;

  return (
    <Card className="border-emerald-500/40">
      <CardHeader className={compact ? "pb-2" : undefined}>
        <CardTitle className="flex items-center gap-2 text-base">
          <Radio className="h-4 w-4 text-red-600" />
          Lancer un Live gratuit (0 $)
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Salle vidéo gratuite intégrée — aucun abonnement, aucune clé à
          configurer. Partagez le lien : vos clients rejoignent en un clic.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {!live ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <label className="text-xs text-muted-foreground">
                Titre du live
              </label>
              <Input
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("live.titlePlaceholder")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !busy) void start();
                }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">{t("live.whoCanWatch")}</label>
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-44"
                value={audience}
                onChange={(e) => setAudience(e.target.value as MeetingAudience)}
              >
                <option value="public">{t("live.opt.public")}</option>
                <option value="clients">{t("live.opt.clients")}</option>
                <option value="company">{t("live.opt.company")}</option>
              </select>
            </div>
            <Button disabled={busy} onClick={() => void start()}>
              <Radio className="h-4 w-4" />
              Lancer un Live gratuit (0 $)
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                LIVE
              </span>
              {live.title}
            </p>
            {live.marketing?.summary ? (
              <div
                className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100"
                data-testid="live-marketing-announce-status"
              >
                <p className="flex items-start gap-2">
                  <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{live.marketing.summary}</span>
                </p>
                {live.marketing.items.length ? (
                  <ul className="mt-1 flex flex-wrap gap-1.5 pl-6 text-xs">
                    {live.marketing.items.map((item) => (
                      <li
                        key={item.accountId}
                        className="rounded-full border border-sky-300 bg-white/70 px-2 py-0.5 dark:bg-sky-900/40"
                      >
                        {item.label} :{" "}
                        {item.status === "published"
                          ? t("live.status.published")
                          : item.status === "failed"
                            ? t("live.status.shareFallback")
                            : t("live.status.readyToShare")}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {live.marketing.content &&
                live.marketing.items.some((i) => i.status !== "published") ? (
                  <div className="mt-2 pl-6">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (await copyText(live.marketing?.content ?? "")) {
                          setCopied("announce");
                          setTimeout(() => setCopied(null), 1800);
                        }
                      }}
                    >
                      {copied === "announce" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copier l&apos;annonce (1 clic)
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {live.studioUrl ? (
                <Button onClick={() => setStudioOpen((v) => !v)}>
                  <Video className="h-4 w-4" />
                  {studioOpen ? "Masquer le studio Live" : "Ouvrir le studio Live"}
                </Button>
              ) : (
                <p className="text-xs text-destructive">
                  {t("live.studioUnavailable")}
                </p>
              )}
              {live.audience === "public" ? (
                <Button
                  variant="secondary"
                  onClick={() => void copy(live.publicPath, "public")}
                >
                  {copied === "public" ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  Copier le lien public
                </Button>
              ) : null}
              {live.audience === "public" ? (
                <ShareLinkMenu
                  url={live.publicPath}
                  title={live.title}
                  text={`${live.title} — suivez le live en direct :`}
                  label={t("meetings.sharePublicLink")}
                />
              ) : null}
              {live.audience === "public" || live.audience === "clients" ? (
                <Button
                  variant="outline"
                  onClick={() => void copy(live.clientPath, "client")}
                >
                  {copied === "client" ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  Copier le lien client
                </Button>
              ) : null}
              {live.audience === "public" || live.audience === "clients" ? (
                <ShareLinkMenu
                  url={live.clientPath}
                  title={live.title}
                  text={`${live.title} — suivez le live en direct :`}
                  label={t("meetings.shareClientLink")}
                />
              ) : null}
              <Button variant="outline" disabled={busy} onClick={() => void stop()}>
                <Square className="h-4 w-4" />
                Terminer le live
              </Button>
            </div>
            {studioOpen && live.studioUrl ? (
              <FreeJitsiRoomCard
                url={live.studioUrl}
                title={live.title}
                displayName="Animateur"
                autoStart
                leaveHref="/meetings"
                leaveLabel={t("live.backToMeetings")}
                onLeave={() => setStudioOpen(false)}
              />
            ) : null}
            {live.audience === "company" ? (
              <p className="text-xs text-muted-foreground">
                Live réservé à l&apos;équipe : relancez avec « Public » ou « Clients » pour
                obtenir un lien à partager.
              </p>
            ) : (
              <div className="space-y-1 rounded-md bg-muted/40 p-2 text-xs">
                {live.audience === "public" ? (
                  <p>
                    <span className="font-medium">{t("live.publicLink")}</span>{" "}
                    <code className="break-all">{absoluteAppPath(live.publicPath)}</code>
                  </p>
                ) : null}
                <p>
                  <span className="font-medium">{t("live.clientLink")}</span>{" "}
                  <code className="break-all">{absoluteAppPath(live.clientPath)}</code>
                </p>
              </div>
            )}

            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Diffuser aussi sur YouTube / Facebook / Instagram / TikTok (gratuit avec OBS)
              </summary>
              <div className="mt-3 space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                  <li>
                    Installez <strong>OBS Studio</strong> (gratuit) et ouvrez le
                    studio Live ci-dessus.
                  </li>
                  <li>
                    Dans OBS : <em>Paramètres &gt; Diffusion &gt; Service :
                    Personnalisé</em>, collez l&apos;URL du serveur et la clé de
                    chaque réseau (enregistrées ci-dessous).
                  </li>
                  <li>
                    Ajoutez une source <em>Capture de fenêtre</em> sur l&apos;onglet
                    KlirBuild du studio, puis cliquez sur <em>Démarrer le direct</em>.
                  </li>
                </ol>
                <LiveSocialConnections
                  compact
                  title={live.title}
                  liveUrl={sharePath ? absoluteAppPath(sharePath) : undefined}
                />
              </div>
            </details>
          </div>
        )}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
