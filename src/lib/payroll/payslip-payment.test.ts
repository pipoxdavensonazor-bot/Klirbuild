import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const findFirst = vi.fn();
const updateMany = vi.fn();
const companyFind = vi.fn();
const sendPayslipPdfEmail = vi.fn();
const recordPayslipPaymentEntry = vi.fn();

vi.mock("@/lib/auth/auth-service", () => ({
  hasDatabase: () => true,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    payslip: {
      findMany: (...args: unknown[]) => findMany(...args),
      findFirst: (...args: unknown[]) => findFirst(...args),
      updateMany: (...args: unknown[]) => updateMany(...args),
      create: vi.fn(),
    },
    company: {
      findUnique: (...args: unknown[]) => companyFind(...args),
    },
    timeEntry: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/payroll/payslip-email", () => ({
  sendPayslipPdfEmail: (...args: unknown[]) => sendPayslipPdfEmail(...args),
}));

vi.mock("@/lib/accounting/accounting-service", () => ({
  recordPayslipPaymentEntry: (...args: unknown[]) => recordPayslipPaymentEntry(...args),
}));

vi.mock("@/lib/payroll/employee-service", () => ({
  getEmployeeTaxConfig: vi.fn(),
}));

import { payPayslips, resendPayslipEmail } from "@/lib/payroll/payroll-service";

function slip(overrides: Record<string, unknown> = {}) {
  return {
    id: "payslip_abc12345",
    employeeId: "emp_demo_sam",
    status: "approved",
    currency: "CAD",
    periodStart: new Date("2026-03-01T00:00:00.000Z"),
    periodEnd: new Date("2026-03-15T23:59:59.999Z"),
    regularHours: 40,
    overtimeHours: 2,
    grossPay: 1600,
    netPay: 1200,
    linesJson: [{ code: "REG", label: "Régulier", amount: 1600, type: "earning" }],
    paidAt: null as Date | null,
    generatedAt: new Date("2026-03-16T00:00:00.000Z"),
    emailSentAt: null,
    emailError: null,
    employee: {
      name: "Sam Chen",
      email: "sam@example.com",
      jobTitle: "Ouvrier",
    },
    ...overrides,
  };
}

