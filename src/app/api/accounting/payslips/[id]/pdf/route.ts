import { payslipPdfResponse } from "@/lib/payroll/payslip-http";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return payslipPdfResponse("accounting", id);
}
