import { describe, expect, it } from "vitest";
import {
  budgetAlert,
  buildJobCostingReport,
  costLaborEntries,
  hoursForEntry,
  jobCostingToCsv,
  prepareReceiptUpload,
  pricePurchaseOrder,
  receiptHrefFromKey,
  receiptKeyForCompany,
  sanitizeReceiptHref,
  sanitizeReceiptName,
  validateExpense,
  validatePurchaseOrder,
  validateVendor,
  type JobCostingSummary,
  type LaborCostLine,
  type LaborEntry,
} from "@/lib/construction/job-costing";

const JOB_A = "job_aaaaaa";
const JOB_B = "job_bbbbbb";
const EMP = "emp_aaaaaa";

function entry(overrides: Partial<LaborEntry> = {}): LaborEntry {
  return {
    timeEntryId: "entry_aaaa",
    jobId: JOB_A,
    employeeId: EMP,
    clockInAt: "2026-06-01T12:00:00.000Z",
    clockOutAt: "2026-06-01T20:00:00.000Z",
    hoursWorked: null,
    breakMinutes: 0,
    totalPauseMs: 0,
    ...overrides,
  };
}

function line(overrides: Partial<LaborCostLine> = {}): LaborCostLine {
  return {
    timeEntryId: "entry_aaaa",
    jobId: JOB_A,
    employeeId: EMP,
    employeeName: "Sam",
    date: "2026-06-01",
    hours: 1,
    cost: 20,
    source: "hourly",
    ...overrides,
  };
}

