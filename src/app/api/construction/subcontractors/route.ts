import {
  createSubcontractorResponse,
  listSubcontractorsResponse,
} from "@/lib/construction/subcontractor-http";

export const runtime = "nodejs";

export async function GET() {
  return listSubcontractorsResponse();
}

export async function POST(request: Request) {
  return createSubcontractorResponse(request);
}
