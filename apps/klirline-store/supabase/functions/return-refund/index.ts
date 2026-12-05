/**
 * return-refund — rembourse un retour REÇU (KLI-11). Admin uniquement.
 *
 * POST { returnId, amount, method, reference?, note? }  (Authorization: Bearer <jwt admin>)
 *
 * - method manual_cash | manual_transfer | manual_wallet : aucun appel externe ; la RPC
 *   admin_record_return_refund est appelée AVEC le JWT de l'admin (la base vérifie tout).
 * - method stripe | hpay : remboursement chez le prestataire, SEULEMENT si le secret serveur
 *   RETURNS_PROVIDER_REFUNDS_ENABLED vaut "true" (absent par défaut => 409, rien n'est appelé).
 *   Après succès, enregistrement par le rôle service (p_actor_id = admin appelant).
 *   HPay : total seulement, 72 h max après paiement (doc /paymentRefund/). Sinon => manuel.
 *
 * NON DÉPLOYÉE (préparé seulement). Aucun secret dans les logs ni les réponses.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFor, json, UUID_RE } from "../_shared/return-http.ts";
import { hpayRefundEligibility, providerRefundsEnabled, stripeRefundCents } from "../_shared/return-refund.ts";

const MANUAL = new Set(["manual_cash", "manual_transfer", "manual_wallet"]);

async function stripeRefund(paymentIntent: string, cents: number, idempotencyKey: string) {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new Error("Stripe non configuré");
  const form = new URLSearchParams({ payment_intent: paymentIntent, amount: String(cents), reason: "requested_by_customer" });
  const r = await fetch("https://api.stripe.com/v1/refunds", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": idempotencyKey },
    body: form,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body?.id) throw new Error(`Stripe refus (${r.status}) ${String(body?.error?.message ?? "").slice(0, 160)}`);
  return String(body.id);
}

async function hpayRefund(transactionId: string) {
  const apiKey = Deno.env.get("HPAY_API_KEY");
  const pub = Deno.env.get("HPAY_PUBLIC_KEY");
  const secret = Deno.env.get("HPAY_SECRET_KEY");
  const mode = Deno.env.get("HPAY_MODE") === "live" ? "live" : "test";
  if (!apiKey || !pub || !secret) throw new Error("HPay non configuré");
  const tk = await fetch("https://api.hpay.cash/token/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: apiKey, api_secret_key: secret, api_public_key: pub, mode, action: "refund" }),
  }).then((r) => r.json()).catch(() => ({}));
  if (!tk?.success || !tk?.token) throw new Error(`HPay jeton refusé (code ${tk?.error_code ?? "?"})`);
  const res = await fetch("https://api.hpay.cash/paymentRefund/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: apiKey, api_public_key: pub, token: tk.token, mode, action: "refund", transaction_id: transactionId }),
  }).then((r) => r.json()).catch(() => ({}));
  if (!res?.success) throw new Error(`HPay remboursement refusé (code ${res?.error_code ?? "?"})`);
  return `hpay:${transactionId}:${String(res?.refunded_details?.refunded_date ?? "").slice(0, 40)}`;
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

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(cors, 400, { error: "JSON invalide" }); }
  const returnId = typeof body.returnId === "string" ? body.returnId.trim() : "";
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const method = typeof body.method === "string" ? body.method : "";
  const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 200) : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!UUID_RE.test(returnId)) return json(cors, 400, { error: "returnId invalide" });
  if (!(amount > 0)) return json(cors, 400, { error: "Montant invalide" });

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });

  if (MANUAL.has(method)) {
    const { data, error } = await userClient.rpc("admin_record_return_refund", {
      p_return_id: returnId, p_amount: amount, p_method: method, p_reference: reference || null, p_note: note || null,
    });
    if (error) return json(cors, /Admin only|permission/i.test(error.message) ? 403 : 400, { error: error.message });
    return json(cors, 200, { success: true, return: data, provider_called: false });
  }
  if (method !== "stripe" && method !== "hpay") return json(cors, 400, { error: "Méthode inconnue" });

  // Qui appelle ? (admin seulement) — vérifié avant tout appel externe.
  const { data: userData } = await userClient.auth.getUser();
  const uid = userData?.user?.id;
  const { data: isAdmin } = await userClient.rpc("is_admin");
  if (!uid || isAdmin !== true) return json(cors, 403, { error: "Admin only" });

  if (!providerRefundsEnabled(Deno.env.get("RETURNS_PROVIDER_REFUNDS_ENABLED"))) {
    return json(cors, 409, { error: "provider_refunds_disabled", message: "Remboursement automatique désactivé : enregistrez un remboursement manuel." });
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: r } = await admin.from("return_requests").select("id, status, order_id, items_amount, refund_amount").eq("id", returnId).maybeSingle();
  if (!r) return json(cors, 404, { error: "Retour introuvable" });
  if (r.status !== "received") return json(cors, 400, { error: "Remboursement seulement après réception du produit" });
  if (amount > Number(r.items_amount)) return json(cors, 400, { error: "Montant supérieur aux articles retournés" });
  const { data: o } = await admin.from("orders")
    .select("id, total, created_at, payment_method, stripe_payment_intent_id, stripe_amount_usd_cents, hpay_transaction_id")
    .eq("id", r.order_id).maybeSingle();
  if (!o) return json(cors, 404, { error: "Commande introuvable" });
  const { data: prior } = await admin.from("return_requests").select("refund_amount").eq("order_id", o.id).in("status", ["refunded", "refund_partial"]);
  const already = (prior ?? []).reduce((s, x) => s + Number(x.refund_amount ?? 0), 0);

  let providerRef = "";
  try {
    if (method === "stripe") {
      if (o.payment_method !== "stripe" || !o.stripe_payment_intent_id || !o.stripe_amount_usd_cents) {
        return json(cors, 400, { error: "Commande non payée par Stripe" });
      }
      const cents = stripeRefundCents(amount, Number(o.total), Number(o.stripe_amount_usd_cents));
      if (cents < 1) return json(cors, 400, { error: "Montant Stripe trop faible" });
      providerRef = await stripeRefund(o.stripe_payment_intent_id, cents, `klir-return-${returnId}`);
    } else {
      const check = hpayRefundEligibility({
        paymentMethod: o.payment_method, transactionId: o.hpay_transaction_id, refundHtg: amount,
        alreadyRefundedHtg: already, orderTotalHtg: Number(o.total), paidAt: o.created_at,
      });
      if (!check.ok) return json(cors, 400, { error: `hpay_${check.reason}`, message: "HPay : total seulement et sous 72 h. Faites un remboursement manuel." });
      providerRef = await hpayRefund(o.hpay_transaction_id);
    }
  } catch (e) {
    return json(cors, 502, { error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
  }

  const { data: rec, error: recErr } = await admin.rpc("admin_record_return_refund", {
    p_return_id: returnId, p_amount: amount, p_method: method, p_reference: providerRef, p_note: note || null, p_actor_id: uid,
  });
  if (recErr) {
    // Argent rendu chez le prestataire mais enregistrement refusé : à régulariser à la main.
    console.error("return-refund record failed after provider success", returnId);
    return json(cors, 500, { error: "Remboursé chez le prestataire mais non enregistré : prévenir l'admin", provider_reference: providerRef });
  }
  return json(cors, 200, { success: true, return: rec, provider_called: true, provider_reference: providerRef });
});
