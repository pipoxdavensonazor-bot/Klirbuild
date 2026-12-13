"use client";

import { FreeJitsiRoomCard } from "@/components/meetings/free-jitsi-room-card";
import { NativeMeetingRoom } from "@/components/meetings/native-meeting-room";
import { jitsiJoinUrl } from "@/lib/meetings/free-live";

/**
 * Daily Prebuilt iframe when Daily is configured.
 * Sans Daily (mode gratuit) :
 *  - réunion (`meetingId`) : salle WebRTC native dans la page ;
 *  - live : salle Jitsi gratuite intégrée dans la page (iframe, retour dans l'app).
 */
export function DailyRoomEmbed({
  roomUrl,
  token,
  title,
  className,
  displayName,
  meetingId,
  viewerOnly,
  onLeave,
  leaveHref,
  autoRedirectOnLeave,
  autoStart,
}: {
  roomUrl: string;
  token?: string;
  title?: string;
  className?: string;
  displayName?: string;
  /** Required for native in-page room when Daily is not configured */
  meetingId?: string;
  /** Spectateur : micro et caméra coupés par défaut (salle Jitsi gratuite). */
  viewerOnly?: boolean;
  /** Appelé quand l'utilisateur quitte la salle Jitsi intégrée. */
  onLeave?: () => void;
  /** Destination INTERNE après la sortie (défaut : /). */
  leaveHref?: string;
  /** Utilisateur connecté : redirige vers `leaveHref` dès la sortie. */
  autoRedirectOnLeave?: boolean;
  /** Entre directement dans la salle Jitsi (sans écran « Rejoindre »). */
  autoStart?: boolean;
}) {
  const isRealDaily =
    /daily\.co/i.test(roomUrl) && !token?.startsWith("sim_");

  if (!isRealDaily && !meetingId) {
    const jitsiUrl = jitsiJoinUrl(roomUrl, { displayName, viewerOnly });
    if (jitsiUrl) {
      return (
        <FreeJitsiRoomCard
          url={jitsiUrl}
          title={title}
          viewerOnly={viewerOnly}
          displayName={displayName}
          onLeave={onLeave}
          leaveHref={leaveHref}
          autoRedirect={autoRedirectOnLeave}
          autoStart={autoStart}
          className={className}
        />
      );
    }
  }

  if (!isRealDaily && meetingId) {
    return (
      <NativeMeetingRoom
        meetingId={meetingId}
        displayName={displayName}
        title={title}
        className={className}
      />
    );
  }

  if (!isRealDaily) {
    return (
      <div
        className={
          className ??
          "rounded-lg border border-border bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground"
        }
      >
        Salle indisponible : rechargez la page ou demandez un nouveau lien à l&apos;organisateur.
      </div>
    );
  }

  const src = token
    ? `${roomUrl}${roomUrl.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}`
    : roomUrl;

  return (
    <div
      className={
        className ?? "overflow-hidden rounded-lg border border-border bg-black"
      }
    >
      <iframe
        title={title || "Réunion KlirBuild"}
        src={src}
        allow="camera *; microphone *; fullscreen *; display-capture *; autoplay *"
        referrerPolicy="no-referrer-when-downgrade"
        className="aspect-video w-full min-h-[360px] border-0 bg-black"
      />
    </div>
  );
}
