"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api-client";
import {
  FREE_LIVE_PRESETS,
  isFreeLivePlatform,
  safeHttpsUrl,
} from "@/lib/meetings/free-live";
import { cn } from "@/lib/utils";

export type FreeConnectInitial = {
  handle?: string;
  profileUrl?: string;
  rtmpUrl?: string;
  hasStreamKey?: boolean;
};

type Props = {
  platform: string;
  label: string;
  initial?: FreeConnectInitial;
  /** Route qui gère l'action `connect_free`. */
  endpoint: "/api/live/social" | "/api/social-ads";
  onSaved: (data: Record<string, unknown>) => void;
  onCancel: () => void;
};

/**
 * Connexion gratuite en 1 étape (sans OAuth, sans Zernio, sans redirection externe) :
 * nom de page + lien de profil optionnel, et pour les plateformes Live
 * l'URL RTMP officielle pré-remplie + la clé de stream (optionnelle).
 */
export function FreePlatformConnectForm({
  platform,
  label,
  initial,
  endpoint,
  onSaved,
  onCancel,
}: Props) {
  const preset = isFreeLivePlatform(platform) ? FREE_LIVE_PRESETS[platform] : null;
  const [handle, setHandle] = useState(initial?.handle ?? "");
  const [profileUrl, setProfileUrl] = useState(initial?.profileUrl ?? "");
  const [rtmpUrl, setRtmpUrl] = useState(
    initial?.rtmpUrl || preset?.rtmpUrl || ""
  );
  const [streamKey, setStreamKey] = useState("");
  const [busy, setBusy] = useState(false);
  const t = useTranslations();
  const [error, setError] = useState("");

  async function save() {
    if (!handle.trim()) {
      setError(t("live.connect.nameRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(endpoint), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "connect_free",
          platform,
          handle,
          profileUrl: profileUrl.trim() || undefined,
          rtmpUrl: preset ? rtmpUrl.trim() || undefined : undefined,
          streamKey: preset ? streamKey.trim() || undefined : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || t("live.connect.saveFailed"));
        return;
      }
      setStreamKey("");
      onSaved(data);
    } catch {
      setError(t("live.networkUnavailable"));
    } finally {
      setBusy(false);
    }
  }

  const studioHref = preset ? safeHttpsUrl(preset.studioUrl) : null;

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
      <p className="text-sm font-semibold">
        {t("live.connect.heading", { label })}
      </p>
      <p className="text-xs text-muted-foreground">
        Aucun abonnement et aucune autorisation externe : indiquez simplement
        votre page{preset ? ", puis collez votre clé de diffusion (optionnel)" : ""}.
      </p>

      <div className="space-y-1">
        <label className="text-xs font-medium">
          Nom de la page ou @compte
        </label>
        <Input
          value={handle}
          maxLength={100}
          onChange={(e) => setHandle(e.target.value)}
          placeholder={`Ex. @monentreprise sur ${label}`}
        />
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium">
          Lien du profil (optionnel, https://)
        </label>
        <Input
          value={profileUrl}
          maxLength={300}
          inputMode="url"
          onChange={(e) => setProfileUrl(e.target.value)}
          placeholder="https://…"
        />
      </div>

      {preset ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">{preset.keyHelp}</p>
          {studioHref ? (
            <a
              href={studioHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {preset.studioLabel}
            </a>
          ) : null}
          <div className="space-y-1">
            <label className="text-xs font-medium">
              URL du serveur RTMP{preset.rtmpUrl ? " (pré-remplie)" : ""}
            </label>
            <Input
              value={rtmpUrl}
              maxLength={300}
              onChange={(e) => setRtmpUrl(e.target.value)}
              placeholder="rtmps://…"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">
              {t("live.connect.streamKeyLabel")}
            </label>
            <Input
              type="password"
              autoComplete="off"
              value={streamKey}
              maxLength={512}
              onChange={(e) => setStreamKey(e.target.value)}
              placeholder={
                initial?.hasStreamKey
                  ? t("live.connect.keyAlreadySaved")
                  : t("live.connect.pasteKey")
              }
            />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void save()}>
          Enregistrer
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Annuler
        </Button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
