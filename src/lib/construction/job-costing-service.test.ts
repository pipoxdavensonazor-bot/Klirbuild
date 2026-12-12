import { beforeEach, describe, expect, it, vi } from "vitest";

const vendorFindMany = vi.fn();
const vendorFindFirst = vi.fn();
const vendorCreate = vi.fn();
const vendorUpdateMany = vi.fn();
const vendorDeleteMany = vi.fn();
const poFindMany = vi.fn();
const poFindFirst = vi.fn();
const poCreate = vi.fn();
const poUpdateMany = vi.fn();
const poDeleteMany = vi.fn();
const poCount = vi.fn();
const jobFindMany = vi.fn();
const jobFindFirst = vi.fn();
const expenseFindMany = vi.fn();
const expenseFindFirst = vi.fn();
const expenseCreate = vi.fn();
const expenseUpdateMany = vi.fn();
const expenseDeleteMany = vi.fn();
const expenseCount = vi.fn();
const estimateFindMany = vi.fn();
const changeFindMany = vi.fn();
const timeFindMany = vi.fn();
const timeFindFirst = vi.fn();
const timeUpdateMany = vi.fn();
const payslipFindMany = vi.fn();

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => true,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionVendor: {
      findMany: (...args: unknown[]) => vendorFindMany(...args),
      findFirst: (...args: unknown[]) => vendorFindFirst(...args),
      create: (...args: unknown[]) => vendorCreate(...args),
      updateMany: (...args: unknown[]) => vendorUpdateMany(...args),
      deleteMany: (...args: unknown[]) => vendorDeleteMany(...args),
    },
    constructionPurchaseOrder: {
      findMany: (...args: unknown[]) => poFindMany(...args),
      findFirst: (...args: unknown[]) => poFindFirst(...args),
      create: (...args: unknown[]) => poCreate(...args),
      updateMany: (...args: unknown[]) => poUpdateMany(...args),
      deleteMany: (...args: unknown[]) => poDeleteMany(...args),
      count: (...args: unknown[]) => poCount(...args),
    },
    constructionJob: {
      findMany: (...args: unknown[]) => jobFindMany(...args),
      findFirst: (...args: unknown[]) => jobFindFirst(...args),
    },
    constructionJobExpense: {
      findMany: (...args: unknown[]) => expenseFindMany(...args),
      findFirst: (...args: unknown[]) => expenseFindFirst(...args),
      create: (...args: unknown[]) => expenseCreate(...args),
      updateMany: (...args: unknown[]) => expenseUpdateMany(...args),
      deleteMany: (...args: unknown[]) => expenseDeleteMany(...args),
      count: (...args: unknown[]) => expenseCount(...args),
    },
    constructionEstimate: {
      findMany: (...args: unknown[]) => estimateFindMany(...args),
    },
    constructionChangeOrder: {
      findMany: (...args: unknown[]) => changeFindMany(...args),
    },
    timeEntry: {
      findMany: (...args: unknown[]) => timeFindMany(...args),
      findFirst: (...args: unknown[]) => timeFindFirst(...args),
      updateMany: (...args: unknown[]) => timeUpdateMany(...args),
    },
    payslip: {
      findMany: (...args: unknown[]) => payslipFindMany(...args),
    },
  },
}));

import {
  attachExpenseReceipt,
  createExpense,
  createVendor,
  deletePurchaseOrder,
  deleteVendor,
  getJobCostingSnapshot,
  linkTimeEntry,
  updateVendor,
} from "@/lib/construction/job-costing-service";

const COMPANY = "company_a";
const OTHER = "company_b";

