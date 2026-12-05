import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { moncashAmountHtg } from "../_shared/moncash-protocol.ts";
import { hpayAmountString, hpayAvailableForOrigin } from "../_shared/hpay-checkout.ts";
import {
  isCheckoutPaymentMethod,
  readShipFields,
  resolveDelivery,
  singleSellerError,
} from "../_shared/checkout-delivery.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://klirline-store.pages.dev,https://store.klirline.com,https://klirline.com,https://www.klirline.com,http://localhost:5173,http://localhost:4173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const MAX_LINE_ITEMS = 50;
const MAX_QTY_PER_PRODUCT = 20;

/**
 * Pending-order spam limit. Enforced by public.consume_checkout_rate_limit
 * (migration 20261104193100). guest_token is minted below on each call, so it
 * cannot identify a repeat caller. Keys are SHA-256 hashes, not raw IP/email.
 *
 * Sliding windows:
 * - 5 creates per IP per minute
 * - 30 creates per IP per hour
 * - 5 creates per guest email per 10 minutes
 * - 10 creates per signed-in user per 10 minutes
 *
 * Fail closed (503) if that migration is not applied yet. Apply SQL before
 * deploying this function. CORS and server-side total recalculation stay as-is.
 */
const RATE_LIMIT_MIGRATION = "20261104193100_checkout_create_rate_limit.sql";

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    Vary: "Origin",
  };
}

function isEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;
}

function displayPrice(row: { price: number; deal_price: number | null }): number {
  if (row.deal_price != null && Number.isFinite(Number(row.deal_price))) {
    return Number(row.deal_price);
  }
  return Number(row.price);
}

function json(
  corsHeaders: Record<string, string>,
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
  });
}

function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf.slice(0, 64);
  const forwarded = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Supabase edge puts the client in X-Forwarded-For. Bound the header.
  return (forwarded[0] || "unknown").slice(0, 64);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function rateLimitMessage(retryAfterSeconds: number): string {
  if (retryAfterSeconds >= 3600) {
    return "Trop de commandes. Réessayez dans une heure.";
  }
  if (retryAfterSeconds >= 600) {
    return "Trop de commandes. Réessayez dans quelques minutes.";
  }
  return "Trop de commandes. Réessayez dans une minute.";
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
  const { data: { user } } = await userClient.auth.getUser();
  return user ?? null;
}

type ItemIn = { product_id?: string; quantity?: number; price?: number };

