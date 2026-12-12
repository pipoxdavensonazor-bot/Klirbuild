import { publicPortalPhotoResponse } from "@/lib/construction/client-portal-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string; photoId: string }> }
) {
  const { token, photoId } = await context.params;
  return publicPortalPhotoResponse(token, photoId);
}