describe("budget alerts and margin", () => {
  it("warns at 85 percent and flags a full budget as exceeded", () => {
    expect(budgetAlert(100, 84.99)).toBe("ok");
    expect(budgetAlert(100, 85)).toBe("warning");
    expect(budgetAlert(100, 99.99)).toBe("warning");
    expect(budgetAlert(100, 100)).toBe("exceeded");
    expect(budgetAlert(100, 140)).toBe("exceeded");
    expect(budgetAlert(0, 0)).toBe("ok");
    expect(budgetAlert(0, 10)).toBe("exceeded");
  });

  it("uses accepted estimates, then the contract, plus approved change orders", () => {
    const [summary] = buildJobCostingReport({
      jobs: [
        {
          id: JOB_A,
          number: "CH-1",
          name: "Toit",
          clientName: "Ada",
          contractValue: 10000,
          budgetCost: 8000,
        },
      ],
      estimates: [
        { jobId: JOB_A, status: "accepted", total: 12000 },
        { jobId: JOB_A, status: "sent", total: 99999 },
        { jobId: JOB_B, status: "accepted", total: 50000 },
      ],
      changeOrders: [
        { jobId: JOB_A, status: "approved", amount: 500 },
        { jobId: JOB_A, status: "draft", amount: 8000 },
        { jobId: JOB_A, status: "approved", amount: -200 },
      ],
      expenses: [],
      purchaseOrders: [],
      laborLines: [],
    });
    expect(summary?.revenueSource).toBe("estimates");
    expect(summary?.acceptedEstimates).toBe(12000);
    expect(summary?.approvedChangeOrders).toBe(300);
    expect(summary?.revenue).toBe(12300);
    expect(summary?.margin).toBe(12300);
    expect(summary?.marginPct).toBe(100);
  });

  it("falls back to the contract value when no estimate is accepted", () => {
    const [summary] = buildJobCostingReport({
      jobs: [
        {
          id: JOB_A,
          number: "CH-1",
          name: "Toit",
          clientName: "Ada",
          contractValue: 4000,
          budgetCost: 3000,
        },
      ],
      estimates: [{ jobId: JOB_A, status: "rejected", total: 9000 }],
      changeOrders: [{ jobId: JOB_A, status: "invoiced", amount: 250 }],
      expenses: [],
      purchaseOrders: [],
      laborLines: [],
    });
    expect(summary?.revenueSource).toBe("contract");
    expect(summary?.revenue).toBe(4250);
  });

  it("keeps another job's costs out of the margin", () => {
    const report = buildJobCostingReport({
      jobs: [
        { id: JOB_A, number: "A", name: "A", clientName: "A", contractValue: 1000, budgetCost: 800 },
        { id: JOB_B, number: "B", name: "B", clientName: "B", contractValue: 1000, budgetCost: 800 },
      ],
      estimates: [],
      changeOrders: [],
      expenses: [
        { jobId: JOB_A, purchaseOrderId: "po_aaaaaaa", category: "materials", amount: 100 },
        { jobId: JOB_B, purchaseOrderId: null, category: "equipment", amount: 900 },
        { jobId: JOB_A, purchaseOrderId: null, category: "materials", amount: -40 },
      ],
      purchaseOrders: [
        { id: "po_aaaaaaa", jobId: JOB_A, status: "sent", total: 150 },
        { id: "po_bbbbbbb", jobId: JOB_B, status: "draft", total: 5000 },
        { id: "po_ccccccc", jobId: JOB_A, status: "canceled", total: 700 },
        { id: "po_ddddddd", jobId: JOB_A, status: "billed", total: 80 },
      ],
      laborLines: [line({ cost: 50 })],
    });
    const jobA = report.find((row) => row.jobId === JOB_A);
    expect(jobA?.expenseCost).toBe(100);
    expect(jobA?.expenseByCategory.materials).toBe(100);
    expect(jobA?.committedPurchaseOrders).toBe(130);
    expect(jobA?.laborCost).toBe(50);
    expect(jobA?.actualCost).toBe(280);
    expect(jobA?.margin).toBe(720);
    expect(report.find((row) => row.jobId === JOB_B)?.actualCost).toBe(900);
  });

  it("exports a CSV that neutralizes spreadsheet formulas", () => {
    const row: JobCostingSummary = {
      jobId: JOB_A,
      number: "CH-1",
      name: '=HYPERLINK("http://evil")',
      clientName: 'Ada "Co"',
      contractValue: 100,
      acceptedEstimates: 0,
      approvedChangeOrders: 0,
      revenue: 100,
      revenueSource: "contract",
      budgetCost: 80,
      laborCost: 10,
      expenseCost: 20,
      committedPurchaseOrders: 5,
      actualCost: 35,
      margin: 65,
      marginPct: 65,
      alert: "ok",
      expenseByCategory: {
        materials: 20,
        equipment: 0,
        subcontractor: 0,
        permits: 0,
        other: 0,
      },
      laborLines: [],
    };
    const csv = jobCostingToCsv([row]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Chantier,Numéro,Client");
    expect(csv).toContain(`'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain(`"Ada ""Co"""`);
    expect(csv).toContain("Dans le budget");
  });
});

describe("labor cost", () => {
  it("uses hourly rate and overtime after 8 hours across jobs", () => {
    const lines = costLaborEntries({
      entries: [
        entry({ timeEntryId: "entry_aaa1", jobId: JOB_A, hoursWorked: 5, clockInAt: "2026-06-01T12:00:00.000Z" }),
        entry({ timeEntryId: "entry_aaa2", jobId: JOB_B, hoursWorked: 5, clockInAt: "2026-06-01T18:00:00.000Z" }),
      ],
      employees: [{ id: EMP, hourlyRate: 20, overtimeRate: 30 }],
      payslips: [],
    });
    expect(lines.find((item) => item.jobId === JOB_A)?.cost).toBe(100);
    expect(lines.find((item) => item.jobId === JOB_B)?.cost).toBe(120);
  });

  it("bills overtime at the hourly rate when no overtime rate is set", () => {
    const lines = costLaborEntries({
      entries: [entry({ hoursWorked: 10 })],
      employees: [{ id: EMP, hourlyRate: 20, overtimeRate: 0 }],
      payslips: [],
    });
    expect(lines[0]?.cost).toBe(200);
    expect(lines[0]?.source).toBe("hourly");
  });

  it("prefers a paid payslip rate and ignores drafts", () => {
    const lines = costLaborEntries({
      entries: [entry({ hoursWorked: 8 })],
      employees: [{ id: EMP, hourlyRate: 20, overtimeRate: 40 }],
      payslips: [
        {
          employeeId: EMP,
          periodStart: "2026-06-01T00:00:00.000Z",
          periodEnd: "2026-06-07T00:00:00.000Z",
          regularHours: 40,
          overtimeHours: 0,
          grossPay: 2000,
          status: "draft",
        },
        {
          employeeId: EMP,
          periodStart: "2026-06-01T00:00:00.000Z",
          periodEnd: "2026-06-07T00:00:00.000Z",
          regularHours: 40,
          overtimeHours: 0,
          grossPay: 1000,
          status: "paid",
        },
      ],
    });
    expect(lines[0]?.source).toBe("payslip");
    expect(lines[0]?.cost).toBe(200);
  });

  it("does not invent hours for a forgotten punch or a missing rate", () => {
    expect(
      hoursForEntry({
        hoursWorked: 8,
        clockInAt: "2026-06-01T12:00:00.000Z",
        clockOutAt: "2026-06-01T22:00:00.000Z",
        breakMinutes: 60,
        totalPauseMs: 0,
      })
    ).toBe(8);
    expect(
      hoursForEntry({
        hoursWorked: null,
        clockInAt: "2026-06-01T08:00:00.000Z",
        clockOutAt: "2026-06-03T08:00:00.000Z",
        breakMinutes: 0,
        totalPauseMs: 0,
      })
    ).toBe(0);
    const lines = costLaborEntries({
      entries: [entry({ hoursWorked: 4 })],
      employees: [],
      payslips: [],
    });
    expect(lines[0]?.source).toBe("unrated");
    expect(lines[0]?.cost).toBe(0);
  });
});

describe("purchase order and expense validation", () => {
  it("prices lines and rejects invalid purchase orders", () => {
    expect(
      pricePurchaseOrder(
        [{ description: "Clous", quantity: 2, unitCost: 1.005 }],
        0.1
      )
    ).toMatchObject({ subtotal: 2.01, taxAmount: 0.1, total: 2.11 });

    const valid = validatePurchaseOrder({
      number: "BC-100",
      jobId: JOB_A,
      vendorId: "vendor_aaa",
      status: "sent",
      expectedDelivery: "2026-07-01",
      taxAmount: 15,
      lines: [{ description: "Bois", quantity: 10, unitCost: 12.5 }],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.subtotal).toBe(125);
      expect(valid.value.total).toBe(140);
    }

    expect(validatePurchaseOrder({ number: "BC-100", jobId: JOB_A, vendorId: "vendor_aaa", lines: [] }).ok).toBe(false);
    expect(validatePurchaseOrder({
      number: "../etc",
      jobId: JOB_A,
      vendorId: "vendor_aaa",
      lines: [{ description: "Bois", quantity: 1, unitCost: 1 }],
    }).ok).toBe(false);
    expect(validatePurchaseOrder({
      number: "BC-100",
      jobId: JOB_A,
      vendorId: "vendor_aaa",
      expectedDelivery: "2026-02-31",
      lines: [{ description: "Bois", quantity: 1, unitCost: 1 }],
    }).ok).toBe(false);
    expect(validatePurchaseOrder({
      number: "BC-100",
      jobId: JOB_A,
      vendorId: "vendor_aaa",
      lines: [{ description: "Bois", quantity: -1, unitCost: 1 }],
    }).ok).toBe(false);
  });

  it("validates vendors and expenses", () => {
    expect(validateVendor({ name: "  Bois Franc  ", email: "a@b.co", phone: "514-555-0100" }).ok).toBe(true);
    expect(validateVendor({ name: " " }).ok).toBe(false);
    expect(validateVendor({ name: "Bois", email: "pas-un-courriel" }).ok).toBe(false);
    expect(validateVendor({ name: "Bois", phone: "<script>" }).ok).toBe(false);

    const expense = validateExpense({
      jobId: JOB_A,
      category: "permits",
      amount: 42.5,
      expenseDate: "2026-06-15",
      description: "Permis",
    });
    expect(expense.ok).toBe(true);
    expect(validateExpense({
      jobId: JOB_A,
      category: "payroll",
      amount: 10,
      expenseDate: "2026-06-15",
      description: "X",
    }).ok).toBe(false);
    expect(validateExpense({
      jobId: JOB_A,
      category: "materials",
      amount: 0,
      expenseDate: "2026-06-15",
      description: "X",
    }).ok).toBe(false);
    expect(validateExpense({
      jobId: JOB_B,
      vendorId: "vendor_other_company",
      category: "other",
      amount: 10,
      expenseDate: "2026-06-15",
      description: "X",
    }).ok).toBe(true);
    expect(validateExpense({
      jobId: "short",
      category: "other",
      amount: 10,
      expenseDate: "2026-06-15",
      description: "X",
    }).ok).toBe(false);
  });
});

describe("receipt safety", () => {
  it("only rebuilds same-origin receipt paths", () => {
    expect(sanitizeReceiptHref("javascript:alert(1)")).toBeNull();
    expect(sanitizeReceiptHref("https://evil.example/a.png")).toBeNull();
    expect(sanitizeReceiptHref("//evil.example/a.png")).toBeNull();
    expect(sanitizeReceiptHref("/api/uploads/job-costing/company_a/recu.pdf")).toBe(
      "/api/uploads/job-costing/company_a/recu.pdf"
    );
    expect(receiptKeyForCompany("company_a", "job-costing/company_b/recu.pdf")).toBe(false);
    expect(receiptKeyForCompany("company_a", "job-costing/company_a/../secret.pdf")).toBe(false);
    expect(receiptHrefFromKey("job-costing/company_a/recu.pdf", "company_a")).toBe(
      "/api/uploads/job-costing/company_a/recu.pdf"
    );
    expect(sanitizeReceiptName("../../etc/passwd")).not.toMatch(/[\\/]/);
    expect(sanitizeReceiptName("<script>.pdf")).not.toContain("<");
  });

  it("accepts sniffed images and PDFs and rejects html or oversized files", () => {
    const png = new Uint8Array(16);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pdf = new Uint8Array(16);
    pdf.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");

    const image = prepareReceiptUpload({
      companyId: "company_a",
      filename: "photo.png",
      byteLength: png.byteLength,
      bytes: png,
    });
    expect(image.ok).toBe(true);
    if (image.ok) {
      expect(image.value.contentType).toBe("image/png");
      expect(image.value.key.startsWith("job-costing/company_a/")).toBe(true);
      expect(receiptKeyForCompany("company_b", image.value.key)).toBe(false);
    }

    const document = prepareReceiptUpload({
      companyId: "company_a",
      filename: "recu.pdf",
      byteLength: pdf.byteLength,
      bytes: pdf,
    });
    expect(document.ok).toBe(true);

    expect(prepareReceiptUpload({
      companyId: "company_a",
      filename: "page.html",
      byteLength: html.byteLength,
      bytes: html,
    }).ok).toBe(false);
    expect(prepareReceiptUpload({
      companyId: "company_a",
      filename: "big.png",
      byteLength: 10 * 1024 * 1024 + 1,
      bytes: png,
    }).ok).toBe(false);
    expect(prepareReceiptUpload({
      companyId: "company_a",
      filename: "empty.png",
      byteLength: 0,
      bytes: new Uint8Array(),
    }).ok).toBe(false);
  });
});
