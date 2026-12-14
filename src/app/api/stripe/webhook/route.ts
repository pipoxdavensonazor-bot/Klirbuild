import { NextResponse } from "next/server";
import {
  findCompanyIdByStripeCustomer,
  syncFromCheckoutSession,
  syncFromStripeSubscription,
  updateBillingStatus,
} from "@/lib/billing/subscription-service";
import {
  INVOICE_PAYMENT_PURPOSE,
  syncInvoicePaymentFromCheckoutSession,
} from "@/lib/payments/stripe-invoice-checkout";
import {
  clearConnectAccountFromWebhook,
  syncConnectAccountFromWebhook,
} from "@/lib/payments/stripe-connect-service";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import type Stripe from "stripe";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 503 });
  }

  const stripe = getStripe();
  const signature = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  // Endpoint « Connect » (événements des comptes connectés) : secret de signature distinct.
  const connectWebhookSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim();
  const secrets = [webhookSecret, connectWebhookSecret].filter((s): s is string => Boolean(s));
  const rawBody = await request.text();

  let event: Stripe.Event;

  try {
    if (secrets.length > 0 && signature) {
      let verified: Stripe.Event | null = null;
      let lastError: unknown = null;
      for (const secret of secrets) {
        try {
          verified = stripe.webhooks.constructEvent(rawBody, signature, secret);
          break;
        } catch (err) {
          lastError = err;
        }
      }
      if (!verified) throw lastError ?? new Error("Invalid webhook");
      event = verified;
    } else if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Webhook secret required" }, { status: 400 });
    } else {
      event = JSON.parse(rawBody) as Stripe.Event;
      console.warn("[stripe/webhook] Dev mode — signature not verified");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid webhook";
    console.error("[stripe/webhook]", message);
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // Événement émis SUR un compte connecté (endpoint Connect) : on ne s'y fie que pour
  // le statut du compte. Les paiements de factures (charges de destination) sont
  // créés sur la plateforme et arrivent sans `event.account`.
  if (event.account) {
    if (event.type === "account.updated") {
      await syncConnectAccountFromWebhook(event.data.object as Stripe.Account);
    } else if (event.type === "account.application.deauthorized") {
      await clearConnectAccountFromWebhook(event.account);
    }
    return NextResponse.json({ received: true, type: event.type });
  }

  switch (event.type) {
    case "account.updated": {
      await syncConnectAccountFromWebhook(event.data.object as Stripe.Account);
      break;
    }
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.metadata?.purpose === INVOICE_PAYMENT_PURPOSE) {
        await syncInvoicePaymentFromCheckoutSession(session);
      } else {
        await syncFromCheckoutSession(session);
      }
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      await syncFromStripeSubscription(sub);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId =
        typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
      if (!customerId) break;
      const companyId = await findCompanyIdByStripeCustomer(customerId);
      if (!companyId) {
        console.warn("[stripe/webhook] client Stripe sans entreprise");
        break;
      }
      await updateBillingStatus(
        companyId,
        event.type === "invoice.paid" ? "active" : "past_due"
      );
      break;
    }
    default:
      break;
  }

  return NextResponse.json({ received: true, type: event.type });
}
