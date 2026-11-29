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