describe("job costing tenant isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vendorFindMany.mockResolvedValue([]);
    vendorFindFirst.mockResolvedValue(null);
    vendorCreate.mockResolvedValue({ id: "vendor_aaa" });
    vendorUpdateMany.mockResolvedValue({ count: 0 });
    vendorDeleteMany.mockResolvedValue({ count: 0 });
    poFindMany.mockResolvedValue([]);
    poFindFirst.mockResolvedValue(null);
    poCount.mockResolvedValue(0);
    poDeleteMany.mockResolvedValue({ count: 0 });
    jobFindMany.mockResolvedValue([]);
    jobFindFirst.mockResolvedValue(null);
    expenseFindMany.mockResolvedValue([]);
    expenseFindFirst.mockResolvedValue(null);
    expenseCount.mockResolvedValue(0);
    estimateFindMany.mockResolvedValue([]);
    changeFindMany.mockResolvedValue([]);
    timeFindMany.mockResolvedValue([]);
    timeFindFirst.mockResolvedValue(null);
    timeUpdateMany.mockResolvedValue({ count: 1 });
    payslipFindMany.mockResolvedValue([]);
  });

  it("writes vendors only for the session company", async () => {
    vendorFindFirst.mockResolvedValue({
      id: "vendor_aaa",
      name: "Bois",
      contactName: null,
      email: null,
      phone: null,
      taxNumber: null,
      notes: null,
      status: "active",
    });
    const created = await createVendor(COMPANY, {
      name: "Bois",
      companyId: OTHER,
    } as { name: string });
    expect(created).toEqual({
      vendor: expect.objectContaining({ id: "vendor_aaa", name: "Bois" }),
    });
    expect(vendorCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: COMPANY, name: "Bois" }),
    });
    expect(vendorCreate.mock.calls[0]?.[0].data.companyId).not.toBe(OTHER);

    const missing = await updateVendor(COMPANY, "vendor_aaa", { name: "Hijack" });
    expect(missing).toEqual({ error: "Fournisseur introuvable." });
    expect(vendorUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "vendor_aaa", companyId: COMPANY },
      })
    );
  });

  it("refuses to delete a vendor from another company or one that still has purchase orders", async () => {
    expect(await deleteVendor(COMPANY, "vendor_aaa")).toEqual({ error: "Fournisseur introuvable." });
    expect(vendorDeleteMany).not.toHaveBeenCalled();

    vendorFindFirst.mockResolvedValue({ id: "vendor_aaa" });
    poCount.mockResolvedValue(2);
    expect(await deleteVendor(COMPANY, "vendor_aaa")).toEqual({
      error: "Ce fournisseur a des bons de commande. Réassignez-les avant de supprimer.",
    });
    expect(poCount).toHaveBeenCalledWith({
      where: { companyId: COMPANY, vendorId: "vendor_aaa" },
    });
    expect(vendorDeleteMany).not.toHaveBeenCalled();
  });

  it("rejects expenses whose job, vendor, or purchase order is outside the company", async () => {
    const base = {
      jobId: "job_aaaaaa",
      category: "materials",
      amount: 25,
      expenseDate: "2026-06-01",
      description: "Vis",
    };
    expect(await createExpense(COMPANY, base)).toEqual({ error: "Chantier introuvable." });
    expect(jobFindFirst).toHaveBeenCalledWith({
      where: { id: "job_aaaaaa", companyId: COMPANY },
      select: { id: true },
    });
    expect(expenseCreate).not.toHaveBeenCalled();

    jobFindFirst.mockResolvedValue({ id: "job_aaaaaa" });
    expect(await createExpense(COMPANY, { ...base, vendorId: "vendor_other" })).toEqual({
      error: "Fournisseur introuvable.",
    });
    expect(vendorFindFirst).toHaveBeenCalledWith({
      where: { id: "vendor_other", companyId: COMPANY },
      select: { id: true },
    });

    vendorFindFirst.mockResolvedValue({ id: "vendor_aaa" });
    expect(
      await createExpense(COMPANY, {
        ...base,
        vendorId: "vendor_aaa",
        purchaseOrderId: "po_otherjob",
      })
    ).toEqual({ error: "Bon de commande introuvable pour ce chantier." });
    expect(poFindFirst).toHaveBeenCalledWith({
      where: { id: "po_otherjob", companyId: COMPANY, jobId: "job_aaaaaa" },
      select: { id: true },
    });
    expect(expenseCreate).not.toHaveBeenCalled();
  });

  it("scopes purchase order deletes and time entry links", async () => {
    expect(await deletePurchaseOrder(COMPANY, "po_aaaaaaa")).toEqual({
      error: "Bon de commande introuvable.",
    });
    expect(poDeleteMany).toHaveBeenCalledWith({
      where: { id: "po_aaaaaaa", companyId: COMPANY },
    });

    expect(await linkTimeEntry(COMPANY, "entry_aaaa", "job_aaaaaa")).toEqual({
      error: "Entrée de temps introuvable.",
    });
    expect(timeFindFirst).toHaveBeenCalledWith({
      where: { id: "entry_aaaa", companyId: COMPANY, employee: { companyId: COMPANY } },
      select: { id: true },
    });
    expect(timeUpdateMany).not.toHaveBeenCalled();

    timeFindFirst.mockResolvedValue({ id: "entry_aaaa" });
    expect(await linkTimeEntry(COMPANY, "entry_aaaa", "job_bbbbbb")).toEqual({
      error: "Chantier introuvable.",
    });
    expect(jobFindFirst).toHaveBeenCalledWith({
      where: { id: "job_bbbbbb", companyId: COMPANY },
      select: { id: true },
    });
    expect(timeUpdateMany).not.toHaveBeenCalled();
  });

  it("loads costing rows only for the session company", async () => {
    const snapshot = await getJobCostingSnapshot(COMPANY, "job_aaaaaa");
    expect(snapshot).toEqual(expect.objectContaining({ summaries: [] }));
    expect(jobFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: COMPANY, id: "job_aaaaaa" } })
    );
    expect(expenseFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: COMPANY, jobId: "job_aaaaaa" } })
    );
    expect(poFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: COMPANY, jobId: "job_aaaaaa" } })
    );
    expect(estimateFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: COMPANY, jobId: "job_aaaaaa" } })
    );
    expect(changeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: COMPANY, jobId: "job_aaaaaa" } })
    );
    for (const call of timeFindMany.mock.calls) {
      expect(call[0].where.companyId).toBe(COMPANY);
      expect(call[0].where.employee).toEqual({ companyId: COMPANY });
    }
  });

  it("refuses a receipt key that belongs to another company", async () => {
    const result = await attachExpenseReceipt(COMPANY, "expense_aaa", {
      name: "recu.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1200,
      storageKey: `job-costing/${OTHER}/recu.pdf`,
    });
    expect(result).toEqual({ error: "Clé de reçu invalide." });
    expect(expenseUpdateMany).not.toHaveBeenCalled();
  });
});
