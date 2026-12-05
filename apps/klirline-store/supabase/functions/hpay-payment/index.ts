import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendOrderConfirmationEmail } from "../_shared/order-confirm-email.ts";
import {
  HPAY_CHECKOUT_URL,
  buildCreateSessionBody,
  buildRetrieveSessionBody,
  decideHpaySettlement,
  HPAY_MAX_ATTEMPTS,
  hpayAttemptReference,
  hpayAvailableForOrigin,
  hpayCancelUrl,
  hpayMode,
  hpayPaymentUrl,
  hpayReturnUrl,
  hpayWebhookUrl,
  interpretHpaySettleRace,
  isHpaySessionId,
  isOrderUuid,
  isReusableSessionStatus,
  parseHpaySessionResponse,
  parseHpayWebhookEvent,
  parseHpayReference,
  paymentUrlFromSession,
  redactHpaySecrets,
  verifyHpayWebhookSignature,
  webhookEventToSessionView,
  type HpayCredentials,
  type HpayOrderState,
  type HpayRejectReason,
  type HpaySessionView,
} from "../_shared/hpay-checkout.ts";
import {
  convertHtgToCharge,
  fxBoundsFromEnv,
  hpayChargeCurrency,
  resolveHtgPerUnitRate,
  type FxCache,
  type FxQuote,
} from "../_shared/hpay-fx.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://klirline-store.pages.dev,https://store.klirline.com,https://klirline.com,https://www.klirline.com,http://localhost:5173,http://localhost:4173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Client-Info, Apikey, X-HPay-Timestamp, X-HPay-Signature",
    Vary: "Origin",
  };
}

function json(status: number, body: Record<string, unknown>, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

type Admin = SupabaseClient;

type OrderRow = {
  id: string;
  user_id: string | null;
  total: number | string;
  status: string;
  guest_token: string | null;
  payment_method: string | null;
  payment_currency: string | null;
  hpay_session_id: string | null;
  hpay_amount: string | null;
  hpay_currency: string | null;
  hpay_transaction_id: string | null;
  hpay_attempt: number | null;
  fx_rate_htg_per_usd: number | string | null;
  fx_rate_htg_per_unit: number | string | null;
  fx_currency: string | null;
  fx_source: string | null;
  fx_fetched_at: string | null;
};

const ORDER_COLUMNS =
  "id, user_id, total, status, guest_token, payment_method, payment_currency, hpay_session_id, hpay_amount, hpay_currency, hpay_transaction_id, hpay_attempt, fx_rate_htg_per_usd, fx_rate_htg_per_unit, fx_currency, fx_source, fx_fetched_at";

function toState(order: OrderRow): HpayOrderState {
  return {
    id: order.id,
    status: order.status,
    total: order.total,
    paymentMethod: order.payment_method,
    paymentCurrency: order.payment_currency,
    hpaySessionId: order.hpay_session_id,
    hpayAmount: order.hpay_amount,
    hpayCurrency: order.hpay_currency,
    hpayTransactionId: order.hpay_transaction_id,
  };
}

function credentials(): HpayCredentials {
  const apiKey = Deno.env.get("HPAY_API_KEY");
  const publicKey = Deno.env.get("HPAY_PUBLIC_KEY");
  const secretKey = Deno.env.get("HPAY_SECRET_KEY");
  const merchantId = Deno.env.get("HPAY_MERCHANT_ID");
  if (!apiKey || !publicKey || !secretKey || !merchantId) {
    console.error("hpay credentials missing");
    throw new Error("hpay_unconfigured");
  }
  return {
    apiKey,
    publicKey,
    secretKey,
    merchantId,
    mode: hpayMode(Deno.env.get("HPAY_MODE")),
  };
}

function configuredChargeCurrency(): string {
  return hpayChargeCurrency(Deno.env.get("HPAY_CURRENCY"));
}

function logCurrencyMismatch(): void {
  console.error("hpay_currency_mismatch");
}

/** Cache mémoire par devise (USD / CAD). */
const memoryQuotes = new Map<string, { quote: FxQuote; storedAtMs: number }>();

function fxCache(admin: Admin): FxCache {
  return {
    async readLatest(currency: string) {
      const { data, error } = await admin
        .from("hpay_fx_quotes")
        .select("rate, currency, source, fetched_at, published_at")
        .eq("currency", currency)
        .order("fetched_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error || !data) return null;
      const rate = Number(data.rate);
      if (!Number.isFinite(rate) || rate <= 0) return null;
      return {
        rate,
        currency: String(data.currency),
        source: String(data.source),
        fetchedAt: String(data.fetched_at),
        publishedAt: data.published_at ? String(data.published_at) : null,
      };
    },
    async write(quote: FxQuote) {
      const { error } = await admin.from("hpay_fx_quotes").insert({
        rate: quote.rate,
        currency: quote.currency ?? "USD",
        source: quote.source,
        fetched_at: quote.fetchedAt,
        published_at: quote.publishedAt,
      });
      if (error) throw error;
    },
  };
}

async function resolveRate(admin: Admin, currency: string, nowMs = Date.now()) {
  const result = await resolveHtgPerUnitRate({
    cache: fxCache(admin),
    fetchImpl: fetch,
    nowMs,
    currency,
    bounds: fxBoundsFromEnv((name) => Deno.env.get(name), currency),
    memory: memoryQuotes.get(currency) ?? null,
  });
  if (result.ok) memoryQuotes.set(currency, { quote: result.quote, storedAtMs: nowMs });
  return result;
}

async function hpayCheckout(
  creds: HpayCredentials,
  payload: Record<string, string>,
): Promise<{ kind: "ok"; view: HpaySessionView } | { kind: "auth" } | { kind: "unavailable" } | { kind: "rejected"; view: HpaySessionView | null }> {
  let res: Response;
  try {
    res = await fetch(HPAY_CHECKOUT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("hpay checkout network", redactHpaySecrets(err instanceof Error ? err.message : "network"));
    return { kind: "unavailable" };
  }
  if (res.status === 401) return { kind: "auth" };
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    console.error("hpay checkout invalid json", res.status);
    return { kind: "unavailable" };
  }
  const view = parseHpaySessionResponse(raw);
  if (res.status === 503) return { kind: "unavailable" };
  if (!view || !view.success) return { kind: "rejected", view };
  return { kind: "ok", view };
}

async function optionalUser(req: Request) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === Deno.env.get("SUPABASE_ANON_KEY")) return null;

  const userClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: `Bearer ${jwt}` } } },
  );
  const { data: { user }, error } = await userClient.auth.getUser();
  if (error || !user) return null;
  return user;
}

