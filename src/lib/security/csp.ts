/**
 * Baseline Content-Security-Policy for Klirline (Cloudflare / Next App Router).
 * script-src keeps 'unsafe-inline' because OpenNext injects hydration scripts
 * without a nonce hook — removing it blanks the app. script-src-attr 'none'
 * still blocks inline event handlers. Styles stay inline for Tailwind.
 */

import { jitsiHost } from "@/lib/meetings/daily-service";

function isDev() {
  return process.env.NODE_ENV !== "production";
}

export function buildContentSecurityPolicy(): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    // external_api.js (salle Jitsi intégrée dans l'app)
    `https://${jitsiHost()}`,
    ...(isDev() ? ["'unsafe-eval'"] : []),
  ].join(" ");

  const connectSrc = [
    "'self'",
    "https://api.daily.co",
    "https://*.daily.co",
    "wss://*.daily.co",
    "https://api.stripe.com",
    "https://*.stripe.com",
    "https://accounts.google.com",
    "https://oauth2.googleapis.com",
    "https://www.googleapis.com",
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    ...(isDev() ? ["http://localhost:*", "ws://localhost:*"] : []),
  ].join(" ");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    `frame-src 'self' https://${jitsiHost()} https://*.daily.co https://js.stripe.com https://hooks.stripe.com https://accounts.google.com`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "script-src-attr 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com https://checkout.stripe.com",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ];

  return directives.join("; ");
}

/** Caméra / micro / partage d'écran délégués à la salle Jitsi intégrée (iframe). */
export function permissionsPolicy(): string {
  const jitsi = `"https://${jitsiHost()}"`;
  return [
    `camera=(self ${jitsi})`,
    `microphone=(self ${jitsi})`,
    `display-capture=(self ${jitsi})`,
    "geolocation=(self)",
  ].join(", ");
}

export function securityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": buildContentSecurityPolicy(),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": permissionsPolicy(),
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Cross-Origin-Resource-Policy": "same-site",
    "X-DNS-Prefetch-Control": "off",
    ...(process.env.NODE_ENV === "production"
      ? {
          "Strict-Transport-Security":
            "max-age=31536000; includeSubDomains; preload",
        }
      : {}),
  };
}
