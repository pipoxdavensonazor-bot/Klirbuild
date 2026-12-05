/**
 * return-notify — e-mail acheteur à une étape du retour (KLI-11).
 *
 * POST { returnId, kind }  kind = requested | approved | rejected | received | refunded
 * (Authorization: Bearer <jwt acheteur, vendeur ou admin du retour>)
 *
 * - L'appelant doit VOIR le retour (RLS) et le retour doit être au statut correspondant.
 * - Envoi seulement si le secret RETURNS_EMAILS_ENABLED vaut "true" (absent = aucun envoi,
 *   journal email_skipped). Resend, expéditeur RESEND_FROM (domaine klirline.ca).
 * - Résultat journalisé dans return_events (email_sent / email_skipped / email_failed),
 *   sans adresse e-mail. Une seule fois par (retour, étape).
 *
 * NON DÉPLOYÉE (préparé seulement).
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFor, json, UUID_RE } from "../_shared/return-http.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import { buildReturnEmail, type ReturnEmailKind } from "../_shared/return-email.ts";

const KIND_STATUS: Record<ReturnEmailKind, string[]> = {
  requested: ["requested"],
  approved: ["approved"],
  rejected: ["rejected"],
  received: ["received"],
  refunded: ["refunded", "refund_partial"],
};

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
  const kind = String(body.kind ?? "") as ReturnEmailKind;
  if (!UUID_RE.test(returnId) || !(kind in KIND_STATUS)) return json(cors, 400, { error: "Paramètres invalides" });

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: visible } = await userClient.from("return_requests").select("id").eq("id", returnId).maybeSingle();
  if (!visible) return json(cors, 404, { error: "Retour introuvable" });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: r } = await admin.from("return_requests")
    .select("id, rma, order_id, buyer_id, status, return_method, return_address_label, return_address, return_instructions, decision_note, refund_amount, items_amount, refund_method, return_request_items(product_name, quantity)")
    .eq("id", returnId).maybeSingle();
  if (!r || !KIND_STATUS[kind].includes(r.status)) return json(cors, 409, { error: "Statut incompatible" });

  const marker = `kind:${kind}`;
  const { data: done } = await admin.from("return_events").select("id").eq("return_id", returnId).eq("action", "email_sent").eq("note", marker).limit(1);
  if (done?.length) return json(cors, 200, { success: true, email: "already_sent" });

  let status: "sent" | "skipped" | "failed" = "skipped";
  let note = marker;
  if (Deno.env.get("RETURNS_EMAILS_ENABLED")?.trim() !== "true") {
    note = `${marker} · disabled`;
  } else {
    const { data: o } = await admin.from("orders").select("guest_email, shipping_full_name").eq("id", r.order_id).maybeSingle();
    let to = (o?.guest_email ?? "").trim();
    if (!to) {
      const { data: u } = await admin.auth.admin.getUserById(r.buyer_id);
      to = (u?.user?.email ?? "").trim();
    }
    if (!to) {
      note = `${marker} · no email`;
    } else {
      const items = ((r.return_request_items ?? []) as { product_name: string | null; quantity: number }[])
        .map((i) => ({ name: i.product_name ?? "Article", quantity: i.quantity }));
      const mail = buildReturnEmail({
        kind, rma: r.rma, orderId: r.order_id, buyerName: o?.shipping_full_name ?? null, items,
        addressLabel: r.return_address_label, address: r.return_address, instructions: r.return_instructions,
        returnMethod: r.return_method, decisionNote: r.decision_note,
        refundAmountHtg: r.refund_amount != null ? Number(r.refund_amount) : null,
        refundPartial: r.status === "refund_partial", refundMethod: r.refund_method,
      });
      const sent = await sendResendEmail({ to, subject: mail.subject, html: mail.html, text: mail.text });
      status = sent.ok ? "sent" : sent.skipped ? "skipped" : "failed";
      if (!sent.ok) note = `${marker} · ${(sent.error ?? "").slice(0, 150)}`;
    }
  }
  await admin.from("return_events").insert({
    return_id: returnId, action: `email_${status}`, from_status: r.status, to_status: r.status, actor_role: "system", note,
  });
  return json(cors, 200, { success: true, email: status });
});
