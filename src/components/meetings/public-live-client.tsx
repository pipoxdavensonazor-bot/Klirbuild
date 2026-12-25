"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useState } from "react";
import { DailyRoomEmbed } from "@/components/meetings/daily-room-embed";
import { LiveEndedCard } from "@/components/meetings/live-ended-card";
import { useLiveStatus } from "@/components/meetings/use-live-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api-client";
import { KlirBuildLogo } from "@/components/brand/klirline-logo";
import type { LiveStatus } from "@/lib/meetings/live-announce";

export function PublicLiveClient({ slug }: { slug: string }) {
  const [title, setTitle] = useState("Live KlirBuild");
  const [userName, setUserName] = useState("");
  const [roomUrl, setRoomUrl] = useState("");
  const [token, setToken] = useState("");
  const t = useTranslations();
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(false);
  const [armed, setArmed] = useState(false);
  const [meetingId, setMeetingId] = useState<string | undefined>();

  const fetchStatus = useCallback(async (): Promise<LiveStatus | null> => {
    const res = await fetch(apiUrl(`/api/public/live/${slug}`), { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || t("live.public.notFound"));
      return null; // lien invalide : on arrête de sonder
    }
    setTitle(data.live?.title || data.meeting?.title || "Live public KlirBuild");
    return data.type === "live" ? (data.live?.status ?? null) : null;
  }, [slug]);

  // Sondage doux : la page s'active toute seule quand le live démarre / se termine.
  const { view } = useLiveStatus(fetchStatus);

  const join = useCallback(async () => {
    const res = await fetch(apiUrl(`/api/public/live/${slug}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userName: userName || "Spectateur" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || t("meetings.joinFailed"));
      setArmed(false);
      return;
    }
    setRoomUrl(data.roomUrl);
    setToken(data.token);
    setMeetingId(
      data.type === "meeting" && typeof data.meeting?.id === "string"
        ? data.meeting.id
        : undefined
    );
    setJoined(true);
    setError("");
  }, [slug, userName]);

  // Le spectateur a cliqué avant le début : connexion automatique dès que le live démarre.
  useEffect(() => {
    if (armed && !joined && view === "live") void join();
  }, [armed, joined, view, join]);

  const waiting = view === "waiting";

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,#12355B_0%,#0A1C31_55%,#06101C_100%)] px-4 py-10 text-white">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center gap-3">
          <KlirBuildLogo className="h-10 w-auto" />
          <div>
            <p className="text-xs uppercase tracking-wide text-white/60">
              Live public
            </p>
            <h1 className="text-2xl font-semibold">{title}</h1>
          </div>
        </div>

        {error ? (
          <p className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}

        {view === "ended" ? (
          <LiveEndedCard title={title} href="/" />
        ) : !joined ? (
          <div className="space-y-3">
            {waiting ? (
              <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-sm">
                Le live n&apos;a pas encore commencé. Cette page s&apos;active
                automatiquement dès qu&apos;il démarre — inutile de la rafraîchir.
              </p>
            ) : null}
            {armed ? (
              <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
                {t("live.public.waitingAuto")}
              </p>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-4 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1">
                  <label className="text-xs text-white/70">{t("meetings.yourName")}</label>
                  <Input
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder={t("live.public.viewerPlaceholder")}
                    className="bg-white/10 text-white placeholder:text-white/40"
                  />
                </div>
                <Button
                  onClick={() => (waiting ? setArmed(true) : void join())}
                >
                  {waiting ? t("live.portal.connectOnStart") : t("live.public.joinLive")}
                </Button>
              </div>
            )}
          </div>
        ) : roomUrl ? (
          <DailyRoomEmbed
            roomUrl={roomUrl}
            token={token}
            title={title}
            meetingId={meetingId}
            displayName={userName || "Spectateur"}
            viewerOnly
            autoStart
            leaveHref="/"
          />
        ) : null}
      </div>
    </div>
  );
}
