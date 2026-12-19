/**
 * Stripe Connect (comptes Express, CA / CAD) : chaque entreprise relie SON compte
 * et les paiements par carte de ses factures y sont versés (charges de destination).
 *
 * Règles d'isolation :
 * - le companyId vient toujours de la session (jamais du client) ;
 * - un compte connecté (acct_…) est unique en base : il n'appartient qu'à une entreprise ;
 * - les mises à jour venant des webhooks ciblent la ligne qui possède déjà ce compte.
 */
import type Stripe from "stripe";
import { hasDatabase } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db";
import {
  chooseInvoiceStripeRoute,
  type InvoiceStripeRoute,
} from "@/lib/payments/stripe-invoice-access";
import { appUrl, getStripe, isStripeConfigured } from "@/lib/stripe";

export type ConnectStatusCode = "not_connected" | "incomplete" | "active";

export type ConnectStatus = {
  status: ConnectStatusCode;
  connected: boolean;
  /** Identifiant masqué (acct_…1234) — jamais l'identifiant complet côté client. */
  accountHint: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  updatedAt: string | null;
};

type ConnectRow = {
  stripeConnectAccountId: string | null;
  stripeConnectChargesEnabled: boolean;
  stripeConnectPayoutsEnabled: boolean;
  stripeConnectDetailsSubmitted: boolean;
  stripeConnectStatusUpdatedAt: Date | null;
};

const connectSelect = {
  stripeConnectAccountId: true,
  stripeConnectChargesEnabled: true,
  stripeConnectPayoutsEnabled: true,
  stripeConnectDetailsSubmitted: true,
  stripeConnectStatusUpdatedAt: true,
} as const;

export const CONNECT_NOT_CONFIGURED_MESSAGE =
  "Stripe n'est pas configuré sur la plateforme (STRIPE_SECRET_KEY manquante).";

export function maskAccountId(accountId: string | null | undefined): string | null {
  if (!accountId) return null;
  return accountId.length <= 9 ? "acct_…" : `acct_…${accountId.slice(-4)}`;
}

export function connectStatusCode(row: ConnectRow | null): ConnectStatusCode {
  if (!row?.stripeConnectAccountId) return "not_connected";
  return row.stripeConnectChargesEnabled ? "active" : "incomplete";
}

export function toConnectStatus(row: ConnectRow | null): ConnectStatus {
  return {
    status: connectStatusCode(row),
    connected: Boolean(row?.stripeConnectAccountId),
    accountHint: maskAccountId(row?.stripeConnectAccountId),
    chargesEnabled: Boolean(row?.stripeConnectChargesEnabled),
    payoutsEnabled: Boolean(row?.stripeConnectPayoutsEnabled),
    detailsSubmitted: Boolean(row?.stripeConnectDetailsSubmitted),
    updatedAt: row?.stripeConnectStatusUpdatedAt?.toISOString() ?? null,
  };
}

async function loadConnectRow(companyId: string): Promise<ConnectRow | null> {
  if (!hasDatabase() || !companyId) return null;
  try {
    return await prisma.companyPaymentSettings.findUnique({
      where: { companyId },
      select: connectSelect,
    });
  } catch {
    return null; // migration pas encore appliquée
  }
}

/** Route d'encaissement de la facture pour CETTE entreprise (plateforme, Connect ou refus). */
export async function resolveInvoiceStripeRoute(
  companyId: string,
  env: Record<string, string | undefined> = process.env
): Promise<InvoiceStripeRoute> {
  const quick = chooseInvoiceStripeRoute(companyId, null, env);
  if (quick) return quick;
  const row = await loadConnectRow(companyId);
  return chooseInvoiceStripeRoute(
    companyId,
    row
      ? { accountId: row.stripeConnectAccountId, chargesEnabled: row.stripeConnectChargesEnabled }
      : null,
    env
  );
}

export async function canUseInvoiceStripeCheckout(companyId: string): Promise<boolean> {
  if (!isStripeConfigured()) return false;
  return (await resolveInvoiceStripeRoute(companyId)) !== null;
}

export async function getConnectStatus(companyId: string): Promise<ConnectStatus> {
  return toConnectStatus(await loadConnectRow(companyId));
}

function flagsFromAccount(account: Pick<Stripe.Account, "charges_enabled" | "payouts_enabled" | "details_submitted">) {
  return {
    stripeConnectChargesEnabled: account.charges_enabled === true,
    stripeConnectPayoutsEnabled: account.payouts_enabled === true,
    stripeConnectDetailsSubmitted: account.details_submitted === true,
    stripeConnectStatusUpdatedAt: new Date(),
  };
}

/** Relit le compte chez Stripe et met à jour le statut (retour d'onboarding). */
export async function refreshConnectStatus(companyId: string): Promise<ConnectStatus> {
  const row = await loadConnectRow(companyId);
  if (!row?.stripeConnectAccountId || !isStripeConfigured()) return toConnectStatus(row);
  const account = await getStripe().accounts.retrieve(row.stripeConnectAccountId);
  // Sécurité : le compte doit avoir été créé pour cette entreprise.
  if (account.metadata?.companyId && account.metadata.companyId !== companyId) {
    return toConnectStatus(row);
  }
  const updated = await prisma.companyPaymentSettings.update({
    where: { companyId },
    data: flagsFromAccount(account),
    select: connectSelect,
  });
  return toConnectStatus(updated);
}

