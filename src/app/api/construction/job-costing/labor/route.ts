import { NextResponse } from "next/server";
import { linkTimeEntry } from "@/lib/construction/job-costing-service";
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
  const timeEntryId = typeof body.timeEntryId === "string" ? body.timeEntryId : "";
  const jobId =
    body.jobId == null || body.jobId === ""
      ? null
      : typeof body.jobId === "string"
        ? body.jobId
        : "";
  if (jobId === "") {
    return NextResponse.json({ error: "Chantier invalide." }, { status: 400 });
  }
  return jsonResult(await linkTimeEntry(ctx.companyId, timeEntryId, jobId));
}
