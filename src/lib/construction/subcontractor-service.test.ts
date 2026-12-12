import { beforeEach, describe, expect, it, vi } from "vitest";

const subFindMany = vi.fn();
const subFindFirst = vi.fn();
const subCreate = vi.fn();
const subUpdateMany = vi.fn();
const subDeleteMany = vi.fn();
const billFindMany = vi.fn();
const billFindFirst = vi.fn();
const billCreate = vi.fn();
const billUpdateMany = vi.fn();
const billCount = vi.fn();
const jobFindFirst = vi.fn();
const jobFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    constructionSubcontractor: {
      findMany: (...args: unknown[]) => subFindMany(...args),
      findFirst: (...args: unknown[]) => subFindFirst(...args),
      create: (...args: unknown[]) => subCreate(...args),
      updateMany: (...args: unknown[]) => subUpdateMany(...args),
      deleteMany: (...args: unknown[]) => subDeleteMany(...args),
    },
    constructionSubcontractorBill: {
      findMany: (...args: unknown[]) => billFindMany(...args),
      findFirst: (...args: unknown[]) => billFindFirst(...args),
      create: (...args: unknown[]) => billCreate(...args),
      updateMany: (...args: unknown[]) => billUpdateMany(...args),
      count: (...args: unknown[]) => billCount(...args),
    },
    constructionJob: {
      findFirst: (...args: unknown[]) => jobFindFirst(...args),
      findMany: (...args: unknown[]) => jobFindMany(...args),
    },
  },
}));

import { Prisma } from "@prisma/client/wasm";
import {
  approveSubcontractorBill,
  createSubcontractorBill,
  deleteSubcontractor,
  listSubcontractors,
  releaseSubcontractorHoldback,
  updateSubcontractor,
} from "@/lib/construction/subcontractor-service";
import type { SubcontractorInput } from "@/lib/construction/subcontractor-input";

const TODAY = new Date("2026-06-15T12:00:00.000Z");
const FAR = new Date("2027-06-15T00:00:00.000Z");

function input(overrides: Partial<SubcontractorInput> = {}): SubcontractorInput {
  return {
    companyName: "Voltige Électrique",
    trade: "Électricien",
    contactName: "Sam",
    email: "sam@voltige.example",
    phone: "514-555-0100",
    rbqLicenseNumber: "1234-5678-01",
    rbqExpiryDate: FAR,
    insurancePolicyNumber: "POL-1",
    insuranceExpiryDate: FAR,
    cnesstCertNumber: "CN-1",
    cnesstExpiryDate: FAR,
    revenuQuebecExpiryDate: FAR,
    holdbackRate: 10,
    status: "active",
    notes: "",
    ...overrides,
  };
}

function subRow(companyId = "company_a") {
  return {
    id: "sub_owned",
    companyId,
    ...input(),
    holdbackRate: new Prisma.Decimal("10.00"),
    createdAt: TODAY,
    updatedAt: TODAY,
  };
}

function billRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "bill_owned",
    companyId: "company_a",
    subcontractorId: "sub_owned",
    jobId: "job_1",
    jobNumber: "CH-1",
    jobName: "Rénovation",
    number: "ST-1",
    description: "Phase 1",
    grossAmount: new Prisma.Decimal("1000.00"),
    holdbackRate: new Prisma.Decimal("10.00"),
    holdbackAmount: new Prisma.Decimal("100.00"),
    netPayable: new Prisma.Decimal("900.00"),
    status: "paid",
    holdbackReleasedAt: null as Date | null,
    createdAt: TODAY,
    updatedAt: TODAY,
    ...overrides,
  };
}

