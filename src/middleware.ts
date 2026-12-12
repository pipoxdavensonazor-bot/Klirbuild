import { NextResponse, type NextRequest } from "next/server";
import { parseSessionCookie } from "@/lib/auth/demo-session";
import {
  apiRequiresDatabase,
  databaseRequiredResponse,
  hasDatabaseUrl,
} from "@/lib/api/database-guard";
import { isUnauthenticatedPublicPath } from "@/lib/marketing/public-paths";
import { securityHeaders } from "@/lib/security/csp";
import { can, type Permission, type Role } from "@/types";

function withSecurityHeaders(response: NextResponse) {
  const headers = securityHeaders();
  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value);
  }
  return response;
}

/**
 * La connexion est obligatoire par défaut (SIGN IN / SIGN UP requis).
 * `/`, `/accueil`, `/marketing` et `/contact` restent publics (landing).
 * Mettre DEMO_AUTH_BYPASS="true" uniquement pour une démo sans login.
 */
const DEMO_AUTH_BYPASS =
  process.env.DEMO_AUTH_BYPASS === "true" && process.env.NODE_ENV !== "production";

const PROD_CORS_ORIGINS = [
  "https://klirline.app",
  "https://www.klirline.app",
  "https://klirbuild.pipoxdavensonazor.workers.dev",
  "capacitor://localhost",
];

const DEV_CORS_ORIGINS = [
  "https://localhost",
  "http://localhost",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function corsOrigins() {
  if (process.env.NODE_ENV === "production") return new Set(PROD_CORS_ORIGINS);
  return new Set([...PROD_CORS_ORIGINS, ...DEV_CORS_ORIGINS]);
}

function withApiCors(request: NextRequest, response: NextResponse) {
  const origin = request.headers.get("origin") || "";
  if (origin && corsOrigins().has(origin)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Requested-With"
    );
    response.headers.set(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    );
    response.headers.set("Vary", "Origin");
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (apiRequiresDatabase(pathname) && !hasDatabaseUrl()) {
    return withApiCors(
      request,
      withSecurityHeaders(databaseRequiredResponse())
    );
  }

  if (pathname.startsWith("/api/") && request.method === "OPTIONS") {
    return withApiCors(
      request,
      withSecurityHeaders(new NextResponse(null, { status: 204 }))
    );
  }

  if (
    isUnauthenticatedPublicPath(pathname, request.headers.get("user-agent")) ||
    // `/api/` couvre `/api/public/construction-portal/*` (le jeton est vérifié dans la route).
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next") ||
    pathname.includes(".")
  ) {
    const response = withSecurityHeaders(NextResponse.next());
    if (pathname.startsWith("/api/")) return withApiCors(request, response);
    return response;
  }

  if (DEMO_AUTH_BYPASS) {
    const response = withSecurityHeaders(NextResponse.next());
    response.headers.set("x-klirline-role", "COMPANY_ADMIN");
    return response;
  }

  const session = request.cookies.get("klirline_session");
  const parsed = session?.value ? await parseSessionCookie(session.value) : null;
  if (!parsed) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    const response = withSecurityHeaders(NextResponse.redirect(url));
    if (session?.value) {
      response.cookies.set("klirline_session", "", { path: "/", maxAge: 0 });
    }
    return response;
  }

  const response = withSecurityHeaders(NextResponse.next());
  response.headers.set("x-klirline-role", parsed.role);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

/** Server helper for route handlers / RSC once auth is live */
export function assertPermission(role: Role, permission: Permission) {
  if (!can(role, permission)) {
    throw new Error(`Forbidden: missing ${permission}`);
  }
}
