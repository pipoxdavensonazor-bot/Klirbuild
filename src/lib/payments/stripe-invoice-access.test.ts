import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isStripeInvoiceCheckoutAllowed,
  parseCompanyIdList,
  platformStripeInvoiceCompanyIds,
  chooseInvoiceStripeRoute,
  STRIPE_INVOICE_FORBIDDEN_MESSAGE,
} from "@/lib/payments/stripe-invoice-access";

describe("liste blanche Stripe des factures", () => {
  it("vide par défaut : personne n'est autorisé", () => {
    expect(platformStripeInvoiceCompanyIds({})).toEqual([]);
    expect(isStripeInvoiceCheckoutAllowed("co_a", {})).toBe(false);
    expect(
      isStripeInvoiceCheckoutAllowed("co_a", { PLATFORM_STRIPE_INVOICE_COMPANY_IDS: "  " })
    ).toBe(false);
  });

  it("autorise seulement les identifiants listés", () => {
    const env = { PLATFORM_STRIPE_INVOICE_COMPANY_IDS: "co_a, co_b;co_c\nco_d" };
    expect(parseCompanyIdList(env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS)).toEqual([
      "co_a",
      "co_b",
      "co_c",
      "co_d",
    ]);
    expect(isStripeInvoiceCheckoutAllowed("co_b", env)).toBe(true);
    expect(chooseInvoiceStripeRoute("co_b", null, env)).toEqual({ mode: "platform" });
    expect(isStripeInvoiceCheckoutAllowed("co_x", env)).toBe(false);
    expect(isStripeInvoiceCheckoutAllowed("co", env)).toBe(false);
    expect(isStripeInvoiceCheckoutAllowed("", env)).toBe(false);
  });
});

const stripeCreate = vi.fn();
const invoiceFindFirst = vi.fn();

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/db", () => ({
  prisma: { invoice: { findFirst: (...a: unknown[]) => invoiceFindFirst(...a), update: vi.fn() } },
}));
vi.mock("@/lib/stripe", () => ({
  isStripeConfigured: () => true,
  appUrl: () => "https://klirline.app",
  getStripe: () => ({ checkout: { sessions: { create: (...a: unknown[]) => stripeCreate(...a) } } }),
}));

describe("createInvoiceStripeCheckout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS;
  });

  it("refuse une entreprise non autorisée sans toucher Stripe ni la base", async () => {
    const { createInvoiceStripeCheckout } = await import("@/lib/payments/stripe-invoice-checkout");
    const result = await createInvoiceStripeCheckout("co_a", "inv_1");
    expect(result).toEqual({ error: STRIPE_INVOICE_FORBIDDEN_MESSAGE, forbidden: true });
    expect(stripeCreate).not.toHaveBeenCalled();
    expect(invoiceFindFirst).not.toHaveBeenCalled();
  });

  it("refuse une entreprise absente de la liste même si une autre y figure", async () => {
    process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS = "co_autorisee";
    const { createInvoiceStripeCheckout } = await import("@/lib/payments/stripe-invoice-checkout");
    const result = await createInvoiceStripeCheckout("co_a", "inv_1");
    expect("forbidden" in result && result.forbidden).toBe(true);
    expect(stripeCreate).not.toHaveBeenCalled();
  });

  it("laisse passer une entreprise autorisée (recherche de facture limitée à son companyId)", async () => {
    process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS = "co_a";
    invoiceFindFirst.mockResolvedValue(null);
    const { createInvoiceStripeCheckout } = await import("@/lib/payments/stripe-invoice-checkout");
    const result = await createInvoiceStripeCheckout("co_a", "inv_1");
    expect(result).toEqual({ error: "Facture introuvable." });
    expect(invoiceFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "inv_1", companyId: "co_a" } })
    );
  });
});
