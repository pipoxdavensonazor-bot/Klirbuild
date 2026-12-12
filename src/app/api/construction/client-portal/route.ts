import {
  createPortalLinkResponse,
  listPortalLinksResponse,
} from "@/lib/construction/client-portal-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return listPortalLinksResponse(request);
}

export async function POST(request: Request) {
  return createPortalLinkResponse(request);
}
