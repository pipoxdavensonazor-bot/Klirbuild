import { beforeEach, describe, expect, it, vi } from "vitest";

const invoiceFindFirst = vi.fn();
const sendEmail = vi.fn();
const createInvoiceStripeCheckout = vi.fn();
const settingsFindUnique = vi.fn();

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/db", () => ({
  prisma: {
    invoice: {
      findFirst: (...a: unknown[]) => invoiceFindFirst(...a),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    companyPaymentSettings: { findUnique: (...a: unknown[]) => settingsFindUnique(...a) },
  },
}));
vi.mock("@/lib/email/company-email", () => ({
  getCompanyEmailContext: async () => ({ logicalFrom: "x@klirline.ca" }),
}));
vi.mock("@/lib/email/email-service", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  logEmail: vi.fn(async () => undefined),
}));
vi.mock("@/lib/payments/stripe-invoice-checkout", () => ({
  createInvoiceStripeCheckout: (...a: unknown[]) => createInvoiceStripeCheckout(...a),
}));
vi.mock("@/lib/stripe", () => ({ isStripeConfigured: () => true }));

const { sendInvoiceToClient } = await import("@/lib/invoices/invoice-service");

function invoiceRow(companyId: string) {
  return {
    id: "inv_1",
    number: "FAC-2026-0042",
    clientId: "cl_1",
    status: "draft",
    total: 115,
    currency: "CAD",
    issueDate: new Date("2026-12-01"),
    dueDate: new Date("2026-12-31"),
    paidAt: null,
    client: { name: "Client", email: "client@example.com" },
    company: { name: "Entreprise " + companyId },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS;
  sendEmail.mockResolvedValue({ delivered: true, providerId: "p1" });
  invoiceFindFirst.mockImplementation(async ({ where }: { where: { companyId: string } }) =>
    invoiceRow(where.companyId)
  );
  settingsFindUnique.mockImplementation(async ({ where }: { where: { companyId: string } }) =>
    where.companyId === "co_a"
      ? {
          interacEmail: "paie@a.ca",
          interacAutodeposit: true,
          interacQuestion: null,
          interacAnswer: null,
          bankBeneficiary: null,
          bankInstitutionName: null,
          bankInstitutionNumber: null,
          bankTransitNumber: null,
          bankAccountNumber: null,
          paymentInstructions: null,
        }
      : null
  );
});

describe("envoi de facture — Comment payer + garde Stripe", () => {
  it("inclut Interac et le numéro de facture, sans créer de checkout Stripe", async () => {
    const result = await sendInvoiceToClient("co_a", "inv_1");
    expect(result).toMatchObject({ ok: true });
    expect(createInvoiceStripeCheckout).not.toHaveBeenCalled();
    const mail = sendEmail.mock.calls[0][0] as { html: string; text: string };
    expect(mail.html).toContain("Comment payer");
    expect(mail.html).toContain("paie@a.ca");
    expect(mail.html).toContain("FAC-2026-0042");
    expect(mail.text).toContain("paie@a.ca");
    expect(mail.html).not.toContain("Payer en ligne");
  });

  it("n'affiche aucune coordonnée d'une autre entreprise", async () => {
    await sendInvoiceToClient("co_b", "inv_1");
    const mail = sendEmail.mock.calls[0][0] as { html: string };
    expect(mail.html).not.toContain("paie@a.ca");
    expect(mail.html).not.toContain("Comment payer");
  });

  it("crée le lien Stripe seulement pour une entreprise autorisée", async () => {
    process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS = "co_a";
    createInvoiceStripeCheckout.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    await sendInvoiceToClient("co_a", "inv_1");
    expect(createInvoiceStripeCheckout).toHaveBeenCalledWith("co_a", "inv_1");
    await sendInvoiceToClient("co_b", "inv_1");
    expect(createInvoiceStripeCheckout).toHaveBeenCalledTimes(1);
  });
});