describe("payPayslips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    companyFind.mockResolvedValue({ name: "KlirBuild", marketRegion: "CA-QC" });
    recordPayslipPaymentEntry.mockResolvedValue({ entryId: "je_1", created: true });
    sendPayslipPdfEmail.mockResolvedValue({ ok: true, simulated: false });
    updateMany.mockResolvedValue({ count: 1 });
  });

  it("passe une fiche approuvée à payée, écrit le journal et envoie le PDF une seule fois", async () => {
    let status = "approved";
    findMany.mockImplementation(async () => [
      slip({
        status,
        paidAt: status === "paid" ? new Date("2026-03-20T00:00:00.000Z") : null,
      }),
    ]);
    updateMany.mockImplementation(async (args: { where?: { status?: string }; data?: { status?: string } }) => {
      if (args.data?.status === "paid") status = "paid";
      return { count: 1 };
    });

    const first = await payPayslips("co_1", "payslip_abc12345");
    expect(first).toMatchObject({ paid: 1, alreadyPaid: 0, emailsSent: 1, emailsFailed: 0 });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "payslip_abc12345", companyId: "co_1", status: "approved" },
        data: expect.objectContaining({ status: "paid" }),
      })
    );
    expect(recordPayslipPaymentEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "co_1",
        payslipId: "payslip_abc12345",
        netPay: 1200,
      })
    );
    expect(sendPayslipPdfEmail).toHaveBeenCalledTimes(1);
    expect(sendPayslipPdfEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "co_1",
        to: "sam@example.com",
        companyName: "KlirBuild",
        netPay: 1200,
        currency: "CAD",
      })
    );

    const journalCalls = recordPayslipPaymentEntry.mock.calls.length;
    const second = await payPayslips("co_1", "payslip_abc12345");
    expect(second).toMatchObject({ paid: 0, alreadyPaid: 1, emailsSent: 0, emailsFailed: 0 });
    expect(sendPayslipPdfEmail).toHaveBeenCalledTimes(1);
    expect(recordPayslipPaymentEntry.mock.calls.length).toBe(journalCalls + 1);
  });

  it("refuse un brouillon et n'envoie rien", async () => {
    findMany.mockResolvedValue([slip({ status: "draft" })]);
    const result = await payPayslips("co_1", "payslip_abc12345");
    expect(result).toEqual({
      error: "Approuvez la fiche avant de l'enregistrer comme payée.",
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(sendPayslipPdfEmail).not.toHaveBeenCalled();
    expect(recordPayslipPaymentEntry).not.toHaveBeenCalled();
  });

  it("continue le lot quand un courriel échoue ou lève une exception", async () => {
    findMany.mockResolvedValue([
      slip({
        id: "payslip_fail1111",
        employee: { name: "Fail", email: "fail@example.com", jobTitle: null },
      }),
      slip({
        id: "payslip_boom2222",
        employee: { name: "Boom", email: "boom@example.com", jobTitle: null },
      }),
      slip({
        id: "payslip_ok333333",
        employee: { name: "Ok", email: "ok@example.com", jobTitle: null },
      }),
    ]);
    sendPayslipPdfEmail.mockImplementation(async (input: { to: string }) => {
      if (input.to === "fail@example.com") {
        return { ok: false, error: "Adresse courriel de l'employé manquante." };
      }
      if (input.to === "boom@example.com") {
        throw new Error("smtp down");
      }
      return { ok: true, simulated: false };
    });

    const result = await payPayslips("co_1");
    expect(result).toMatchObject({ paid: 3, emailsSent: 1, emailsFailed: 2 });
    if (!("results" in result) || !result.results) {
      throw new Error("expected results");
    }
    expect(result.results.map((row) => row.email)).toEqual(["failed", "failed", "sent"]);
    expect(sendPayslipPdfEmail).toHaveBeenCalledTimes(3);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "payslip_ok333333", companyId: "co_1", status: "approved" }),
      })
    );
  });

  it("ne réclame pas une fiche déjà prise par un autre appel", async () => {
    findMany.mockResolvedValue([slip()]);
    updateMany.mockResolvedValue({ count: 0 });
    const result = await payPayslips("co_1", "payslip_abc12345");
    expect(result).toMatchObject({ paid: 0, alreadyPaid: 1, emailsSent: 0 });
    expect(sendPayslipPdfEmail).not.toHaveBeenCalled();
  });
});

describe("resendPayslipEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    companyFind.mockResolvedValue({ name: "KlirBuild", marketRegion: "CA-QC" });
    findMany.mockResolvedValue([]);
    updateMany.mockResolvedValue({ count: 1 });
  });

  it("renvoie seulement une fiche payée", async () => {
    findFirst.mockResolvedValue(slip({ status: "approved" }));
    const blocked = await resendPayslipEmail("co_1", "payslip_abc12345");
    expect(blocked).toEqual({ error: "Seules les fiches payées peuvent être renvoyées." });
    expect(sendPayslipPdfEmail).not.toHaveBeenCalled();

    findFirst.mockResolvedValue(
      slip({ status: "paid", paidAt: new Date("2026-03-20T00:00:00.000Z") })
    );
    sendPayslipPdfEmail.mockResolvedValue({ ok: true, simulated: true });
    const sent = await resendPayslipEmail("co_1", "payslip_abc12345");
    expect(sent).toMatchObject({ ok: true, simulated: true });
    expect(sendPayslipPdfEmail).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "payslip_abc12345", companyId: "co_1" },
        data: expect.objectContaining({ emailError: null }),
      })
    );
  });
});