function assertOrderAccess(
  order: { user_id: string | null; guest_token?: string | null },
  user: { id: string } | null,
  guestToken?: string | null,
): boolean {
  if (user && order.user_id === user.id) return true;
  if (guestToken && order.guest_token && guestToken === order.guest_token && !order.user_id) {
    return true;
  }
  return false;
}

async function loadOrder(admin: Admin, orderId: string): Promise<OrderRow | null> {
  const { data, error } = await admin
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .maybeSingle();
  if (error || !data) return null;
  return data as OrderRow;
}

const USER_ERRORS: Record<HpayRejectReason, string> = {
  not_paid: "Paiement HPay non confirmé.",
  amount_mismatch: "Le montant HPay ne correspond pas à la commande.",
  currency: "La devise HPay ne correspond pas à la commande.",
  order_mismatch: "La référence HPay ne correspond pas à la commande.",
  method: "Cette commande n'est pas un paiement HPay.",
  not_payable: "Cette commande ne peut plus être payée.",
  untrusted_return: "Paiement HPay non confirmé.",
  invalid_amount: "Montant HPay invalide.",
};

const FX_UNAVAILABLE = "Le taux de change HTG n'est pas disponible. Réessayez plus tard.";
const CURRENCY_UNAVAILABLE = "Paiement HPay indisponible dans la devise attendue.";
const HPAY_SOON = "HPay arrive bientôt. Choisissez la carte ou les espèces.";
const TOO_MANY_ATTEMPTS = "Trop de tentatives HPay pour cette commande. Contactez le support.";
const ATTEMPT_IN_PROGRESS = "Une autre tentative de paiement HPay est en cours. Réessayez.";

async function runSideEffects(admin: Admin, orderId: string) {
  const { error: fulfillErr } = await admin.rpc("create_order_fulfillments", {
    p_order_id: orderId,
  });
  if (fulfillErr) console.error("create_order_fulfillments failed", fulfillErr.message);

  try {
    const mail = await sendOrderConfirmationEmail(admin, orderId);
    if (!mail.sent) console.log("order confirm email skipped", mail.reason);
  } catch (err) {
    console.error(
      "order confirm email failed",
      redactHpaySecrets(err instanceof Error ? err.message : "email").slice(0, 180),
    );
  }
}

