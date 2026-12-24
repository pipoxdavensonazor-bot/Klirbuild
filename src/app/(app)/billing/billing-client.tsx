"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, CreditCard, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatPlanPrice,
  getPlan,
  subscriptionPlans,
  type SubscriptionPlanId,
} from "@/lib/billing/plans";
import { localizedPricingCards } from "@/lib/marketing/pricing";
import { apiUrl } from "@/lib/api-client";
import { EnterpriseContactForm } from "@/components/billing/enterprise-contact-form";
import { useI18n } from "@/lib/i18n/client";
import { useSessionStore } from "@/lib/workforce/session";
import { isCcqMarket } from "@/lib/markets/regions";
import { cn } from "@/lib/utils";

type StripeStatus = {
  configured: boolean;
  connected: boolean;
  connectionError: string | null;
  prices: Record<string, boolean>;
  pricesReady: number;
  pricesTotal: number;
  modeHint: string;
};

export default function BillingPage() {
  const { locale, t } = useI18n();
  const searchParams = useSearchParams();
  const marketRegion = useSessionStore((s) => s.marketRegion);
  const planId = useSessionStore((s) => s.plan);
  const billingCycle = useSessionStore((s) => s.billingCycle);
  const subscriptionStatus = useSessionStore((s) => s.subscriptionStatus);
  const stripeCustomerId = useSessionStore((s) => s.stripeCustomerId);
  const setBillingCycle = useSessionStore((s) => s.setBillingCycle);
  const syncBilling = useSessionStore((s) => s.syncBilling);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [stripeStatus, setStripeStatus] = useState<StripeStatus | null>(null);
  const [enterpriseFormOpen, setEnterpriseFormOpen] = useState(false);
  const current = getPlan(planId);

  const localizedCards = useMemo(() => {
    const cards = localizedPricingCards(locale);
    return new Map(cards.map((c) => [c.id, c]));
  }, [locale]);

  useEffect(() => {
    fetch(apiUrl("/api/billing/subscription"), { credentials: "include" })
      .then((r) => {
        if (r.status === 401) {
          window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d?.plan) return;
        syncBilling({
          plan: d.plan,
          billingCycle: d.billingCycle,
          subscriptionStatus: d.subscriptionStatus,
          stripeCustomerId: d.stripeCustomerId,
        });
      })
      .catch(() => undefined);
  }, [syncBilling]);

  useEffect(() => {
    fetch(apiUrl("/api/stripe/status"))
      .then((r) => r.json())
      .then((d) => setStripeStatus(d))
      .catch(() =>
        setStripeStatus({
          configured: false,
          connected: false,
          connectionError: t("billing.stripeUnreachable"),
          prices: {},
          pricesReady: 0,
          pricesTotal: 6,
          modeHint: "unknown",
        })
      );
  }, [t]);

  useEffect(() => {
    const checkout = searchParams.get("checkout");
    const sessionId = searchParams.get("session_id");

    if (checkout === "success" && sessionId) {
      fetch(
        apiUrl(`/api/stripe/checkout-session?session_id=${encodeURIComponent(sessionId)}`),
        { credentials: "include" }
      )
        .then((r) => r.json())
        .then((d) => {
          if (d.ok && d.plan) {
            syncBilling({
              plan: d.plan,
              billingCycle: d.billingCycle,
              subscriptionStatus: d.subscriptionStatus,
              stripeCustomerId: d.stripeCustomerId,
            });
            setMessage(t("billing.activatedMsg", { plan: getPlan(d.plan).name }));
          } else {
            setError(d.error || t("billing.confirmError"));
          }
        })
        .catch(() => setError(t("billing.stripeConfirmError")));
    } else if (checkout === "success") {
      setMessage(t("billing.successRefresh"));
    } else if (checkout === "cancel") {
      setError(t("billing.checkoutCanceled"));
    }
  }, [searchParams, syncBilling, t]);

  async function openPortal() {
    setError("");
    setPortalLoading(true);
    try {
      const res = await fetch(apiUrl("/api/stripe/portal"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ customerId: stripeCustomerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
          return;
        }
        setError(data.error || t("billing.portalUnavailable"));
        return;
      }
      if (data.url) window.location.href = data.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.networkError"));
    } finally {
      setPortalLoading(false);
    }
  }

  async function selectPlan(id: SubscriptionPlanId) {
    setError("");
    setMessage("");

    if (id === "enterprise") {
      setEnterpriseFormOpen(true);
      return;
    }

    if (stripeStatus?.configured !== false) {
      if (stripeStatus && !stripeStatus.connected && !stripeStatus.configured) {
        setError(t("billing.paymentUnavailable"));
        return;
      }
      setLoadingPlan(id);
      try {
        const res = await fetch(apiUrl("/api/stripe/checkout"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            plan: id,
            cycle: billingCycle,
            customerId: stripeCustomerId,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) {
            window.location.href = `/login?next=${encodeURIComponent("/billing")}`;
            return;
          }
          setError(data.error || t("billing.checkoutError"));
          return;
        }
        if (data.url) {
          window.location.href = data.url;
          return;
        }
        setError(t("billing.checkoutMissingUrl"));
      } catch (e) {
        setError(e instanceof Error ? e.message : t("common.networkError"));
      } finally {
        setLoadingPlan(null);
      }
      return;
    }

    setError(t("billing.paymentUnavailable"));
  }

  const quotaCount = (n: number) => (n === 9999 ? t("billing.unlimited") : String(n));
  const currentCard = localizedCards.get(current.id);

  return (
    <div>
      <EnterpriseContactForm
        open={enterpriseFormOpen}
        onClose={() => setEnterpriseFormOpen(false)}
        onSent={setMessage}
        onError={setError}
      />
      <PageHeader
        title={t("billing.title")}
        description={t("billing.description")}
        actions={
          <div className="flex rounded-lg border border-border p-1">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                billingCycle === "monthly" ? "bg-brand-500 text-white" : "text-muted-foreground"
              )}
            >
              {t("billing.monthly")}
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("yearly")}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                billingCycle === "yearly" ? "bg-brand-500 text-white" : "text-muted-foreground"
              )}
            >
              {t("billing.yearly")}
            </button>
          </div>
        }
      />

      <Card className="mb-4">
        <CardContent className="flex flex-col gap-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-brand-500" />
              <span>
                Stripe:{" "}
                <strong>
                  {!stripeStatus
                    ? t("billing.stripeChecking")
                    : stripeStatus.connected
                      ? t("billing.stripeConnected", { mode: stripeStatus.modeHint })
                      : stripeStatus.configured
                        ? t("billing.stripeRefused")
                        : t("billing.stripeNotConfigured")}
                </strong>
              </span>
            </div>
            {stripeStatus?.pricesReady != null ? (
              <span className="text-xs text-muted-foreground">
                Price IDs: {stripeStatus.pricesReady}/{stripeStatus.pricesTotal}
              </span>
            ) : null}
          </div>
          {stripeStatus?.connectionError ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
              {stripeStatus.connectionError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {message ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="text-sm text-muted-foreground">{t("billing.currentPlan")}</p>
            <p className="text-xl font-semibold">{current.name}</p>
            <p className="text-sm text-muted-foreground">
              {currentCard?.tagline ?? current.tagline}
            </p>
            <p className="mt-1 text-xs capitalize text-muted-foreground">
              {t("billing.status", { status: subscriptionStatus.replace("_", " ") })}
              {stripeCustomerId ? t("billing.stripeLinked") : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2 text-right text-sm">
            <div>
              <p>{t("billing.usersQuota", { count: quotaCount(current.maxUsers) })}</p>
              <p>{t("billing.jobsQuota", { count: quotaCount(current.maxJobs) })}</p>
              <p>{t("billing.clientsQuota", { count: quotaCount(current.maxClients) })}</p>
              <p>{t("billing.projectsQuota", { count: quotaCount(current.maxProjects) })}</p>
              <p>{t("billing.invoicesQuota", { count: quotaCount(current.maxInvoices) })}</p>
              <p>{t("billing.storageQuota", { gb: current.maxStorageGb })}</p>
            </div>
            {stripeCustomerId && stripeStatus?.connected ? (
              <Button variant="outline" size="sm" disabled={portalLoading} onClick={openPortal}>
                {portalLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ExternalLink className="h-4 w-4" />
                )}
                {t("billing.manageSub")}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        {subscriptionPlans.map((plan) => {
          const active = plan.id === planId;
          const busy = loadingPlan === plan.id;
          const card = localizedCards.get(plan.id);
          const highlights = card?.features ?? plan.highlights;
          const priceDisplay =
            plan.id === "enterprise"
              ? (card?.monthly ?? formatPlanPrice(plan, billingCycle))
              : formatPlanPrice(plan, billingCycle);
          return (
            <Card
              key={plan.id}
              className={cn(
                "relative flex flex-col",
                plan.popular && "border-brand-400 shadow-soft",
                active && "ring-2 ring-brand-500"
              )}
            >
              {plan.popular ? (
                <span className="absolute -top-2.5 left-4 rounded-full bg-accent-500 px-2 py-0.5 text-[10px] font-bold text-brand-900">
                  {t("billing.popular")}
                </span>
              ) : null}
              <CardHeader>
                <CardTitle className="text-lg">{plan.name}</CardTitle>
                <p className="text-sm text-muted-foreground">{card?.tagline ?? plan.tagline}</p>
                <p className="pt-2 text-3xl font-semibold tracking-tight">
                  {priceDisplay}
                  {plan.id !== "enterprise" ? (
                    <span className="text-sm font-normal text-muted-foreground">
                      {billingCycle === "monthly" ? t("billing.perMonth") : t("billing.perYear")}
                    </span>
                  ) : null}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="space-y-2 text-sm">
                  {highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-2">
                  {active ? (
                    <Button className="w-full" variant="secondary" disabled>
                      {t("billing.currentPlan")}
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      disabled={Boolean(loadingPlan)}
                      onClick={() => selectPlan(plan.id)}
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t("billing.redirecting")}
                        </>
                      ) : plan.id === "enterprise" ? (
                        <>
                          <Sparkles className="h-4 w-4" />
                          {t("billing.contactUs")}
                        </>
                      ) : stripeStatus?.connected ? (
                        t("billing.payPlan", { plan: plan.name })
                      ) : stripeStatus?.configured ? (
                        t("billing.configureStripe")
                      ) : (
                        t("billing.choosePlan", { plan: plan.name })
                      )}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t("billing.matrixTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2">{t("billing.colModule")}</th>
                <th className="py-2">Starter</th>
                <th className="py-2">Growth</th>
                <th className="py-2">Business</th>
                <th className="py-2">Enterprise</th>
              </tr>
            </thead>
            <tbody>
              {[
                [t("billing.mod.crm"), true, true, true, true],
                [t("billing.mod.quotesInvoices"), true, true, true, true],
                [t("billing.mod.timeclock"), true, true, true, true],
                [t("billing.mod.locations"), false, true, true, true],
                [t("billing.mod.payroll"), false, true, true, true],
                [t("billing.mod.accounting"), false, true, true, true],
                [
                  isCcqMarket(marketRegion)
                    ? t("billing.mod.cosCcq")
                    : t("billing.mod.cosCompliance"),
                  false,
                  true,
                  true,
                  true,
                ],
                [t("billing.mod.ai"), false, true, true, true],
                [t("billing.mod.socialAds"), false, false, true, true],
                [t("billing.mod.automations"), false, false, true, true],
                [t("billing.mod.api"), false, false, false, true],
              ].map(([label, ...flags]) => (
                <tr key={String(label)} className="border-t border-border">
                  <td className="py-2 font-medium">{label as string}</td>
                  {(flags as boolean[]).map((ok, i) => (
                    <td key={i} className="py-2">
                      {ok ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-muted-foreground">{t("billing.trialFooter")}</p>
          <Link
            href="mailto:Contact@klirline.ca"
            className="mt-2 inline-block text-sm text-brand-600 hover:underline"
          >
            {t("billing.questions")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
