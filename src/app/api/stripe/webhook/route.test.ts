import { beforeEach, describe, expect, it, vi } from "vitest";

const constructEvent = vi.fn();
const syncInvoice = vi.fn(async () => ({ ok: true }));
const syncSubscriptionCheckout = vi.fn();
const syncAccount = vi.fn(async () => ({ updated: 1 }));
const clearAccount = vi.fn(async () => ({ updated: 1 }));

vi.mock("@/lib/stripe", () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({ webhooks: { constructEvent: (...a: unknown[]) => constructEvent(...a) } }),
}));
vi.mock("@/lib/billing/subscription-service", () => ({
  findCompanyIdByStripeCustomer: vi.fn(),
  syncFromCheckoutSession: (...a: unknown[]) => syncSubscriptionCheckout(...a),
  syncFromStripeSubscription: vi.fn(),
  updateBillingStatus: vi.fn(),
}));
vi.mock("@/lib/payments/stripe-invoice-checkout", () => ({
  INVOICE_PAYMENT_PURPOSE: "invoice_payment",
  syncInvoicePaymentFromCheckoutSession: (...a: unknown[]) => syncInvoice(...(a as [])),
}));
vi.mock("@/lib/payments/stripe-connect-service", () => ({
  syncConnectAccountFromWebhook: (...a: unknown[]) => syncAccount(...(a as [])),
  clearConnectAccountFromWebhook: (...a: unknown[]) => clearAccount(...(a as [])),
}));

const { POST } = await import("@/app/api/stripe/webhook/route");

function post() {
  return POST(
    new Request("http://localhost/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=x" },
      body: "{}",
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_platform";
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect";
});

describe("webhook Stripe — Connect", () => {
  it("accepte la signature de l'endpoint Connect (secret distinct)", async () => {
    constructEvent.mockImplementation((_b: string, _s: string, secret: string) => {
      if (secret !== "whsec_connect") throw new Error("bad signature");
      return { type: "account.updated", account: "acct_b", data: { object: { id: "acct_b", charges_enabled: true } } };
    });
    const res = await post();
    expect(res.status).toBe(200);
    expect(syncAccount).toHaveBeenCalledWith(expect.objectContaining({ id: "acct_b" }));
  });

  it("refuse une signature invalide pour les deux secrets", async () => {
    constructEvent.mockImplementation(() => {
      throw new Error("bad signature");
    });
    expect((await post()).status).toBe(400);
    expect(syncAccount).not.toHaveBeenCalled();
  });

  it("ignore un checkout.session.completed émis sur un compte connecté", async () => {
    constructEvent.mockReturnValue({
      type: "checkout.session.completed",
      account: "acct_b",
      data: { object: { id: "cs_x", metadata: { purpose: "invoice_payment", companyId: "co_a", invoiceId: "inv" } } },
    });
    expect((await post()).status).toBe(200);
    expect(syncInvoice).not.toHaveBeenCalled();
    expect(syncSubscriptionCheckout).not.toHaveBeenCalled();
  });

  it("traite le paiement de facture Connect (charge de destination, événement plateforme)", async () => {
    constructEvent.mockReturnValue({
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", metadata: { purpose: "invoice_payment", stripeRoute: "connect" } } },
    });
    expect((await post()).status).toBe(200);
    expect(syncInvoice).toHaveBeenCalledTimes(1);
  });

  it("account.application.deauthorized retire le compte", async () => {
    constructEvent.mockReturnValue({ type: "account.application.deauthorized", account: "acct_b", data: { object: {} } });
    await post();
    expect(clearAccount).toHaveBeenCalledWith("acct_b");
  });
});
