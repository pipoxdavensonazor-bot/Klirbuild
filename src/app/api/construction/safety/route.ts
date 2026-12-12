import { NextResponse } from "next/server";
import {
  createSafetyRecord,
  listSafetyRecords,
  punchSafetyStatus,
  resolvePunchActor,
} from "@/lib/construction/punch-safety-service";
import { requireConstructionAccess } from "@/lib/construction/require-construction";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const url = new URL(request.url);
  const result = await listSafetyRecords(access.companyId, {
    jobId: url.searchParams.get("jobId"),
    type: url.searchParams.get("type"),
    status: url.searchParams.get("status"),
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const body = await request.json().catch(() => null);
  const actor = await resolvePunchActor(access.companyId, access.email);
  const result = await createSafetyRecord(access.companyId, actor, body);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result, { status: 201 });
}
