import { NextResponse } from "next/server";
import { postExpenseToAccounting, unpostExpense } from "@/lib/expenses/expense-service";
import { expenseJson, requireExpensesAccess } from "@/lib/expenses/expense-http";

export const runtime = "nodejs";

/** Comptabilise la dépense dans le journal (idempotent). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  return expenseJson(await postExpenseToAccounting(ctx.companyId, id));
}

/** Annule la comptabilisation (supprime les écritures et renverse les soldes). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  return expenseJson(await unpostExpense(ctx.companyId, id));
}
