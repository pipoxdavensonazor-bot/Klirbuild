/**
 * cash-order-cancel — annule une commande Cash jamais retirée et prévient l'acheteur.
 *
 * POST { orderId, reason }  (Authorization: Bearer <jwt utilisateur>)
 * 1. Appelle la RPC cancel_cash_order AVEC le JWT de l'appelant : c'est la base qui
 *    vérifie admin / vendeur de la commande, le statut et le motif.
 * 2. Si la commande vient d'être annulée : e-mail acheteur via Resend
 *    (_shared/cash-cancel-email.ts), résultat journalisé dans cash_order_events.
 * Aucun paiement, aucun appel HPay / Stripe. Pas d'adresse e-mail dans les logs.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendResendEmail } from "../_shared/resend.ts";
import { buildCashCancelEmail } from "../_shared/cash-cancel-email.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://klirline-store.pages.dev,https://store.klirline.com,https://klirline.com,https://www.klirline.com,http://localhost:5173,http://localhost:4173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.klirline-store\.pages\.dev$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes(origin) || PREVIEW_ORIGIN.test(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    Vary: "Origin",
  };
}

function json(cors: Record<string, string>, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(cors, 405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === anonKey) return json(cors, 401, { error: "Authentication required" });

  let body: { orderId?: unknown; reason?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(cors, 400, { error: "JSON invalide" });
  }
  const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!UUID_RE.test(orderId)) return json(cors, 400, { error: "orderId invalide" });
  if (reason.length < 5) return json(cors, 400, { error: "Motif obligatoire (5 caractères minimum)" });

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  const { data: rpc, error: rpcErr } = await userClient.rpc("cancel_cash_order", {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (rpcErr) {
    const status = /Forbidden|Authentication|permission denied/i.test(rpcErr.message) ? 403 : 400;
    return json(cors, status, { error: rpcErr.message });
  }
  const result = (rpc ?? {}) as { status?: string; already?: boolean; stock_released?: boolean };
  if (result.already) {
    return json(cors, 200, { success: true, status: "cancelled", already: true, email: "not_sent_already_cancelled" });
  }

  // Service role seulement après l'autorisation faite par la RPC.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  let emailStatus: "sent" | "skipped" | "failed" = "skipped";
  let emailNote = "";
  try {
    const { data: order } = await admin
      .from("orders")
      .select("id, user_id, guest_email, shipping_full_name, total")
      .eq("id", orderId)
      .maybeSingle();
    const { data: ev } = await admin
      .from("cash_order_events")
      .select("actor_role")
      .eq("order_id", orderId)
      .in("action", ["cancelled_admin", "cancelled_seller"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: items } = await admin
      .from("order_items")
      .select("products(name, seller_shop_name)")
      .eq("order_id", orderId);

    let to = (order?.guest_email ?? "").trim();
    if (!to && order?.user_id) {
      const { data: u } = await admin.auth.admin.getUserById(order.user_id);
      to = (u?.user?.email ?? "").trim();
    }
    const prods = (items ?? [])
      .map((r) => r.products as { name?: string | null; seller_shop_name?: string | null } | null)
      .filter(Boolean) as { name?: string | null; seller_shop_name?: string | null }[];
    const productNames = [...new Set(prods.map((p) => p.name).filter(Boolean))].join(", ");
    const shopName = prods.map((p) => p.seller_shop_name).find(Boolean) ?? null;

    if (!to) {
      emailStatus = "skipped";
      emailNote = "no buyer email";
    } else {
      const mail = buildCashCancelEmail({
        orderId,
        buyerName: order?.shipping_full_name ?? null,
        shopName,
        productNames,
        totalHtg: order?.total != null ? Number(order.total) : null,
        reason,
        cancelledBy: ev?.actor_role === "seller" ? "seller" : "admin",
      });
      const sent = await sendResendEmail({ to, subject: mail.subject, html: mail.html, text: mail.text });
      if (sent.ok) {
        emailStatus = "sent";
        emailNote = sent.id ? `resend:${sent.id}` : "resend";
      } else {
        emailStatus = sent.skipped ? "skipped" : "failed";
        emailNote = (sent.error ?? "").slice(0, 200);
      }
    }
  } catch (e) {
    emailStatus = "failed";
    emailNote = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  }

  await admin.from("cash_order_events").insert({
    order_id: orderId,
    action: `cancel_email_${emailStatus}`,
    actor_role: "system",
    note: emailNote || null,
  });

  return json(cors, 200, {
    success: true,
    status: "cancelled",
    already: false,
    stock_released: Boolean(result.stock_released),
    email: emailStatus,
  });
});
