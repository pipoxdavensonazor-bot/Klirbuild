"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Video } from "lucide-react";
import { JitsiEmbeddedRoom } from "@/components/meetings/jitsi-embedded-room";
import { Button, buttonVariants } from "@/components/ui/button";
import { jitsiEmbedConfig } from "@/lib/meetings/free-live";
import { cn } from "@/lib/utils";

/**
 * Salle Live gratuite (Jitsi) affichée DANS KlirBuild (iframe, sans nouvel onglet,
 * sans compte). `url` doit venir de `jitsiJoinUrl()`.
 * À la sortie : retour dans l'application (redirection interne si `autoRedirect`,
 * sinon écran « Live terminé » avec bouton « Retourner sur KlirBuild »).
 */
export function FreeJitsiRoomCard({
  url,
  title,
  viewerOnly,
  displayName,
  className,
  onLeave,
  leaveHref = "/",
  leaveLabel = "Retourner sur KlirBuild",
  autoRedirect,
  autoStart,
}: {
  url: string;
  title?: string;
  viewerOnly?: boolean;
  displayName?: string;
  className?: string;
  /** Appelé quand l'utilisateur quitte la salle (avant toute redirection). */
  onLeave?: () => void;
  /** Destination INTERNE après la sortie. */
  leaveHref?: string;
  leaveLabel?: string;
  /** Redirige tout de suite vers `leaveHref` (utilisateur connecté). */
  autoRedirect?: boolean;
  /** Entre directement dans la salle (sans écran « Rejoindre »). */
  autoStart?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "in" | "left">(autoStart ? "in" : "idle");
  const config = useMemo(
    () => jitsiEmbedConfig(url, { displayName, viewerOnly }),
    [url, displayName, viewerOnly]
  );

  if (!config) {
    return (
      <div className="rounded-xl border border-border bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground">
        {t("live.roomUnavailableReload")}
      </div>
    );
  }

  if (phase === "in") {
    return (
      <JitsiEmbeddedRoom
        config={config}
        title={title}
        className={className}
        onLeave={() => {
          onLeave?.();
          if (autoRedirect && leaveHref) {
            router.push(leaveHref);
          } else {
            setPhase("left");
          }
        }}
      />
    );
  }

  const boxClass =
    className ??
    "rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-left text-sm";

  if (phase === "left") {
    return (
      <div className={boxClass}>
        <p className="text-base font-semibold">{t("live.leftTitle")}</p>
        <p className="mt-1 opacity-80">{t("live.leftSubtitle")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={leaveHref} className={cn(buttonVariants({ size: "lg" }))}>
            {leaveLabel}
          </Link>
          <Button size="lg" variant="outline" onClick={() => setPhase("in")}>
            Revenir dans le live
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={boxClass}>
      <div className="flex items-start gap-3">
        <span className="rounded-full bg-emerald-600 p-2 text-white">
          <Video className="h-5 w-5" />
        </span>
        <div className="space-y-2">
          <p className="text-base font-semibold">
            {title ? `${title} — ` : ""}Salle Live gratuite
          </p>
          <p className="opacity-80">
            {viewerOnly
              ? "Cliquez sur « Rejoindre le live » : la salle s'ouvre ici, dans KlirBuild, sans compte ni installation. Votre micro et votre caméra sont coupés par défaut."
              : "Cliquez sur « Ouvrir la salle » : la salle s'ouvre ici, dans KlirBuild, sans compte ni installation. Autorisez la caméra et le micro quand le navigateur le demande."}
          </p>
          <Button size="lg" className="mt-1" onClick={() => setPhase("in")}>
            <Video className="h-4 w-4" />
            {viewerOnly ? "Rejoindre le live" : "Ouvrir la salle"}
          </Button>
        </div>
      </div>
    </div>
  );
}
