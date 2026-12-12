import { NextResponse } from "next/server";
import {
  deletePunchItem,
  getPunchItem,
  punchSafetyStatus,
  resolvePunchActor,
  updatePunchItem,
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
  const result = await getPunchItem(access.companyId, id);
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
  const actor = await resolvePunchActor(access.companyId, access.email);
  const result = await updatePunchItem(access.companyId, id, body, actor);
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
  const result = await deletePunchItem(access.companyId, id);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: punchSafetyStatus(result.error) });
  }
  return NextResponse.json(result);
}
