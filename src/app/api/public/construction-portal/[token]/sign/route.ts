import { publicPortalSignResponse } from "@/lib/construction/client-portal-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  return publicPortalSignResponse(token, request);
}
