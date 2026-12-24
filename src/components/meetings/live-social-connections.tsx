"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Megaphone, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FreePlatformConnectForm } from "@/components/meetings/free-platform-connect-form";
import { apiUrl } from "@/lib/api-client";
import { FREE_LIVE_PRESETS, safeHttpsUrl } from "@/lib/meetings/free-live";
import type { LiveSocialDestination } from "@/lib/meetings/live-social";
import { copyText } from "@/lib/meetings/ui";

type Props = {
  liveUrl?: string;
  title?: string;
  /** Compact mode for meeting room side panel */
  compact?: boolean;
};

export function LiveSocialConnections({ liveUrl, title, compact }: Props) {
  const [destinations, setDestinations] = useState<LiveSocialDestination[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [provider, setProvider] = useState<"zernio" | "free">("free");
  const [busy, setBusy] = useState(false);
  const t = useTranslations();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [announceText, setAnnounceText] = useState("");
  const [copied, setCopied] = useState(false);

  const applyDestinations = useCallback((list: LiveSocialDestination[]) => {
    setDestinations(list);
    setSelected((prev) => {
      const connected = list
        .filter((d) => d.status === "connected")
        .map((d) => d.platform as string);
      const kept = prev.filter((p) => connected.includes(p));
      const fresh = connected.filter((p) => !prev.includes(p));
      return [...kept, ...fresh];
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/api/live/social"), {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("live.social.loadFailed"));
        return;
      }
      setProvider("free");
      applyDestinations(data.destinations ?? []);
      setError("");
    } catch {
      setError(t("live.networkUnavailable"));
    }
  }, [applyDestinations]);

  useEffect(() => {
    void load();
  }, [load]);

  async function connect(platform: string) {
    // Connexion directe : formulaire dans KlirBuild, aucune redirection externe.
    setEditing(editing === platform ? null : platform);
  }

  async function announce() {
    if (!liveUrl) {
      setError(t("live.social.startFirst"));
      return;
    }
    if (!selected.length) {
      setError(t("live.social.selectOne"));
      return;
    }
    setBusy(true);
    setMessage("");
    setAnnounceText("");
    try {
      const res = await fetch(apiUrl("/api/live/social"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "announce",
          platforms: selected,
          liveUrl,
          title: title || "Live",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("feed.publishFailed"));
        return;
      }
      setError("");
      if (data.simulated) {
        setMessage(data.message);
        if (typeof data.content === "string") setAnnounceText(data.content);
      } else {
        setMessage(t("live.social.announcedCount", { count: selected.length }));
      }
    } finally {
      setBusy(false);
    }
  }

  function toggle(platform: string) {
    setSelected((prev) =>
      prev.includes(platform)
        ? prev.filter((p) => p !== platform)
        : [...prev, platform]
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <Radio className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div>
          <p className="text-sm font-semibold">
            {t("live.social.title")}
          </p>
          {!compact ? (
            <p className="text-xs text-muted-foreground">
              Enregistrez le nom de votre page et, si vous diffusez avec OBS
              (gratuit), l&apos;URL et la clé RTMP de chaque réseau. Aucun
              abonnement requis.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Comptes entreprise pour le live.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {destinations.map((d) => {
          const connected = d.status === "connected";
          const label = FREE_LIVE_PRESETS[d.platform]?.label ?? d.platform;
          const profileHref = safeHttpsUrl(d.profileUrl);
          return (
            <div
              key={d.platform}
              className="rounded-lg border border-border bg-background px-3 py-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    disabled={!connected}
                    checked={selected.includes(d.platform)}
                    onChange={() => toggle(d.platform)}
                  />
                  <span className="font-medium">{label}</span>
                  {connected ? (
                    <span className="truncate text-xs text-emerald-700 dark:text-emerald-300">
                      {d.accountName || d.handle || t("live.social.connected")}
                      {d.hasStreamKey ? t("live.social.keySaved") : ""}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {t("live.social.notConnected")}
                    </span>
                  )}
                </label>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={connected ? "outline" : "default"}
                    disabled={busy}
                    onClick={() => void connect(d.platform)}
                  >
                    <Link2 className="mr-1 h-3.5 w-3.5" />
                    {connected ? "Modifier" : "Connecter directement"}
                  </Button>
                  {provider === "zernio" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        setEditing(editing === d.platform ? null : d.platform)
                      }
                    >
                      {t("live.social.liveKey")}
                    </Button>
                  ) : null}
                </div>
              </div>
              {connected && profileHref ? (
                <a
                  href={profileHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 block truncate text-xs text-brand-600 hover:underline"
                >
                  Voir la page
                </a>
              ) : null}
              {editing === d.platform ? (
                <FreePlatformConnectForm
                  platform={d.platform}
                  label={label}
                  endpoint="/api/live/social"
                  initial={{
                    handle: d.handle || d.accountName,
                    profileUrl: d.profileUrl,
                    rtmpUrl: d.rtmpUrl,
                    hasStreamKey: d.hasStreamKey,
                  }}
                  onCancel={() => setEditing(null)}
                  onSaved={(data) => {
                    applyDestinations(
                      (data.destinations as LiveSocialDestination[]) ?? []
                    );
                    setEditing(null);
                    setError("");
                    setMessage(t("live.social.connectedDirect", { label }));
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <Button
        type="button"
        className="w-full"
        disabled={busy || !liveUrl || !selected.length}
        onClick={() => void announce()}
      >
        <Megaphone className="mr-2 h-4 w-4" />
        {provider === "zernio"
          ? t("live.social.announceSelected")
          : t("live.social.prepareOneClick")}
      </Button>

      {announceText ? (
        <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
          <p className="whitespace-pre-wrap text-sm">{announceText}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              if (await copyText(announceText)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }
            }}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            Copier l&apos;annonce
          </Button>
        </div>
      ) : null}

      {message ? (
        <p className="text-xs text-emerald-700 dark:text-emerald-300">{message}</p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