describe("isolation multi-tenant des sous-traitants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("liste uniquement le companyId de la session", async () => {
    subFindMany.mockResolvedValue([]);
    await listSubcontractors("company_a", TODAY);
    expect(subFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: "company_a" } })
    );
  });

  it("refuse la mise à jour d'un sous-traitant hors tenant", async () => {
    subUpdateMany.mockResolvedValue({ count: 0 });
    const result = await updateSubcontractor("company_a", "sub_other", input(), TODAY);
    expect(result).toEqual({ error: "Sous-traitant introuvable.", code: "NOT_FOUND" });
    expect(subUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sub_other", companyId: "company_a" },
      })
    );
    expect(subFindFirst).not.toHaveBeenCalled();
  });

  it("refuse de supprimer un sous-traitant d'un autre tenant", async () => {
    billCount.mockResolvedValue(0);
    subDeleteMany.mockResolvedValue({ count: 0 });
    const result = await deleteSubcontractor("company_a", "sub_other");
    expect(result).toEqual({ error: "Sous-traitant introuvable.", code: "NOT_FOUND" });
    expect(billCount).toHaveBeenCalledWith({
      where: { companyId: "company_a", subcontractorId: "sub_other" },
    });
    expect(subDeleteMany).toHaveBeenCalledWith({
      where: { id: "sub_other", companyId: "company_a" },
    });
  });

  it("ne supprime pas un sous-traitant qui a des factures", async () => {
    billCount.mockResolvedValue(2);
    const result = await deleteSubcontractor("company_a", "sub_owned");
    expect(result).toMatchObject({ code: "CONFLICT" });
    expect(subDeleteMany).not.toHaveBeenCalled();
  });

  it("refuse une facture dont le chantier n'appartient pas au tenant", async () => {
    subFindFirst.mockResolvedValue(subRow("company_a"));
    jobFindFirst.mockResolvedValue(null);
    const result = await createSubcontractorBill(
      "company_a",
      {
        subcontractorId: "sub_owned",
        jobId: "job_other",
        number: "ST-9",
        description: "",
        grossAmount: 1000,
        holdbackRate: 10,
        status: "pending",
        acknowledgeRisk: false,
      },
      TODAY
    );
    expect(result).toEqual({ error: "Chantier introuvable.", code: "NOT_FOUND" });
    expect(jobFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job_other", companyId: "company_a" },
      })
    );
    expect(billCreate).not.toHaveBeenCalled();
  });

  it("refuse d'approuver sans confirmation quand la conformité bloque le paiement", async () => {
    const expired = subRow();
    expired.rbqExpiryDate = new Date("2020-01-01T00:00:00.000Z");
    billFindFirst.mockResolvedValue(billRow({ status: "pending" }));
    subFindFirst.mockResolvedValue(expired);

    const result = await approveSubcontractorBill("company_a", "bill_owned", false, TODAY);

    expect(result).toMatchObject({ code: "COMPLIANCE_ACK_REQUIRED" });
    expect(billUpdateMany).not.toHaveBeenCalled();
  });

  it("enregistre la retenue de 10 % dans le tenant courant", async () => {
    subFindFirst.mockResolvedValue(subRow());
    jobFindFirst.mockResolvedValue({ id: "job_1", number: "CH-1", name: "Rénovation" });
    billFindFirst.mockResolvedValue(null);
    billCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "bill_new",
      ...data,
      holdbackReleasedAt: null,
      createdAt: TODAY,
      updatedAt: TODAY,
    }));

    const result = await createSubcontractorBill(
      "company_a",
      {
        subcontractorId: "sub_owned",
        jobId: "job_1",
        number: null,
        description: "Contrat électricité",
        grossAmount: 1000,
        holdbackRate: null,
        status: "pending",
        acknowledgeRisk: false,
      },
      TODAY
    );

    expect(billCreate).toHaveBeenCalledTimes(1);
    const data = billCreate.mock.calls[0]?.[0].data as {
      companyId: string;
      holdbackAmount: Prisma.Decimal;
      netPayable: Prisma.Decimal;
      holdbackRate: Prisma.Decimal;
    };
    expect(data.companyId).toBe("company_a");
    expect(data.holdbackRate.toNumber()).toBe(10);
    expect(data.holdbackAmount.toNumber()).toBe(100);
    expect(data.netPayable.toNumber()).toBe(900);
    expect("bill" in result && result.bill.netPayable).toBe(900);
  });
});

