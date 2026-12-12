import { deleteScheduleResponse, updateScheduleResponse } from "@/lib/construction/schedule-http";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  return updateScheduleResponse(id, request);
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  return deleteScheduleResponse(id);
}
