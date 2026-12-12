import { NextResponse } from "next/server";
import {
  deletePurchaseOrder,
  updatePurchaseOrder,
} from "@/lib/construction/job-costing-service";
import {
  jsonResult,
  readJson,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const body = await readJson(request);
  return jsonResult(await updatePurchaseOrder(ctx.companyId, id, body));
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  return jsonResult(await deletePurchaseOrder(ctx.companyId, id));
}