describe("libération de retenue idempotente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    subFindFirst.mockResolvedValue(subRow());
  });

  it("ne réécrit pas holdbackReleasedAt si la retenue est déjà libérée", async () => {
    const releasedAt = new Date("2026-05-01T00:00:00.000Z");
    billFindFirst.mockResolvedValue(billRow({ holdbackReleasedAt: releasedAt }));

    const result = await releaseSubcontractorHoldback("company_a", "bill_owned", false, TODAY);

    expect(billUpdateMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ alreadyReleased: true });
    if (!("bill" in result)) throw new Error("facture attendue");
    expect(result.bill.holdbackReleasedAt).toBe(releasedAt.toISOString());
  });

  it("pose la date une seule fois, filtrée par companyId et date nulle", async () => {
    billFindFirst
      .mockResolvedValueOnce(billRow())
      .mockResolvedValueOnce(billRow({ holdbackReleasedAt: TODAY }));
    billUpdateMany.mockResolvedValue({ count: 1 });

    const first = await releaseSubcontractorHoldback("company_a", "bill_owned", false, TODAY);
    expect(billUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "bill_owned",
        companyId: "company_a",
        holdbackReleasedAt: null,
        subcontractorId: "sub_owned",
      },
      data: { holdbackReleasedAt: TODAY },
    });
    expect(first).toMatchObject({ alreadyReleased: false });

    billFindFirst.mockResolvedValue(billRow({ holdbackReleasedAt: TODAY }));
    const second = await releaseSubcontractorHoldback("company_a", "bill_owned", false, new Date("2026-12-01T00:00:00.000Z"));
    expect(billUpdateMany).toHaveBeenCalledTimes(1);
    if (!("bill" in second)) throw new Error("facture attendue");
    expect(second.alreadyReleased).toBe(true);
    expect(second.bill.holdbackReleasedAt).toBe(TODAY.toISOString());
  });

  it("n'approuve pas si le sous-traitant change entre la vérification et l'écriture", async () => {
    billFindFirst.mockResolvedValue(billRow({ status: "pending", subcontractorId: "sub_owned" }));
    subFindFirst.mockResolvedValue(subRow());
    billUpdateMany.mockResolvedValue({ count: 0 });

    const result = await approveSubcontractorBill("company_a", "bill_owned", false, TODAY);

    expect(result).toMatchObject({ code: "CONFLICT" });
    expect(billUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "bill_owned",
          companyId: "company_a",
          status: "pending",
          subcontractorId: "sub_owned",
        },
      })
    );
  });

  it("ne traite pas un changement de sous-traitant comme une retenue déjà libérée", async () => {
    billFindFirst
      .mockResolvedValueOnce(billRow({ status: "paid", subcontractorId: "sub_owned" }))
      .mockResolvedValueOnce(
        billRow({ status: "paid", subcontractorId: "sub_other", holdbackReleasedAt: null })
      );
    billUpdateMany.mockResolvedValue({ count: 0 });

    const result = await releaseSubcontractorHoldback("company_a", "bill_owned", false, TODAY);

    expect(result).toMatchObject({ code: "CONFLICT" });
    expect(result).not.toMatchObject({ alreadyReleased: true });
  });

  it("ignore une facture d'un autre tenant", async () => {
    billFindFirst.mockResolvedValue(null);
    const result = await releaseSubcontractorHoldback("company_a", "bill_other", true, TODAY);
    expect(result).toEqual({ error: "Facture introuvable.", code: "NOT_FOUND" });
    expect(billFindFirst).toHaveBeenCalledWith({
      where: { id: "bill_other", companyId: "company_a" },
    });
    expect(billUpdateMany).not.toHaveBeenCalled();
  });
});
