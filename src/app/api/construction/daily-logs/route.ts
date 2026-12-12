import { NextResponse } from "next/server";
import { DATABASE_REQUIRED_MESSAGE } from "@/lib/api/database-guard";
import {
  createDailyLog,
  deleteDailyLog,
  listDailyLogs,
  resolveDailyLogAuthor,
  updateDailyLog,
} from "@/lib/construction/daily-log-service";
import { requireConstructionAccess } from "@/lib/construction/require-construction";

export const runtime = "nodejs";

function statusFor(error: string) {
  if (error === DATABASE_REQUIRED_MESSAGE) return 503;
  if (error.includes("introuvable")) return 404;
  return 400;
}

export async function GET(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const url = new URL(request.url);
  const result = await listDailyLogs(access.companyId, {
    jobId: url.searchParams.get("jobId"),
    status: url.searchParams.get("status"),
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const body = await request.json().catch(() => null);
  const author = await resolveDailyLogAuthor(access.companyId, access.email);
  const result = await createDailyLog(access.companyId, author, body);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result, { status: 201 });
}

export async function PATCH(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const body = await request.json().catch(() => null);
  const id =
    body && typeof body === "object" && !Array.isArray(body) && typeof body.id === "string"
      ? body.id
      : "";
  const result = await updateDailyLog(access.companyId, id, body);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}

export async function DELETE(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const result = await deleteDailyLog(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: statusFor(result.error) });
  }
  return NextResponse.json(result);
}
