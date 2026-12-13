import { NextResponse } from "next/server";
import { deleteExpense, updateExpense } from "@/lib/expenses/expense-service";
import { expenseJson, readJsonBody, requireExpensesAccess } from "@/lib/expenses/expense-http";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const body = await readJsonBody(request);
  return expenseJson(await updateExpense(ctx.companyId, id, body));
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  return expenseJson(await deleteExpense(ctx.companyId, id));
}
