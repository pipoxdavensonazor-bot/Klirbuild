import { NextResponse } from "next/server";
import { parseExpenseFilters } from "@/lib/expenses/expense-core";
import { createExpense, listExpenses } from "@/lib/expenses/expense-service";
import { expenseJson, readJsonBody, requireExpensesAccess } from "@/lib/expenses/expense-http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const ctx = await requireExpensesAccess("read");
  if (ctx instanceof NextResponse) return ctx;
  const filters = parseExpenseFilters(new URL(request.url).searchParams);
  return expenseJson(await listExpenses(ctx.companyId, filters));
}

export async function POST(request: Request) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJsonBody(request);
  return expenseJson(await createExpense(ctx.companyId, body, { email: ctx.email }), 201);
}
