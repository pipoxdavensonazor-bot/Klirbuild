import { payslipActionResponse, listPayslipsResponse } from "@/lib/payroll/payslip-http";

export const runtime = "nodejs";

export async function GET() {
  return listPayslipsResponse("payroll");
}

export async function POST(request: Request) {
  return payslipActionResponse("payroll", request);
}