/** Only the request that flips pending → completed runs fulfillment and email. */
async function settle(
  admin: Admin,
  order: OrderRow,
  payment: HpaySessionView | null,
): Promise<{ outcome: "settled" | "already" | "reject"; reason?: HpayRejectReason }> {
  const decision = decideHpaySettlement(toState(order), payment, configuredChargeCurrency());
  if (decision.action === "reject") {
    if (decision.reason === "currency") logCurrencyMismatch();
    return { outcome: "reject", reason: decision.reason };
  }
  if (decision.action === "already") return { outcome: "already" };

  const { data: updated, error: upErr } = await admin
    .from("orders")
    .update({
      status: "completed",
      payment_method: "hpay",
      hpay_session_id: decision.sessionId,
      hpay_amount: decision.amount,
      hpay_currency: decision.currency,
      hpay_transaction_id: decision.transactionId,
    })
    .eq("id", order.id)
    .eq("status", "pending")
    .select("id");

  if (upErr) {
    if (upErr.code === "23505") {
      console.error("hpay duplicate session", order.id, decision.sessionId);
      return { outcome: "reject", reason: "order_mismatch" };
    }
    console.error("hpay settle", upErr.code);
    throw new Error("hpay_settle");
  }

  if (Array.isArray(updated) && updated.length === 1) {
    await runSideEffects(admin, order.id);
    return { outcome: "settled" };
  }

  const reread = await loadOrder(admin, order.id);
  const race = interpretHpaySettleRace(
    false,
    reread ? { status: reread.status, hpaySessionId: reread.hpay_session_id } : null,
    decision.sessionId,
  );
  if (race === "already") return { outcome: "already" };
  return { outcome: "reject", reason: "not_payable" };
}

function userResult(
  cors: Record<string, string>,
  result: { outcome: "settled" | "already" | "reject"; reason?: HpayRejectReason },
  orderId: string,
) {
  if (result.outcome === "reject") {
    const reason = result.reason ?? "not_paid";
    const status = reason === "not_paid" || reason === "untrusted_return" ? 400 : 409;
    return json(status, { success: false, error: USER_ERRORS[reason] }, cors);
  }
  return json(200, {
    success: true,
    alreadyCompleted: result.outcome === "already",
    orderId,
  }, cors);
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  const path = new URL(req.url).pathname.replace(/\/$/, "") || "/";
  const isWebhook = path === "/webhook" || path.endsWith("/webhook");
  const isCreate = path === "/create" || path.endsWith("/create");
  const isVerify = path === "/verify" || path.endsWith("/verify");
  const isRate = path === "/rate" || path.endsWith("/rate");

  try {
    if (isWebhook) return await handleWebhook(req, cors);
    if (isRate) return await handleRate(req, cors);
    if (req.method !== "POST" || (!isCreate && !isVerify)) {
      return json(404, { error: "Not found" }, cors);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const user = await optionalUser(req);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json(400, { error: "Requête invalide" }, cors);
    const payload = body as { orderId?: unknown; guestToken?: unknown; sessionId?: unknown };
    const guestToken = typeof payload.guestToken === "string" ? payload.guestToken : null;

    if (isCreate) {
      if (!hpayAvailableForOrigin(Deno.env.get("HPAY_MODE"), req.headers.get("Origin"))) {
        return json(403, { error: HPAY_SOON }, cors);
      }
      return await handleCreate(admin, user, payload.orderId, guestToken, cors);
    }
    const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : null;
    return await handleVerify(admin, user, payload.orderId, guestToken, sessionId, cors);
  } catch (err) {
    const message = redactHpaySecrets(err instanceof Error ? err.message : "error");
    console.error("hpay handler", message.slice(0, 200));
    const unavailable = message === "hpay_unconfigured" || message === "hpay_auth";
    return json(unavailable ? 503 : 500, { error: "Paiement HPay indisponible." }, cors);
  }
});

async function handleRate(req: Request, cors: Record<string, string>) {
  if (req.method !== "GET") return json(405, { error: "Method not allowed" }, cors);
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const currency = configuredChargeCurrency();
  const mode = hpayMode(Deno.env.get("HPAY_MODE"));
  // Drapeau serveur : en mode test, la production affiche HPay « Bientôt » (pas de rebuild).
  const available = hpayAvailableForOrigin(mode, req.headers.get("Origin"));
  if (!available) return json(200, { available: false, mode, currency }, cors);
  const resolved = await resolveRate(admin, currency);
  if (!resolved.ok) return json(503, { error: FX_UNAVAILABLE, available: false, mode }, cors);
  return json(200, {
    available: true,
    mode,
    rate: resolved.quote.rate,
    source: resolved.quote.source,
    fetchedAt: resolved.quote.fetchedAt,
    currency,
  }, cors);
}

