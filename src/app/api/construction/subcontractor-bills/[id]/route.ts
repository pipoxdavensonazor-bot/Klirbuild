import { mutateSubcontractorBillResponse } from "@/lib/construction/subcontractor-http";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  return mutateSubcontractorBillResponse(id, request);
}
