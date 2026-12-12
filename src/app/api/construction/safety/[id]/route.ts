import { NextResponse } from "next/server";
import {
  deleteSafetyRecord,
  getSafetyRecord,
  punchSafetyStatus,
  updateSafetyRecord,
} from "@/lib/construction/punch-safety-service";
import { requireConstructionAccess } from "@/lib/construction/require-construction";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const { id } = await context.params;
  const result = await getSafetyRecord(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const result = await updateSafetyRecord(access.companyId, id, body);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireConstructionAccess();
  if (access instanceof NextResponse) return access;
  const { id } = await context.params;
  const result = await deleteSafetyRecord(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}
