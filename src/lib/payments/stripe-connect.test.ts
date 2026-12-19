import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseInvoiceStripeRoute,
  connectApplicationFeeAmount,
  connectApplicationFeeBps,
} from "@/lib/payments/stripe-invoice-access";

// ── Mocks base + Stripe ───────────────────────────────────────────────────
type Row = {
  companyId: string;
  stripeConnectAccountId: string | null;
  stripeConnectChargesEnabled: boolean;
  stripeConnectPayoutsEnabled: boolean;
  stripeConnectDetailsSubmitted: boolean;
  stripeConnectStatusUpdatedAt: Date | null;
};
const rows = new Map<string, Row>();
function row(companyId: string, accountId: string | null, charges = true): Row {
  return {
    companyId,
    stripeConnectAccountId: accountId,
    stripeConnectChargesEnabled: charges,
    stripeConnectPayoutsEnabled: charges,
    stripeConnectDetailsSubmitted: charges,
    stripeConnectStatusUpdatedAt: null,
  };
}
const settings = {
  findUnique: vi.fn(async ({ where }: { where: { companyId: string } }) => rows.get(where.companyId) ?? null),
  updateMany: vi.fn(async ({ where, data }: { where: Partial<Row>; data: Partial<Row> }) => {
    let count = 0;
    for (const r of rows.values()) {
      const match = Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v);
      if (match) {
        Object.assign(r, data);
        count++;
      }
    }
    return { count };
  }),
  create: vi.fn(async ({ data }: { data: Row }) => {
    rows.set(data.companyId, { ...row(data.companyId, null, false), ...data });
    return rows.get(data.companyId);
  }),
  update: vi.fn(),
};
const invoiceFindFirst = vi.fn();
const invoiceUpdate = vi.fn();
const paymentFindFirst = vi.fn();
const paymentCreate = vi.fn();
const companyFindUnique = vi.fn(async () => ({ id: "co_b", name: "Koba", email: "koba@example.com", website: null }));

