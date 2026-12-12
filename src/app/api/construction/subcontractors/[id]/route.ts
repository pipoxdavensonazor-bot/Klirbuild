import {
  deleteSubcontractorResponse,
  updateSubcontractorResponse,
} from "@/lib/construction/subcontractor-http";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  return updateSubcontractorResponse(id, request);
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  return deleteSubcontractorResponse(id);
}
