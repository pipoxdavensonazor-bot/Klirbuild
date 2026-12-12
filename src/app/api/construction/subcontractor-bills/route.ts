import {
  createSubcontractorBillResponse,
  listSubcontractorBillsResponse,
} from "@/lib/construction/subcontractor-http";

export const runtime = "nodejs";

export async function GET() {
  return listSubcontractorBillsResponse();
}

export async function POST(request: Request) {
  return createSubcontractorBillResponse(request);
}
