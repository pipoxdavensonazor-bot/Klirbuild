import { NextResponse } from "next/server";
import { createVendor, listVendors } from "@/lib/construction/job-costing-service";
import {
  jsonResult,
  readJson,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";

export const runtime = "nodejs";

export async function GET() {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  return jsonResult(await listVendors(ctx.companyId));
}

export async function POST(request: Request) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJson(request);
  return jsonResult(await createVendor(ctx.companyId, body));
}
