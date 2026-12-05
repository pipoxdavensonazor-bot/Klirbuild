/**
 * HPay checkout (developers.hpay.cash, relue le 2026-11-28).
 * Décision pure : aucun secret, aucun appel réseau.
 *
 * POST https://api.hpay.cash/checkout/  action=create | retrieve
 * Formulaire client : https://pay.hpay.cash/?s=<session_id>
 * Callback : HMAC-SHA256 hex de `${timestamp}.${corps brut}` avec api_secret_key,
 * en-têtes X-HPay-Timestamp et X-HPay-Signature, fenêtre 300 s.
 * Livrer seulement si status === "paid" et que transaction_id, amount et
 * currency correspondent aux valeurs HPay enregistrées sur la commande
 * (montant converti dans HPAY_CURRENCY, pas le total HTG affiché). return_url / onSucces ne sont pas une preuve.
 */
import { HPAY_DEFAULT_CHARGE_CURRENCY, hpayChargeCurrency } from "./hpay-fx.ts";
export const HPAY_CHECKOUT_URL = "https://api.hpay.cash/checkout/";
export const HPAY_PAY_HOST = "pay.hpay.cash";
export const HPAY_RETURN_ORIGIN = "https://klirline.com";
export const HPAY_WEBHOOK_PATH = "/functions/v1/hpay-payment/webhook";
export const KLIRLINE_SUPABASE_URL = "https://whybbqeeqpkbkatnkjjc.supabase.co";
export const HPAY_TIMESTAMP_WINDOW_SECONDS = 300;
/** Devise d'encaissement HPay (HPAY_CURRENCY : USD par défaut, ou CAD). Le total boutique reste en HTG. */
export const HPAY_DEFAULT_CURRENCY = HPAY_DEFAULT_CHARGE_CURRENCY;
export const HPAY_EMBED_ORIGINS = [
  "https://klirline.com",
  "https://www.klirline.com",
  "https://store.klirline.com",
] as const;

const ORDER_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_ID = /^cs_[A-Za-z0-9]+_[A-Za-z0-9]+$/;
const AMOUNT = /^[0-9]+\.[0-9]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const TRANSACTION_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type HpayMode = "test" | "live";

export function hpayMode(raw: string | undefined | null): HpayMode {
  return raw === "live" ? "live" : "test";
}

export function isOrderUuid(value: unknown): value is string {
  return typeof value === "string" && ORDER_UUID.test(value);
}

export function hpayTransactionId(orderId: string): string | null {
  return isOrderUuid(orderId) && TRANSACTION_ID.test(orderId) ? orderId : null;
}

/** Nombre max de tentatives HPay par commande (référence `<orderId>-<n>`). */
export const HPAY_MAX_ATTEMPTS = 999;
const ATTEMPT_REFERENCE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-([1-9][0-9]{0,2}))?$/i;

/**
 * Référence HPay propre à une tentative : `<orderId>-<n>` (n ≥ 1).
 * HPay refuse un transaction_id déjà utilisé : chaque nouvelle session en reçoit un neuf.
 */
export function hpayAttemptReference(orderId: string, attempt: number): string | null {
  if (!isOrderUuid(orderId)) return null;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > HPAY_MAX_ATTEMPTS) return null;
  const ref = `${orderId.toLowerCase()}-${attempt}`;
  return TRANSACTION_ID.test(ref) ? ref : null;
}

/** Retrouve la commande depuis une référence HPay (`<orderId>` historique ou `<orderId>-<n>`). */
export function parseHpayReference(
  ref: unknown,
): { orderId: string; attempt: number | null } | null {
  if (typeof ref !== "string" || !TRANSACTION_ID.test(ref)) return null;
  const m = ATTEMPT_REFERENCE.exec(ref);
  if (!m) return null;
  return { orderId: m[1].toLowerCase(), attempt: m[2] ? Number(m[2]) : null };
}

/** Origines publiques de production (klirline.com). */
export const HPAY_PRODUCTION_ORIGINS = HPAY_EMBED_ORIGINS;

export function isProductionOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  return (HPAY_PRODUCTION_ORIGINS as readonly string[]).includes(origin.replace(/\/+$/, ""));
}

/**
 * HPay est proposé si HPAY_MODE=live, ou en mode test hors production (preview, localhost).
 * En mode test, la production affiche « Bientôt » et le serveur refuse HPay.
 */
