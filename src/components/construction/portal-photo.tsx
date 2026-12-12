"use client";

import { photoAlt } from "@/lib/construction/daily-log-validation";
import { portalPhotoSrc } from "@/lib/construction/client-portal-paths";

const PHOTO_PREFIX = "/api/public/construction-portal/";

/**
 * Renders a shared jobsite photo only when the src is a same-origin path
 * built from an allowlisted token and photo id.
 */
export function PortalPhotoImage({
  token,
  id,
  caption,
}: {
  token: string;
  id: string;
  caption: string;
}) {
  const path = portalPhotoSrc(token, id);
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  if (!path.startsWith(PHOTO_PREFIX)) return null;
  if (path.includes("\\") || path.includes(":") || path.includes("?") || path.includes("#")) {
    return null;
  }
  return (
    // Same-origin bytes from the token-checked photo route. next/image is not used.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={path}
      alt={photoAlt(caption, "Photo de chantier")}
      className="h-full w-full object-cover"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
}
