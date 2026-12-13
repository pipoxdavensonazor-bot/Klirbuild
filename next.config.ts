import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Même hôte Jitsi que src/lib/meetings/daily-service.ts (salle intégrée dans l'app).
const JITSI_DEFAULT_HOST = "meet.element.io";
// Hôtes publics qui interdisent l'intégration en iframe (X-Frame-Options / frame-ancestors).
const NON_EMBEDDABLE_HOSTS = new Set(["meet.ffmuc.net", "meet.jit.si", "8x8.vc"]);
const HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function resolveJitsiHost(): string {
  const raw = process.env.NEXT_PUBLIC_JITSI_HOST?.trim();
  if (!raw) return JITSI_DEFAULT_HOST;
  try {
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const url = new URL(candidate);
    const hostname = url.hostname.toLowerCase();
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.port ||
      !HOSTNAME_RE.test(hostname) ||
      NON_EMBEDDABLE_HOSTS.has(hostname)
    ) {
      return JITSI_DEFAULT_HOST;
    }
    return hostname;
  } catch {
    return JITSI_DEFAULT_HOST;
  }
}

const JITSI_HOST = resolveJitsiHost();
const JITSI_ORIGIN = `"https://${JITSI_HOST}"`;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // OpenNext needs both packages external so the workerd export condition
  // resolves to Prisma's wasm.js (not the Node fs.readFileSync engine).
  // See https://opennext.js.org/cloudflare/howtos/db
  serverExternalPackages: [
    "@prisma/client",
    ".prisma/client",
    "@prisma/adapter-pg",
    "pg",
  ],
  // Ensure query_compiler_bg.wasm is traced into the Worker bundle
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/.prisma/client/*.wasm",
      "./node_modules/.prisma/client/*.mjs",
      "./node_modules/@prisma/client/**/*.wasm",
    ],
  },
  // Standalone only for Docker (App Runner). Cloudflare OpenNext uses default .next output.
  ...(process.env.DOCKER_BUILD === "true" ? { output: "standalone" as const } : {}),
  async headers() {
    // CSP is applied dynamically in middleware (env-aware). Baseline headers here
    // cover responses that skip middleware (static assets).
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: `camera=(self ${JITSI_ORIGIN}), microphone=(self ${JITSI_ORIGIN}), display-capture=(self ${JITSI_ORIGIN}), geolocation=(self)`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;

initOpenNextCloudflareForDev();
