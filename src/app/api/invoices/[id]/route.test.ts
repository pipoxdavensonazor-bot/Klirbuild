import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireCompanyContext = vi.fn();
const createInvoiceStripeCheckout = vi.fn();

vi.mock("@/lib/auth/require-company", () => ({
  requireCompanyContext: (...a: unknown[]) => requireCompanyContext(...a),
}));
vi.mock("@/lib/invoices/invoice-service", () => ({
  getInvoiceDetail: vi.fn(),
  sendInvoiceToClient: vi.fn(),
  updateInvoice: vi.fn(),
}));
vi.mock("@/lib/payments/stripe-invoice-checkout", () => ({
  createInvoiceStripeCheckout: (...a: unknown[]) => createInvoiceStripeCheckout(...a),
}));

const { POST } = await import("@/app/api/invoices/[id]/route");

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/invoices/inv_1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "inv_1" }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  requireCompanyContext.mockResolvedValue({
    session: { companyId: "co_a", role: "COMPANY_ADMIN" },
    companyId: "co_a",
  });
});

describe("POST /api/invoices/[id] action stripe_checkout", () => {
  it("répond 403 avec un message clair pour une entreprise non autorisée", async () => {
    createInvoiceStripeCheckout.mockResolvedValue({
      error: "Le paiement en ligne par carte n'est pas activé pour votre entreprise.",
      forbidden: true,
    });
    const res = await post({ action: "stripe_checkout" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("pas activé");
    // companyId vient de la session, jamais du corps de la requête.
    expect(createInvoiceStripeCheckout).toHaveBeenCalledWith("co_a", "inv_1");
  });

  it("ignore un companyId fourni dans le corps", async () => {
    createInvoiceStripeCheckout.mockResolvedValue({ url: "https://checkout.stripe.test/x" });
    const res = await post({ action: "stripe_checkout", companyId: "co_autre" });
    expect(res.status).toBe(200);
    expect(createInvoiceStripeCheckout).toHaveBeenCalledWith("co_a", "inv_1");
  });

  it("garde 400 pour les autres erreurs", async () => {
    createInvoiceStripeCheckout.mockResolvedValue({ error: "Facture introuvable." });
    expect((await post({ action: "stripe_checkout" })).status).toBe(400);
  });
});

void NextResponse;
