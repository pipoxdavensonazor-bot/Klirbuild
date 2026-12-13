import { describe, expect, it } from "vitest";
import {
  balanceDelta,
  buildExpenseJournalLines,
  creditAccountFor,
  debitAccountFor,
  parseAmount,
  parseExpenseFilters,
  summarizeExpenses,
  validateExpenseInput,
} from "@/lib/expenses/expense-core";

describe("mapping débit / crédit", () => {
  it("achat vs dépense", () => {
    expect(debitAccountFor("purchase", "materials")).toBe("5100");
    expect(debitAccountFor("purchase", "equipment")).toBe("1500");
    expect(debitAccountFor("purchase", "office")).toBe("5110");
    expect(debitAccountFor("expense", "fuel")).toBe("6100");
    expect(debitAccountFor("expense", "equipment")).toBe("6150");
    expect(debitAccountFor("expense", "other")).toBe("6900");
  });
  it("mode de paiement", () => {
    expect(creditAccountFor("bank")).toBe("1000");
    expect(creditAccountFor("cash")).toBe("1010");
    expect(creditAccountFor("card")).toBe("2050");
    expect(creditAccountFor("payable")).toBe("2000");
  });
  it("sens des soldes", () => {
    expect(balanceDelta("expense", "debit", 10)).toBe(10);
    expect(balanceDelta("asset", "credit", 10)).toBe(-10);
    expect(balanceDelta("liability", "credit", 10)).toBe(10);
    expect(balanceDelta("liability", "debit", 10)).toBe(-10);
  });
});

describe("validateExpenseInput", () => {
  const base = { vendorName: "RONA", totalAmount: "114,98", gstAmount: 5, qstAmount: 9.98, expenseDate: "2026-12-10" };
  it("valide et dérive sous-total + comptes", () => {
    const r = validateExpenseInput({ ...base, kind: "purchase", category: "materials", paymentMethod: "bank" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.taxAmount).toBe(14.98);
    expect(r.value.subtotalAmount).toBe(100);
    expect(r.value.debitAccountCode).toBe("5100");
    expect(r.value.creditAccountCode).toBe("1000");
    expect(r.value.status).toBe("paid");
  });
  it("refuse les entrées invalides", () => {
    expect(validateExpenseInput({ ...base, vendorName: "" }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, totalAmount: -1 }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, expenseDate: "2026-13-01" }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, subtotalAmount: 50 }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, projectId: "../../etc" }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, debitAccountCode: "1; DROP" }).ok).toBe(false);
    expect(validateExpenseInput({ ...base, taxAmount: 500 }).ok).toBe(false);
  });
  it("nettoie le HTML", () => {
    const r = validateExpenseInput({ ...base, vendorName: "<script>alert(1)<\/script>RONA" });
    expect(r.ok && r.value.vendorName).toBe("scriptalert(1)/scriptRONA");
  });
  it("valeurs par défaut sûres", () => {
    const r = validateExpenseInput({ vendorName: "X", totalAmount: 10, kind: "hack", category: "zzz", paymentMethod: "btc" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.kind).toBe("expense");
    expect(r.value.category).toBe("other");
    expect(r.value.paymentMethod).toBe("card");
    expect(r.value.debitAccountCode).toBe("6900");
  });
});

describe("écritures et résumé", () => {
  it("Dr charge HT + Dr TPS/TVQ à recouvrer, Cr paiement TTC", () => {
    const lines = buildExpenseJournalLines({
      id: "exp_12345678", vendorName: "RONA", invoiceNumber: "F-1", kind: "purchase",
      subtotalAmount: 100, taxAmount: 14.98, totalAmount: 114.98, debitAccountCode: "5100", creditAccountCode: "2050",
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ reference: "EXPENSE:exp_12345678", debitAccount: "5100", creditAccount: "2050", amount: 100 });
    expect(lines[1]).toMatchObject({ reference: "EXPENSE:exp_12345678:TAX", debitAccount: "1300", creditAccount: "2050", amount: 14.98 });
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBeCloseTo(114.98);
  });
  it("résumé KPI", () => {
    const s = summarizeExpenses([
      { kind: "expense", totalAmount: 10, taxAmount: 1, posted: true },
      { kind: "purchase", totalAmount: 20.5, taxAmount: 2, posted: false },
    ]);
    expect(s).toEqual({ count: 2, totalExpenses: 10, totalPurchases: 20.5, totalTaxes: 3, postedCount: 1, unpostedCount: 1 });
  });
  it("parse les filtres de manière stricte", () => {
    const f = parseExpenseFilters(new URLSearchParams("kind=purchase&category=bad&from=2026-01-01&to=x&postedOnly=true&projectId=../x"));
    expect(f).toMatchObject({ kind: "purchase", category: null, from: "2026-01-01", to: null, postedOnly: true, projectId: null });
  });
  it("parseAmount", () => {
    expect(parseAmount("1 234,56 $")).toBe(1234.56);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("abc")).toBeNull();
  });
});