export function hpayAvailableForOrigin(
  mode: string | null | undefined,
  origin: string | null | undefined,
): boolean {
  if (hpayMode(mode) === "live") return true;
  return !isProductionOrigin(origin);
}

/**
 * Montant HPay : chaîne à 2 décimales, point, sans arrondi silencieux
 * au-delà du centième.
 */
export function hpayAmountString(
  total: unknown,
): { ok: true; amount: string } | { ok: false; reason: "invalid" } {
  const n = typeof total === "number"
    ? total
    : typeof total === "string" && total.trim() !== ""
    ? Number(total)
    : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: "invalid" };
  const cents = Math.round(n * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, reason: "invalid" };
  if (Math.abs(n * 100 - cents) > 0.001) return { ok: false, reason: "invalid" };
  return { ok: true, amount: (cents / 100).toFixed(2) };
}

export function amountsEqual(left: unknown, right: unknown): boolean {
  const a = hpayAmountString(left);
  const b = hpayAmountString(right);
  return a.ok && b.ok && a.amount === b.amount;
}

export function hpayReturnUrl(orderId: string, origin = HPAY_RETURN_ORIGIN): string | null {
  if (!hpayTransactionId(orderId)) return null;
  const url = new URL(origin);
  if (url.protocol !== "https:") return null;
  url.pathname = "/";
  url.search = "";
  url.searchParams.set("checkout", "hpay_return");
  url.searchParams.set("order_id", orderId);
  return url.toString();
}

export function hpayCancelUrl(origin = HPAY_RETURN_ORIGIN): string {
  const url = new URL(origin);
  url.pathname = "/";
  url.search = "";
  url.searchParams.set("checkout", "hpay_cancel");
  return url.toString();
}

export function hpayWebhookUrl(supabaseUrl?: string | null): string {
  const base = (supabaseUrl && supabaseUrl.trim()
    ? supabaseUrl.trim()
    : KLIRLINE_SUPABASE_URL
  ).replace(/\/$/, "");
  return `${base}${HPAY_WEBHOOK_PATH}`;
}

export function isHpaySessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID.test(value.trim());
}

/** Seules les URLs https de pay.hpay.cash, avec le paramètre s=session. */
export function hpayPaymentUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.hostname.toLowerCase() !== HPAY_PAY_HOST) return null;
  const session = url.searchParams.get("s");
  if (!isHpaySessionId(session)) return null;
  return url.toString();
}

export function paymentUrlFromSession(sessionId: string): string | null {
  if (!isHpaySessionId(sessionId)) return null;
  return `https://${HPAY_PAY_HOST}/?s=${sessionId}`;
}

export type HpayCredentials = {
  apiKey: string;
  publicKey: string;
  secretKey: string;
  merchantId: string;
  mode: HpayMode;
};

export function buildCreateSessionBody(
  creds: HpayCredentials,
  input: {
    amount: string;
    transactionId: string;
    description?: string;
    callbackUrl: string;
    returnUrl: string;
    cancelUrl: string;
  },
): Record<string, string> {
  return {
    action: "create",
    api_key: creds.apiKey,
    api_secret_key: creds.secretKey,
    api_public_key: creds.publicKey,
    mode: creds.mode,
    marchant_id: creds.merchantId,
    amount: input.amount,
    transaction_id: input.transactionId,
    description: input.description ?? "",
    callback_url: input.callbackUrl,
    return_url: input.returnUrl,
    cancel_url: input.cancelUrl,
  };
}

export function buildRetrieveSessionBody(
  creds: HpayCredentials,
  sessionId: string,
): Record<string, string> {
  return {
    action: "retrieve",
    api_key: creds.apiKey,
    api_secret_key: creds.secretKey,
    api_public_key: creds.publicKey,
    mode: creds.mode,
    session_id: sessionId,
  };
}