function onboardingUrls() {
  const base = appUrl();
  return {
    refresh_url: `${base}/api/stripe/connect/refresh`,
    return_url: `${base}/settings?stripe_connect=return`,
  };
}

/**
 * Crée le compte Express au besoin (CA, CAD) puis renvoie un lien d'onboarding
 * hébergé par Stripe (Account Links, valable quelques minutes, usage unique).
 */
export async function startConnectOnboarding(companyId: string) {
  if (!isStripeConfigured()) return { error: CONNECT_NOT_CONFIGURED_MESSAGE };
  if (!hasDatabase()) return { error: "Base de données requise." as const };

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, email: true, website: true },
  });
  if (!company) return { error: "Entreprise introuvable." as const };

  const stripe = getStripe();
  let row = await loadConnectRow(companyId);
  let accountId = row?.stripeConnectAccountId ?? null;

  if (!accountId) {
    const account = await stripe.accounts.create({
      type: "express",
      country: "CA",
      default_currency: "cad",
      email: company.email ?? undefined,
      business_profile: {
        name: company.name,
        url: company.website?.startsWith("https://") ? company.website : undefined,
      },
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      metadata: { companyId, platform: "klirbuild" },
    });
    accountId = account.id;
    // Écriture conditionnelle : ne jamais écraser un compte déjà relié (double clic).
    const existing = await prisma.companyPaymentSettings.findUnique({
      where: { companyId },
      select: { stripeConnectAccountId: true },
    });
    if (existing?.stripeConnectAccountId) {
      accountId = existing.stripeConnectAccountId;
    } else if (existing) {
      await prisma.companyPaymentSettings.updateMany({
        where: { companyId, stripeConnectAccountId: null },
        data: { stripeConnectAccountId: accountId, ...flagsFromAccount(account) },
      });
    } else {
      await prisma.companyPaymentSettings.create({
        data: { companyId, stripeConnectAccountId: accountId, ...flagsFromAccount(account) },
      });
    }
    row = await loadConnectRow(companyId);
    accountId = row?.stripeConnectAccountId ?? accountId;
  }

  const link = await stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    ...onboardingUrls(),
  });
  return { url: link.url };
}

/** Lien de connexion au tableau de bord Express (compte ayant terminé l'onboarding). */
export async function createConnectLoginLink(companyId: string) {
  if (!isStripeConfigured()) return { error: CONNECT_NOT_CONFIGURED_MESSAGE };
  const row = await loadConnectRow(companyId);
  if (!row?.stripeConnectAccountId) {
    return { error: "Aucun compte Stripe connecté." as const };
  }
  if (!row.stripeConnectDetailsSubmitted) {
    return { error: "Terminez d'abord l'inscription Stripe." as const };
  }
  const link = await getStripe().accounts.createLoginLink(row.stripeConnectAccountId);
  return { url: link.url };
}

/**
 * Déconnecte le compte de KlirBuild (le compte Stripe lui-même n'est pas supprimé :
 * l'entreprise garde ses fonds et son historique chez Stripe).
 */
export async function disconnectConnectAccount(companyId: string): Promise<ConnectStatus> {
  if (!hasDatabase()) return toConnectStatus(null);
  await prisma.companyPaymentSettings.updateMany({
    where: { companyId },
    data: {
      stripeConnectAccountId: null,
      stripeConnectChargesEnabled: false,
      stripeConnectPayoutsEnabled: false,
      stripeConnectDetailsSubmitted: false,
      stripeConnectStatusUpdatedAt: new Date(),
    },
  });
  return toConnectStatus(null);
}

/** Webhook `account.updated` : met à jour la SEULE entreprise qui possède ce compte. */
export async function syncConnectAccountFromWebhook(
  account: Pick<Stripe.Account, "id" | "charges_enabled" | "payouts_enabled" | "details_submitted">
) {
  if (!hasDatabase() || !account?.id) return { updated: 0 };
  const res = await prisma.companyPaymentSettings.updateMany({
    where: { stripeConnectAccountId: account.id },
    data: flagsFromAccount(account),
  });
  return { updated: res.count };
}

/** Webhook `account.application.deauthorized` : le compte n'est plus relié. */
export async function clearConnectAccountFromWebhook(accountId: string) {
  if (!hasDatabase() || !accountId) return { updated: 0 };
  const res = await prisma.companyPaymentSettings.updateMany({
    where: { stripeConnectAccountId: accountId },
    data: {
      stripeConnectAccountId: null,
      stripeConnectChargesEnabled: false,
      stripeConnectPayoutsEnabled: false,
      stripeConnectDetailsSubmitted: false,
      stripeConnectStatusUpdatedAt: new Date(),
    },
  });
  return { updated: res.count };
}
