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
    case "INTERNAL":
      return 500;
    default:
      return 400;
  }
}

function publicHandlerFailure() {
  console.error("client-portal public handler failed");
  return jsonError({
    error: "Portail temporairement indisponible.",
    code: "INTERNAL",
  });
}

function jsonError(error: PortalError) {
  return NextResponse.json({ error: error.error, code: error.code }, { status: statusFor(error) });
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
  try {
    const result = await getPublicPortal(token);
    if ("error" in result) return jsonError(result);
    return jsonOk(result);
  } catch {
    return publicHandlerFailure();
  }
}

export async function publicPortalPhotoResponse(token: string, photoId: string) {
  if (!isDailyLogPhotoId(photoId)) {
    return jsonError({ error: "Photo introuvable.", code: "NOT_FOUND" });
  }
  let result: Awaited<ReturnType<typeof readPublicPortalPhoto>>;
  try {
    result = await readPublicPortalPhoto(token, photoId);
  } catch {
    return publicHandlerFailure();
  }
  if ("error" in result) return jsonError(result);

  const sniffed = sniffContentType(result.data);
  if (!sniffed || !MARKETING_UPLOAD_TYPES.has(sniffed)) {
    return jsonError({ error: "Photo introuvable.", code: "NOT_FOUND" });
  }
  const served = resolveServeHeaders({
    storedContentType: sniffed,
    key: result.storageKey,
    bytes: result.data,
  });
  if (!MARKETING_UPLOAD_TYPES.has(served.contentType)) {
    return jsonError({ error: "Photo introuvable.", code: "NOT_FOUND" });
  }
  return new NextResponse(result.data, {
    headers: {
      ...served.headers,
      "Content-Type": served.contentType,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function publicPortalSignResponse(token: string, request: Request) {
  try {
    const parsed = parseSignRequest(await readBody(request));
    if (!parsed.ok) return jsonError({ error: parsed.error, code: "VALIDATION" });
    const result = await signPortalDocument(token, parsed.value, {
      ipAddress: requestClientIp(request),
      userAgent: cleanUserAgent(request.headers.get("user-agent")),
    });
    if ("error" in result) return jsonError(result);
    return jsonOk({ receipt: result }, 201);
  } catch {
    return publicHandlerFailure();
  }
}
