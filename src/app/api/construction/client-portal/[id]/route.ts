import { updatePortalLinkResponse } from "@/lib/construction/client-portal-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return updatePortalLinkResponse(id, request);
}
