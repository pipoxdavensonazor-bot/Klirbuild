import { isDailyLogPhotoId, isJobId } from "@/lib/construction/daily-log-validation";

/** 32 random bytes, unpadded base64url (A–Z, a–z, 0–9, -, _). */
export const PORTAL_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const PHOTO_PREFIX = "/api/public/construction-portal/";

export function isPortalToken(token: string): boolean {
  return PORTAL_TOKEN_RE.test(token);
}

export function portalPagePath(token: string): string | null {
  if (!isPortalToken(token)) return null;
  return `/portal/construction/${token}`;
}

export function portalApiPath(token: string): string | null {
  if (!isPortalToken(token)) return null;
  return `/api/public/construction-portal/${token}`;
}

export function portalSignPath(token: string): string | null {
  const path = portalApiPath(token);
  if (!path) return null;
  return `${path}/sign`;
}

/**
 * Same-origin photo URL. Returns null unless both segments match an allowlist,
 * so an img src can never become an external or script URL.
 */
export function portalPhotoSrc(token: string, photoId: string): string | null {
  if (!isPortalToken(token) || !isDailyLogPhotoId(photoId)) return null;
  const path = `${PHOTO_PREFIX}${token}/photos/${photoId}`;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (!path.startsWith(PHOTO_PREFIX)) return null;
  if (path.includes("\\") || path.includes(":") || path.includes("?") || path.includes("#")) {
    return null;
  }
  try {
    const url = new URL(path, "https://klirline.invalid");
    if (url.origin !== "https://klirline.invalid") return null;
    if (url.search || url.hash || url.pathname !== path) return null;
    return url.pathname;
  } catch {
    return null;
  }
}

export function clientPortalAdminHref(jobId: string): string {
  if (!isJobId(jobId)) return "/construction/client-portal";
  return `/construction/client-portal?jobId=${jobId}`;
}
