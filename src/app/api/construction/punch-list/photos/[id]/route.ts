import { NextResponse } from "next/server";
import { attachPunchPhoto, punchSafetyStatus, readPunchPhoto } from "@/lib/construction/punch-safety-service";
import { MAX_PUNCH_PHOTO_BYTES, punchPhotoBytesAllowed } from "@/lib/construction/punch-safety-validation";
import { requireConstructionAccess } from "@/lib/construction/require-construction";
import {
  MARKETING_UPLOAD_TYPES,
  resolveServeHeaders,
} from "@/lib/security/upload-security";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;

  const { id } = await context.params;
  const result = await readPunchPhoto(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }

  const bytes = new Uint8Array(result.data);
  if (!punchPhotoBytesAllowed(bytes)) {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }

  const served = resolveServeHeaders({
    storedContentType: result.contentType,
    key: result.storageKey,
    bytes,
  });
  if (!MARKETING_UPLOAD_TYPES.has(served.contentType)) {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }

  return new NextResponse(bytes, {
    headers: {
      ...served.headers,
      "Content-Type": served.contentType,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const { id } = await context.params;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
  }
  if (file.size <= 0) {
    return NextResponse.json({ error: "Fichier vide." }, { status: 400 });
  }
  if (file.size > MAX_PUNCH_PHOTO_BYTES) {
    return NextResponse.json({ error: "Taille max 5 Mo." }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await attachPunchPhoto(access.companyId, id, {
    bytes,
    fileName: file.name,
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}
