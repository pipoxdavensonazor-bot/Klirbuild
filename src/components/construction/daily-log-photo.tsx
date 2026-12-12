"use client";

import { constructionPhotoSrc, photoAlt } from "@/lib/construction/daily-log-validation";

const PHOTO_PREFIX = "/api/construction/daily-logs/photos/";

/**
 * Renders a jobsite photo only when the src is a same-origin relative path
 * built from an allowlisted id. User-supplied URLs are never used.
 */
export function DailyLogPhotoImage({
  id,
  caption,
  fallback,
}: {
  id: string;
  caption: string;
  fallback: string;
}) {
  const path = constructionPhotoSrc(id);
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  if (!path.startsWith(PHOTO_PREFIX)) return null;
  if (path.includes("\\") || path.includes(":") || path.includes("?") || path.includes("#")) {
    return null;
  }
  return (
    // Same-origin authenticated bytes. next/image would fetch this route without the session cookie.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={path}
      alt={photoAlt(caption, fallback)}
      className="h-full w-full object-cover"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
}
