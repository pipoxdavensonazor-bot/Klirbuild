import { publicPortalResponse } from "@/lib/construction/client-portal-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  return publicPortalResponse(token);
}
