import { NextResponse } from "next/server";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import {
  attachDailyLogPhoto,
  deleteDailyLogPhoto,
  listDailyLogPhotos,
} from "@/lib/construction/daily-log-service";
import { requireConstructionAccess } from "@/lib/construction/require-construction";
import { MAX_DAILY_LOG_PHOTO_BYTES } from "@/lib/construction/daily-log-validation";

export const runtime = "nodejs";

function statusFor(error: string) {
  if (
    error === DATABASE_REQUIRED_MESSAGE ||
    error.includes("Stockage fichiers indisponible")
  ) {
    return 503;
  }
  if (error.includes("introuvable")) return 404;
  return 400;
}

function formText(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value : "";
}

export async function GET(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const url = new URL(request.url);
  const result = await listDailyLogPhotos(access.companyId, {
    jobId: url.searchParams.get("jobId"),
    dailyLogId: url.searchParams.get("dailyLogId"),
    tag: url.searchParams.get("tag"),
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
  }
  if (file.size <= 0) {
    return NextResponse.json({ error: "Fichier vide." }, { status: 400 });
  }
  if (file.size > MAX_DAILY_LOG_PHOTO_BYTES) {
    return NextResponse.json({ error: "Taille max 5 Mo." }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await attachDailyLogPhoto(access.companyId, {
    jobId: formText(form?.get("jobId") ?? null),
    dailyLogId: formText(form?.get("dailyLogId") ?? null),
    declaredType: file.type,
    bytes,
    tag: formText(form?.get("tag") ?? null),
    caption: formText(form?.get("caption") ?? null),
    latitude: formText(form?.get("latitude") ?? null),
    longitude: formText(form?.get("longitude") ?? null),
    capturedAt: formText(form?.get("capturedAt") ?? null),
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result, { status: 201 });
}

export async function DELETE(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const result = await deleteDailyLogPhoto(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}
