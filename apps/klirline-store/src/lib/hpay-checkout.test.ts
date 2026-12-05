import { describe, expect, it } from "vitest";
import {
  HPAY_CHECKOUT_URL,
  HPAY_EMBED_ORIGINS,
  HPAY_TIMESTAMP_WINDOW_SECONDS,
  amountsEqual,
  buildCreateSessionBody,
  buildRetrieveSessionBody,
  decideFromBrowserReturn,
  decideHpaySettlement,
  expectedHpayAmount,
  hpayAmountString,
  hpayCancelUrl,
  hpayMode,
  hpayPaymentUrl,
  hpayReturnUrl,
  hpayTransactionId,
  hpayWebhookUrl,
  HPAY_MAX_ATTEMPTS,
  hpayAttemptReference,
  hpayAvailableForOrigin,
  isProductionOrigin,
  parseHpayReference,
  hmacSha256Hex,
  interpretHpaySettleRace,
  parseHpaySessionResponse,
  parseHpayWebhookEvent,
  paymentUrlFromSession,
  verifyHpayWebhookSignature,
  webhookEventToSessionView,
  type HpayOrderState,
} from "../../supabase/functions/_shared/hpay-checkout.ts";
import { readHpayBrowserReturn } from "./hpay-return.ts";

const ORDER = "11111111-1111-4111-8111-111111111111";
const SESSION = "cs_test_9f2c4e1ab07d4c3e8a51f0c2d6b7e913";
const SECRET = "test_webhook_secret_value";

function order(partial: Partial<HpayOrderState> = {}): HpayOrderState {
  return {
    id: ORDER,
    status: "pending",
    total: 2500,
    paymentMethod: "hpay",
    paymentCurrency: "HTG",
    hpaySessionId: SESSION,
    hpayAmount: "19.08",
    hpayCurrency: "USD",
    ...partial,
  };
}

const paidView = {
  success: true,
  errorCode: 0,
  sessionId: SESSION,
  url: `https://pay.hpay.cash/?s=${SESSION}`,
  amount: "19.08",
  currency: "USD",
  transactionId: ORDER,
  status: "paid",
  message: "ok",
};

describe("hpay amounts, urls and mode", () => {
  it("formats amounts as 2-decimal strings and rejects extra precision", () => {
    expect(hpayAmountString(2500)).toEqual({ ok: true, amount: "2500.00" });
    expect(hpayAmountString("2500.5")).toEqual({ ok: true, amount: "2500.50" });
    expect(hpayAmountString(2500.123).ok).toBe(false);
    expect(hpayAmountString(0).ok).toBe(false);
    expect(amountsEqual("2500", "2500.00")).toBe(true);
  });

  it("defaults mode to test", () => {
    expect(hpayMode(undefined)).toBe("test");
    expect(hpayMode("sandbox")).toBe("test");
    expect(hpayMode("live")).toBe("live");
  });

  it("builds return, cancel and webhook URLs", () => {
    expect(hpayTransactionId(ORDER)).toBe(ORDER);
    expect(hpayReturnUrl(ORDER)).toBe(
      `https://klirline.com/?checkout=hpay_return&order_id=${ORDER}`,
    );
    expect(hpayCancelUrl()).toBe("https://klirline.com/?checkout=hpay_cancel");
    expect(hpayWebhookUrl()).toBe(
      "https://whybbqeeqpkbkatnkjjc.supabase.co/functions/v1/hpay-payment/webhook",
    );
    expect(HPAY_CHECKOUT_URL).toBe("https://api.hpay.cash/checkout/");
    expect(HPAY_EMBED_ORIGINS).toEqual([
      "https://klirline.com",
      "https://www.klirline.com",
      "https://store.klirline.com",
    ]);
  });

  it("accepts only pay.hpay.cash payment URLs", () => {
    expect(hpayPaymentUrl(`https://pay.hpay.cash/?s=${SESSION}`)).toBe(
      `https://pay.hpay.cash/?s=${SESSION}`,
    );
    expect(hpayPaymentUrl("https://evil.example/?s=" + SESSION)).toBeNull();
    expect(hpayPaymentUrl("http://pay.hpay.cash/?s=" + SESSION)).toBeNull();
    expect(paymentUrlFromSession(SESSION)).toBe(`https://pay.hpay.cash/?s=${SESSION}`);
  });

  it("builds create and retrieve bodies without inventing fields", () => {
    const creds = {
      apiKey: "key",
      publicKey: "pub",
      secretKey: "sec",
      merchantId: "1001",
      mode: "test" as const,
    };
    const created = buildCreateSessionBody(creds, {
      amount: "2500.00",
      transactionId: ORDER,
      callbackUrl: hpayWebhookUrl(),
      returnUrl: hpayReturnUrl(ORDER)!,
      cancelUrl: hpayCancelUrl(),
    });
    expect(created.action).toBe("create");
    expect(created.marchant_id).toBe("1001");
    expect(created.mode).toBe("test");
    expect(buildRetrieveSessionBody(creds, SESSION)).toMatchObject({
      action: "retrieve",
      session_id: SESSION,
    });
  });
});