export type HpaySessionView = {
  success: boolean;
  errorCode: number;
  sessionId: string;
  url: string | null;
  amount: string;
  currency: string;
  transactionId: string;
  status: string | null;
  message: string | null;
};

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readErrorCode(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

export function parseHpaySessionResponse(body: unknown): HpaySessionView | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const errorCode = readErrorCode(record.error_code);
  const success = record.success === true && errorCode === 0;
  const sessionId = asString(record.session_id);
  const transactionId = asString(record.transaction_id);
  const amountRaw = record.amount;
  const amount = typeof amountRaw === "number"
    ? hpayAmountString(amountRaw)
    : hpayAmountString(asString(amountRaw) ?? "");
  const currency = asString(record.currency)?.toUpperCase() ?? null;
  if (!sessionId || !isHpaySessionId(sessionId)) return null;
  if (!transactionId || !TRANSACTION_ID.test(transactionId)) return null;
  if (!amount.ok || !currency || !CURRENCY.test(currency)) return null;
  const url = record.url == null || record.url === ""
    ? paymentUrlFromSession(sessionId)
    : hpayPaymentUrl(record.url);
  return {
    success,
    errorCode: errorCode ?? -1,
    sessionId,
    url,
    amount: amount.amount,
    currency,
    transactionId,
    status: asString(record.status),
    message: asString(record.message),
  };
}

export type HpayRejectReason =
  | "not_paid"
  | "amount_mismatch"
  | "currency"
  | "order_mismatch"
  | "method"
  | "not_payable"
  | "untrusted_return"
  | "invalid_amount";

export type HpaySettleDecision =
  | {
    action: "settle";
    sessionId: string;
    amount: string;
    currency: string;
    transactionId: string;
  }
  | { action: "already" }
  | { action: "reject"; reason: HpayRejectReason };

export type HpayOrderState = {
  id: string;
  status: string;
  total: unknown;
  paymentMethod: string | null;
  paymentCurrency: string | null;
  hpaySessionId: string | null;
  hpayAmount: string | null;
  hpayCurrency: string | null;
  /** Référence de la tentative en cours (`<orderId>-<n>`), null pour l'historique. */
  hpayTransactionId?: string | null;
};

/**
 * Le règlement compare au montant HPay enregistré (devise HPAY_CURRENCY), jamais au total HTG.
 * Sans montant stocké, on refuse : on ne reconvertit pas au moment du callback.
 */
export function expectedHpayAmount(order: HpayOrderState):
  | { ok: true; amount: string }
  | { ok: false; reason: "invalid_amount" } {
  if (order.hpayAmount == null) return { ok: false, reason: "invalid_amount" };
  const stored = hpayAmountString(order.hpayAmount);
  if (!stored.ok) return { ok: false, reason: "invalid_amount" };
  return stored;
}

export function expectedHpayCurrency(
  order: HpayOrderState,
  configured?: string | null,
): string {
  if (order.hpayCurrency && CURRENCY.test(order.hpayCurrency.toUpperCase())) {
    return order.hpayCurrency.toUpperCase();
  }
  return hpayChargeCurrency(configured);
}

/**
 * Règlement seulement si la vue vient d'un retrieve ou d'un webhook déjà signé,
 * status=paid, et que transaction_id / amount / currency correspondent
 * aux valeurs enregistrées sur la commande (hpay_amount / hpay_currency).
 */
export function decideHpaySettlement(
  order: HpayOrderState,
  payment: HpaySessionView | null | undefined,
  configured?: string | null,
): HpaySettleDecision {
  if (order.paymentMethod && order.paymentMethod !== "hpay") {
    return { action: "reject", reason: "method" };
  }
  const expectedAmount = expectedHpayAmount(order);
  if (!expectedAmount.ok) {
    return { action: "reject", reason: "invalid_amount" };
  }
  const chargeCurrency = hpayChargeCurrency(configured);
  const expectedCurrency = expectedHpayCurrency(order, configured);
  if (!CURRENCY.test(expectedCurrency) || expectedCurrency !== chargeCurrency) {
    return { action: "reject", reason: "currency" };
  }

  if (!payment || !payment.success) {
    return { action: "reject", reason: "not_paid" };
  }
  const ref = parseHpayReference(payment.transactionId);
  if (!ref || ref.orderId !== order.id.toLowerCase()) {
    return { action: "reject", reason: "order_mismatch" };
  }
  if (order.hpayTransactionId && payment.transactionId !== order.hpayTransactionId) {
    return { action: "reject", reason: "order_mismatch" };
  }
  if (payment.amount !== expectedAmount.amount) {
    return { action: "reject", reason: "amount_mismatch" };
  }
  if (payment.currency !== expectedCurrency || payment.currency !== chargeCurrency) {
    return { action: "reject", reason: "currency" };
  }
  if (order.hpaySessionId && payment.sessionId !== order.hpaySessionId) {
    return { action: "reject", reason: "order_mismatch" };
  }

  const paid = payment.status === "paid";

  if (order.status === "completed") {
    if (!paid) return { action: "reject", reason: "not_paid" };
    return { action: "already" };
  }
  if (order.status !== "pending") {
    return { action: "reject", reason: "not_payable" };
  }
  if (!paid) return { action: "reject", reason: "not_paid" };
  return {
    action: "settle",
    sessionId: payment.sessionId,
    amount: payment.amount,
    currency: payment.currency,
    transactionId: payment.transactionId,
  };
}

