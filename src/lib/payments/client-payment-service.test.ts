import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
const paymentCreate = vi.fn();
vi.mock("@/lib/db", () => ({
  prisma: {
    client: { findFirst: vi.fn(async () => ({ id: "cl_1", name: "C" })) },
    invoice: { findFirst: vi.fn(async () => null) },
    payment: { create: (...a: unknown[]) => paymentCreate(...a) },
  },
}));
vi.mock("@/lib/email/company-email", () => ({ getCompanyEmailContext: vi.fn() }));
vi.mock("@/lib/email/email-service", () => ({ sendEmail: vi.fn(), logEmail: vi.fn() }));

const { recordClientPayment } = await import("@/lib/payments/client-payment-service");

describe("recordClientPayment — modes de paiement", () => {
  it("refuse un mode inconnu avant toute écriture", async () => {
    const r = await recordClientPayment({ companyId: "co_a", clientId: "cl_1", amount: 10, method: "bitcoin" });
    expect("error" in r && r.error).toContain("Mode de paiement invalide");
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("enregistre Interac / virement / chèque / comptant / autre", async () => {
    paymentCreate.mockResolvedValue({
      id: "p1",
      amount: { toNumber: () => 10 },
      currency: "CAD",
      status: "succeeded",
      method: "interac",
      createdAt: new Date(),
      invoice: null,
    });
    for (const method of ["interac", "virement", "cheque", "comptant", "autre"]) {
      await recordClientPayment({ companyId: "co_a", clientId: "cl_1", amount: 10, method, sendReceipt: false });
      expect(paymentCreate).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ companyId: "co_a", method }) })
      );
    }
  });
});