vi.mock("@/lib/auth/auth-service", () => ({ hasDatabase: () => true }));
vi.mock("@/lib/db", () => ({
  prisma: {
    companyPaymentSettings: settings,
    company: { findUnique: (...a: unknown[]) => companyFindUnique(...(a as [])) },
    invoice: {
      findFirst: (...a: unknown[]) => invoiceFindFirst(...a),
      update: (...a: unknown[]) => invoiceUpdate(...a),
    },
    payment: {
      findFirst: (...a: unknown[]) => paymentFindFirst(...a),
      create: (...a: unknown[]) => paymentCreate(...a),
    },
  },
}));
const sessionsCreate = vi.fn(async () => ({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" }));
const accountsCreate = vi.fn(async () => ({
  id: "acct_new0001",
  charges_enabled: false,
  payouts_enabled: false,
  details_submitted: false,
}));
const accountLinksCreate = vi.fn(async () => ({ url: "https://connect.stripe.test/onboard" }));
vi.mock("@/lib/stripe", () => ({
  isStripeConfigured: () => true,
  appUrl: () => "https://klirline.app",
  getStripe: () => ({
    checkout: { sessions: { create: (...a: unknown[]) => sessionsCreate(...(a as [])) } },
    accounts: { create: (...a: unknown[]) => accountsCreate(...(a as [])) },
    accountLinks: { create: (...a: unknown[]) => accountLinksCreate(...(a as [])) },
  }),
}));

const service = await import("@/lib/payments/stripe-connect-service");
const checkout = await import("@/lib/payments/stripe-invoice-checkout");

beforeEach(() => {
  vi.clearAllMocks();
  rows.clear();
  delete process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS;
  delete process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS;
});

describe("choix de la route Stripe d'une facture", () => {
  const env = { PLATFORM_STRIPE_INVOICE_COMPANY_IDS: "co_adm" };
  it("1. liste blanche → compte de la plateforme (même si un compte Connect existe)", () => {
    expect(chooseInvoiceStripeRoute("co_adm", { accountId: "acct_x123", chargesEnabled: true }, env)).toEqual({ mode: "platform" });
  });
  it("2. compte Connect avec charges_enabled → connect", () => {
    expect(chooseInvoiceStripeRoute("co_b", { accountId: "acct_b123", chargesEnabled: true }, env)).toEqual({
      mode: "connect",
      accountId: "acct_b123",
    });
  });
  it("3. sinon → refus (null)", () => {
    expect(chooseInvoiceStripeRoute("co_b", null, env)).toBeNull();
    expect(chooseInvoiceStripeRoute("co_b", { accountId: "acct_b123", chargesEnabled: false }, env)).toBeNull();
    expect(chooseInvoiceStripeRoute("co_b", { accountId: null, chargesEnabled: true }, env)).toBeNull();
    expect(chooseInvoiceStripeRoute("co_b", { accountId: "pas_un_compte", chargesEnabled: true }, env)).toBeNull();
    expect(chooseInvoiceStripeRoute("", { accountId: "acct_b123", chargesEnabled: true }, env)).toBeNull();
  });
});

describe("commission STRIPE_CONNECT_APPLICATION_FEE_BPS", () => {
  it("0 par défaut et pour une valeur invalide", () => {
    expect(connectApplicationFeeBps({})).toBe(0);
    expect(connectApplicationFeeBps({ STRIPE_CONNECT_APPLICATION_FEE_BPS: "abc" })).toBe(0);
    expect(connectApplicationFeeBps({ STRIPE_CONNECT_APPLICATION_FEE_BPS: "-5" })).toBe(0);
    expect(connectApplicationFeeBps({ STRIPE_CONNECT_APPLICATION_FEE_BPS: "1.5" })).toBe(0);
    expect(connectApplicationFeeAmount(10000, {})).toBe(0);
  });
  it("calcule en cents, arrondi inférieur, plafonné à 20 %", () => {
    expect(connectApplicationFeeAmount(10000, { STRIPE_CONNECT_APPLICATION_FEE_BPS: "100" })).toBe(100);
    expect(connectApplicationFeeAmount(999, { STRIPE_CONNECT_APPLICATION_FEE_BPS: "250" })).toBe(24);
    expect(connectApplicationFeeBps({ STRIPE_CONNECT_APPLICATION_FEE_BPS: "9999999" })).toBe(2000);
    expect(connectApplicationFeeAmount(10000, { STRIPE_CONNECT_APPLICATION_FEE_BPS: "5000" })).toBe(2000);
    expect(connectApplicationFeeAmount(0, { STRIPE_CONNECT_APPLICATION_FEE_BPS: "100" })).toBe(0);
  });
});

describe("isolation entre entreprises", () => {
  it("resolveInvoiceStripeRoute ne lit que la ligne de l'entreprise demandée", async () => {
    rows.set("co_a", row("co_a", "acct_aaaa1111"));
    expect(await service.resolveInvoiceStripeRoute("co_b")).toBeNull();
    expect(settings.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { companyId: "co_b" } }));
    expect(await service.resolveInvoiceStripeRoute("co_a")).toEqual({ mode: "connect", accountId: "acct_aaaa1111" });
  });

  it("le statut renvoyé masque l'identifiant du compte", async () => {
    rows.set("co_a", row("co_a", "acct_aaaa1111"));
    const status = await service.getConnectStatus("co_a");
    expect(status.status).toBe("active");
    expect(status.accountHint).toBe("acct_…1111");
    expect(JSON.stringify(status)).not.toContain("acct_aaaa1111");
    expect((await service.getConnectStatus("co_b")).status).toBe("not_connected");
    rows.set("co_c", row("co_c", "acct_cccc3333", false));
    expect((await service.getConnectStatus("co_c")).status).toBe("incomplete");
  });

  it("onboarding : crée un compte Express CA/CAD pour l'entreprise de la session", async () => {
    const result = await service.startConnectOnboarding("co_b");
    expect(result).toEqual({ url: "https://connect.stripe.test/onboard" });
    expect(accountsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "express",
        country: "CA",
        default_currency: "cad",
        metadata: expect.objectContaining({ companyId: "co_b" }),
      })
    );
    expect(rows.get("co_b")?.stripeConnectAccountId).toBe("acct_new0001");
    expect(accountLinksCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        account: "acct_new0001",
        type: "account_onboarding",
        refresh_url: "https://klirline.app/api/stripe/connect/refresh",
        return_url: "https://klirline.app/settings?stripe_connect=return",
      })
    );
  });

  it("onboarding : réutilise le compte existant, n'en crée pas un second", async () => {
    rows.set("co_b", row("co_b", "acct_bbbb2222", false));
    await service.startConnectOnboarding("co_b");
    expect(accountsCreate).not.toHaveBeenCalled();
    expect(accountLinksCreate).toHaveBeenCalledWith(expect.objectContaining({ account: "acct_bbbb2222" }));
  });

  it("webhook account.updated : ne met à jour que l'entreprise propriétaire du compte", async () => {
    rows.set("co_a", row("co_a", "acct_aaaa1111", false));
    rows.set("co_b", row("co_b", "acct_bbbb2222", false));
    const r = await service.syncConnectAccountFromWebhook({
      id: "acct_bbbb2222",
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    expect(r.updated).toBe(1);
    expect(rows.get("co_b")?.stripeConnectChargesEnabled).toBe(true);
    expect(rows.get("co_a")?.stripeConnectChargesEnabled).toBe(false);
    expect((await service.syncConnectAccountFromWebhook({ id: "acct_inconnu", charges_enabled: true, payouts_enabled: true, details_submitted: true })).updated).toBe(0);
  });

  it("déconnexion : ne touche que l'entreprise de la session", async () => {
    rows.set("co_a", row("co_a", "acct_aaaa1111"));
    rows.set("co_b", row("co_b", "acct_bbbb2222"));
    await service.disconnectConnectAccount("co_b");
    expect(rows.get("co_b")?.stripeConnectAccountId).toBeNull();
    expect(rows.get("co_a")?.stripeConnectAccountId).toBe("acct_aaaa1111");
  });
});

