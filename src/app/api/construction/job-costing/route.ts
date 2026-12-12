import { NextResponse } from "next/server";
import { jobCostingToCsv } from "@/lib/construction/job-costing";
import { getJobCostingSnapshot } from "@/lib/construction/job-costing-service";
import {
  jsonResult,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId")?.trim() || undefined;
  const result = await getJobCostingSnapshot(ctx.companyId, jobId);
  if ("error" in result) return jsonResult(result);
  if (url.searchParams.get("format") === "csv") {
    return new NextResponse(jobCostingToCsv(result.summaries), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="rentabilite-chantiers.csv"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
