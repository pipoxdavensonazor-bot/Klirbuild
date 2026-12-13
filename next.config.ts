import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Même hôte Jitsi que src/lib/meetings/daily-service.ts (salle intégrée dans l'app).
const JITSI_HOST =
  process.env.NEXT_PUBLIC_JITSI_HOST?.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase() || "meet.element.io";
const JITSI_ORIGIN = `"https://${
  ["meet.ffmuc.net", "meet.jit.si", "8x8.vc"].includes(JITSI_HOST) ? "meet.element.io" : JITSI_HOST
}"`;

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
