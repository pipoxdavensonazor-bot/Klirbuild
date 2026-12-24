"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type HealthPayload = {
  status?: string;
  appUrl?: string | null;
  summary?: { core?: boolean; billing?: boolean; optional?: boolean };
  checks?: Record<string, { ok: boolean; detail?: string; tier?: string }>;
};

const CLOUDFLARE_VARS: { key: string; hint: string; tier: "billing" | "optional" }[] = [
  { key: "STRIPE_SECRET_KEY", hint: "sk_test_ / sk_live_", tier: "billing" },
  { key: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", hint: "pk_test_ / pk_live_", tier: "billing" },
  { key: "STRIPE_WEBHOOK_SECRET", hint: "whsec_ (Stripe Dashboard)", tier: "billing" },
  { key: "STRIPE_PRICE_STARTER_MONTHLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "STRIPE_PRICE_GROWTH_MONTHLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "STRIPE_PRICE_BUSINESS_MONTHLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "STRIPE_PRICE_STARTER_YEARLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "STRIPE_PRICE_GROWTH_YEARLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "STRIPE_PRICE_BUSINESS_YEARLY", hint: "npm run stripe:setup", tier: "billing" },
  { key: "BETTER_AUTH_SECRET", hint: "32+ chars (HMAC + 2FA)", tier: "billing" },
  { key: "CRON_SECRET", hint: "Bearer /api/cron/automations + recurring-invoices", tier: "optional" },
  { key: "RESEND_WEBHOOK_SECRET", hint: "Webhook email.received", tier: "optional" },
  { key: "INBOUND_EMAIL_DOMAIN", hint: "inbox.klirline.ca", tier: "optional" },
  { key: "ZERNIO_API_KEY", hint: "Multi-network marketing", tier: "optional" },
  { key: "GOOGLE_CLIENT_ID", hint: "Google OAuth", tier: "optional" },
  { key: "GOOGLE_CLIENT_SECRET", hint: "Google OAuth", tier: "optional" },
  { key: "OPENAI_API_KEY", hint: "Klir AI", tier: "optional" },
  { key: "RESEND_API_KEY", hint: "Resend email", tier: "optional" },
  { key: "DAILY_API_KEY", hint: "Video + live streaming", tier: "optional" },
  { key: "NEXT_PUBLIC_DAILY_DOMAIN", hint: "klirbuild.daily.co", tier: "optional" },
];

export function ProductionSetupChecklist() {
  const { t } = useI18n();
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/health?detail=1"), { credentials: "include" });
      const data = (await res.json()) as HealthPayload;
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const checks = health?.checks ?? {};
  const runtimeItems = Object.entries(checks).map(([id, c]) => ({
    id,
    label: id,
    ok: c.ok,
    detail: c.detail,
    tier: c.tier ?? "optional",
  }));

  const billingMissing = runtimeItems.filter((i) => i.tier === "billing" && !i.ok);
  const optionalMissing = runtimeItems.filter((i) => i.tier === "optional" && !i.ok);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">{t("settingsProd.title")}</p>
          <p className="text-xs text-muted-foreground">
            {health?.status === "ready"
              ? t("settingsProd.ready")
              : health?.status === "degraded"
                ? t("settingsProd.degraded")
                : health?.status === "unavailable"
                  ? t("settingsProd.unavailable")
                  : t("common.loading")}
          </p>
          {health?.appUrl ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("settingsProd.url", { url: health.appUrl })}
            </p>
          ) : null}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
          {t("settingsProd.refresh")}
        </Button>
      </div>

      <div className="space-y-2">
        {runtimeItems
          .filter((i) => i.tier === "core" || i.tier === "billing")
          .map((item) => (
            <div
              key={item.id}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 text-sm",
                item.ok
                  ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20"
                  : "border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20"
              )}
            >
              {item.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              )}
              <div>
                <p className="font-medium capitalize">{item.label.replace(/([A-Z])/g, " $1")}</p>
                {item.detail ? <p className="text-xs text-muted-foreground">{item.detail}</p> : null}
              </div>
            </div>
          ))}
      </div>

      {billingMissing.length > 0 ? (
        <div className="rounded-lg border border-dashed border-border p-4">
          <p className="mb-2 text-sm font-medium">{t("settingsProd.billingVars")}</p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {CLOUDFLARE_VARS.filter((v) => v.tier === "billing").map((v) => (
              <li key={v.key}>
                <code className="rounded bg-muted px-1">{v.key}</code> — {v.hint}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs">
            {t("settingsProd.stripeWebhook")}{" "}
            <code className="rounded bg-muted px-1">
              {(health?.appUrl ?? "https://klirline.app") + "/api/stripe/webhook"}
            </code>
          </p>
        </div>
      ) : null}

      {optionalMissing.length > 0 ? (
        <details className="rounded-lg border border-border p-4 text-sm">
          <summary className="cursor-pointer font-medium">
            {t("settingsProd.optionalIntegrations", { count: optionalMissing.length })}
          </summary>
          <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
            {CLOUDFLARE_VARS.filter((v) => v.tier === "optional").map((v) => (
              <li key={v.key}>
                <code className="rounded bg-muted px-1">{v.key}</code> — {v.hint}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