/** Un return_url, même avec status=paid, n'est jamais une preuve de paiement. */
export function decideFromBrowserReturn(): HpaySettleDecision {
  return { action: "reject", reason: "untrusted_return" };
}

export function interpretHpaySettleRace(
  updatedRow: boolean,
  reread: { status: string; hpaySessionId: string | null } | null,
  sessionId: string,
): "settled" | "already" | "lost" {
  if (updatedRow) return "settled";
  if (reread?.status === "completed") {
    if (!reread.hpaySessionId || reread.hpaySessionId === sessionId) return "already";
  }
  return "lost";
}

export type WebhookCheck =
  | { ok: true }
  | { ok: false; reason: "signature" | "timestamp" | "secret" };

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function signaturesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyHpayWebhookSignature(input: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string;
  nowSeconds: number;
}): Promise<WebhookCheck> {
  if (!input.secret) return { ok: false, reason: "secret" };
  const timestamp = input.timestamp?.trim() ?? "";
  if (!/^[0-9]{10}$/.test(timestamp)) return { ok: false, reason: "timestamp" };
  const stampSeconds = Number(timestamp);
  if (!Number.isFinite(stampSeconds)) return { ok: false, reason: "timestamp" };
  if (Math.abs(input.nowSeconds - stampSeconds) > HPAY_TIMESTAMP_WINDOW_SECONDS) {
    return { ok: false, reason: "timestamp" };
  }
  const received = input.signature?.trim() ?? "";
  if (!received) return { ok: false, reason: "signature" };
  const expected = await hmacSha256Hex(input.secret, `${timestamp}.${input.rawBody}`);
  return signaturesEqual(received, expected) ? { ok: true } : { ok: false, reason: "signature" };
}

export type HpayWebhookEvent = {
  event: string;
  sessionId: string;
  transactionId: string;
  amount: string;
  currency: string;
  status: string;
};

export function parseHpayWebhookEvent(rawBody: string): HpayWebhookEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const event = asString(record.event);
  const sessionId = asString(record.session_id);
  const transactionId = asString(record.transaction_id);
  const amount = hpayAmountString(record.amount);
  const currency = asString(record.currency)?.toUpperCase() ?? null;
  const status = asString(record.status);
  if (!event || !isHpaySessionId(sessionId) || !transactionId) return null;
  if (!TRANSACTION_ID.test(transactionId) || !amount.ok || !currency || !status) return null;
  if (!CURRENCY.test(currency)) return null;
  return {
    event,
    sessionId,
    transactionId,
    amount: amount.amount,
    currency,
    status,
  };
}

export function webhookEventToSessionView(event: HpayWebhookEvent): HpaySessionView {
  return {
    success: event.event === "payment.succeeded" && event.status === "paid",
    errorCode: 0,
    sessionId: event.sessionId,
    url: paymentUrlFromSession(event.sessionId),
    amount: event.amount,
    currency: event.currency,
    transactionId: event.transactionId,
    status: event.status,
    message: event.event,
  };
}

export function redactHpaySecrets(text: string): string {
  return text
    .replace(/("(?:api_secret_key|api_key|api_public_key)"\s*:\s*")[^"]+/gi, '$1[redacted]')
    .replace(/(api_secret_key|api_key|api_public_key)("="|:)\s*[^&\s"']+/gi, "$1$2[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]");
}

export function isReusableSessionStatus(status: string | null): boolean {
  return status === "open" || status === "pending_confirmation";
}

export { AMOUNT as HPAY_AMOUNT_PATTERN };
