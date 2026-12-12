import { createScheduleResponse, listScheduleResponse } from "@/lib/construction/schedule-http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return listScheduleResponse(request);
}

export async function POST(request: Request) {
  return createScheduleResponse(request);
}