async function handleWebhook(req: Request, cors: Record<string, string>) {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" }, cors);

  const rawBody = await req.text();
  const secret = Deno.env.get("HPAY_SECRET_KEY") ?? "";
  const verified = await verifyHpayWebhookSignature({
    rawBody,
    signature: req.headers.get("X-HPay-Signature"),
    timestamp: req.headers.get("X-HPay-Timestamp"),
    secret,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  if (!verified.ok) {
    console.error("hpay webhook", verified.reason);
    return json(400, { received: true, settled: false }, cors);
  }

  const event = parseHpayWebhookEvent(rawBody);
  const reference = event ? parseHpayReference(event.transactionId) : null;
  if (!event || !reference) {
    return json(200, { received: true, settled: false }, cors);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const order = await loadOrder(admin, reference.orderId);
  if (!order) return json(200, { received: true, settled: false }, cors);

  let payment = webhookEventToSessionView(event);
  if (order.hpay_session_id || event.sessionId) {
    const creds = credentials();
    const upstream = await hpayCheckout(
      creds,
      buildRetrieveSessionBody(creds, order.hpay_session_id || event.sessionId),
    );
    if (upstream.kind === "ok") payment = upstream.view;
    if (upstream.kind === "unavailable" || upstream.kind === "auth") {
      // Signed notification remains sufficient when retrieve is down.
      payment = webhookEventToSessionView(event);
    }
    if (upstream.kind === "rejected") {
      return json(200, { received: true, settled: false }, cors);
    }
  }

  const result = await settle(admin, order, payment);
  if (result.outcome === "reject") return json(200, { received: true, settled: false }, cors);
  return json(200, {
    received: true,
    settled: true,
    alreadyCompleted: result.outcome === "already",
  }, cors);
}

async function handleCreate(
  admin: Admin,
  user: { id: string } | null,
  rawOrderId: unknown,
  guestToken: string | null,
  cors: Record<string, string>,
) {
  if (typeof rawOrderId !== "string" || !isOrderUuid(rawOrderId)) {
    return json(400, { error: "orderId is required" }, cors);
  }
  const order = await loadOrder(admin, rawOrderId);
  if (!order) return json(404, { error: "Order not found" }, cors);
  if (!assertOrderAccess(order, user, guestToken)) return json(403, { error: "Forbidden" }, cors);
  if (order.payment_method && order.payment_method !== "hpay") {
    return json(400, { error: USER_ERRORS.method }, cors);
  }
  if (order.status === "completed") return json(200, { alreadySettled: true, orderId: order.id }, cors);
  if (order.status !== "pending") return json(400, { error: "Order is not pending" }, cors);

  const chargeCurrency = configuredChargeCurrency();
  const resolved = await resolveRate(admin, chargeCurrency);
  if (!resolved.ok) return json(503, { error: FX_UNAVAILABLE }, cors);
  const converted = convertHtgToCharge(order.total, resolved.quote.rate);
  if (!converted.ok) return json(400, { error: USER_ERRORS.invalid_amount }, cors);
  const amount = converted;

  const creds = credentials();
  if (order.hpay_session_id) {
    const existing = await hpayCheckout(
      creds,
      buildRetrieveSessionBody(creds, order.hpay_session_id),
    );
    if (existing.kind === "auth") throw new Error("hpay_auth");
    if (existing.kind === "unavailable") throw new Error("hpay_unavailable");
    if (existing.kind === "ok" && existing.view.status === "paid") {
      const settled = await settle(admin, order, existing.view);
      if (settled.outcome === "reject") return userResult(cors, settled, order.id);
      return json(200, { alreadySettled: true, orderId: order.id }, cors);
    }
    if (existing.kind === "ok" && isReusableSessionStatus(existing.view.status)) {
      if (existing.view.currency !== chargeCurrency) {
        logCurrencyMismatch();
        return json(409, { error: CURRENCY_UNAVAILABLE }, cors);
      }
      const paymentUrl = existing.view.url ?? paymentUrlFromSession(existing.view.sessionId);
      if (!paymentUrl) throw new Error("hpay_create");
      return json(200, { paymentUrl, sessionId: existing.view.sessionId, orderId: order.id }, cors);
    }
  }

  const callbackUrl = hpayWebhookUrl(Deno.env.get("SUPABASE_URL"));
  const returnUrl = hpayReturnUrl(order.id);
  if (!returnUrl) return json(400, { error: "orderId is required" }, cors);

  // Référence neuve par tentative : HPay refuse un transaction_id déjà utilisé.
  const previousAttempt = Number.isInteger(order.hpay_attempt) ? Number(order.hpay_attempt) : 0;
  const attempt = previousAttempt + 1;
  const reference = hpayAttemptReference(order.id, attempt);
  if (!reference || attempt > HPAY_MAX_ATTEMPTS) {
    return json(409, { error: TOO_MANY_ATTEMPTS }, cors);
  }
  const { data: claimed, error: claimErr } = await admin
    .from("orders")
    .update({ hpay_attempt: attempt })
    .eq("id", order.id)
    .eq("status", "pending")
    .eq("hpay_attempt", previousAttempt)
    .select("id");
  if (claimErr) {
    console.error("hpay claim attempt", claimErr.code);
    throw new Error("hpay_settle");
  }
  if (!claimed || claimed.length !== 1) {
    return json(409, { error: ATTEMPT_IN_PROGRESS }, cors);
  }

  const created = await hpayCheckout(
    creds,
    buildCreateSessionBody(creds, {
      amount: amount.amount,
      transactionId: reference,
      description: `Commande ${order.id.slice(0, 8)}`,
      callbackUrl,
      returnUrl,
      cancelUrl: hpayCancelUrl(),
    }),
  );
  if (created.kind === "auth") throw new Error("hpay_auth");
  if (created.kind !== "ok") throw new Error("hpay_create");
  if (created.view.transactionId !== reference) {
    console.error("hpay create reference mismatch");
    throw new Error("hpay_create");
  }
  if (created.view.currency !== chargeCurrency) {
    logCurrencyMismatch();
    return json(409, { error: CURRENCY_UNAVAILABLE }, cors);
  }
  if (created.view.amount !== amount.amount) {
    console.error("hpay create amount mismatch");
    throw new Error("hpay_create");
  }
  const paymentUrl = created.view.url ?? hpayPaymentUrl(paymentUrlFromSession(created.view.sessionId));
  if (!paymentUrl) {
    console.error("hpay create undocumented payment host");
    throw new Error("hpay_create");
  }

  const { error: saveErr } = await admin
    .from("orders")
    .update({
      payment_method: "hpay",
      hpay_session_id: created.view.sessionId,
      hpay_amount: created.view.amount,
      hpay_currency: created.view.currency,
      hpay_transaction_id: reference,
      // fx_rate_htg_per_usd n'est rempli que pour un encaissement USD (sens historique).
      fx_rate_htg_per_usd: chargeCurrency === "USD" ? resolved.quote.rate : null,
      fx_rate_htg_per_unit: resolved.quote.rate,
      fx_currency: chargeCurrency,
      fx_source: resolved.quote.source,
      fx_fetched_at: resolved.quote.fetchedAt,
    })
    .eq("id", order.id)
    .eq("status", "pending");
  if (saveErr) {
    console.error("hpay persist session", saveErr.code);
    throw new Error("hpay_settle");
  }

  return json(200, {
    paymentUrl,
    sessionId: created.view.sessionId,
    orderId: order.id,
  }, cors);
}

async function handleVerify(
  admin: Admin,
  user: { id: string } | null,
  rawOrderId: unknown,
  guestToken: string | null,
  rawSessionId: string | null,
  cors: Record<string, string>,
) {
  if (typeof rawOrderId !== "string" || !isOrderUuid(rawOrderId)) {
    return json(400, { error: "orderId is required" }, cors);
  }
  const order = await loadOrder(admin, rawOrderId);
  if (!order || !assertOrderAccess(order, user, guestToken)) {
    return json(400, { success: false, error: USER_ERRORS.not_paid }, cors);
  }
  if (order.status === "completed" && (!order.payment_method || order.payment_method === "hpay")) {
    return json(200, { success: true, alreadyCompleted: true, orderId: order.id }, cors);
  }

  const sessionId = rawSessionId && isHpaySessionId(rawSessionId)
    ? rawSessionId
    : order.hpay_session_id;
  if (!sessionId) {
    return json(400, { success: false, error: USER_ERRORS.not_paid }, cors);
  }

  const creds = credentials();
  const upstream = await hpayCheckout(creds, buildRetrieveSessionBody(creds, sessionId));
  if (upstream.kind === "auth") throw new Error("hpay_auth");
  if (upstream.kind === "unavailable") throw new Error("hpay_unavailable");
  const payment = upstream.kind === "ok" ? upstream.view : null;
  const result = await settle(admin, order, payment);
  return userResult(cors, result, order.id);
}

