import { listPayslipsResponse, payslipActionResponse } from "@/lib/payroll/payslip-http";

export const runtime = "nodejs";

export async function GET() {
  return listPayslipsResponse("accounting");
}

export async function POST(request: Request) {
  return payslipActionResponse("accounting", request);
}
