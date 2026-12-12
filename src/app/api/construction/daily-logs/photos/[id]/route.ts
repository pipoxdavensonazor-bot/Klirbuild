import { NextResponse } from "next/server";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import { readDailyLogPhoto } from "@/lib/construction/daily-log-service";
import { requireConstructionAccess } from "@/lib/construction/require-construction";
import { isDailyLogPhotoId } from "@/lib/construction/daily-log-validation";
import {
  MARKETING_UPLOAD_TYPES,
  resolveServeHeaders,
  sniffContentType,
} from "@/lib/security/upload-security";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;

  const { id } = await context.params;
  if (!isDailyLogPhotoId(id)) {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }

  const result = await readDailyLogPhoto(access.companyId, id);
  if ("error" in result) {
    const status = result.error === DATABASE_REQUIRED_MESSAGE ? 503 : 404;
    return NextResponse.json({ error: result.error }, { status });
  }

  const sniffed = sniffContentType(result.data);
  if (!sniffed || !MARKETING_UPLOAD_TYPES.has(sniffed)) {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }

  const served = resolveServeHeaders({
    storedContentType: sniffed,
    key: result.storageKey,
    bytes: result.data,
  });
  if (!MARKETING_UPLOAD_TYPES.has(served.contentType)) {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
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