describe("hpay session parsing and settlement", () => {
  it("parses the official create response shape", () => {
    const parsed = parseHpaySessionResponse({
      success: true,
      error_code: 0,
      message: "Session created.",
      session_id: SESSION,
      url: `https://pay.hpay.cash/?s=${SESSION}`,
      amount: "2500.00",
      currency: "HTG",
      transaction_id: ORDER,
      expires_at: "2026-11-18 14:32:00",
      embed_allowed_origins: ["https://shop.example.com"],
      warning: null,
    });
    expect(parsed).toMatchObject({
      success: true,
      sessionId: SESSION,
      amount: "2500.00",
      currency: "HTG",
      transactionId: ORDER,
    });
  });

  it("settles only when status is paid and identifiers match", () => {
    expect(decideHpaySettlement(order(), paidView, "USD")).toEqual({
      action: "settle",
      sessionId: SESSION,
      amount: "19.08",
      currency: "USD",
      transactionId: ORDER,
    });
    expect(decideHpaySettlement(order(), { ...paidView, status: "open" })).toEqual({
      action: "reject",
      reason: "not_paid",
    });
    expect(decideHpaySettlement(order(), { ...paidView, status: "pending_confirmation" })).toEqual({
      action: "reject",
      reason: "not_paid",
    });
    expect(decideHpaySettlement(order(), { ...paidView, amount: "10.00" })).toEqual({
      action: "reject",
      reason: "amount_mismatch",
    });
    expect(decideHpaySettlement(order(), { ...paidView, currency: "CAD" }, "USD")).toEqual({
      action: "reject",
      reason: "currency",
    });
    expect(
      decideHpaySettlement(
        order({ hpayAmount: "2500.00", hpayCurrency: "CAD" }),
        { ...paidView, amount: "2500.00", currency: "CAD" },
        "USD",
      ),
    ).toEqual({ action: "reject", reason: "currency" });
    expect(decideHpaySettlement(order({ hpayAmount: null }), paidView, "USD")).toEqual({
      action: "reject",
      reason: "invalid_amount",
    });
    expect(decideHpaySettlement(order(), { ...paidView, transactionId: "OTHER-REF" })).toEqual({
      action: "reject",
      reason: "order_mismatch",
    });
    expect(expectedHpayAmount(order({ hpayAmount: null }))).toEqual({
      ok: false,
      reason: "invalid_amount",
    });
    expect(decideHpaySettlement(order({ hpayAmount: "10.00" }), paidView, "USD")).toEqual({
      action: "reject",
      reason: "amount_mismatch",
    });
    expect(decideHpaySettlement(order({ total: 2500, hpayAmount: "19.08" }), paidView, "USD")).toEqual({
      action: "settle",
      sessionId: SESSION,
      amount: "19.08",
      currency: "USD",
      transactionId: ORDER,
    });
  });

  it("is idempotent once the order is already completed", () => {
    expect(decideHpaySettlement(order({ status: "completed" }), paidView)).toEqual({
      action: "already",
    });
    expect(interpretHpaySettleRace(true, null, SESSION)).toBe("settled");
    expect(
      interpretHpaySettleRace(false, { status: "completed", hpaySessionId: SESSION }, SESSION),
    ).toBe("already");
    expect(
      interpretHpaySettleRace(false, { status: "pending", hpaySessionId: null }, SESSION),
    ).toBe("lost");
  });

  it("refuses a browser return, even with status=paid", () => {
    expect(decideFromBrowserReturn()).toEqual({
      action: "reject",
      reason: "untrusted_return",
    });
    const params = new URLSearchParams(
      `checkout=hpay_return&order_id=${ORDER}&session_id=${SESSION}&transaction_id=${ORDER}&status=paid`,
    );
    const parsed = readHpayBrowserReturn(params, { orderId: ORDER, method: "hpay" }, "guest");
    expect(parsed).toEqual({
      orderId: ORDER,
      sessionId: SESSION,
      guestToken: "guest",
      reportedStatus: "paid",
    });
    // The query is only an identifier. Settlement still requires retrieve/webhook.
    expect(decideFromBrowserReturn()).toEqual({
      action: "reject",
      reason: "untrusted_return",
    });
    expect(readHpayBrowserReturn(new URLSearchParams("checkout=stripe_success"), null, null)).toBeNull();
    expect(readHpayBrowserReturn(new URLSearchParams("status=paid"), null, null)).toBeNull();
  });
});