Deno.serve(async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(corsHeaders, 405, { error: "Method not allowed" });
  }

  try {
    const body = await req.json();
    const rawItems = body.items as ItemIn[] | undefined;
    const payment_method = body.payment_method as string | undefined;
    const shipInput = readShipFields(body as Record<string, unknown>);
    const guest_email = String(body.guest_email ?? "").trim().toLowerCase();

    // Optional client totals — accepted only when they match server recalculation (compat).
    const clientTotal = body.total != null ? Number(body.total) : null;
    const clientShipping = body.shipping_fee != null ? Number(body.shipping_fee) : null;

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return json(corsHeaders, 400, { error: "Panier vide" });
    }
    if (rawItems.length > MAX_LINE_ITEMS) {
      return json(corsHeaders, 400, { error: `Maximum ${MAX_LINE_ITEMS} articles` });
    }
    if (!isCheckoutPaymentMethod(payment_method)) {
      return json(corsHeaders, 400, { error: "Moyen de paiement invalide" });
    }
    // HPay en mode test : refusé depuis klirline.com (production), autorisé en preview.
    if (
      payment_method === "hpay" &&
      !hpayAvailableForOrigin(Deno.env.get("HPAY_MODE"), req.headers.get("Origin"))
    ) {
      return json(corsHeaders, 400, {
        error: "HPay arrive bientôt. Choisissez la carte ou les espèces.",
      });
    }
    const delivery = resolveDelivery(body.delivery_method, shipInput);
    if (!delivery.ok) {
      return json(corsHeaders, 400, { error: delivery.error });
    }
    const ship = delivery.ship;

    const user = await optionalUser(req);
    if (!user && !isEmail(guest_email)) {
      return json(corsHeaders, 400, { error: "Email obligatoire pour payer sans compte" });
    }

    const qtyById = new Map<string, number>();

    for (const it of rawItems) {
      const id = String(it.product_id ?? "").trim();
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
        return json(corsHeaders, 400, { error: "product_id invalide" });
      }
      const qty = Math.floor(Number(it.quantity) || 0);
      if (qty < 1) {
        return json(corsHeaders, 400, { error: "Quantité invalide" });
      }
      const next = (qtyById.get(id) ?? 0) + qty;
      if (next > MAX_QTY_PER_PRODUCT) {
        return json(corsHeaders, 400, {
          error: `Quantité max ${MAX_QTY_PER_PRODUCT} par produit`,
        });
      }
      qtyById.set(id, next);
    }

    const productIds = [...qtyById.keys()];
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const ipHash = await sha256Hex(`ip:${clientIp(req)}`);
    const actorKind = user ? "user" : "email";
    const actorHash = await sha256Hex(user ? `user:${user.id}` : `email:${guest_email}`);
    const { data: limit, error: limitError } = await admin.rpc(
      "consume_checkout_rate_limit",
      {
        p_ip_hash: ipHash,
        p_actor_hash: actorHash,
        p_actor_kind: actorKind,
      },
    );
    if (limitError) {
      console.error("checkout rate limit", RATE_LIMIT_MIGRATION, limitError.message);
      return json(corsHeaders, 503, {
        error: "Commandes temporairement indisponibles. Réessayez dans un instant.",
      });
    }
    const verdict = limit as { limited?: boolean; retry_after_seconds?: number } | null;
    if (verdict?.limited) {
      const retryAfter = Math.max(
        1,
        Math.min(3600, Math.floor(Number(verdict.retry_after_seconds) || 60)),
      );
      return json(
        corsHeaders,
        429,
        { error: rateLimitMessage(retryAfter), retry_after: retryAfter },
        { "Retry-After": String(retryAfter) },
      );
    }

    const { data: products, error: productsError } = await admin
      .from("products")
      .select("id, price, deal_price, in_stock, name, seller_id")
      .in("id", productIds);

    if (productsError) {
      return json(corsHeaders, 500, { error: productsError.message });
    }
    if (!products || products.length !== productIds.length) {
      return json(corsHeaders, 400, { error: "Produit introuvable ou retiré du catalogue" });
    }

    const byId = new Map(products.map((p) => [p.id as string, p]));
    let subtotal = 0;
    const rows: { product_id: string; quantity: number; price: number }[] = [];

    for (const [productId, quantity] of qtyById) {
      const product = byId.get(productId);
      if (!product || !product.seller_id) {
        return json(corsHeaders, 400, { error: "Produit introuvable ou retiré du catalogue" });
      }
      if (product.in_stock === false) {
        return json(corsHeaders, 400, {
          error: `Rupture de stock : ${product.name ?? productId}`,
        });
      }
      const unit = displayPrice({
        price: Number(product.price),
        deal_price: product.deal_price == null ? null : Number(product.deal_price),
      });
      if (!Number.isFinite(unit) || unit < 0) {
        return json(corsHeaders, 400, { error: "Prix catalogue invalide" });
      }
      subtotal += unit * quantity;
      rows.push({ product_id: productId, quantity, price: unit });
    }

    const sellerError = singleSellerError(
      payment_method,
      delivery.deliveryMethod,
      products.map((p) => String(p.seller_id)),
    );
    if (sellerError) {
      return json(corsHeaders, 400, { error: sellerError });
    }

    // Frais toujours recalculés ici : 0 en retrait, barème département en livraison.
    const shipping_fee = delivery.shippingFee;
    const total = Math.round((subtotal + shipping_fee) * 100) / 100;

    if (!Number.isFinite(total) || total <= 0) {
      return json(corsHeaders, 400, { error: "Total invalide" });
    }
    if (payment_method === "moncash" && !moncashAmountHtg(total).ok) {
      return json(corsHeaders, 400, {
        error: "MonCash n'accepte qu'un montant entier en gourdes (HTG).",
      });
    }
    if (payment_method === "hpay" && !hpayAmountString(total).ok) {
      return json(corsHeaders, 400, {
        error: "HPay n'accepte qu'un montant avec au plus deux décimales.",
      });
    }

    // Reject obvious client tampering when optional fields are still sent.
    if (clientShipping != null && Number.isFinite(clientShipping) && clientShipping !== shipping_fee) {
      return json(corsHeaders, 400, { error: "Frais de livraison invalides" });
    }
    if (clientTotal != null && Number.isFinite(clientTotal) && Math.abs(clientTotal - total) > 0.01) {
      return json(corsHeaders, 400, { error: "Total invalide" });
    }
    for (const it of rawItems) {
      if (it.price == null) continue;
      const clientPrice = Number(it.price);
      const product = byId.get(String(it.product_id));
      if (!product || !Number.isFinite(clientPrice)) continue;
      const unit = displayPrice({
        price: Number(product.price),
        deal_price: product.deal_price == null ? null : Number(product.deal_price),
      });
      if (Math.abs(clientPrice - unit) > 0.01) {
        return json(corsHeaders, 400, { error: "Prix invalide" });
      }
    }

    const guest_token = user
      ? null
      : crypto.randomUUID() + crypto.randomUUID(); // ~256 bits of entropy

    const { data: order, error: orderError } = await admin
      .from("orders")
      .insert({
        user_id: user?.id ?? null,
        guest_email: user ? null : guest_email,
        guest_token,
        total,
        status: "pending",
        payment_method,
        ...(payment_method === "hpay" ? { payment_currency: "HTG" } : {}),
        shipping_fee,
        delivery_method: delivery.deliveryMethod,
        ...ship,
      })
      .select("id")
      .maybeSingle();

    if (orderError || !order) {
      return json(corsHeaders, 500, {
        error: orderError?.message || "Création commande échouée",
      });
    }

    const { error: itemsError } = await admin.from("order_items").insert(
      rows.map((r) => ({ ...r, order_id: order.id })),
    );
    if (itemsError) {
      await admin.from("orders").delete().eq("id", order.id);
      return json(corsHeaders, 500, { error: itemsError.message });
    }

    if (payment_method === "cash") {
      // Aucun encaissement en ligne : fiches vendeur « en attente des espèces ».
      const { error: cashError } = await admin.rpc("create_cash_order_fulfillments", {
        p_order_id: order.id,
      });
      if (cashError) {
        console.error("cash fulfillments", cashError.code);
        await admin.from("orders").delete().eq("id", order.id);
        return json(corsHeaders, 500, { error: "Création commande échouée" });
      }
    }

    return json(corsHeaders, 200, {
      orderId: order.id,
      guestToken: guest_token,
      total,
      shipping_fee,
      delivery_method: delivery.deliveryMethod,
      payment_method,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json(corsHeaders, 500, { error: message });
  }
});
