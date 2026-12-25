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
import { formatDate } from "@/lib/utils";
import type { LiveStatus } from "@/lib/meetings/live-announce";

type FeedItem = {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
  recordingUrl?: string;
  live?: { status: string; id: string } | null;
};

export function ClientLivePortal({ token }: { token: string }) {
  const [title, setTitle] = useState("Espace client");
  const [userName, setUserName] = useState("");
  const [clientId, setClientId] = useState("");
  const [roomUrl, setRoomUrl] = useState("");
  const [joinToken, setJoinToken] = useState("");
  const [posts, setPosts] = useState<FeedItem[]>([]);
  const t = useTranslations();
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(false);
  const [meetingId, setMeetingId] = useState<string | undefined>();
  const [armed, setArmed] = useState(false);

  const load = useCallback(async () => {
    const q = clientId
      ? `?clientId=${encodeURIComponent(clientId)}`
      : "";
    const res = await fetch(apiUrl(`/api/public/client-live/${token}${q}`));
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || t("live.portal.invalidLink"));
      return;
    }
    setTitle(
      data.live?.title || data.meeting?.title || t("live.portal.defaultTitle")
    );
    if (data.feed?.posts) setPosts(data.feed.posts);
    setError("");
  }, [token, clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const fetchStatus = useCallback(async (): Promise<LiveStatus | null> => {
    const res = await fetch(apiUrl(`/api/public/client-live/${token}`), {
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    return data.type === "live" ? (data.live?.status ?? null) : null;
  }, [token]);

  // Sondage doux : la page s'active toute seule quand le live démarre / se termine.
  const { view } = useLiveStatus(fetchStatus);

  const join = useCallback(async () => {
    const res = await fetch(apiUrl(`/api/public/client-live/${token}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userName: userName || "Client" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || t("meetings.joinFailed"));
      setArmed(false);
      return;
    }
    setRoomUrl(data.roomUrl);
    setJoinToken(data.token);
    setMeetingId(
      data.type === "meeting" && typeof data.meeting?.id === "string"
        ? data.meeting.id
        : undefined
    );
    setJoined(true);
    setError("");
  }, [token, userName]);

  // Le client a cliqué avant le début : connexion automatique dès que le live démarre.
  useEffect(() => {
    if (armed && !joined && view === "live") void join();
  }, [armed, joined, view, join]);

  const waiting = view === "waiting";

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center gap-3">
          <KlirBuildLogo className="h-10 w-auto" />
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Portail client
            </p>
            <h1 className="text-2xl font-semibold">{title}</h1>
          </div>
        </div>

        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : null}

        <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <label className="text-xs text-muted-foreground">{t("meetings.yourName")}</label>
            <Input
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder={t("live.portal.namePlaceholder")}
            />
          </div>
          <div className="flex-1 space-y-1">
            <label className="text-xs text-muted-foreground">
              ID client (optionnel)
            </label>
            <Input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder={t("live.portal.filterFeedPlaceholder")}
            />
          </div>
          {!joined ? (
            <Button
              disabled={armed || view === "ended"}
              onClick={() => (waiting ? setArmed(true) : void join())}
            >
              {armed
                ? t("live.portal.waitingStart")
                : waiting
                  ? t("live.portal.connectOnStart")
                  : "Rejoindre la salle"}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => void load()}>
              {t("live.portal.refreshFeed")}
            </Button>
          )}
        </div>

        {waiting && !joined ? (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            Le live n&apos;a pas encore commencé. Cette page s&apos;active
            automatiquement dès qu&apos;il démarre — inutile de la rafraîchir.
          </p>
        ) : null}

        {view === "ended" ? (
          <LiveEndedCard title={title} href="/" />
        ) : joined && roomUrl ? (
          <DailyRoomEmbed
            roomUrl={roomUrl}
            token={joinToken}
            title={title}
            meetingId={meetingId}
            displayName={userName || "Client"}
            viewerOnly
            autoStart
            leaveHref="/"
          />
        ) : null}

        {posts.length ? (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {t("live.portal.updates")}
            </h2>
            {posts.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-border bg-card p-4"
              >
                <p className="text-xs text-muted-foreground">
                  {p.authorName} · {formatDate(p.createdAt)}
                  {p.live?.status === "live" ? " · LIVE" : ""}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm">{p.body}</p>
                {p.recordingUrl ? (
                  <a
                    href={p.recordingUrl}
                    className="mt-2 inline-block text-sm text-brand-600 hover:underline"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Replay
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