describe("hpay webhook signature", () => {
  const body = JSON.stringify({
    event: "payment.succeeded",
    session_id: SESSION,
    transaction_id: ORDER,
    amount: "19.08",
    currency: "USD",
    status: "paid",
    mode: "test",
    paid_at: "2026-11-18 14:07:41",
  });
  const timestamp = "1730000000";

  it("accepts a valid HMAC of timestamp.rawBody", async () => {
    const signature = await hmacSha256Hex(SECRET, `${timestamp}.${body}`);
    const check = await verifyHpayWebhookSignature({
      rawBody: body,
      signature,
      timestamp,
      secret: SECRET,
      nowSeconds: 1730000000,
    });
    expect(check).toEqual({ ok: true });
    const event = parseHpayWebhookEvent(body);
    expect(event).toMatchObject({
      event: "payment.succeeded",
      status: "paid",
      transactionId: ORDER,
      amount: "19.08",
    });
    expect(decideHpaySettlement(order(), webhookEventToSessionView(event!), "USD")).toEqual({
      action: "settle",
      sessionId: SESSION,
      amount: "19.08",
      currency: "USD",
      transactionId: ORDER,
    });
  });

  it("rejects a timestamp outside the 300s window", async () => {
    const signature = await hmacSha256Hex(SECRET, `${timestamp}.${body}`);
    const check = await verifyHpayWebhookSignature({
      rawBody: body,
      signature,
      timestamp,
      secret: SECRET,
      nowSeconds: 1730000000 + HPAY_TIMESTAMP_WINDOW_SECONDS + 1,
    });
    expect(check).toEqual({ ok: false, reason: "timestamp" });
  });

  it("rejects a tampered body", async () => {
    const signature = await hmacSha256Hex(SECRET, `${timestamp}.${body}`);
    const tampered = body.replace("19.08", "1.00");
    const check = await verifyHpayWebhookSignature({
      rawBody: tampered,
      signature,
      timestamp,
      secret: SECRET,
      nowSeconds: 1730000000,
    });
    expect(check).toEqual({ ok: false, reason: "signature" });
  });
});

describe("hpay per-attempt reference", () => {
  const REF2 = `${ORDER}-2`;

  it("builds <orderId>-<n> within HPay transaction_id limits", () => {
    expect(hpayAttemptReference(ORDER, 1)).toBe(`${ORDER}-1`);
    expect(hpayAttemptReference(ORDER, HPAY_MAX_ATTEMPTS)).toBe(`${ORDER}-999`);
    expect(hpayAttemptReference(ORDER, 0)).toBeNull();
    expect(hpayAttemptReference(ORDER, 1000)).toBeNull();
    expect(hpayAttemptReference(ORDER, 1.5)).toBeNull();
    expect(hpayAttemptReference("not-a-uuid", 1)).toBeNull();
    expect(hpayAttemptReference(ORDER, 999)!.length).toBeLessThanOrEqual(64);
  });

  it("parses legacy and per-attempt references back to the order", () => {
    expect(parseHpayReference(ORDER)).toEqual({ orderId: ORDER, attempt: null });
    expect(parseHpayReference(REF2)).toEqual({ orderId: ORDER, attempt: 2 });
    expect(parseHpayReference(`${ORDER}-0`)).toBeNull();
    expect(parseHpayReference(`${ORDER}-1000`)).toBeNull();
    expect(parseHpayReference(`${ORDER}-x`)).toBeNull();
    expect(parseHpayReference("OTHER-REF")).toBeNull();
    expect(parseHpayReference(42)).toBeNull();
  });

  it("settles a payment whose reference is the current attempt", () => {
    expect(
      decideHpaySettlement(order({ hpayTransactionId: REF2 }), { ...paidView, transactionId: REF2 }, "USD"),
    ).toEqual({ action: "settle", sessionId: SESSION, amount: "19.08", currency: "USD", transactionId: REF2 });
  });

  it("rejects a stale attempt or another order's reference", () => {
    expect(
      decideHpaySettlement(order({ hpayTransactionId: REF2 }), { ...paidView, transactionId: `${ORDER}-1` }, "USD"),
    ).toEqual({ action: "reject", reason: "order_mismatch" });
    const other = "22222222-2222-4222-8222-222222222222-1";
    expect(
      decideHpaySettlement(order(), { ...paidView, transactionId: other }, "USD"),
    ).toEqual({ action: "reject", reason: "order_mismatch" });
  });

  it("accepts a per-attempt reference in a signed webhook event", () => {
    const event = parseHpayWebhookEvent(JSON.stringify({
      event: "payment.succeeded",
      session_id: SESSION,
      transaction_id: REF2,
      amount: "19.08",
      currency: "USD",
      status: "paid",
    }));
    expect(event?.transactionId).toBe(REF2);
    expect(parseHpayReference(event!.transactionId)?.orderId).toBe(ORDER);
  });
});

describe("hpay availability by origin", () => {
  it("hides HPay on klirline.com while HPAY_MODE is test", () => {
    for (const origin of ["https://klirline.com", "https://www.klirline.com", "https://store.klirline.com"]) {
      expect(isProductionOrigin(origin)).toBe(true);
      expect(hpayAvailableForOrigin("test", origin)).toBe(false);
      expect(hpayAvailableForOrigin(undefined, origin)).toBe(false);
      expect(hpayAvailableForOrigin("live", origin)).toBe(true);
    }
  });

  it("keeps HPay testable on preview and localhost", () => {
    expect(hpayAvailableForOrigin("test", "https://hpay-preview.klirline-store.pages.dev")).toBe(true);
    expect(hpayAvailableForOrigin("test", "http://localhost:5173")).toBe(true);
    expect(hpayAvailableForOrigin("test", null)).toBe(true);
    expect(isProductionOrigin("https://klirline.com.evil.test")).toBe(false);
  });
});
