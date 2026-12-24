import { NextResponse } from "next/server";
import { requireConstructionAccess } from "@/lib/construction/require-construction";
import {
  cleanUserAgent,
  isRecordId,
  parsePortalLinkCreate,
  parsePortalLinkPatch,
  parseSignRequest,
  requestClientIp,
} from "@/lib/construction/client-portal";
import {
  createPortalLink,
  getPublicPortal,
  listPortalLinks,
  readPublicPortalPhoto,
  signPortalDocument,
  updatePortalLink,
  type PortalError,
} from "@/lib/construction/client-portal-service";
import { isPortalToken } from "@/lib/construction/client-portal-paths";
import {
  parsePortalSendRequest,
  sendPortalLinkEmail,
} from "@/lib/construction/client-portal-send";
import { isDailyLogPhotoId } from "@/lib/construction/daily-log-validation";
import {
  MARKETING_UPLOAD_TYPES,
  resolveServeHeaders,
  sniffContentType,
} from "@/lib/security/upload-security";

function statusFor(error: PortalError): number {
  switch (error.code) {
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
      return 409;
    case "FORBIDDEN":
      return 403;
    case "UNAVAILABLE":
      return 503;
    default:
      return 400;
  }
}

function jsonError(error: PortalError) {
  return NextResponse.json({ error: error.error, code: error.code }, { status: statusFor(error) });
}

const LINK_NOT_FOUND: PortalError = { error: "Lien introuvable.", code: "NOT_FOUND" };
const PHOTO_NOT_FOUND: PortalError = { error: "Photo introuvable.", code: "NOT_FOUND" };
const TEMPORARILY_UNAVAILABLE: PortalError = {
  error: "Service momentanément indisponible. Réessayez dans un instant.",
  code: "UNAVAILABLE",
};

function safeLogToken(value: unknown): string {
  return typeof value === "string" && /^[A-Za-z0-9_]{1,60}$/.test(value) ? value : "unknown";
}

/**
 * Public portal routes must never end in an empty framework 500. Only the error
 * class name and a Prisma-style code are logged (never the message, which can
 * embed query arguments such as the token hash), then a structured 503 is returned.
 */
function unexpectedPublicFailure(scope: string, error: unknown): NextResponse {
  const name = safeLogToken(error instanceof Error ? error.name : typeof error);
  const code = safeLogToken((error as { code?: unknown } | null)?.code);
  console.error(`[client-portal] ${scope} failed name=${name} code=${code}`);
  return jsonError(TEMPORARILY_UNAVAILABLE);
}

function jsonOk(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function readBody(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

export async function listPortalLinksResponse(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const jobId = new URL(request.url).searchParams.get("jobId");
  const result = await listPortalLinks(access.companyId, jobId);
  if ("error" in result) return jsonError(result);
  return jsonOk(result);
}

export async function createPortalLinkResponse(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const parsed = parsePortalLinkCreate(await readBody(request));
  if (!parsed.ok) return jsonError({ error: parsed.error, code: "VALIDATION" });
  const result = await createPortalLink(access.companyId, access.email, parsed.value);
  if ("error" in result) return jsonError(result);
  return jsonOk(result, 201);
}

export async function updatePortalLinkResponse(id: string, request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  if (!isRecordId(id)) return jsonError({ error: "Lien introuvable.", code: "NOT_FOUND" });
  const parsed = parsePortalLinkPatch(await readBody(request));
  if (!parsed.ok) return jsonError({ error: parsed.error, code: "VALIDATION" });
  const result = await updatePortalLink(access.companyId, id, parsed.value);
  if ("error" in result) return jsonError(result);
  return jsonOk(result);
}

export async function publicPortalResponse(token: string) {
  if (!isPortalToken(token)) return jsonError(LINK_NOT_FOUND);
  try {
    const result = await getPublicPortal(token);
    if ("error" in result) return jsonError(result);
    return jsonOk(result);
  } catch (error) {
    return unexpectedPublicFailure("portal", error);
  }
}

export async function publicPortalPhotoResponse(token: string, photoId: string) {
  if (!isPortalToken(token)) return jsonError(LINK_NOT_FOUND);
  if (!isDailyLogPhotoId(photoId)) return jsonError(PHOTO_NOT_FOUND);
  try {
    const result = await readPublicPortalPhoto(token, photoId);
    if ("error" in result) return jsonError(result);

    const sniffed = sniffContentType(result.data);
    if (!sniffed || !MARKETING_UPLOAD_TYPES.has(sniffed)) return jsonError(PHOTO_NOT_FOUND);
    const served = resolveServeHeaders({
      storedContentType: sniffed,
      key: result.storageKey,
      bytes: result.data,
    });
    if (!MARKETING_UPLOAD_TYPES.has(served.contentType)) return jsonError(PHOTO_NOT_FOUND);
    return new NextResponse(result.data, {
      headers: {
        ...served.headers,
        "Content-Type": served.contentType,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return unexpectedPublicFailure("portal-photo", error);
  }
}

export async function publicPortalSignResponse(token: string, request: Request) {
  if (!isPortalToken(token)) return jsonError(LINK_NOT_FOUND);
  try {
    const parsed = parseSignRequest(await readBody(request));
    if (!parsed.ok) return jsonError({ error: parsed.error, code: "VALIDATION" });
    const result = await signPortalDocument(token, parsed.value, {
      ipAddress: requestClientIp(request),
      userAgent: cleanUserAgent(request.headers.get("user-agent")),
    });
    if ("error" in result) return jsonError(result);
    return jsonOk({ receipt: result }, 201);
  } catch (error) {
    return unexpectedPublicFailure("portal-sign", error);
  }
}

export async function sendPortalLinkResponse(id: string, request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  if (!isRecordId(id)) return jsonError(LINK_NOT_FOUND);
  const parsed = parsePortalSendRequest(await readBody(request));
  if (!parsed.ok) return jsonError({ error: parsed.error, code: "VALIDATION" });
  try {
    const result = await sendPortalLinkEmail(access.companyId, id, parsed.value);
    if (!("ok" in result)) {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          ...(result.needsRegeneration ? { needsRegeneration: true } : {}),
          ...(result.regenerated
            ? { regenerated: true, token: result.token, portalPath: result.portalPath }
            : {}),
        },
        {
          status: statusFor(result),
          headers: { "Cache-Control": "private, no-store" },
        }
      );
    }
    return jsonOk(result);
  } catch {
    console.error("[client-portal] send failed");
    return jsonError(TEMPORARILY_UNAVAILABLE);
  }
}
