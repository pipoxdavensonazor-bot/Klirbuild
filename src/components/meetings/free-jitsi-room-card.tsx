"use client";

import { ExternalLink, Video } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Salle Live gratuite (Jitsi) : s'ouvre dans un nouvel onglet — aucun compte,
 * aucune installation, aucune clé payante. `url` doit venir de `jitsiJoinUrl()`.
 */
export function FreeJitsiRoomCard({
  url,
  title,
  viewerOnly,
  className,
}: {
  url: string;
  title?: string;
  viewerOnly?: boolean;
  className?: string;
}) {
  return (
    <div
      className={
        className ??
        "rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-left text-sm"
      }
    >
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
              ? "Cliquez sur « Rejoindre le live » : la salle s'ouvre dans un nouvel onglet, sans compte ni installation. Votre micro et votre caméra sont coupés par défaut."
              : "Cliquez sur « Ouvrir la salle » : la salle s'ouvre dans un nouvel onglet, sans compte ni installation. Autorisez la caméra et le micro quand le navigateur le demande."}
          </p>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ size: "lg" }), "mt-1")}
          >
            <ExternalLink className="h-4 w-4" />
            {viewerOnly ? "Rejoindre le live" : "Ouvrir la salle"}
          </a>
        </div>
      </div>
    </div>
  );
}