describe("checkout de facture via Connect (charge de destination)", () => {
  function invoice(companyId: string) {
    return {
      id: "inv_1",
      companyId,
      number: "FAC-1",
      status: "sent",
      total: 115,
      currency: "CAD",
      client: { name: "Client", email: "c@example.com" },
      company: { name: "Koba" },
    };
  }

  it("envoie l'argent au compte connecté de l'entreprise, avec commission optionnelle", async () => {
    rows.set("co_b", row("co_b", "acct_bbbb2222"));
    process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS = "100";
    invoiceFindFirst.mockResolvedValue(invoice("co_b"));
    const result = await checkout.createInvoiceStripeCheckout("co_b", "inv_1");
    expect(result).toMatchObject({ url: "https://checkout.stripe.test/cs_1", route: "connect" });
    const args = (sessionsCreate.mock.calls[0] as unknown as [Record<string, any>])[0];
    expect(args.payment_intent_data.transfer_data).toEqual({ destination: "acct_bbbb2222" });
    expect(args.payment_intent_data.on_behalf_of).toBe("acct_bbbb2222");
    expect(args.payment_intent_data.application_fee_amount).toBe(115); // 1 % de 11 500 ¢
    expect(args.metadata).toMatchObject({ companyId: "co_b", stripeRoute: "connect" });
    expect(args.line_items[0].price_data.currency).toBe("cad");
  });

  it("sans commission : pas d'application_fee_amount", async () => {
    rows.set("co_b", row("co_b", "acct_bbbb2222"));
    invoiceFindFirst.mockResolvedValue(invoice("co_b"));
    await checkout.createInvoiceStripeCheckout("co_b", "inv_1");
    const args = (sessionsCreate.mock.calls[0] as unknown as [Record<string, any>])[0];
    expect(args.payment_intent_data.application_fee_amount).toBeUndefined();
  });

  it("plateforme (liste blanche) : aucune destination", async () => {
    process.env.PLATFORM_STRIPE_INVOICE_COMPANY_IDS = "co_adm";
    invoiceFindFirst.mockResolvedValue(invoice("co_adm"));
    const result = await checkout.createInvoiceStripeCheckout("co_adm", "inv_1");
    expect(result).toMatchObject({ route: "platform" });
    const args = (sessionsCreate.mock.calls[0] as unknown as [Record<string, any>])[0];
    expect(args.payment_intent_data.transfer_data).toBeUndefined();
    expect(args.payment_intent_data.on_behalf_of).toBeUndefined();
  });

  it("compte Connect incomplet → refus 403 sans appel Stripe", async () => {
    rows.set("co_b", row("co_b", "acct_bbbb2222", false));
    const result = await checkout.createInvoiceStripeCheckout("co_b", "inv_1");
    expect("forbidden" in result && result.forbidden).toBe(true);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
});

describe("webhook checkout.session.completed — idempotence", () => {
  const session = {
    id: "cs_1",
    payment_status: "paid",
    status: "complete",
    amount_total: 11500,
    currency: "cad",
    payment_intent: "pi_1",
    metadata: { purpose: "invoice_payment", companyId: "co_b", invoiceId: "inv_1", stripeRoute: "connect" },
  };

  it("rejouer l'événement ne crée qu'un seul paiement", async () => {
    let stored: Record<string, unknown> | null = null;
    let status = "sent";
    invoiceFindFirst.mockImplementation(async () => ({ id: "inv_1", companyId: "co_b", status, total: 115, currency: "CAD" }));
    invoiceUpdate.mockImplementation(async () => {
      status = "paid";
    });
    paymentFindFirst.mockImplementation(async () => stored);
    paymentCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      stored = data;
      return data;
    });
    await checkout.syncInvoicePaymentFromCheckoutSession(session as never);
    await checkout.syncInvoicePaymentFromCheckoutSession(session as never);
    expect(paymentCreate).toHaveBeenCalledTimes(1);
    expect(invoiceUpdate).toHaveBeenCalledTimes(1);
    expect(paymentCreate.mock.calls[0][0].data).toMatchObject({
      companyId: "co_b",
      method: "stripe_connect",
      amount: 115,
      currency: "CAD",
    });
    expect(invoiceFindFirst).toHaveBeenCalledWith({ where: { id: "inv_1", companyId: "co_b" } });
  });
});
