import { NextResponse } from "next/server";
import { createPurchaseOrder } from "@/lib/construction/job-costing-service";
import {
  jsonResult,
  readJson,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJson(request);
  return jsonResult(await createPurchaseOrder(ctx.companyId, body));
}
